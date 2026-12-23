// Issue #4: the server refuses to start on a missing or weak value.
//
// The rules are pure functions in src/env-guard.ts, so most of this file reads them
// directly. Two cases are run against the built server itself, because the point of the
// change is what the process does at boot, not what a function returns.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { MIN_SECRET_LENGTH, WEAK_OWNER_PASSWORDS, checkBootEnv } from "../dist/src/env-guard.js";

const repoRoot = new URL("..", import.meta.url).pathname;
const STRONG_SECRET = "k".repeat(MIN_SECRET_LENGTH);
const STRONG_PASSWORD = "owner-pass-9f3a";

function variables(problems) {
  return problems.map((problem) => `${problem.level}:${problem.variable}`);
}

/**
 * Every server this file starts, so none survives the file: killed after the last test,
 * and again if the process exits first. A test that fails or times out therefore cannot
 * leave a listening server behind.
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

/** Starts the built server and collects what it prints, without waiting for a database. */
function startServer(env) {
  const port = 3600 + Math.floor(Math.random() * 300);
  const child = spawn(process.execPath, ["dist/src/server.js"], {
    cwd: repoRoot,
    env: {
      PATH: process.env.PATH ?? "",
      PORT: String(port),
      DATABASE_URL: "postgresql://nobody:nobody@127.0.0.1:1/none",
      ...env
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk;
  });
  child.stderr.on("data", (chunk) => {
    output += chunk;
  });
  started.add(child);
  child.on("exit", () => started.delete(child));
  return { child, output: () => output, port };
}

function waitForExit(child, ms = 15000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve("timeout");
    }, ms);
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}

test("a missing AUTH_JWT_SECRET stops the start in every environment", () => {
  for (const production of [true, false]) {
    const problems = checkBootEnv({ OWNER_PASSWORD: STRONG_PASSWORD }, { production });
    assert.deepEqual(variables(problems), ["fatal:AUTH_JWT_SECRET"]);
    assert.match(problems[0].message, /AUTH_JWT_SECRET/);
  }
});

test("a short AUTH_JWT_SECRET stops production and warns elsewhere", () => {
  const short = "k".repeat(MIN_SECRET_LENGTH - 1);

  const production = checkBootEnv(
    { AUTH_JWT_SECRET: short, OWNER_PASSWORD: STRONG_PASSWORD },
    { production: true }
  );
  assert.deepEqual(variables(production), ["fatal:AUTH_JWT_SECRET"]);

  const development = checkBootEnv(
    { AUTH_JWT_SECRET: short, OWNER_PASSWORD: STRONG_PASSWORD },
    { production: false }
  );
  assert.deepEqual(variables(development), ["warning:AUTH_JWT_SECRET"]);

  const exactlyLongEnough = checkBootEnv(
    { AUTH_JWT_SECRET: "k".repeat(MIN_SECRET_LENGTH), OWNER_PASSWORD: STRONG_PASSWORD },
    { production: true }
  );
  assert.deepEqual(exactlyLongEnough, [], "the documented length must be enough");
});

test("a missing OWNER_PASSWORD stops the start in every environment", () => {
  for (const production of [true, false]) {
    const problems = checkBootEnv({ AUTH_JWT_SECRET: STRONG_SECRET }, { production });
    assert.deepEqual(variables(problems), ["fatal:OWNER_PASSWORD"]);
  }
});

test("a well-known OWNER_PASSWORD stops production and warns elsewhere", () => {
  for (const weak of WEAK_OWNER_PASSWORDS) {
    const production = checkBootEnv(
      { AUTH_JWT_SECRET: STRONG_SECRET, OWNER_PASSWORD: weak },
      { production: true }
    );
    assert.deepEqual(variables(production), ["fatal:OWNER_PASSWORD"], `${weak} must be refused`);

    const development = checkBootEnv(
      { AUTH_JWT_SECRET: STRONG_SECRET, OWNER_PASSWORD: weak.toUpperCase() },
      { production: false }
    );
    assert.deepEqual(variables(development), ["warning:OWNER_PASSWORD"], `${weak} must warn`);
  }
});

