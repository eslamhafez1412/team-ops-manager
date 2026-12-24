// Two things about the Vercel deployment that a file can prove.
//
// 1. The Hobby plan allows twelve functions per deployment. The repository had fifteen and
//    the deploy failed with `exceeded_serverless_functions_per_deployment`, which no test
//    would have caught. This counts them the way Vercel does: every file under `api/`,
//    ignoring anything whose path has a segment starting with `_`.
//
// 2. The auth endpoints are served by one catch-all function now. Express imports the
//    handlers directly, so the HTTP suites never touch the dispatcher; it needs its own
//    test or it would only ever run in production.

import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;

/** Vercel's Hobby limit for serverless functions per deployment. */
const FUNCTION_LIMIT = 12;

function functionFiles() {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (!entry.startsWith("_")) walk(full);
        continue;
      }
      if (entry.startsWith("_")) continue;
      if (!/\.(?:ts|js)$/.test(entry) || entry.endsWith(".d.ts")) continue;
      found.push(full.slice(root.length));
    }
  };
  walk(join(root, "api"));
  return found.sort();
}

test("the deployment stays inside the Hobby function limit", () => {
  const files = functionFiles();
  assert.ok(
    files.length <= FUNCTION_LIMIT,
    `${files.length} functions under api/ exceeds the Hobby limit of ${FUNCTION_LIMIT}: ${files.join(", ")}`
  );
});

function fakeResponse() {
  const res = { statusCode: 0, body: undefined, headers: {} };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (payload) => {
    res.body = payload;
    return res;
  };
  res.setHeader = (name, value) => {
    res.headers[name] = value;
    return res;
  };
  res.end = () => res;
  res.send = (payload) => {
    res.body = payload;
    return res;
  };
  return res;
}

async function callDispatcher(request) {
  const { default: handler } = await import("../dist/api/v1/auth/[...path].js");
  const res = fakeResponse();
  await handler({ method: "POST", headers: {}, query: {}, body: undefined, ...request }, res);
  return res;
}

test("an unknown segment under /api/v1/auth is a 404, not another endpoint", async () => {
  const res = await callDispatcher({ query: { path: ["nope"] } });
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: "Not found." });
});

test("the dispatcher hands a known segment to its own handler", async () => {
  // An empty body fails the refresh schema inside the handler, which is the proof that the
  // request reached it rather than the 404 branch.
  const res = await callDispatcher({ query: { path: ["refresh"] }, body: {} });
  assert.equal(res.statusCode, 400, JSON.stringify(res.body));
  assert.equal(res.body?.code, "BAD_REQUEST", JSON.stringify(res.body));
});

test("a single-segment path and a multi-segment one behave the same way", async () => {
  // change-password demands a signed-in account before it reads the body, so a 401 proves
  // the request reached that handler rather than the 404 branch.
  const res = await callDispatcher({ query: { path: ["change-password", "extra"] }, body: {} });
  assert.equal(res.statusCode, 401, JSON.stringify(res.body));
});
