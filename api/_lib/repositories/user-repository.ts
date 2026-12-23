import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { lockUntilFor, nextFailedLoginCount, isLocked } from "../lockout.js";
import { raiseAlert } from "../alerts.js";

/**
 * Phase 2.1: every Prisma call about accounts lives here. Handlers ask this module.
 */
const DELETED_EMAIL_DOMAIN = "@deleted.invalid";
const DELETED_DISPLAY_NAME = "حساب محذوف";
const DELETED_PASSWORD_HASH = "deleted";
const REDACTED_MARKER = "[redacted]";

export const publicUser = {
  id: true,
  displayName: true,
  email: true,
  role: true,
  active: true,
  departmentId: true,
  createdAt: true
} as const;

async function redactHistoricalIdentity(
  tx: Prisma.TransactionClient,
  actorId: string,
  userId: string
): Promise<string[]> {
  const events = await tx.auditEvent.findMany({
    where: { action: "user.created", entityId: userId },
    select: { id: true, details: true, occurredAt: true }
  });

  const redacted: string[] = [];
  for (const event of events) {
    const details = event.details as { after?: { email?: unknown } } | null;
    const email = details?.after?.email;
    if (typeof email !== "string" || email === REDACTED_MARKER) continue;

    await tx.auditEvent.update({
      where: { id: event.id },
      data: {
        details: { ...details, after: { ...details?.after, email: REDACTED_MARKER } } as Prisma.InputJsonValue
      }
    });
    await tx.auditEvent.create({
      data: {
        actorId,
        action: "user.redacted",
        entityType: "auditEvent",
        entityId: event.id,
        details: {
          removed: "after.email",
          originalEvent: event.id,
          originalOccurredAt: event.occurredAt.toISOString(),
          redactedAt: new Date().toISOString(),
          reason: "account deleted: identity erased, audit trail preserved"
        }
      }
    });
    redacted.push(event.id);
  }
  return redacted;
}

