/**
 * Model C: assignment, visibility and accountability.
 *
 * A task is assigned to a person, to an agent, or to both, and who may see it
 * follows from that. The rules live here as pure functions so they can be tested
 * without a database, and the API translates them into a query filter.
 *
 * The three shapes:
 *   human    assignedUserId only          the person executes and follows up
 *   agent    assigneeAgentId only         the agent executes, the department follows up
 *   hybrid   both                          the agent executes, the person follows up
 */

export type AssignmentKind = "human" | "agent" | "hybrid" | "unassigned";

export interface Assignment {
  departmentId: string;
  assigneeAgentId: string | null;
  assignedUserId: string | null;
  /** A reviewer sees tasks that are waiting for review even outside their department. */
  status?: string | null;
}

export interface TaskViewer {
  id: string;
  role: string;
  /** The department this viewer manages, when the account manages one. */
  departmentId?: string | null;
}

export function assignmentKind(task: Pick<Assignment, "assigneeAgentId" | "assignedUserId">): AssignmentKind {
  const hasAgent = Boolean(task.assigneeAgentId);
  const hasUser = Boolean(task.assignedUserId);
  if (hasAgent && hasUser) return "hybrid";
  if (hasAgent) return "agent";
  if (hasUser) return "human";
  return "unassigned";
}

/** Who is accountable for follow-up, given the assignment shape. */
export function accountableFor(kind: AssignmentKind): "assignee" | "department" | "unassigned" {
  if (kind === "human") return "assignee";
  if (kind === "agent" || kind === "hybrid") return "department";
  return "unassigned";
}

/**
 * May this viewer see this task?
 *
 * OWNER        everything.
 * COORDINATOR  everything: coordination needs the human tasks as much as the agent ones.
 * AUDITOR      everything, read-only — an audit trail is worthless if the reader
 *              cannot see what was decided.
 * REVIEWER     the tasks of the department they belong to, plus anything waiting in
 *              REVIEW. A reviewer with no department sees only the review queue.
 * DEPARTMENT_MANAGER  tasks of the department they manage, plus anything assigned to them.
 * everyone else       only what is assigned to them.
 */
export function canViewTask(viewer: TaskViewer, task: Assignment): boolean {
  const kind = assignmentKind(task);
  if (kind === "unassigned") return false;

  switch (viewer.role) {
    case "OWNER":
    case "COORDINATOR":
    case "AUDITOR":
      return true;
    case "REVIEWER":
      if (task.status === "REVIEW") return true;
      return Boolean(viewer.departmentId) && viewer.departmentId === task.departmentId;
    case "DEPARTMENT_MANAGER":
      if (task.assignedUserId === viewer.id) return true;
      return Boolean(viewer.departmentId) && viewer.departmentId === task.departmentId;
    default:
      return task.assignedUserId === viewer.id;
  }
}

/** The query shape the API translates into a Prisma filter. */
export type VisibilityFilter =
  | { kind: "all" }
  | { kind: "departmentOrReview"; departmentId: string | null }
  | { kind: "department"; departmentId: string | null; viewerId: string }
  | { kind: "assignedTo"; viewerId: string };

export function visibilityFilter(viewer: TaskViewer): VisibilityFilter {
  switch (viewer.role) {
    case "OWNER":
    case "COORDINATOR":
    case "AUDITOR":
      return { kind: "all" };
    case "REVIEWER":
      return { kind: "departmentOrReview", departmentId: viewer.departmentId ?? null };
    case "DEPARTMENT_MANAGER":
      return { kind: "department", departmentId: viewer.departmentId ?? null, viewerId: viewer.id };
    default:
      return { kind: "assignedTo", viewerId: viewer.id };
  }
}

/**
 * Model C rule 5: a task with no human assignee is carried by an agent, so it must
 * pass the approval path before it can close. A task with a human on it already has
 * an accountable person, and keeps whatever the caller asked for.
 */
export function requiresOwnerApproval(input: {
  assigneeAgentId: string | null;
  assignedUserId: string | null;
  ownerApprovalRequired?: boolean | undefined;
}): boolean {
  if (input.ownerApprovalRequired === true) return true;
  return Boolean(input.assigneeAgentId) && !input.assignedUserId;
}

/** Creation is refused unless at least one assignee is named (Model C rule 4). */
export function hasAssignee(input: {
  assigneeAgentId?: string | null | undefined;
  assignedUserId?: string | null | undefined;
}): boolean {
  return Boolean(input.assigneeAgentId) || Boolean(input.assignedUserId);
}
