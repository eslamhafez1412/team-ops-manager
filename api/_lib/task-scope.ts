import type { Prisma } from "@prisma/client";
import { visibilityFilter } from "../../src/core/task-visibility.js";

export interface ScopeViewer {
  id: string;
  role: string;
  /** The department this account manages, when it manages one. */
  departmentId: string | null;
}

/**
 * The task visibility rule as a Prisma filter, in one place.
 *
 * Tasks and approvals both read through it: a reader who cannot see a task has no
 * business seeing the requests made about it, and two copies of this mapping would
 * drift apart the first time the rule changed.
 */
export function taskScopeWhere(viewer: ScopeViewer): Prisma.TaskWhereInput {
  const filter = visibilityFilter(viewer);
  switch (filter.kind) {
    case "all":
      return {};
    case "departmentOrReview":
      return filter.departmentId
        ? { OR: [{ departmentId: filter.departmentId }, { status: "REVIEW" }] }
        : { status: "REVIEW" };
    case "department":
      return filter.departmentId
        ? { OR: [{ departmentId: filter.departmentId }, { assignedUserId: filter.viewerId }] }
        : { assignedUserId: filter.viewerId };
    default:
      return { assignedUserId: filter.viewerId };
  }
}
