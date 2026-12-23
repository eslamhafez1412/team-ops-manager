// The two security fixes that need a running server and a real PostgreSQL.
//
// Skipped unless both are set, the way the rest of the HTTP suites skip:
//   API_BASE_URL   the deployment under test
//   DATABASE_URL   the same database that deployment uses, so a test can read the
//                  stored lock and the refresh-token rows the server wrote
//
// Fix 1 (scripts/seed.mjs): a restart must not undo a password changed inside the app,
// and an explicit OWNER_PASSWORD_RESET=true must end the sessions that were open.
// Fix 2 (api/_lib/repositories/user-repository.ts): attempts that arrive during an
// active lock must not move lockedUntil, or anyone can keep an account locked.
//
// Both tests create their own accounts, so they never touch the owner the rest of the
// suite signs in as.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { hashPassword } from "../dist/api/_lib/password.js";
import { LOCK_MINUTES, MAX_FAILED_ATTEMPTS } from "../dist/api/_lib/lockout.js";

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
 * The burst limiter allows forty sign-ins per address per fifteen minutes, and it lives
 * in the process: every suite in the integration job shares the one server's budget, and
 * these two tests need about twenty sign-ins of their own. On a loopback deployment they
 * therefore start a second copy of the built server, which keeps its own counters and
 * talks to the same database. Against any other deployment the URL is used as given.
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

