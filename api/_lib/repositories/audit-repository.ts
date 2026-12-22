import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";

/** Phase 2.1: every Prisma call about the audit log lives here. */
export const auditRepository = {
  list(where: Prisma.AuditEventWhereInput, limit: number, skip = 0) {
    return prisma.auditEvent.findMany({
      where,
      orderBy: { occurredAt: "desc" },
      take: limit,
      skip,
      include: { actor: { select: { id: true, displayName: true, role: true } } }
    });
  },

  record(data: Prisma.AuditEventUncheckedCreateInput) {
    return prisma.auditEvent.create({ data });
  }
};
