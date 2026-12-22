import type { Task, TaskStatus } from "./types.js";

const transitions: Record<TaskStatus, readonly TaskStatus[]> = {
  new: ["in_progress", "blocked"],
  in_progress: ["review", "blocked"],
  review: ["in_progress", "completed", "blocked"],
  completed: [],
  blocked: ["new", "in_progress"]
};

export interface TransitionContext {
  actorId: string;
  isOwner: boolean;
  hasAcceptanceEvidence: boolean;
  ownerApprovalGranted: boolean;
}

export function canTransitionTask(
  task: Task,
  nextStatus: TaskStatus,
  context: TransitionContext
): { allowed: true } | { allowed: false; reason: string } {
  if (!transitions[task.status].includes(nextStatus)) {
    return { allowed: false, reason: `Transition ${task.status} -> ${nextStatus} is not permitted.` };
  }

  if (nextStatus === "completed" && !context.hasAcceptanceEvidence) {
    return { allowed: false, reason: "Completion requires verifiable acceptance evidence." };
  }

  if (nextStatus === "completed" && task.ownerApprovalRequired && !context.ownerApprovalGranted) {
    return { allowed: false, reason: "This task requires the owner's explicit approval before completion." };
  }

  if (nextStatus === "completed" && !context.isOwner && task.ownerApprovalRequired) {
    return { allowed: false, reason: "Only the owner can authorize completion of this task." };
  }

  if (!context.actorId.trim()) {
    return { allowed: false, reason: "An identified actor is required." };
  }

  return { allowed: true };
}

export function transitionTask(
  task: Task,
  nextStatus: TaskStatus,
  context: TransitionContext
): Task {
  const result = canTransitionTask(task, nextStatus, context);
  if (!result.allowed) throw new Error(result.reason);
  return { ...task, status: nextStatus };
}
