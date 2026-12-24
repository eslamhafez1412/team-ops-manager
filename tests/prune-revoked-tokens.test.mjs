// Expired denylist rows are deleted on a schedule; a row that still names a live token
// has to survive.
//
// Skipped unless DATABASE_URL is set, the way the rest of the database suites skip. No
// server is needed: the delete is one statement, and the test drives it directly.

import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { DEFAULT_BATCH_SIZE, pruneExpiredRevokedTokens } from "../scripts/prune-revoked-tokens.mjs";

const DATABASE_URL = process.env.DATABASE_URL;
const skip = DATABASE_URL ? false : "set DATABASE_URL to run";

test("expired denylist rows are deleted and a live one is kept", { skip }, async () => {
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();
  const prefix = `prune-${randomUUID()}`;
  const expiredLongAgo = `${prefix}-expired-hours`;
  const expiredJustNow = `${prefix}-expired-minute`;
  const live = `${prefix}-live`;

  try {
    await db.query(
      `INSERT INTO "RevokedToken" (jti, "expiresAt") VALUES
         ($1, now() - interval '2 hours'),
         ($2, now() - interval '1 minute'),
         ($3, now() + interval '10 minutes')`,
      [expiredLongAgo, expiredJustNow, live]
    );

    const deleted = await pruneExpiredRevokedTokens(db);
    assert.ok(deleted >= 2, `the two expired rows are deleted (deleted ${deleted})`);

    const left = await db.query('SELECT "jti" FROM "RevokedToken" WHERE "jti" LIKE $1 ORDER BY "jti"', [
      `${prefix}%`
    ]);
    assert.deepEqual(
      left.rows.map((row) => row.jti),
      [live],
      "the row whose token is still valid is kept"
    );
  } finally {
    await db.query('DELETE FROM "RevokedToken" WHERE "jti" LIKE $1', [`${prefix}%`]);
    await db.end();
  }
});

test("a backlog larger than the batch is deleted in several batches", { skip }, async () => {
  const db = new Client({ connectionString: DATABASE_URL });
  await db.connect();
  const prefix = `prunebatch-${randomUUID()}`;
  const expired = Array.from({ length: 5 }, (_, index) => `${prefix}-${index}`);
  const live = `${prefix}-live`;

  try {
    for (const jti of expired) {
      await db.query(
        'INSERT INTO "RevokedToken" (jti, "expiresAt") VALUES ($1, now() - interval \'1 hour\')',
        [jti]
      );
    }
    await db.query(
      'INSERT INTO "RevokedToken" (jti, "expiresAt") VALUES ($1, now() + interval \'10 minutes\')',
      [live]
    );

    const batches = [];
    const deleted = await pruneExpiredRevokedTokens(db, {
      batchSize: 2,
      log: (line) => batches.push(line)
    });

    assert.ok(deleted >= 5, `every expired row is deleted (deleted ${deleted})`);
    assert.ok(
      batches.filter((line) => !line.includes("0 row(s)")).length >= 3,
      `five rows in batches of two take at least three batches: ${JSON.stringify(batches)}`
    );
    assert.match(batches[batches.length - 1], /0 row\(s\)/, "the loop ends on an empty batch");

    const left = await db.query('SELECT "jti" FROM "RevokedToken" WHERE "jti" LIKE $1', [`${prefix}%`]);
    assert.deepEqual(
      left.rows.map((row) => row.jti),
      [live],
      "the live row survives a batched run"
    );
  } finally {
    await db.query('DELETE FROM "RevokedToken" WHERE "jti" LIKE $1', [`${prefix}%`]);
    await db.end();
  }
});

test("the default batch keeps a single statement small", () => {
  assert.ok(
    DEFAULT_BATCH_SIZE > 0 && DEFAULT_BATCH_SIZE <= 5000,
    `default batch is bounded: ${DEFAULT_BATCH_SIZE}`
  );
});

test("the workflow fails when the secret is missing instead of skipping quietly", () => {
  const workflow = readFileSync(
    new URL("../.github/workflows/prune-revoked-tokens.yml", import.meta.url),
    "utf8"
  );

  assert.match(workflow, /if \[ -z "\$DATABASE_URL" \]/, "the workflow checks for the secret itself");
  assert.match(
    workflow,
    /::error title=DATABASE_URL is not set::/,
    "a missing secret is an error annotation"
  );
  assert.match(workflow, /exit 1/, "a missing secret fails the job");
  assert.equal(
    workflow.includes("Nothing was pruned"),
    false,
    "the old notice that let a skipped run pass as success is gone"
  );
  assert.equal(
    /name: Delete expired rows\n(?:\s+.*\n)*?\s+if:/.test(workflow),
    false,
    "the delete step is not guarded by a condition that could skip it"
  );
});
