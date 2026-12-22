import type { Prisma } from "@prisma/client";
import { ApiError } from "./http.js";

/**
 * Phase 1.3: optimistic locking.
 *
 * Every mutating read keeps the row's `version` and the write is guarded on it.
 * The guarded write runs inside the caller's transaction, so two parallel requests
 * for the same row cannot both win: the second sees a version that no longer
 * matches and is answered with 409 instead of silently overwriting the first.
 */
export class VersionConflictError extends ApiError {
  readonly expectedVersion: number;
  readonly currentVersion: number | null;

  constructor(entity: string, expectedVersion: number, currentVersion: number | null) {
    super(
      409,
      "VERSION_CONFLICT",
      `This ${entity} was changed by someone else while you were editing it. ` +
        `Reload it and apply your change again.`,
      { expectedVersion, currentVersion }
    );
    this.name = "VersionConflictError";
    this.expectedVersion = expectedVersion;
    this.currentVersion = currentVersion;
  }
}

export function isVersionConflict(error: unknown): error is VersionConflictError {
  return error instanceof VersionConflictError;
}

type Tx = Prisma.TransactionClient;

async function guard<T extends { version: number }>(
  tx: Tx,
  entity: "task" | "approval",
  expectedVersion: number,
  read: () => Promise<T | null>,
  write: () => Promise<{ count: number }>
): Promise<T> {
  const result = await write();
  if (result.count === 0) {
    const current = await read();
    throw new VersionConflictError(entity, expectedVersion, current ? current.version : null);
  }
  const updated = await read();
  if (!updated) throw new VersionConflictError(entity, expectedVersion, null);
  return updated;
}

export function updateTaskWithVersion<T extends { version: number }>(
  tx: Tx,
  id: string,
  expectedVersion: number,
  data: Prisma.TaskUncheckedUpdateManyInput
): Promise<T> {
  return guard<T>(
    tx,
    "task",
    expectedVersion,
    () => tx.task.findUnique({ where: { id } }) as unknown as Promise<T | null>,
    () =>
      tx.task.updateMany({
        where: { id, version: expectedVersion },
        data: { ...data, version: { increment: 1 } }
      })
  );
}

export function updateApprovalWithVersion<T extends { version: number }>(
  tx: Tx,
  id: string,
  expectedVersion: number,
  data: Prisma.ApprovalRequestUncheckedUpdateManyInput
): Promise<T> {
  return guard<T>(
    tx,
    "approval",
    expectedVersion,
    () => tx.approvalRequest.findUnique({ where: { id } }) as unknown as Promise<T | null>,
    () =>
      tx.approvalRequest.updateMany({
        where: { id, version: expectedVersion },
        data: { ...data, version: { increment: 1 } }
      })
  );
}

/** The single 409 shape every route returns when a version check fails. */
export function conflictBody(error: VersionConflictError) {
  return {
    error: error.message,
    code: "VERSION_CONFLICT",
    expectedVersion: error.expectedVersion,
    currentVersion: error.currentVersion
  };
}
