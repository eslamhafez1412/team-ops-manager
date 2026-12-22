// The lockout counter has to be atomic in the database.
//
// Two attempts that arrive together read the same row; if each writes "count + 1" from
// its own snapshot, several parallel bad passwords count as one and the lock comes late.
// The increment therefore runs inside a transaction that locks the row first. A unit
// test cannot open Postgres, so this pins the shape of the statement instead: losing the
// row lock silently would put the undercount back.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../api/_lib/repositories/user-repository.ts", import.meta.url), "utf8");

function recordFailedLoginBody() {
  const start = source.indexOf("recordFailedLogin(");
  assert.ok(start > 0, "recordFailedLogin is missing from the repository");
  const end = source.indexOf("\n  },", start);
  return source.slice(start, end > 0 ? end : source.length);
}

test("the failed-login counter is incremented under a row lock", () => {
  const body = recordFailedLoginBody();
  assert.match(body, /\$transaction\(/, "the increment must run in a transaction");
  assert.match(body, /FOR UPDATE/, "the row must be locked before the count is read");
  assert.match(body, /failedLoginCount/, "the count must be written back");
});

test("the lock and the count come from the shared rules, not from inline numbers", () => {
  const body = recordFailedLoginBody();
  assert.match(body, /nextFailedLoginCount\(/, "the counter rule lives in api/_lib/lockout.ts");
  assert.match(body, /lockUntilFor\(/, "the lock rule lives in api/_lib/lockout.ts");
});