test("either APP_ENV or NODE_ENV saying production makes it production", () => {
  const short = "k".repeat(MIN_SECRET_LENGTH - 1);
  assert.deepEqual(
    variables(
      checkBootEnv({
        APP_ENV: "development",
        NODE_ENV: "production",
        AUTH_JWT_SECRET: short,
        OWNER_PASSWORD: "admin"
      })
    ),
    ["fatal:AUTH_JWT_SECRET", "fatal:OWNER_PASSWORD"],
    "the Docker image sets NODE_ENV=production and leaves APP_ENV alone"
  );
  assert.deepEqual(
    variables(checkBootEnv({ NODE_ENV: "production", AUTH_JWT_SECRET: short, OWNER_PASSWORD: "admin" })),
    ["fatal:AUTH_JWT_SECRET", "fatal:OWNER_PASSWORD"]
  );
});

test("APP_ENV is what decides production, and the environment is read once", () => {
  const short = "k".repeat(MIN_SECRET_LENGTH - 1);
  assert.deepEqual(
    variables(checkBootEnv({ APP_ENV: "production", AUTH_JWT_SECRET: short, OWNER_PASSWORD: "admin" })),
    ["fatal:AUTH_JWT_SECRET", "fatal:OWNER_PASSWORD"]
  );
  assert.deepEqual(
    variables(checkBootEnv({ APP_ENV: "test", AUTH_JWT_SECRET: short, OWNER_PASSWORD: "admin" })),
    ["warning:AUTH_JWT_SECRET", "warning:OWNER_PASSWORD"]
  );
  assert.deepEqual(
    checkBootEnv({ APP_ENV: "production", AUTH_JWT_SECRET: STRONG_SECRET, OWNER_PASSWORD: STRONG_PASSWORD }),
    []
  );
});

test("a message names the variable and never repeats its value", () => {
  const weak = "Password123";
  const problems = checkBootEnv({ AUTH_JWT_SECRET: "short-secret-value", OWNER_PASSWORD: weak });
  assert.ok(problems.length > 0);
  for (const problem of problems) {
    assert.doesNotMatch(problem.message, /short-secret-value/, "the secret must not be printed");
    assert.doesNotMatch(problem.message, new RegExp(weak, "i"), "the password must not be printed");
  }
});

test("the server exits without listening when AUTH_JWT_SECRET is missing", async () => {
  const secretValue = "";
  const run = startServer({
    APP_ENV: "production",
    OWNER_PASSWORD: STRONG_PASSWORD,
    AUTH_JWT_SECRET: secretValue
  });
  const code = await waitForExit(run.child);
  assert.notEqual(code, "timeout", "the server must refuse rather than keep running");
  assert.notEqual(code, 0, "a refused start must exit non-zero");
  assert.match(run.output(), /AUTH_JWT_SECRET/, "the reason must name the variable");
  assert.doesNotMatch(run.output(), /listening/, "the port must not be opened");
  assert.doesNotMatch(run.output(), new RegExp(STRONG_PASSWORD), "no value may reach the log");
});

test("the server starts when both values are acceptable", async () => {
  const run = startServer({
    APP_ENV: "production",
    AUTH_JWT_SECRET: STRONG_SECRET,
    OWNER_PASSWORD: STRONG_PASSWORD
  });
  try {
    let started = false;
    for (let wait = 0; wait < 40; wait += 1) {
      if (run.output().includes("listening")) {
        started = true;
        break;
      }
      if (run.child.exitCode !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(started, `the server did not start: ${run.output()}`);
    assert.doesNotMatch(run.output(), /Refusing to start/, "nothing may be refused");
  } finally {
    if (run.child.exitCode === null) run.child.kill("SIGKILL");
  }
});
