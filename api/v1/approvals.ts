import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireUser } from "../_lib/auth.js";
import { can, requirePermission } from "../_lib/rbac.js";
import { badRequest, withRequest } from "../_lib/http.js";
import { parse } from "../_lib/validate.js";
import { page } from "../_lib/pagination.js";
import { createApprovalSchema, decideApprovalSchema } from "../_lib/schemas.js";
import { approvalService } from "../_lib/services/approval-service.js";

/** Phase 2.1: authentication, permission and validation only. Rules live in the service. */
const methods = ["GET", "POST", "PATCH"];

async function handler(req: VercelRequest, res: VercelResponse) {
  if (!methods.includes(req.method ?? "")) {
    res.setHeader("Allow", methods.join(", "));
    return res.status(405).json({ error: "Method not allowed." });
  }

  const user = await requireUser(req, res);
  if (!user) return;

  const actor = {
    id: user.id,
    role: user.role,
    departmentId: user.departmentId,
    isOwner: can(user.role, "approvals.decide"),
    canCoordinate: can(user.role, "approvals.request")
  };

  if (req.method === "GET") {
    const taskId = typeof req.query.taskId === "string" ? req.query.taskId.trim() : "";
    return res.status(200).json(await approvalService.list(actor, taskId, page(req)));
  }

  if (req.method === "POST") {
    if (
      !(await requirePermission(
        req,
        res,
        user,
        "approvals.request",
        "Only the owner or coordinator can request an approval."
      ))
    )
      return;
    const input = parse(createApprovalSchema, req.body);
    return res.status(201).json({ approval: await approvalService.request(actor, input) });
  }

  if (
    !(await requirePermission(
      req,
      res,
      user,
      "approvals.decide",
      "Only the owner can decide an approval request."
    ))
  )
    return;
  const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
  if (!id) throw badRequest("An approval id query parameter is required.");
  const input = parse(decideApprovalSchema, req.body);
  return res.status(200).json({ approval: await approvalService.decide(actor, id, input) });
}

export default withRequest("approvals", handler);
