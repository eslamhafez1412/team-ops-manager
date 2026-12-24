// Deletes the RevokedToken rows whose token has already expired.
//
// The table grows by one row per sign-out. The per-request check only refuses a row whose
// `expiresAt` is still in the future, so an expired row is dead weight, and nothing else
// removes it. This runs on a schedule (see .github/workflows/prune-revoked-tokens.yml) and
// never in the request path: a table-wide delete in front of a user action is housekeeping
// the person would feel, as the comment in api/v1/auth/logout.ts says.
//
// The delete is batched and loops until nothing is left. One unbounded DELETE would hold a
// long transaction over however many rows a backlog holds and could hit the job timeout;
// a bounded batch keeps every statement short and lets the log show progress.
//
// Both statements use the index on `expiresAt`, which 20261223220000_revoked_tokens created.

import { pathToFileURL } from "node:url";
import { Client } from "pg";

/** Rows per statement. Overridable so a test can drive the loop with a tiny batch. */
export const DEFAULT_BATCH_SIZE = 1000;

/**
 * One batch: take up to `limit` expired jtis and delete exactly those. `DELETE ... LIMIT`
 * does not exist in PostgreSQL, so the CTE picks the rows and the delete follows them.
 */
export const PRUNE_BATCH_STATEMENT = `WITH doomed AS (
  SELECT "jti" FROM "RevokedToken" WHERE "expiresAt" <= now() LIMIT $1
)
DELETE FROM "RevokedToken" AS target
USING doomed
WHERE target."jti" = doomed."jti"`;

/**
 * Deletes expired rows in batches until none are left and returns the total removed.
 *
 * Stops when a batch comes back empty, which is the only condition that means "nothing
 * left": a short batch is not proof, because another writer can add rows while this runs.
 */
export async function pruneExpiredRevokedTokens(
  client,
  { batchSize = DEFAULT_BATCH_SIZE, log = () => {} } = {}
) {
  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error(`batchSize must be a positive integer, got ${batchSize}`);
  }
  let total = 0;
  for (;;) {
    const result = await client.query(PRUNE_BATCH_STATEMENT, [batchSize]);
    const removed = result.rowCount ?? 0;
    total += removed;
    log(`deleted ${removed} row(s) in this batch, ${total} so far`);
    if (removed === 0) return total;
  }
}

async function main() {
  const connectionString = (process.env.DATABASE_URL ?? "").trim();
  if (!connectionString) {
    console.error("DATABASE_URL is not set, so there is no database to prune.");
    process.exitCode = 1;
    return;
  }
  const fromFlag = process.argv.find((argument) => argument.startsWith("--batch="));
  const configured = fromFlag
    ? Number(fromFlag.slice("--batch=".length))
    : Number(process.env.PRUNE_BATCH_SIZE ?? DEFAULT_BATCH_SIZE);
  const batchSize = Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_BATCH_SIZE;

  const client = new Client({ connectionString });
  await client.connect();
  try {
    const deleted = await pruneExpiredRevokedTokens(client, {
      batchSize,
      log: (line) => console.log(line)
    });
    // One line that separates "nothing to do" from "did something": a run that deleted
    // nothing and a run that never ran look the same in a summary otherwise.
    console.log(
      deleted === 0
        ? "nothing to delete: no expired RevokedToken rows"
        : `done: deleted ${deleted} expired RevokedToken row(s)`
    );
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
