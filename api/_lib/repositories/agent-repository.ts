import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { raiseAlert } from "../alerts.js";

/** Phase 2.1: every Prisma call about agents lives here. */
export const agentRepository = {
  list(isOwner: boolean, take = 200, skip = 0) {
    return prisma.agent.findMany({
      where: { department: { active: true }, ...(isOwner ? {} : { isPrivate: false }) },
      orderBy: { createdAt: "asc" },
      take,
      skip,
      include: { department: { select: { id: true, nameAr: true } } }
    });
  },

  findById(id: string) {
    return prisma.agent.findUnique({ where: { id } });
  },

  openTaskCount(agentId: string) {
    return prisma.task.count({ where: { assigneeAgentId: agentId, status: { not: "COMPLETED" } } });
  },

  create(actorId: string, data: Prisma.AgentUncheckedCreateInput) {
    return prisma.$transaction(async (tx) => {
      const created = await tx.agent.create({ data });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: "agent.created",
          entityType: "agent",
          entityId: created.id,
          details: {
            before: null,
            after: {
              name: data.name,
              provider: data.provider,
              role: data.role,
              departmentId: data.departmentId,
              status: "PLANNED"
            }
          }
        }
      });
      return created;
    });
  },

  update(
    actorId: string,
    id: string,
    before: { name: string; provider: string; role: string; departmentId: string; status: string },
    data: Prisma.AgentUncheckedUpdateInput
  ) {
    return prisma.$transaction(async (tx) => {
      const result = await tx.agent.update({ where: { id }, data });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: "agent.updated",
          entityType: "agent",
          entityId: id,
          details: {
            before: {
              name: before.name,
              provider: before.provider,
              role: before.role,
              departmentId: before.departmentId,
              status: before.status
            },
            after: {
              name: result.name,
              provider: result.provider,
              role: result.role,
              departmentId: result.departmentId,
              status: result.status
            }
          }
        }
      });
      return result;
    });
  },

  disable(actorId: string, id: string, beforeStatus: string) {
    return prisma.$transaction(async (tx) => {
      await tx.agent.update({ where: { id }, data: { status: "DISABLED" } });
      await raiseAlert("agent_disabled", actorId, id, { previousStatus: beforeStatus });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: "agent.disabled",
          entityType: "agent",
          entityId: id,
          details: { before: { status: beforeStatus }, after: { status: "DISABLED" } }
        }
      });
    });
  }
};
