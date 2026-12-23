// The web page keeps no refresh token; every other client still gets one.
//
// Skipped unless both are set, the way the rest of the HTTP suites skip:
//   API_BASE_URL   the deployment under test
//   DATABASE_URL   the same database, so the test can see whether a refresh row was written
//
// Three things are checked: the web response carries no refresh token, the Android one
// does, and the page actually sends the header that makes it the web.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { hashPassword } from "../dist/api/_lib/password.js";

const TARGET = process.env.API_BASE_URL;
const DATABASE_URL = process.env.DATABASE_URL;
const skip = TARGET && DATABASE_URL ? false : "set API_BASE_URL and DATABASE_URL to run";

const repoRoot = new URL("..", import.meta.url).pathname;

function isLoopback(target) {
  try {
    const { hostname } = new URL(target);
    return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "::1";
  } catch {
    return false;
  }
}

/**
 * The burst limiter allows forty sign-ins per address per fifteen minutes, and it lives in
 * the process: every suite in the integration job shares the one server's budget, and this
 * file needs four sign-ins of its own. On a loopback deployment it therefore starts a
 * second copy of the built server, which keeps its own counters and talks to the same
 * database. Against any other deployment the URL is used as given.
 */
async function startOwnServer() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const port = 3400 + Math.floor(Math.random() * 500);
    const child = spawn(process.execPath, ["dist/src/server.js"], {
      cwd: repoRoot,
      env: { ...process.env, PORT: String(port), APP_ENV: "test", LOG_LEVEL: "error" },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    const base = `http://127.0.0.1:${port}`;
    for (let wait = 0; wait < 40; wait += 1) {
      if (child.exitCode !== null) break;
      try {
        const probe = await fetch(`${base}/api/health`);
        if (probe.ok) return { base, child };
      } catch {
        /* not listening yet */
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    child.kill();
    if (child.exitCode === null) throw new Error(`the second server did not start: ${output}`);
  }
  throw new Error("no free port for the second server");
}

const own = skip || !isLoopback(TARGET) ? null : await startOwnServer();
const BASE = own ? own.base : TARGET;

after(() => {
  own?.child.kill();
});

async function call(path, { method = "GET", token, body, headers = {} } = {}) {
  const sent = { ...headers };
  if (token) sent.authorization = `Bearer ${token}`;
  if (body !== undefined) sent["content-type"] = "application/json";
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: sent,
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

test("the web signs in without a refresh token, and the Android app still gets one", { skip }, async () => {
  const email = `weblogin-${Date.now()}@example.com`;
  const password = "Web-login-pass1";
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();

  try {
    await db.query(
      `INSERT INTO "User" (id, "displayName", email, "authSubject", "passwordHash", role, active, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, 'AGENT', true, now(), now())`,
      [randomUUID(), "Web login test", email, `test:${randomUUID()}`, await hashPassword(password)]
    );

    // The web page: an access token, and nothing that outlives it.
    const web = await call("/api/v1/auth/login", {
      method: "POST",
      headers: { "x-client-type": "web" },
      body: { email, password }
    });
    assert.equal(web.status, 200, web.text);
    assert.equal(typeof web.json.token, "string", "the web still gets an access token");
    assert.equal(web.json.refreshToken, undefined, "the web response carries no refreshToken");
    assert.equal(web.json.refreshExpiresAt, undefined, "and no refresh expiry either");

    const rowsAfterWeb = await db.query(
      'SELECT count(*)::int AS total FROM "RefreshToken" WHERE "userId" = (SELECT id FROM "User" WHERE email = $1)',
      [email]
    );
    assert.equal(
      rowsAfterWeb.rows[0].total,
      0,
      "no refresh row is created for the web, not even a dropped one"
    );

    // A page that sends the value in the wrong case is still the web: the server trims and
    // lowercases before comparing, so `Web` cannot fall back to a thirty-day token.
    const mixedCase = await call("/api/v1/auth/login", {
      method: "POST",
      headers: { "x-client-type": "Web" },
      body: { email, password }
    });
    assert.equal(mixedCase.status, 200, mixedCase.text);
    assert.equal(mixedCase.json.refreshToken, undefined, "`Web` in the wrong case is still the web");

    // An empty header is not the web either: `""` trims to `""`, which is not `web`, so it
    // falls through to the same path as a missing header.
    const emptyHeader = await call("/api/v1/auth/login", {
      method: "POST",
      headers: { "x-client-type": "" },
      body: { email, password }
    });
    assert.equal(emptyHeader.status, 200, emptyHeader.text);
    assert.equal(typeof emptyHeader.json.refreshToken, "string", "an empty header is treated as missing");

    // The Android app: no header, and the rotating pair it has always had.
    const android = await call("/api/v1/auth/login", { method: "POST", body: { email, password } });
    assert.equal(android.status, 200, android.text);
    assert.equal(typeof android.json.refreshToken, "string", "the Android login keeps its refresh token");
    assert.ok(android.json.refreshToken.length > 10, "the refresh token is a real one");
    assert.equal(typeof android.json.refreshExpiresAt, "string", "and it says when it expires");

    const rowsAfterAndroid = await db.query(
      'SELECT count(*)::int AS total FROM "RefreshToken" WHERE "userId" = (SELECT id FROM "User" WHERE email = $1)',
      [email]
    );
    // Two rows by now: the empty-header login and the Android login. The web and `Web` logins
    // wrote none, which the zero-row check above already proved.
    assert.equal(
      rowsAfterAndroid.rows[0].total,
      2,
      "one refresh row per non-web login, and none from the web"
    );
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

test("the page sends the header that makes it the web", () => {
  const page = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const loginCall = page.slice(page.indexOf('api("/api/v1/auth/login"'));
  const call = loginCall.slice(0, loginCall.indexOf("})") + 2);
  assert.match(call, /x-client-type/, "the login call must send X-Client-Type");
  assert.match(call, /"web"/, "and it must say web");
});
