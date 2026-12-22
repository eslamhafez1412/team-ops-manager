// Tasks and approvals are read through one rule.
//
// The filter below is what the API turns into a Prisma `where`; tasks and approvals both
// use it, so a reader who cannot see a task cannot see the requests made about it.
import test from "node:test";
import assert from "node:assert/strict";
import { taskScopeWhere } from "../dist/api/_lib/task-scope.js";
import { visibilityFilter } from "../dist/src/core/task-visibility.js";

const viewer = (role, departmentId = null, id = "user-1") => ({ id, role, departmentId });

test("the owner, the coordinator and the auditor read everything", () => {
  for (const role of ["OWNER", "COORDINATOR", "AUDITOR"]) {
    assert.deepEqual(taskScopeWhere(viewer(role)), {}, role);
    assert.equal(visibilityFilter(viewer(role)).kind, "all", role);
  }
});

test("a reviewer reads their department plus the review queue", () => {
  assert.deepEqual(taskScopeWhere(viewer("REVIEWER", "ops")), {
    OR: [{ departmentId: "ops" }, { status: "REVIEW" }]
  });
  assert.deepEqual(taskScopeWhere(viewer("REVIEWER", null)), { status: "REVIEW" });
});

test("a department manager reads their department and their own work", () => {
  assert.deepEqual(taskScopeWhere(viewer("DEPARTMENT_MANAGER", "ops")), {
    OR: [{ departmentId: "ops" }, { assignedUserId: "user-1" }]
  });
  assert.deepEqual(taskScopeWhere(viewer("DEPARTMENT_MANAGER", null)), { assignedUserId: "user-1" });
});

test("everyone else reads only what is assigned to them", () => {
  for (const role of ["AGENT", "MANAGER"]) {
    assert.deepEqual(taskScopeWhere(viewer(role, "ops")), { assignedUserId: "user-1" }, role);
  }
});
