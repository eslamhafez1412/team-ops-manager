import type { ApprovalRequest } from "./types.js";

export type ApprovalDecision =
  | { approved: true; decidedAt: string; decisionNote: string }
  | { approved: false; decidedAt: string; decisionNote: string };

export function decideApproval(
  request: ApprovalRequest,
  actorId: string,
  isOwner: boolean,
  decision: ApprovalDecision
): ApprovalRequest {
  if (!isOwner) throw new Error("Only the project owner may decide owner approval requests.");
  if (request.status !== "pending") throw new Error("This approval request has already been decided.");
  if (!actorId.trim()) throw new Error("An identified decision maker is required.");
  if (!decision.decisionNote.trim()) throw new Error("A decision note is required.");

  return {
    ...request,
    status: decision.approved ? "approved" : "rejected",
    decidedAt: decision.decidedAt,
    decidedBy: actorId,
    decisionNote: decision.decisionNote
  };
}
