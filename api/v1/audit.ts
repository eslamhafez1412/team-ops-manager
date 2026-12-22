import { Prisma } from "@prisma/client";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { auditRepository } from "../_lib/repositories/audit-repository.js";
import { requireUser } from "../_lib/auth.js";
import { requirePermission } from "../_lib/rbac.js";
import { page } from "../_lib/pagination.js";
import { ApiError, withRequest } from "../_lib/http.js";

async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const user = await requireUser(req, res);
    if (!user) return;

    if (
      !(await requirePermission(
        req,
        res,
        user,
        "audit.read",
        "Only the owner or coordinator can read the audit log."
      ))
    )
      return;

    const taskId = typeof req.query.taskId === "string" ? req.query.taskId.trim() : "";
    const entityType = typeof req.query.entityType === "string" ? req.query.entityType.trim() : "";
    const pager = page(req, { defaultSize: 50, maxSize: 100 });

    const where: Prisma.AuditEventWhereInput = {};
    if (taskId) where.taskId = taskId;
    if (entityType) where.entityType = entityType;

    const events = await auditRepository.list(where, pager.limit, pager.offset);
    return res.status(200).json({ events, count: events.length, limit: pager.limit, offset: pager.offset });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return res.status(500).json({ error: "The audit request could not be completed." });
  }
}

export default withRequest("audit", handler);
