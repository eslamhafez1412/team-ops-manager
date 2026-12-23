// Expired denylist rows are deleted on a schedule; a row that still names a live token
// has to survive.
//
// Skipped unless DATABASE_URL is set, the way the rest of the database suites skip. No
// server is needed: the delete is one statement, and the test drives it directly.

import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { pruneExpiredRevokedTokens } from "../scripts/prune-revoked-tokens.mjs";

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
