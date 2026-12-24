// The Vercel surface, checked from the files that define it.
//
// CI never builds or serves the Vercel deployment: the Express server is what the HTTP
// suites talk to, and it answers some paths that on Vercel only exist as a rewrite. That
// is how `tests/contract.test.mjs` could pass against Express while a deployment answered
// 404 at the same URL. This file reads `vercel.json` and `src/server.ts` instead, so a
// rewrite that points at a handler which no longer exists fails a pull request.
//
// What this proves: every rewrite destination resolves to a file in this repository, and
// every path the Express server serves is reachable on Vercel through a real handler, a
// rewrite, or an entry in the exception list below.
//
// What this cannot prove: that Vercel applies these rewrites, that `npm run build` succeeds
// there, that the deployment stays inside the plan's function limit, that the headers are
// served, or that the live site answers. Those need the platform, not a file.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;

/** Every path under api/ that Vercel can serve as a function, without the extension. */
function apiRoutes() {
  const routes = new Set();
  const walk = (dir, prefix) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        // `_lib` holds shared code, not functions: Vercel ignores underscore paths.
        if (!entry.startsWith("_")) walk(full, `${prefix}/${entry}`);
        continue;
      }
      if (!entry.endsWith(".ts") || entry.startsWith("_")) continue;
      routes.add(`${prefix}/${entry.slice(0, -3)}`);
    }
  };
  walk(join(root, "api"), "/api");
  return routes;
}

/** Paths the Express server answers with a literal route, ignoring parameterised ones. */
function expressPaths() {
  const source = readFileSync(join(root, "src/server.ts"), "utf8");
  const paths = new Set();
  for (const match of source.matchAll(/app\.(?:get|all|use)\(\s*"([^"]+)"/g)) {
    if (match[1].includes(":") || match[1].includes("*")) continue;
    paths.add(match[1]);
  }
  return paths;
}

/**
 * Paths the Express server serves that Vercel does not, each with the reason it is allowed
 * to differ. The test asserts this set exactly, so a new difference cannot appear quietly.
 */
const EXPRESS_ONLY = new Map([
  [
    "/api",
    "the Express server answers with a small index of endpoints; Vercel has no api/index.ts, so it answers 404 there"
  ]
]);

const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8"));
const rewrites = config.rewrites ?? [];
const routes = apiRoutes();
const serves = expressPaths();

/**
 * A catch-all route (`api/v1/auth/[...path].ts`) serves every path under its prefix, which
 * is how the auth endpoints fit inside the plan's function limit. A path it covers is
 * reachable even though no file has that exact name.
 */
const catchAllPrefixes = [...routes]
  .filter((route) => route.endsWith("/[...path]"))
  .map((route) => route.slice(0, -"/[...path]".length));

const coveredByCatchAll = (path) => catchAllPrefixes.some((prefix) => path.startsWith(`${prefix}/`));

const staticFile = (destination) => {
  for (const candidate of [join(root, "public", destination), join(root, "public", `${destination}.html`)]) {
    try {
      if (statSync(candidate).isFile()) return true;
    } catch {
      /* not there */
    }
  }
  return false;
};

test("every rewrite destination points at a file that exists", () => {
  assert.ok(rewrites.length > 0, "vercel.json has no rewrites, which is not what this repository does");
  for (const rewrite of rewrites) {
    const { source, destination } = rewrite;
    assert.equal(typeof source, "string", "every rewrite names a source");
    assert.equal(typeof destination, "string", "every rewrite names a destination");
    if (destination.startsWith("/api/")) {
      assert.ok(
        routes.has(destination),
        `the rewrite ${source} -> ${destination} points at a handler that does not exist under api/`
      );
    } else {
      assert.ok(
        staticFile(destination),
        `the rewrite ${source} -> ${destination} points at a file that does not exist under public/`
      );
    }
  }
});

test("no two rewrites claim the same source", () => {
  const seen = new Map();
  for (const { source, destination } of rewrites) {
    assert.equal(
      seen.get(source),
      undefined,
      `${source} is rewritten twice, to ${seen.get(source)} and ${destination}`
    );
    seen.set(source, destination);
  }
});

test("every path the Express server serves is reachable on Vercel", () => {
  const rewritten = new Set(rewrites.map((rewrite) => rewrite.source));
  const missing = [];
  for (const path of serves) {
    if (routes.has(path)) continue; // a function of the same name: no rewrite needed
    if (coveredByCatchAll(path)) continue; // a catch-all route serves it
    if (rewritten.has(path)) continue; // an explicit rewrite covers it
    if (EXPRESS_ONLY.has(path)) continue; // a difference this file already accounts for
    missing.push(path);
  }
  assert.deepEqual(
    missing,
    [],
    `these paths work on the Express server and have no handler, rewrite or recorded reason on Vercel: ${missing.join(", ")}`
  );
});

test("the recorded differences are exactly the ones in this file", () => {
  // If a rewrite or an api/ file appears for one of these paths, the note here is stale and
  // should be deleted rather than left to mislead the next reader.
  const rewritten = new Set(rewrites.map((rewrite) => rewrite.source));
  for (const path of EXPRESS_ONLY.keys()) {
    assert.equal(routes.has(path), false, `${path} now has a handler, so it is no longer Express-only`);
    assert.equal(rewritten.has(path), false, `${path} now has a rewrite, so it is no longer Express-only`);
  }
});
