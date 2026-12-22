// Model C: the assignment, visibility and accountability rules.
//
// These are pure functions, so they run everywhere `npm test` runs — no deployment,
// no database. The integration behaviour of the same rules is in assignment.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import {
  assignmentKind,
  canViewTask,
  visibilityFilter,
  requiresOwnerApproval,
  hasAssignee
} from "../dist/src/core/task-visibility.js";

const human = {
  departmentId: "ops",
  assigneeAgentId: null,
  assignedUserId: "person-a",
  status: "IN_PROGRESS"
};
const agentOnly = {
  departmentId: "ops",
  assigneeAgentId: "writer",
  assignedUserId: null,
  status: "IN_PROGRESS"
};
const hybrid = {
  departmentId: "ops",
  assigneeAgentId: "writer",
  assignedUserId: "person-a",
  status: "IN_PROGRESS"
};
const unassigned = { departmentId: "ops", assigneeAgentId: null, assignedUserId: null, status: "NEW" };

const owner = { id: "owner", role: "OWNER", departmentId: null };
const coordinator = { id: "coord", role: "COORDINATOR", departmentId: null };
const opsManager = { id: "mgr-ops", role: "DEPARTMENT_MANAGER", departmentId: "ops" };
const contentManager = { id: "mgr-content", role: "DEPARTMENT_MANAGER", departmentId: "content" };
const reviewer = { id: "rev", role: "REVIEWER", departmentId: "ops" };
const detachedReviewer = { id: "rev-2", role: "REVIEWER", departmentId: null };
const auditor = { id: "aud", role: "AUDITOR", departmentId: null };
const personA = { id: "person-a", role: "AGENT", departmentId: null };
const personB = { id: "person-b", role: "AGENT", departmentId: null };

test("the three assignment shapes are recognised, and a task with nobody is unassigned", () => {
  assert.equal(assignmentKind(human), "human");
  assert.equal(assignmentKind(agentOnly), "agent");
  assert.equal(assignmentKind(hybrid), "hybrid");
  assert.equal(assignmentKind(unassigned), "unassigned");
});

test("a person does not see another person's task", () => {
  assert.equal(canViewTask(personA, human), true);
  assert.equal(canViewTask(personB, human), false);
  assert.equal(canViewTask(personB, hybrid), false);
});

test("an agent-only task is visible to the owner, the coordinator, its department and the auditor", () => {
  assert.equal(canViewTask(owner, agentOnly), true);
  assert.equal(canViewTask(coordinator, agentOnly), true, "the coordinator follows agent work");
  assert.equal(canViewTask(opsManager, agentOnly), true, "the agent's department follows up");
  assert.equal(canViewTask(contentManager, agentOnly), false, "another department does not");
  assert.equal(canViewTask(auditor, agentOnly), true);
  assert.equal(canViewTask(personB, agentOnly), false);
});

test("the coordinator sees human tasks too: coordination needs them", () => {
  assert.equal(canViewTask(owner, human), true);
  assert.equal(canViewTask(opsManager, human), true);
  assert.equal(canViewTask(auditor, human), true);
  assert.equal(canViewTask(coordinator, human), true);
  assert.equal(canViewTask(contentManager, human), false, "another department still does not");
  assert.equal(canViewTask(personB, human), false);
});

test("a reviewer sees their own department, and the review queue from anywhere", () => {
  assert.equal(canViewTask(reviewer, human), true, "same department");
  assert.equal(canViewTask(reviewer, { ...human, departmentId: "content" }), false, "another department");
  assert.equal(
    canViewTask(reviewer, { ...human, departmentId: "content", status: "REVIEW" }),
    true,
    "anything waiting for review"
  );
  assert.equal(canViewTask(detachedReviewer, human), false, "no department, nothing to scope to");
  assert.equal(canViewTask(detachedReviewer, { ...human, status: "REVIEW" }), true);
});

test("a hybrid task keeps the coordinator and the assigned person", () => {
  assert.equal(canViewTask(coordinator, hybrid), true);
  assert.equal(canViewTask(personA, hybrid), true);
  assert.equal(canViewTask(opsManager, hybrid), true);
  assert.equal(canViewTask(personB, hybrid), false);
});

test("a department manager with no department falls back to their own tasks", () => {
  const detached = { id: "mgr-x", role: "DEPARTMENT_MANAGER", departmentId: null };
  assert.equal(canViewTask(detached, human), false);
  assert.equal(canViewTask(detached, { ...human, assignedUserId: "mgr-x" }), true);
});

test("a task with no assignee is never visible", () => {
  for (const viewer of [owner, coordinator, opsManager, reviewer, auditor, personA]) {
    assert.equal(canViewTask(viewer, unassigned), false);
  }
});

test("the query filter matches the per-task rule for every role and shape", () => {
  // The API turns the filter into a Prisma query; this keeps the two in step.
  function matches(filter, task) {
    const kind = assignmentKind(task);
    if (kind === "unassigned") return false;
    switch (filter.kind) {
      case "all":
        return true;
      case "departmentOrReview":
        return filter.departmentId
          ? task.departmentId === filter.departmentId || task.status === "REVIEW"
          : task.status === "REVIEW";
      case "department":
        return filter.departmentId
          ? task.departmentId === filter.departmentId || task.assignedUserId === filter.viewerId
          : task.assignedUserId === filter.viewerId;
      case "assignedTo":
        return task.assignedUserId === filter.viewerId;
      default:
        return false;
    }
  }

  const viewers = [
    owner,
    coordinator,
    opsManager,
    contentManager,
    reviewer,
    detachedReviewer,
    auditor,
    personA,
    personB
  ];
  const tasks = [
    human,
    agentOnly,
    hybrid,
    unassigned,
    { ...human, departmentId: "content", status: "REVIEW" }
  ];
  for (const viewer of viewers) {
    const filter = visibilityFilter(viewer);
    for (const task of tasks) {
      assert.equal(
        canViewTask(viewer, task),
        matches(filter, task),
        `${viewer.role} / ${assignmentKind(task)}: the filter and the rule disagree`
      );
    }
  }
});

test("an agent-only task requires owner approval before it can close", () => {
  assert.equal(requiresOwnerApproval({ assigneeAgentId: "writer", assignedUserId: null }), true);
  assert.equal(requiresOwnerApproval({ assigneeAgentId: null, assignedUserId: "person-a" }), false);
  assert.equal(requiresOwnerApproval({ assigneeAgentId: "writer", assignedUserId: "person-a" }), false);
  assert.equal(
    requiresOwnerApproval({
      assigneeAgentId: "writer",
      assignedUserId: "person-a",
      ownerApprovalRequired: true
    }),
    true,
    "an explicit request is never downgraded"
  );
});

test("creation needs at least one assignee", () => {
  assert.equal(hasAssignee({ assigneeAgentId: "writer" }), true);
  assert.equal(hasAssignee({ assignedUserId: "person-a" }), true);
  assert.equal(hasAssignee({}), false);
  assert.equal(hasAssignee({ assigneeAgentId: null, assignedUserId: null }), false);
});