async function call(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${BASE}${path}`, {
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

function login(email, password) {
  return call("/api/v1/auth/login", { method: "POST", body: { email, password } });
}

/** Runs the real seeding script, exactly as a restart of the container would. */
function runSeed(extraEnv) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["scripts/seed.mjs"], {
      cwd: repoRoot,
      env: { ...process.env, ...extraEnv },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.on("data", (chunk) => {
      output += chunk;
    });
    child.on("error", reject);
    child.on("exit", (code) => resolve({ code, output }));
  });
}

async function connect() {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  return client;
}

/**
 * The lock columns are TIMESTAMP(3), which Prisma writes as UTC wall-clock time. Reading
 * them as epoch seconds keeps the comparison free of the driver's local-time parsing.
 */
async function lockState(db, email) {
  const found = await db.query(
    `SELECT "failedLoginCount" AS count, EXTRACT(EPOCH FROM "lockedUntil") AS epoch
       FROM "User" WHERE email = $1`,
    [email]
  );
  const row = found.rows[0];
  return {
    count: row.count,
    lockedUntilMs: row.epoch === null ? null : Math.round(Number(row.epoch) * 1000)
  };
}

/** Removes the account the test made, in an order the foreign keys allow. */
async function dropAccount(db, email) {
  const found = await db.query('SELECT id FROM "User" WHERE email = $1', [email]);
  for (const row of found.rows) {
    await db.query('DELETE FROM "AuditEvent" WHERE "actorId" = $1', [row.id]);
    await db.query('DELETE FROM "ApprovalRequest" WHERE "decidedById" = $1', [row.id]);
    await db.query('DELETE FROM "RefreshToken" WHERE "userId" = $1', [row.id]);
    await db.query('DELETE FROM "User" WHERE id = $1', [row.id]);
  }
}

test(
  "fix 1: a restart keeps the password set inside the app, and an explicit reset ends the sessions",
  { skip },
  async () => {
    const email = `seed-owner-${Date.now()}@example.com`;
    const bootstrapPassword = "Bootstrap-pass1";
    const appPassword = "App-chosen-pass2";
    const resetPassword = "Reset-pass3xyz";
    const db = await connect();

    try {
      // First start: the owner does not exist yet, so the bootstrap password creates it.
      const created = await runSeed({ OWNER_EMAIL: email, OWNER_PASSWORD: bootstrapPassword });
      assert.equal(created.code, 0, created.output);

      const firstLogin = await login(email, bootstrapPassword);
      assert.equal(firstLogin.status, 200, "the seeded owner can sign in with the bootstrap password");

      // The owner changes the password inside the app.
      const changed = await call("/api/v1/auth/change-password", {
        method: "POST",
        token: firstLogin.json.token,
        body: { currentPassword: bootstrapPassword, newPassword: appPassword }
      });
      assert.equal(changed.status, 200, changed.text);

      const afterChange = await login(email, appPassword);
      assert.equal(afterChange.status, 200, "the new password works after the change");

      // A restart: the container comes back with the same .env it started with.
      const restarted = await runSeed({ OWNER_EMAIL: email, OWNER_PASSWORD: bootstrapPassword });
      assert.equal(restarted.code, 0, restarted.output);

      const stillChanged = await login(email, appPassword);
      assert.equal(stillChanged.status, 200, "a restart must not undo the password changed inside the app");

      const oldPassword = await login(email, bootstrapPassword);
      assert.equal(oldPassword.status, 401, "the bootstrap password must stay dead after the change");

      // A restart must not end sessions either: it changed nothing about the account.
      const liveBeforeReset = await login(email, appPassword);
      assert.equal(liveBeforeReset.status, 200);
      const meBeforeReset = await call("/api/v1/me", { token: liveBeforeReset.json.token });
      assert.equal(meBeforeReset.status, 200, "a plain restart keeps open sessions open");

      const before = await db.query('SELECT "tokenVersion" FROM "User" WHERE email = $1', [email]);
      assert.equal(before.rowCount, 1);

      // The explicit reset: the one start that overwrites the password.
      const reset = await runSeed({
        OWNER_EMAIL: email,
        OWNER_PASSWORD: resetPassword,
        OWNER_PASSWORD_RESET: "true"
      });
      assert.equal(reset.code, 0, reset.output);

      const afterReset = await login(email, resetPassword);
      assert.equal(afterReset.status, 200, "the reset password works");

      const sessionAfterReset = await call("/api/v1/auth/refresh", {
        method: "POST",
        body: { refreshToken: liveBeforeReset.json.refreshToken }
      });
      assert.equal(sessionAfterReset.status, 401, "a reset must revoke the open refresh tokens");

      const meAfterReset = await call("/api/v1/me", { token: liveBeforeReset.json.token });
      assert.equal(meAfterReset.status, 401, "a reset must retire the access tokens issued before it");

      const after = await db.query('SELECT "tokenVersion" FROM "User" WHERE email = $1', [email]);
      assert.equal(
        after.rows[0].tokenVersion,
        before.rows[0].tokenVersion + 1,
        "the reset bumps tokenVersion, which is what retires old access tokens"
      );

      const open = await db.query(
        'SELECT count(*)::int AS open FROM "RefreshToken" WHERE "userId" = (SELECT id FROM "User" WHERE email = $1) AND "revokedAt" IS NULL',
        [email]
      );
      assert.equal(open.rows[0].open, 0, "no refresh token stays open after a reset");
    } finally {
      await dropAccount(db, email);
      await db.end();
    }
  }
);

test(
  "fix 2: attempts during a lock leave lockedUntil alone, and the lock ends after its minutes",
  { skip },
  async () => {
    const email = `lock-${Date.now()}@example.com`;
    const password = "Lock-test-pass1";
    const db = await connect();

    try {
      await db.query(
        `INSERT INTO "User" (id, "displayName", email, "authSubject", "passwordHash", role, active, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, 'AGENT', true, now(), now())`,
        [randomUUID(), "Lock test", email, `test:${randomUUID()}`, await hashPassword(password)]
      );

      // Five bad passwords reach the limit and record the lock.
      for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) {
        const refused = await login(email, `wrong-${attempt}`);
        assert.equal(refused.status, 401, "a wrong password answers generically");
      }

      const locked = await lockState(db, email);
      assert.equal(locked.count, MAX_FAILED_ATTEMPTS);
      assert.notEqual(locked.lockedUntilMs, null, "the fifth failure records a lock");
      const lockedUntil = locked.lockedUntilMs;
      const expectedMinutes = LOCK_MINUTES;
      const recordedMinutes = (lockedUntil - Date.now()) / 60000;
      assert.ok(
        recordedMinutes > expectedMinutes - 1 && recordedMinutes <= expectedMinutes + 0.5,
        `the lock must be ${expectedMinutes} minutes, got ${recordedMinutes.toFixed(2)}`
      );

      // Attempts that arrive while the lock is active must not move it.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const duringLock = await login(email, `during-lock-${attempt}`);
        assert.equal(duringLock.status, 401, "a wrong password during the lock answers generically");
      }

      const afterAttempts = await lockState(db, email);
      assert.equal(
        afterAttempts.lockedUntilMs,
        lockedUntil,
        "attempts during the lock must not move lockedUntil"
      );
      assert.equal(
        afterAttempts.count,
        MAX_FAILED_ATTEMPTS,
        "attempts during the lock must not change the recorded count"
      );

      // The lock is still in force for someone who knows the password.
      const correctWhileLocked = await login(email, password);
      assert.equal(correctWhileLocked.status, 429, "the right password is refused while locked");

      // The end of the lock. Rather than wait the fifteen real minutes here, the stored
      // moment is moved to just ahead: the same state the clock reaches on its own.
      await db.query(
        `UPDATE "User" SET "lockedUntil" = (now() AT TIME ZONE 'UTC') + interval '2 seconds' WHERE email = $1`,
        [email]
      );
      await new Promise((resolve) => setTimeout(resolve, 2500));

      const afterExpiry = await login(email, password);
      assert.equal(afterExpiry.status, 200, "the account opens again once the lock has passed");

      // One failure after the lock must not lock it again for another full term.
      const oneMoreFailure = await login(email, "wrong-after-expiry");
      assert.equal(oneMoreFailure.status, 401);
      const restarted = await lockState(db, email);
      assert.equal(restarted.count, 1, "the count restarts after the lock");
      assert.equal(restarted.lockedUntilMs, null, "one failure after the lock must not lock again");
    } finally {
      await dropAccount(db, email);
      await db.end();
    }
  }
);
