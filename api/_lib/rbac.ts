import type { VercelRequest, VercelResponse } from "@vercel/node";
import { prisma } from "./db.js";
import { requestIdOf } from "./http.js";
import { logger } from "./logger.js";

/**
 * Phase 1.2: one central place that answers "may this role do this?".
 *
 * Every route that needs a permission asks for one by name instead of re-testing a
 * role inline, so the matrix is readable in one table. A refusal is written to the
 * audit log (best effort: a failed audit write never turns a 403 into a 500).
 *
 * This table answers "may this role write this?". Reading is decided per row, not
 * per role: the task list and the approval list are scoped by
 * `src/core/task-visibility.ts`, `/agents` and `/departments` are the organization
 * directory for every signed-in account (minus the rows marked private), and `/me`
 * is the caller. `users.read` and `audit.read` are the two reads that are gated
 * here. Read docs/RBAC.md before adding a role: the matrix does not decide reads.
 *
 * The four gates below are written exactly as the plan states them:
 *   /api/v1/users        -> owner only
 *   /api/v1/audit        -> owner or auditor
 *   /api/v1/departments  -> owner or department_manager
 *   /api/v1/agents       -> owner or manager
 * Everything the plan does not name keeps the access it already had.
 */
export const ROLES = [
  "OWNER",
  "COORDINATOR",
  "AGENT",
  "REVIEWER",
  "AUDITOR",
  "DEPARTMENT_MANAGER",
  "MANAGER"
] as const;
export type Role = (typeof ROLES)[number];

export type Permission =
  | "users.read"
  | "users.manage"
  | "audit.read"
  | "departments.create"
  | "departments.update"
  | "departments.delete"
  | "agents.manage"
  | "tasks.manage"
  | "tasks.archive"
  | "approvals.request"
  | "approvals.decide"
  | "directory.sync";

export const PERMISSION_MATRIX: Readonly<Record<Permission, readonly Role[]>> = Object.freeze({
  "users.read": ["OWNER"],
  "users.manage": ["OWNER"],
  "audit.read": ["OWNER", "AUDITOR"],
  // Creating and deleting a department changes the shape of the organization, which is
  // the owner's call. A department manager edits the one department they manage, and the
  // route refuses any other id.
  "departments.create": ["OWNER"],
  "departments.delete": ["OWNER"],
  "departments.update": ["OWNER", "DEPARTMENT_MANAGER"],
  "agents.manage": ["OWNER", "MANAGER"],
  // DEPARTMENT_MANAGER holds the permission; the task visibility guard in
  // api/_lib/services/task-service.ts narrows it to the manager's own department
  // (404 outside it). Without that guard this entry would open every task.
  "tasks.manage": ["OWNER", "COORDINATOR", "DEPARTMENT_MANAGER"],
  "tasks.archive": ["OWNER", "DEPARTMENT_MANAGER"],
  "approvals.request": ["OWNER", "COORDINATOR"],
  "approvals.decide": ["OWNER"],
  "directory.sync": ["OWNER", "COORDINATOR"]
});

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function can(role: string, permission: Permission): boolean {
  // Fail closed: a permission name that is not in the matrix grants nothing,
  // even if it arrives from a caller that bypassed the type system.
  const allowed = PERMISSION_MATRIX[permission] as readonly string[] | undefined;
  if (!allowed) return false;
  return allowed.includes(role);
}

async function recordDenial(
  user: { id: string; role: string },
  permission: Permission,
  req: VercelRequest
): Promise<void> {
  const requestId = requestIdOf(req);
  // The query string never reaches the audit row: it can carry tokens or search terms.
  const safePath = (req.url ?? "").split("?")[0] ?? "";
  try {
    await prisma.auditEvent.create({
      data: {
        actorId: user.id,
        action: "authz.denied",
        entityType: "route",
        entityId: safePath.slice(0, 200) || "unknown",
        details: {
          permission,
          role: user.role,
          method: req.method ?? "UNKNOWN",
          path: safePath.slice(0, 300) || null
        }
      }
    });
  } catch (err) {
    // The refusal stands even when the audit write fails, but the failure is logged.
    logger.error({ err, requestId }, "failed to record authz.denied audit event");
  }
}

/**
 * Returns true when the caller holds the permission. Otherwise it answers 403 and
 * records the attempt, and the route must return immediately.
 */
export async function requirePermission(
  req: VercelRequest,
  res: VercelResponse,
  user: { id: string; role: string },
  permission: Permission,
  message = "This account is not allowed to do that."
): Promise<boolean> {
  if (can(user.role, permission)) return true;
  await recordDenial(user, permission, req);
  const requestId = requestIdOf(req);
  res.status(403).json({ code: "FORBIDDEN", message, error: message, permission, requestId });
  return false;
}
