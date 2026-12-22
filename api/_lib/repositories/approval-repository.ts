import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";

/** Phase 2.1: the only place that talks to Prisma about approval requests. */
export const approvalRepository = {
  list(where: Prisma.ApprovalRequestWhereInput, take = 100, skip = 0) {
    return prisma.approvalRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
      skip,
      include: { task: { select: { id: true, title: true, status: true, departmentId: true } } }
    });
  },

  countPending(where: Prisma.ApprovalRequestWhereInput) {
    return prisma.approvalRequest.count({ where: { ...where, status: "PENDING" } });
  },

  findById(id: string) {
    return prisma.approvalRequest.findUnique({ where: { id } });
  },

  pendingForTask(taskId: string) {
    return prisma.approvalRequest.findFirst({ where: { taskId, status: "PENDING" }, select: { id: true } });
  },

  taskExists(taskId: string) {
    return prisma.task.findUnique({
      where: { id: taskId },
      select: { id: true, status: true, archivedAt: true }
    });
  }
};
