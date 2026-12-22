import type { AuditEvent } from "./types.js";

export interface AuditEventInput {
  id: string;
  actorId: string;
  action: string;
  entityType: AuditEvent["entityType"];
  entityId: string;
  occurredAt: string;
  details?: Record<string, unknown>;
}

export function createAuditEvent(input: AuditEventInput): AuditEvent {
  if (!input.id.trim() || !input.actorId.trim() || !input.action.trim() || !input.entityId.trim()) {
    throw new Error("Audit events require an id, actor, action, and entity id.");
  }
  return Object.freeze({
    id: input.id,
    actorId: input.actorId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    occurredAt: input.occurredAt,
    details: Object.freeze({ ...(input.details ?? {}) })
  });
}
