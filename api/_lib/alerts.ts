import { auditRepository } from "./repositories/audit-repository.js";
import { logger } from "./logger.js";

/**
 * Phase 2.3: the operations that deserve to be noticed. Each one is written to the
 * audit log as an `alert.*` event and logged at warn level, so a log-based rule
 * (or a future webhook) can pick it up without the app polling the audit table.
 */
export type AlertKind =
  | "role_changed"
  | "user_deleted"
  | "agent_disabled"
  | "department_archived"
  | "password_changed"
  | "access_denied";

export async function raiseAlert(
  kind: AlertKind,
  actorId: string,
  entityId: string,
  details: Record<string, unknown>
) {
  logger.warn({ alert: kind, actorId, entityId, ...details }, "sensitive operation");
  try {
    await auditRepository.record({
      actorId,
      action: `alert.${kind}`,
      entityType:
        kind.startsWith("user") || kind === "role_changed" || kind === "password_changed"
          ? "user"
          : kind.split("_")[0]!,
      entityId,
      details: details as never
    });
  } catch {
    // An alert must never break the operation it is reporting on.
  }
}