export const userRepository = {
  list(includeDeleted: boolean, take = 200, skip = 0) {
    return prisma.user.findMany({
      where: includeDeleted
        ? {}
        : { NOT: { email: { endsWith: DELETED_EMAIL_DOMAIN, mode: "insensitive" } } },
      orderBy: [{ role: "asc" }, { displayName: "asc" }],
      take,
      skip,
      select: publicUser
    });
  },

  findById(id: string) {
    return prisma.user.findUnique({ where: { id } });
  },

  findByEmail(email: string) {
    return prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true }
    });
  },

  findActive(id: string) {
    return prisma.user.findFirst({ where: { id, active: true }, select: { id: true } });
  },

  pendingApprovalsFor(userId: string) {
    return prisma.approvalRequest.findMany({
      where: { status: "PENDING", OR: [{ requestedBy: userId }, { decidedById: userId }] },
      select: { id: true }
    });
  },

  findForLogin(email: string) {
    return prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: {
        id: true,
        displayName: true,
        email: true,
        role: true,
        active: true,
        authSubject: true,
        passwordHash: true,
        failedLoginCount: true,
        lockedUntil: true,
        tokenVersion: true
      }
    });
  },

  /**
   * Counts one failed sign-in and locks the account when the count reaches the limit.
   *
   * The row is locked for the duration of the transaction, so two attempts that arrive
   * together each take their own step instead of both writing the same number: without
   * the lock, N parallel bad passwords counted as one and the lock came late.
   */
  recordFailedLogin(id: string) {
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ failedLoginCount: number; lockedUntil: Date | null }>>`
        SELECT "failedLoginCount", "lockedUntil" FROM "User" WHERE "id" = ${id} FOR UPDATE
      `;
      const state = rows[0];
      if (!state) return null;
      // Attempts during an active lock must not extend it, or anyone can keep an account locked.
      if (isLocked(state)) return state;
      const failedLoginCount = nextFailedLoginCount(state);
      const lockedUntil = lockUntilFor(failedLoginCount);
      await tx.user.update({ where: { id }, data: { failedLoginCount, lockedUntil } });
      return { failedLoginCount, lockedUntil };
    });
  },

  resetLoginAndAudit(userId: string) {
    return prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { failedLoginCount: 0, lockedUntil: null } });
      await tx.auditEvent.create({
        data: {
          actorId: userId,
          action: "auth.login",
          entityType: "user",
          entityId: userId,
          details: { method: "password" }
        }
      });
    });
  },

  findPasswordState(id: string) {
    return prisma.user.findUnique({
      where: { id },
      select: { id: true, passwordHash: true, authSubject: true, tokenVersion: true }
    });
  },

  applyNewPassword(userId: string, passwordHash: string) {
    return prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash,
          failedLoginCount: 0,
          lockedUntil: null,
          tokenVersion: { increment: 1 }
        },
        select: { tokenVersion: true }
      });
      await tx.auditEvent.create({
        data: {
          actorId: userId,
          action: "auth.password_changed",
          entityType: "user",
          entityId: userId,
          details: { method: "self_service", sessionsInvalidated: true, tokenVersion: row.tokenVersion }
        }
      });
      return row;
    });
  },

  redactHistoricalIdentity,

  redactHistoricalIdentityFor(actorId: string, userId: string) {
    return prisma.$transaction((tx) => redactHistoricalIdentity(tx, actorId, userId));
  },

  activeDepartment(id: string) {
    return prisma.department.findFirst({ where: { id, active: true }, select: { id: true } });
  },

  create(
    actorId: string,
    data: {
      displayName: string;
      email: string;
      role: string;
      passwordHash: string;
      departmentId?: string | null;
    }
  ) {
    return prisma.$transaction(async (tx) => {
      const row = await tx.user.create({
        data: {
          displayName: data.displayName,
          email: data.email,
          authSubject: `local:${randomUUID()}`,
          role: data.role as never,
          active: true,
          passwordHash: data.passwordHash,
          departmentId: data.departmentId ?? null
        },
        select: publicUser
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: "user.created",
          entityType: "user",
          entityId: row.id,
          details: {
            before: null,
            after: {
              displayName: row.displayName,
              email: row.email,
              role: row.role,
              active: row.active,
              departmentId: row.departmentId
            }
          }
        }
      });
      return row;
    });
  },

  update(
    actorId: string,
    id: string,
    before: {
      displayName: string;
      email: string;
      role: string;
      active: boolean;
      departmentId?: string | null;
    },
    data: { role?: string; active?: boolean; departmentId?: string | null }
  ) {
    return prisma.$transaction(async (tx) => {
      const row = await tx.user.update({ where: { id }, data: data as never, select: publicUser });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: "user.updated",
          entityType: "user",
          entityId: id,
          details: {
            before: {
              displayName: before.displayName,
              email: before.email,
              role: before.role,
              active: before.active,
              departmentId: before.departmentId ?? null
            },
            after: {
              displayName: row.displayName,
              email: row.email,
              role: row.role,
              active: row.active,
              departmentId: row.departmentId
            }
          }
        }
      });
      if (data.role !== undefined && data.role !== before.role) {
        await raiseAlert("role_changed", actorId, id, { from: before.role, to: data.role });
      }
      return row;
    });
  },

  eraseWithAudit(actorId: string, target: { id: string; role: string; active: boolean }) {
    return prisma.$transaction(async (tx) => {
      const redactedEvents = await redactHistoricalIdentity(tx, actorId, target.id);
      const row = await tx.user.update({
        where: { id: target.id },
        data: {
          displayName: DELETED_DISPLAY_NAME,
          email: `deleted+${target.id}${DELETED_EMAIL_DOMAIN}`,
          authSubject: `deleted:${randomUUID()}`,
          passwordHash: DELETED_PASSWORD_HASH,
          active: false,
          failedLoginCount: 0,
          lockedUntil: null
        },
        select: publicUser
      });
      await tx.auditEvent.create({
        data: {
          actorId,
          action: "user.deleted",
          entityType: "user",
          entityId: target.id,
          details: {
            before: { role: target.role, active: target.active },
            after: { displayName: DELETED_DISPLAY_NAME, active: false, erased: true },
            note: "identity erased, row and audit trail kept; the previous email is deliberately not recorded"
          }
        }
      });
      await raiseAlert("user_deleted", actorId, target.id, { previousRole: target.role });
      return { row, redactedEvents };
    });
  },

  isDeletedEmail(email: string) {
    return email.toLowerCase().endsWith(DELETED_EMAIL_DOMAIN);
  },

  deletedMarkers: { DELETED_EMAIL_DOMAIN, DELETED_DISPLAY_NAME }
};
