import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { raiseAlert } from "../alerts.js";

/** Phase 2.1: every Prisma call about departments lives here. */
export const departmentRepository = {
  list(isOwner: boolean) {
    return prisma.department.findMany({
      where: { active: true, ...(isOwner ? {} : { isPrivate: false }) },
      orderBy: { createdAt: "asc" },
      include: {
        agents: {
          where: isOwner ? {} : { isPrivate: false },
          select: { id: true, name: true, provider: true, role: true, status: true }
        }
      }
    });
  },

  findActive(id: string) {
    return prisma.department.findFirst({ where: { id, active: true }, select: { id: true } });
  },

  findById(id: string) {
    return prisma.department.findUnique({ where: { id } });
  },

  create(actorId: string, data: { nameAr: string; description: string | null }) {
    return prisma.$transaction(async (tx) => {
      const created = await tx.department.create({ data });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: "department.created",
          entityType: "department",
          entityId: created.id,
          details: { before: null, after: { nameAr: created.nameAr, description: created.description } }
        }
      });
      return created;
    });
  },

  update(
    actorId: string,
    id: string,
    before: { nameAr: string; description: string | null },
    data: Prisma.DepartmentUpdateInput
  ) {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.department.update({ where: { id }, data });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: "department.updated",
          entityType: "department",
          entityId: id,
          details: {
            before: { nameAr: before.nameAr, description: before.description },
            after: { nameAr: updated.nameAr, description: updated.description }
          }
        }
      });
      return updated;
    });
  },

  archive(actorId: string, id: string, nameAr: string) {
    return prisma.$transaction(async (tx) => {
      await tx.department.update({ where: { id }, data: { active: false } });
      await raiseAlert("department_archived", actorId, id, { nameAr });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: "department.archived",
          entityType: "department",
          entityId: id,
          details: { before: { active: true, nameAr }, after: { active: false, nameAr } }
        }
      });
    });
  }
};
