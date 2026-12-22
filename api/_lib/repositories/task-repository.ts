import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";

/**
 * Phase 2.1: the only place that talks to Prisma about tasks. Services decide what
 * to do; this decides how it is stored.
 */
export const taskRepository = {
  list(where: Prisma.TaskWhereInput, take = 100, skip = 0) {
    return prisma.task.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
      skip,
      include: {
        department: { select: { id: true, nameAr: true } },
        assigneeAgent: { select: { id: true, name: true, provider: true, status: true } }
      }
    });
  },

  findById(id: string) {
    return prisma.task.findUnique({ where: { id } });
  },

  findForArchive(id: string) {
    return prisma.task.findUnique({
      where: { id },
      include: { approvals: { where: { status: "PENDING" }, select: { id: true } } }
    });
  },

  departmentActive(id: string) {
    return prisma.department.findFirst({ where: { id, active: true }, select: { id: true } });
  },

  agentForTask(id: string) {
    return prisma.agent.findUnique({ where: { id }, select: { id: true, departmentId: true, status: true } });
  },

  activeUser(id: string) {
    return prisma.user.findFirst({ where: { id, active: true }, select: { id: true } });
  },

  approvedFor(taskId: string) {
    return prisma.approvalRequest.findFirst({ where: { taskId, status: "APPROVED" }, select: { id: true } });
  },

  create(tx: Prisma.TransactionClient, data: Prisma.TaskUncheckedCreateInput) {
    return tx.task.create({ data });
  }
};
