import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { taskRepository } from "../repositories/task-repository.js";
import { canTransitionTask } from "../../../src/core/task-workflow.js";
import type {
  Task as CoreTask,
  TaskPriority as CorePriority,
  TaskStatus as CoreStatus
} from "../../../src/core/types.js";
import { conflict, notFound, badRequest, forbidden } from "../http.js";
import { updateTaskWithVersion } from "../concurrency.js";

/**
 * Phase 2.1: all task rules live here. The route only authenticates, asks RBAC for a
 * permission and calls one of these methods. No Prisma query is written in a handler.
 */
type Status = "NEW" | "IN_PROGRESS" | "REVIEW" | "COMPLETED" | "BLOCKED";
type Priority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

const coreStatus: Record<Status, CoreStatus> = {
  NEW: "new",
  IN_PROGRESS: "in_progress",
  REVIEW: "review",
  COMPLETED: "completed",
  BLOCKED: "blocked"
};

type StoredTask = {
  id: string;
  title: string;
  departmentId: string;
  assigneeAgentId: string;
  assignedUserId: string | null;
  status: Status;
  priority: Priority;
  createdAt: Date;
  dueAt: Date | null;
  deliverable: string;
  acceptanceCriteria: Prisma.JsonValue;
  ownerApprovalRequired: boolean;
  evidence: Prisma.JsonValue;
  archivedAt: Date | null;
  version: number;
};

function jsonStrings(value: Prisma.JsonValue): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function toCoreTask(task: StoredTask, evidence: string[]): CoreTask {
  return {
    id: task.id,
    title: task.title,
    departmentId: task.departmentId,
    assigneeAgentId: task.assigneeAgentId,
    status: coreStatus[task.status],
    priority: task.priority.toLowerCase() as CorePriority,
    createdAt: task.createdAt.toISOString(),
    dueAt: task.dueAt ? task.dueAt.toISOString() : null,
    deliverable: task.deliverable,
    acceptanceCriteria: jsonStrings(task.acceptanceCriteria),
    ownerApprovalRequired: task.ownerApprovalRequired,
    evidence
  };
}

export interface TaskActor {
  id: string;
  isOwner: boolean;
  canManage: boolean;
}

