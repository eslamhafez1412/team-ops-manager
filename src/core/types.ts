export type TaskStatus = "new" | "in_progress" | "review" | "completed" | "blocked";
export type TaskPriority = "low" | "normal" | "high" | "urgent";
export type ApprovalStatus = "pending" | "approved" | "rejected";

export interface Task {
  id: string;
  title: string;
  departmentId: string;
  assigneeAgentId: string;
  status: TaskStatus;
  priority: TaskPriority;
  createdAt: string;
  dueAt: string | null;
  deliverable: string;
  acceptanceCriteria: string[];
  ownerApprovalRequired: boolean;
  evidence: string[];
}

export interface ApprovalRequest {
  id: string;
  taskId: string;
  requestedBy: string;
  status: ApprovalStatus;
  reason: string;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
}

export interface AuditEvent {
  id: string;
  actorId: string;
  action: string;
  entityType: "task" | "approval" | "agent" | "system";
  entityId: string;
  occurredAt: string;
  details: Record<string, unknown>;
}
