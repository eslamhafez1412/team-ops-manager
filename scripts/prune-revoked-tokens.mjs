// Deletes the RevokedToken rows whose token has already expired.
//
// The table grows by one row per sign-out. The per-request check only refuses a row whose
// `expiresAt` is still in the future, so an expired row is dead weight, and nothing else
// removes it. This runs on a schedule (see .github/workflows/prune-revoked-tokens.yml) and
// never in the request path: a table-wide delete in front of a user action is housekeeping
// the person would feel, as the comment in api/v1/auth/logout.ts says.
//
// The statement uses the index on `expiresAt`, which 20261223220000_revoked_tokens created.

import { pathToFileURL } from "node:url";
import { Client } from "pg";

export const PRUNE_STATEMENT = 'DELETE FROM "RevokedToken" WHERE "expiresAt" <= now()';

/** Runs the delete on an open client and returns how many rows it removed. */
export async function pruneExpiredRevokedTokens(client) {
  const result = await client.query(PRUNE_STATEMENT);
  return result.rowCount ?? 0;
}

async function main() {
  const connectionString = (process.env.DATABASE_URL ?? "").trim();
  if (!connectionString) {
    console.error("DATABASE_URL is not set, so there is no database to prune.");
    process.exitCode = 1;
    return;
  }
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const deleted = await pruneExpiredRevokedTokens(client);
    console.log(`deleted ${deleted} expired RevokedToken row(s)`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
