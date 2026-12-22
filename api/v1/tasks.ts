import type { VercelRequest, VercelResponse } from "@vercel/node";
import { isOwner as isOwnerRole, requireUser } from "../_lib/auth.js";
import { can, requirePermission } from "../_lib/rbac.js";
import { badRequest, withRequest } from "../_lib/http.js";
import { parse } from "../_lib/validate.js";
import { page } from "../_lib/pagination.js";
import { createTaskSchema, updateTaskSchema } from "../_lib/schemas.js";
import { taskService } from "../_lib/services/task-service.js";

/**
 * Phase 2.1: this route holds no business rule and no Prisma query. It authenticates,
 * asks RBAC for a permission, validates the body, and hands the work to the service.
 */
const methods = ["GET", "POST", "PATCH", "DELETE"];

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
    // The owner flag drives owner-only rules; it must not follow the archive
    // permission, which a department manager now also holds for its own department.
    isOwner: isOwnerRole(user.role),
    canManage: can(user.role, "tasks.manage")
  };

  if (req.method === "GET") {
    const includeArchived = actor.isOwner && req.query.includeArchived === "true";
    const pager = page(req);
    const tasks = await taskService.list(actor, includeArchived, pager);
    return res.status(200).json({ tasks, count: tasks.length, limit: pager.limit, offset: pager.offset });
  }

  if (
    !(await requirePermission(
      req,
      res,
      user,
      "tasks.manage",
      // The matrix gives this permission to DEPARTMENT_MANAGER too, narrowed by the
      // visibility guard in task-service (own department only, 404 outside it).
      "Only the owner, a coordinator, or the manager of the task's department can manage tasks."
    ))
  )
    return;

  if (req.method === "DELETE") {
    if (
      !(await requirePermission(
        req,
        res,
        user,
        "tasks.archive",
        "Only the owner or the manager of the task's department can archive a task."
      ))
    )
      return;
    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) throw badRequest("A task id query parameter is required.");
    return res.status(200).json(await taskService.archive(actor, id));
  }

  if (req.method === "POST") {
    const input = parse(createTaskSchema, req.body);
    const task = await taskService.create(actor, input);
    return res.status(201).json({ task });
  }

  const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
  if (!id) throw badRequest("A task id query parameter is required.");
  const patch = parse(updateTaskSchema, req.body);
  const task = await taskService.update(actor, id, patch);
  return res.status(200).json({ task });
}

export default withRequest("tasks", handler);