export const taskService = {
  list(actor: TaskActor, includeArchived: boolean, page = { take: 50, skip: 0 }) {
    return taskRepository.list(
      {
        ...(actor.canManage ? {} : { assignedUserId: actor.id }),
        ...(includeArchived ? {} : { archivedAt: null })
      },
      page.take,
      page.skip
    );
  },

  async create(
    actor: TaskActor,
    input: {
      title: string;
      departmentId: string;
      assigneeAgentId: string;
      deliverable: string;
      acceptanceCriteria: string[];
      evidence?: string[] | undefined;
      description?: string | null | undefined;
      priority?: Priority | undefined;
      assignedUserId?: string | null | undefined;
      dueAt?: string | null | undefined;
      ownerApprovalRequired?: boolean | undefined;
    }
  ) {
    const [department, agent, assignedUser] = await Promise.all([
      taskRepository.departmentActive(input.departmentId),
      taskRepository.agentForTask(input.assigneeAgentId),
      input.assignedUserId ? taskRepository.activeUser(input.assignedUserId) : Promise.resolve(null)
    ]);
    if (input.assignedUserId && !assignedUser)
      throw badRequest("The assigned member must be an active account.");
    if (!department) throw badRequest("An active department is required.");
    if (!agent || agent.status === "DISABLED" || agent.departmentId !== input.departmentId) {
      throw badRequest("The selected agent must be active and belong to the selected department.");
    }

    const evidence = input.evidence ?? [];
    const priority: Priority = input.priority ?? "NORMAL";
    const dueAt = input.dueAt ? new Date(input.dueAt) : null;

    return prisma.$transaction(async (tx) => {
      const created = await taskRepository.create(tx, {
        title: input.title,
        description: input.description ?? null,
        departmentId: input.departmentId,
        assigneeAgentId: input.assigneeAgentId,
        assignedUserId: input.assignedUserId ?? null,
        deliverable: input.deliverable,
        acceptanceCriteria: input.acceptanceCriteria as Prisma.InputJsonValue,
        evidence: evidence as Prisma.InputJsonValue,
        priority,
        dueAt,
        ownerApprovalRequired: input.ownerApprovalRequired === true
      });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "task.created",
          entityType: "task",
          entityId: created.id,
          taskId: created.id,
          details: {
            before: null,
            after: {
              title: input.title,
              departmentId: input.departmentId,
              assigneeAgentId: input.assigneeAgentId,
              assignedUserId: input.assignedUserId ?? null,
              priority,
              dueAt: dueAt ? dueAt.toISOString() : null,
              acceptanceCriteria: input.acceptanceCriteria as Prisma.InputJsonValue,
              evidence: evidence as Prisma.InputJsonValue,
              ownerApprovalRequired: input.ownerApprovalRequired === true
            }
          }
        }
      });
      return created;
    });
  },

  async update(
    actor: TaskActor,
    id: string,
    patch: {
      version?: number | undefined;
      title?: string | undefined;
      description?: string | null | undefined;
      priority?: Priority | undefined;
      dueAt?: string | null | undefined;
      assignedUserId?: string | null | undefined;
      deliverable?: string | undefined;
      acceptanceCriteria?: string[] | undefined;
      evidence?: string[] | undefined;
      status?: Status | undefined;
    }
  ) {
    const before = await taskRepository.findById(id);
    if (!before) throw notFound("Task not found.");
    const stored = before as unknown as StoredTask;

    if (Object.hasOwn(patch, "version") && patch.version !== undefined && patch.version !== stored.version) {
      throw conflict(
        "This task was changed by someone else while you were editing it. Reload it and apply your change again.",
        "VERSION_CONFLICT",
        { expectedVersion: patch.version, currentVersion: stored.version }
      );
    }
    if (stored.archivedAt) {
      throw conflict("This task is archived. Archived tasks are read-only so the record stays intact.");
    }

    const data: Prisma.TaskUncheckedUpdateManyInput = {};

    if (patch.title !== undefined) data.title = patch.title;
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.priority !== undefined) data.priority = patch.priority;
    if (patch.dueAt !== undefined) data.dueAt = patch.dueAt ? new Date(patch.dueAt) : null;
    if (patch.deliverable !== undefined) data.deliverable = patch.deliverable;

    if (patch.assignedUserId !== undefined) {
      if (patch.assignedUserId === null) {
        data.assignedUserId = null;
      } else {
        const candidate = await taskRepository.activeUser(patch.assignedUserId);
        if (!candidate) throw badRequest("The assigned member must be an active account.");
        data.assignedUserId = candidate.id;
      }
    }

    if (patch.acceptanceCriteria !== undefined) {
      if (!actor.isOwner && stored.status !== "NEW") {
        throw forbidden("Acceptance criteria can only be changed before work starts, or by the owner.");
      }
      data.acceptanceCriteria = patch.acceptanceCriteria as Prisma.InputJsonValue;
    }

    if (patch.evidence !== undefined) {
      if (!actor.isOwner) {
        if (stored.status === "COMPLETED") {
          throw forbidden("Evidence on a completed task can only be changed by the owner.");
        }
        if (stored.assignedUserId && stored.assignedUserId !== actor.id) {
          throw forbidden("Only the assigned member or the owner can record evidence.");
        }
      }
      data.evidence = patch.evidence as Prisma.InputJsonValue;
    }

    if (patch.status !== undefined && patch.status !== stored.status) {
      const evidenceAfter = patch.evidence ?? jsonStrings(stored.evidence);
      const approved = await taskRepository.approvedFor(id);
      const verdict = canTransitionTask(toCoreTask(stored, evidenceAfter), coreStatus[patch.status], {
        actorId: actor.id,
        isOwner: actor.isOwner,
        hasAcceptanceEvidence: evidenceAfter.length > 0 && jsonStrings(stored.acceptanceCriteria).length > 0,
        ownerApprovalGranted: approved !== null
      });
      if (!verdict.allowed) throw forbidden(verdict.reason);
    }
    if (patch.status !== undefined) data.status = patch.status;

    if (Object.keys(data).length === 0) throw badRequest("No supported task fields were provided.");

    return prisma.$transaction(async (tx) => {
      const updated = await updateTaskWithVersion<StoredTask>(tx, id, stored.version, data);
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "task.updated",
          entityType: "task",
          entityId: id,
          taskId: id,
          details: {
            before: {
              title: before.title,
              status: before.status,
              priority: before.priority,
              dueAt: before.dueAt?.toISOString() ?? null,
              deliverable: before.deliverable,
              acceptanceCriteria: before.acceptanceCriteria as Prisma.InputJsonValue,
              evidence: before.evidence as Prisma.InputJsonValue
            },
            after: {
              title: updated.title,
              status: updated.status,
              priority: updated.priority,
              dueAt: updated.dueAt?.toISOString() ?? null,
              deliverable: updated.deliverable,
              acceptanceCriteria: updated.acceptanceCriteria as Prisma.InputJsonValue,
              evidence: updated.evidence as Prisma.InputJsonValue
            }
          }
        }
      });
      return updated;
    });
  },

  async archive(actor: TaskActor, id: string) {
    const target = await taskRepository.findForArchive(id);
    if (!target) throw notFound("Task not found.");
    if (target.archivedAt) {
      return { archived: true, id: target.id, archivedAt: target.archivedAt.toISOString() };
    }
    if (target.approvals.length > 0) {
      throw conflict(
        "This task has an approval request waiting for a decision. Decide it before archiving the task.",
        "PENDING_APPROVAL",
        { pendingApprovalIds: target.approvals.map((a) => a.id) }
      );
    }
    const archived = await prisma.$transaction(async (tx) => {
      const updated = await tx.task.update({ where: { id }, data: { archivedAt: new Date() } });
      await tx.auditEvent.create({
        data: {
          actorId: actor.id,
          action: "task.archived",
          entityType: "task",
          entityId: id,
          taskId: id,
          details: {
            before: { title: target.title, status: target.status, archivedAt: null },
            after: {
              title: updated.title,
              status: updated.status,
              archivedAt: updated.archivedAt?.toISOString() ?? null
            },
            note: "archived, not deleted: the row and its audit trail remain"
          }
        }
      });
      return updated;
    });
    return { archived: true, id: archived.id, archivedAt: archived.archivedAt?.toISOString() ?? null };
  }
};
