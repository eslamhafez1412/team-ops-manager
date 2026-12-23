// Signing out ends the access token on the server, not only in the browser.
//
// Skipped unless both are set, the way the rest of the HTTP suites skip:
//   API_BASE_URL   the deployment under test
//   DATABASE_URL   the same database, so the test can read the denylist row it wrote
//
// The four cases the change has to hold:
//   1. after signing out, the same access token is refused by a protected route;
//   2. signing out without a token still answers 200;
//   3. signing out twice with the same token answers 200 both times;
//   4. a protected route still answers 200 when nothing was signed out.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { Client } from "pg";
import { hashPassword } from "../dist/api/_lib/password.js";

const BASE = process.env.API_BASE_URL;
const DATABASE_URL = process.env.DATABASE_URL;
const skip = BASE && DATABASE_URL ? false : "set API_BASE_URL and DATABASE_URL to run";

const repoRoot = new URL("..", import.meta.url).pathname;

/**
 * Servers this file starts. Killed after the last test and on process exit, so a failed
 * or timed-out test cannot leave one listening.
 */
const started = new Set();

function killAll() {
  for (const child of started) {
    if (child.exitCode === null) child.kill("SIGKILL");
  }
  started.clear();
}

after(killAll);
process.once("exit", killAll);

/** A second copy of the built server, with an environment of its own. */
async function startServer(extraEnv) {
  const port = 3700 + Math.floor(Math.random() * 200);
  const child = spawn(process.execPath, ["dist/src/server.js"], {
    cwd: repoRoot,
    env: { ...process.env, PORT: String(port), APP_ENV: "test", LOG_LEVEL: "error", ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"]
  });
  started.add(child);
  child.on("exit", () => started.delete(child));
  const base = `http://127.0.0.1:${port}`;
  for (let wait = 0; wait < 40; wait += 1) {
    if (child.exitCode !== null) break;
    try {
      const probe = await fetch(`${base}/api/health`);
      if (probe.ok) return base;
    } catch {
      /* not listening yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  child.kill("SIGKILL");
  throw new Error("the second server did not start");
}

async function call(path, { method = "GET", token, body, base = BASE } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON body */
  }
  return { status: response.status, json, text };
}

/** A token signed the old way, before the jti claim existed. */
function tokenWithoutJti(subject, secret) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({ sub: subject, tv: 0, iat: now, exp: now + 600 });
  const signature = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}

/** The claims of an access token, read the way the server reads them. */
function claimsOf(token) {
  const payload = token.split(".")[1] ?? "";
  const padded = payload.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
}

test("a signed-out access token stops working, and signing out always answers 200", { skip }, async () => {
  const email = `logout-${Date.now()}@example.com`;
  const password = "Logout-test-pass1";
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();
  let jti = null;

  try {
    await db.query(
      `INSERT INTO "User" (id, "displayName", email, "authSubject", "passwordHash", role, active, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, 'AGENT', true, now(), now())`,
      [randomUUID(), "Logout test", email, `test:${randomUUID()}`, await hashPassword(password)]
    );

    const signedIn = await call("/api/v1/auth/login", { method: "POST", body: { email, password } });
    assert.equal(signedIn.status, 200, signedIn.text);
    const token = signedIn.json.token;
    jti = claimsOf(token).jti;
    assert.ok(jti, "a fresh access token carries a jti");

    // 4. Nothing signed out yet: the protected route works.
    const before = await call("/api/v1/me", { token });
    assert.equal(before.status, 200, "a protected route works before any sign-out");

    // 1. Signing out ends this token on the server.
    const signedOut = await call("/api/v1/auth/logout", { method: "POST", token });
    assert.equal(signedOut.status, 200, signedOut.text);
    assert.equal(signedOut.json.revoked, true, "the response says the token was retired");

    const after = await call("/api/v1/me", { token });
    assert.equal(after.status, 401, "the same access token is refused after signing out");

    // 3. Signing out twice is not an error.
    const again = await call("/api/v1/auth/logout", { method: "POST", token });
    assert.equal(again.status, 200, "a second sign-out with the same token answers 200");

    // 5. A token without a jti (issued before the claim existed) can still be handed to
    //    sign-out: 200, and nothing is written to the denylist because there is no key.
    const subject = await db.query('SELECT "authSubject" FROM "User" WHERE email = $1', [email]);
    const legacy = tokenWithoutJti(subject.rows[0].authSubject, process.env.AUTH_JWT_SECRET);
    const legacySignOut = await call("/api/v1/auth/logout", { method: "POST", token: legacy });
    assert.equal(legacySignOut.status, 200, "signing out a token without a jti answers 200");
    assert.equal(legacySignOut.json.revoked, false, "nothing can be denylisted without a jti");

    // 2. Signing out with no token at all is not an error either.
    const anonymous = await call("/api/v1/auth/logout", { method: "POST" });
    assert.equal(anonymous.status, 200, "signing out without a token answers 200");

    // The column is TIMESTAMP(3), which Prisma writes as UTC wall-clock time; reading it
    // as epoch seconds keeps the comparison free of the driver's local-time parsing.
    const stored = await db.query(
      'SELECT EXTRACT(EPOCH FROM "expiresAt") AS epoch FROM "RevokedToken" WHERE "jti" = $1',
      [jti]
    );
    assert.equal(stored.rowCount, 1, "the denylist row is stored");
    const expiresAt = Math.round(Number(stored.rows[0].epoch) * 1000);
    const tokenExpiry = claimsOf(token).exp * 1000;
    assert.equal(expiresAt, tokenExpiry, "the row expires with the token, not on a fixed window");
  } finally {
    if (jti) await db.query('DELETE FROM "RevokedToken" WHERE "jti" = $1', [jti]);
    const found = await db.query('SELECT id FROM "User" WHERE email = $1', [email]);
    for (const row of found.rows) {
      await db.query('DELETE FROM "AuditEvent" WHERE "actorId" = $1', [row.id]);
      await db.query('DELETE FROM "RefreshToken" WHERE "userId" = $1', [row.id]);
      await db.query('DELETE FROM "User" WHERE id = $1', [row.id]);
    }
    await db.end();
  }
});

test("a token without a jti is accepted until the cutoff and refused after it", { skip }, async () => {
  const email = `cutoff-${Date.now()}@example.com`;
  const password = "Cutoff-test-pass1";
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();

  try {
    await db.query(
      `INSERT INTO "User" (id, "displayName", email, "authSubject", "passwordHash", role, active, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, 'AGENT', true, now(), now())`,
      [randomUUID(), "Cutoff test", email, `test:${randomUUID()}`, await hashPassword(password)]
    );
    const subject = await db.query('SELECT "authSubject" FROM "User" WHERE email = $1', [email]);
    const legacy = tokenWithoutJti(subject.rows[0].authSubject, process.env.AUTH_JWT_SECRET);

    // A cutoff that has not arrived: the token predates the claim and is still accepted.
    const before = await startServer({ AUTH_LEGACY_TOKEN_CUTOFF: "2099-01-01T00:00:00Z" });
    const accepted = await call("/api/v1/me", { token: legacy, base: before });
    assert.equal(accepted.status, 200, "before the cutoff, a token without a jti is accepted");

    // A cutoff that has passed: the same token is refused, so a future token issued
    // without a jti cannot bypass the denylist.
    const afterCutoff = await startServer({ AUTH_LEGACY_TOKEN_CUTOFF: "2020-01-01T00:00:00Z" });
    const refused = await call("/api/v1/me", { token: legacy, base: afterCutoff });
    assert.equal(refused.status, 401, "after the cutoff, a token without a jti is refused");
  } finally {
    const found = await db.query('SELECT id FROM "User" WHERE email = $1', [email]);
    for (const row of found.rows) {
      await db.query('DELETE FROM "AuditEvent" WHERE "actorId" = $1', [row.id]);
      await db.query('DELETE FROM "RefreshToken" WHERE "userId" = $1', [row.id]);
      await db.query('DELETE FROM "User" WHERE id = $1', [row.id]);
    }
    await db.end();
  }
});
