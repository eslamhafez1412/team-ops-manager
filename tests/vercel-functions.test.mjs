// Two things about the Vercel deployment that a file can prove.
//
// 1. The Hobby plan allows twelve functions per deployment. The repository had fifteen and
//    the deploy failed with `exceeded_serverless_functions_per_deployment`, which no test
//    would have caught. This counts them the way Vercel does: every file under `api/`,
//    ignoring anything whose path has a segment starting with `_`.
//
// 2. The auth endpoints are served by one catch-all function now. Express imports the
//    handlers directly, so the HTTP suites never touch the dispatcher; it needs its own
//    test or it would only ever run in production. The dispatcher reads the request URL
//    rather than `req.query.path`, because the first deployment shipped with an empty
//    `path` and answered 404 for every auth endpoint while every local test passed — so
//    the tests below call it the way Vercel does, with no `query` at all.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, statSync } from "node:fs";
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
      found.push(`/${full.slice(root.length)}`);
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

test("every auth segment reaches its own handler", async () => {
  // Four segments, four different answers, each one only its own handler produces:
  // login and refresh reject an empty body with their schemas, logout never fails, and
  // change-password wants a signed-in account before it looks at the body.
  const cases = [
    ["login", 400, "BAD_REQUEST"],
    ["refresh", 400, "BAD_REQUEST"],
    ["logout", 200, undefined],
    ["change-password", 401, undefined]
  ];
  for (const [segment, status, code] of cases) {
    const res = await callDispatcher({ query: { path: [segment] }, body: {} });
    assert.equal(res.statusCode, status, `${segment}: ${JSON.stringify(res.body)}`);
    if (code) assert.equal(res.body?.code, code, `${segment}: ${JSON.stringify(res.body)}`);
  }
});

test("the fallback covers every way of not naming a handler", async () => {
  const paths = [
    undefined, // /api/v1/auth exactly: no path segment at all
    [], // an empty segment list
    ["nope"], // a name that never existed
    ["refreshx"], // one character away from a real handler
    ["Login"], // routes are exact, so case does not match
    ["../login"] // a traversal attempt is not a route
  ];
  for (const path of paths) {
    const res = await callDispatcher({ query: path === undefined ? {} : { path }, body: {} });
    assert.equal(res.statusCode, 404, `path ${JSON.stringify(path)}: ${JSON.stringify(res.body)}`);
    assert.deepEqual(res.body, { error: "Not found." }, `path ${JSON.stringify(path)}`);
  }
});

test("api/_lib is not counted as a function", () => {
  const files = functionFiles();
  assert.equal(
    files.some((file) => file.includes("/_")),
    false,
    `no path with an underscore segment counts: ${files.join(", ")}`
  );
  // The handlers really are there; if the rule above were wrong they would each cost a
  // function and the deployment would fail again.
  assert.ok(
    existsSync(join(root, "api/_lib/handlers/auth/login.ts")),
    "the auth handlers live under api/_lib"
  );
  assert.equal(
    files.some((file) => file.includes("handlers/auth")),
    false,
    "the auth handlers are not in the function list"
  );
});

test("the function list is the set this deployment expects", () => {
  assert.deepEqual(functionFiles(), [
    "/api/health.ts",
    "/api/openapi.ts",
    "/api/update-manifest.ts",
    "/api/v1/agents.ts",
    "/api/v1/approvals.ts",
    "/api/v1/audit.ts",
    "/api/v1/auth/[...path].ts",
    "/api/v1/departments.ts",
    "/api/v1/integration/directory.ts",
    "/api/v1/me.ts",
    "/api/v1/tasks.ts",
    "/api/v1/users.ts"
  ]);
});

test("a request with no query.path at all still reaches its handler", async () => {
  // This is the shape Vercel delivered: the URL is there, `req.query.path` is empty. The
  // first deployment answered 404 for every endpoint because the dispatcher trusted the
  // query alone, so this is the case that has to stay covered.
  const { default: handler } = await import("../dist/api/v1/auth/[...path].js");

  const cases = [
    // Each answer comes from inside its own handler, not from middleware in front of the
    // dispatcher: the two schemas produce BAD_REQUEST with the field they refused, logout
    // answers 200 because signing out never fails, and change-password asks for an account.
    ["/api/v1/auth/login", 400, "BAD_REQUEST"],
    ["/api/v1/auth/refresh", 400, "BAD_REQUEST"],
    ["/api/v1/auth/logout", 200, undefined],
    ["/api/v1/auth/change-password", 401, undefined]
  ];
  for (const [url, status, code] of cases) {
    const res = fakeResponse();
    await handler({ method: "POST", headers: {}, url, body: {} }, res);
    assert.equal(res.statusCode, status, `${url}: ${JSON.stringify(res.body)}`);
    if (code) assert.equal(res.body?.code, code, `${url}: ${JSON.stringify(res.body)}`);
  }
});

test("the query string on the URL is not part of the segment", async () => {
  const { default: handler } = await import("../dist/api/v1/auth/[...path].js");
  const res = fakeResponse();
  await handler({ method: "POST", headers: {}, url: "/api/v1/auth/login?foo=bar", body: {} }, res);
  assert.equal(res.statusCode, 400, JSON.stringify(res.body));
  assert.equal(res.body?.code, "BAD_REQUEST", JSON.stringify(res.body));
});

test("a path outside the prefix names no auth handler", async () => {
  const { default: handler } = await import("../dist/api/v1/auth/[...path].js");
  const outside = fakeResponse();
  await handler({ method: "POST", headers: {}, url: "/api/v1/tasks", body: {} }, outside);
  assert.equal(outside.statusCode, 404, JSON.stringify(outside.body));

  const unknown = fakeResponse();
  await handler({ method: "POST", headers: {}, url: "/api/v1/auth/nope", body: {} }, unknown);
  assert.equal(unknown.statusCode, 404, JSON.stringify(unknown.body));
});

test("the query wins when it is present, and the URL is the fallback", async () => {
  const { default: handler } = await import("../dist/api/v1/auth/[...path].js");
  const res = fakeResponse();
  await handler(
    { method: "POST", headers: {}, url: "/api/v1/auth/nope", query: { path: ["refresh"] }, body: {} },
    res
  );
  assert.equal(res.statusCode, 400, "the query path is used when it names a handler");
  assert.equal(res.body?.code, "BAD_REQUEST", JSON.stringify(res.body));
});
