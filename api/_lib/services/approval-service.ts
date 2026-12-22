import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { approvalRepository } from "../repositories/approval-repository.js";
import { decideApproval } from "../../../src/core/approval-policy.js";
import type {
  ApprovalRequest as CoreApproval,
  ApprovalStatus as CoreApprovalStatus
} from "../../../src/core/types.js";
import { conflict, notFound, forbidden } from "../http.js";
import { updateApprovalWithVersion } from "../concurrency.js";
import { taskScopeWhere } from "../task-scope.js";

/**
 * Phase 2.1: approval rules live here. The route never touches Prisma.
 */
const coreApprovalStatus: Record<string, CoreApprovalStatus> = {
  PENDING: "pending",
  APPROVED: "approved",
  REJECTED: "rejected"
};

type StoredApproval = {
  id: string;
  taskId: string;
  requestedBy: string;
  status: string;
  reason: string;
  createdAt: Date;
  decidedAt: Date | null;
  decidedById: string | null;
  decisionNote: string | null;
  version: number;
};

function toCoreApproval(row: StoredApproval): CoreApproval {
  return {
    id: row.id,
    taskId: row.taskId,
    requestedBy: row.requestedBy,
    status: coreApprovalStatus[row.status] ?? "pending",
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    decidedBy: row.decidedById,
    decisionNote: row.decisionNote
  };
}

export interface ApprovalActor {
  id: string;
  role: string;
  departmentId: string | null;
  isOwner: boolean;
  canCoordinate: boolean;
}

/** A finished or archived task takes no new approvals, and none can be decided. */
function assertOpen(task: { status: string; archivedAt: Date | null }): void {
  if (task.archivedAt) throw conflict("This task is archived; it takes no approval.", "TASK_ARCHIVED");
  if (task.status === "COMPLETED") {
    throw conflict("This task is already completed; it takes no approval.", "TASK_COMPLETED");
  }
}

export const approvalService = {
  async list(actor: ApprovalActor, taskId: string, page = { take: 50, skip: 0 }) {
    // The same rule that scopes the task list scopes the requests about those tasks:
    // an auditor sees every request, a department manager sees their department's, and
    // a member sees the requests on their own work. Reading does not grant deciding.
    const where: Prisma.ApprovalRequestWhereInput = taskId
      ? { taskId, task: taskScopeWhere(actor) }
      : { task: taskScopeWhere(actor) };
    const [approvals, pendingCount] = await Promise.all([
      approvalRepository.list(where, page.take, page.skip),
      approvalRepository.countPending(where)
    ]);
    return { approvals, pendingCount };
  },

  async request(actor: ApprovalActor, input: { taskId: string; reason: string }) {
    const task = await approvalRepository.taskExists(input.taskId);
    if (!task) throw notFound("Task not found.");
    assertOpen(task);
    const existing = await approvalRepository.pendingForTask(input.taskId);
    if (existing) throw conflict("This task already has a pending approval request.");

    return prisma.$transaction(async (tx) => {
      const created = await tx.approvalRequest.create({
        data: { taskId: input.taskId, requestedBy: actor.id, reason: input.reason }
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "approval.requested",
          entityType: "approval",
          entityId: created.id,
          taskId: input.taskId,
          approvalId: created.id,
          details: {
            before: null,
            after: { taskId: input.taskId, reason: input.reason, status: created.status }
          }
        }
      });
      return created;
    });
  },

  async decide(
    actor: ApprovalActor,
    id: string,
    input: { version?: number | undefined; approved: boolean; decisionNote: string }
  ) {
    const before = await approvalRepository.findById(id);
    if (!before) throw notFound("Approval request not found.");
    const stored = before as unknown as StoredApproval;

    // The task may have finished between the request and the decision; a decision on a
    // closed task would change nothing and would look like it had.
    const task = await approvalRepository.taskExists(stored.taskId);
    if (!task) throw notFound("Task not found.");
    assertOpen(task);

    if (input.version !== undefined && input.version !== stored.version) {
      throw conflict(
        "This approval request was changed by someone else while you were deciding it. Reload it and try again.",
        "VERSION_CONFLICT",
        { expectedVersion: input.version, currentVersion: stored.version }
      );
    }

    let decided: CoreApproval;
    try {
      decided = decideApproval(toCoreApproval(stored), actor.id, actor.isOwner, {
        approved: input.approved,
        decidedAt: new Date().toISOString(),
        decisionNote: input.decisionNote
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "The approval could not be decided.";
      throw conflict(message);
    }
    if (decided.status === "pending") throw forbidden("The approval could not be decided.");

    return prisma.$transaction(async (tx) => {
      const updated = await updateApprovalWithVersion<StoredApproval>(tx, id, stored.version, {
        status: input.approved ? "APPROVED" : "REJECTED",
        decidedById: actor.id,
        decisionNote: input.decisionNote,
        decidedAt: new Date()
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: input.approved ? "approval.approved" : "approval.rejected",
          entityType: "approval",
          entityId: id,
          taskId: updated.taskId,
          approvalId: id,
          details: {
            before: { status: stored.status },
            after: { status: updated.status, decisionNote: input.decisionNote }
          }
        }
      });
      return updated;
    });
  }
};
