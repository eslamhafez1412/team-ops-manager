import test from "node:test";
import assert from "node:assert/strict";
import { canTransitionTask, transitionTask } from "../dist/src/core/task-workflow.js";
import { decideApproval } from "../dist/src/core/approval-policy.js";
import { createAuditEvent } from "../dist/src/core/audit.js";

const task = {
  id: "task-1",
  title: "Prepare launch plan",
  departmentId: "strategy",
  assigneeAgentId: "writer",
  status: "review",
  priority: "normal",
  createdAt: "2026-12-17T10:00:00.000Z",
  dueAt: null,
  deliverable: "Reviewed launch plan",
  acceptanceCriteria: ["Owner review recorded"],
  ownerApprovalRequired: true,
  evidence: ["review-link"]
};

test("owner approval and evidence are required before protected completion", () => {
  const denied = canTransitionTask(task, "completed", {
    actorId: "agent-writer",
    isOwner: false,
    hasAcceptanceEvidence: true,
    ownerApprovalGranted: false
  });
  assert.equal(denied.allowed, false);
});

test("owner can complete a protected task with evidence and approval", () => {
  const updated = transitionTask(task, "completed", {
    actorId: "owner",
    isOwner: true,
    hasAcceptanceEvidence: true,
    ownerApprovalGranted: true
  });
  assert.equal(updated.status, "completed");
});

test("non-owner cannot decide an approval request", () => {
  const request = {
    id: "approval-1",
    taskId: "task-1",
    requestedBy: "agent",
    status: "pending",
    reason: "Publish campaign",
    createdAt: "2026-12-17T10:00:00.000Z",
    decidedAt: null,
    decidedBy: null,
    decisionNote: null
  };
  assert.throws(
    () =>
      decideApproval(request, "agent", false, {
        approved: true,
        decidedAt: "2026-12-17T11:00:00.000Z",
        decisionNote: "Approved"
      }),
    /Only the project owner/
  );
});

test("audit event requires an identified actor", () => {
  assert.throws(
    () =>
      createAuditEvent({
        id: "event-1",
        actorId: "",
        action: "task.updated",
        entityType: "task",
        entityId: "task-1",
        occurredAt: "2026-12-17T10:00:00.000Z"
      }),
    /require an id, actor/
  );
});
