import type { VercelRequest, VercelResponse } from "@vercel/node";
import { departmentRepository } from "../_lib/repositories/department-repository.js";
import { isOwner, requireUser } from "../_lib/auth.js";
import { requirePermission } from "../_lib/rbac.js";
import { ApiError, notFound, withRequest } from "../_lib/http.js";
import { parse } from "../_lib/validate.js";
import { createDepartmentSchema, updateDepartmentSchema } from "../_lib/schemas.js";

type Body = Record<string, unknown>;

function getId(value: string | string[] | undefined): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function readBody(value: unknown): Body | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Body) : null;
}

async function handler(req: VercelRequest, res: VercelResponse) {
  const allowedMethods = ["GET", "POST", "PATCH", "DELETE"];
  if (!allowedMethods.includes(req.method ?? "")) {
    res.setHeader("Allow", allowedMethods.join(", "));
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const user = await requireUser(req, res);
    if (!user) return;

    if (req.method === "GET") {
      const departments = await departmentRepository.list(isOwner(user.role));
      return res.status(200).json({ departments });
    }

    const permission =
      req.method === "POST"
        ? ("departments.create" as const)
        : req.method === "DELETE"
          ? ("departments.delete" as const)
          : ("departments.update" as const);
    const refusal =
      permission === "departments.create"
        ? "Only the owner can create a department."
        : permission === "departments.delete"
          ? "Only the owner can delete a department."
          : "Only the owner or the department manager of that department can change it.";
    if (!(await requirePermission(req, res, user, permission, refusal))) return;

    // A department manager edits their own department and nothing else. 404 rather than
    // 403, so the answer does not confirm that another department exists.
    if (permission === "departments.update" && !isOwner(user.role)) {
      const target = getId(req.query.id);
      if (!target || target !== user.departmentId) throw notFound("Department not found.");
    }

    const body = readBody(req.body);
    if (!body) return res.status(400).json({ error: "A JSON object body is required." });

    if (req.method === "POST") {
      const parsed = parse(createDepartmentSchema, body);
      const nameAr = parsed.nameAr;
      const description = parsed.description ?? null;
      if (!nameAr || nameAr.length > 120) {
        return res.status(400).json({ error: "nameAr is required and must be at most 120 characters." });
      }

      const department = await departmentRepository.create(user.id, {
        nameAr,
        description: description || null
      });
      return res.status(201).json({ department });
    }

    const id = getId(req.query.id);
    if (!id) return res.status(400).json({ error: "A department id query parameter is required." });

    const before = await departmentRepository.findById(id);
    if (!before) return res.status(404).json({ error: "Department not found." });

    if (req.method === "PATCH") {
      parse(updateDepartmentSchema, body);
      const data: { nameAr?: string; description?: string | null; isPrivate?: boolean } = {};
      if (Object.hasOwn(body, "nameAr")) {
        if (typeof body.nameAr !== "string" || !body.nameAr.trim() || body.nameAr.trim().length > 120) {
          return res.status(400).json({ error: "nameAr must be a non-empty string up to 120 characters." });
        }
        data.nameAr = body.nameAr.trim();
      }
      if (Object.hasOwn(body, "description")) {
        if (body.description !== null && typeof body.description !== "string") {
          return res.status(400).json({ error: "description must be a string or null." });
        }
        data.description = typeof body.description === "string" ? body.description.trim() || null : null;
      }
      // Owner-only control: a private department and its agents are hidden from everyone else.
      if (Object.hasOwn(body, "isPrivate")) {
        if (typeof body.isPrivate !== "boolean") {
          return res.status(400).json({ error: "isPrivate must be true or false." });
        }
        data.isPrivate = body.isPrivate;
      }
      if (Object.keys(data).length === 0) {
        return res.status(400).json({ error: "Provide nameAr, description or isPrivate to update." });
      }

      const department = await departmentRepository.update(user.id, id, before, data);
      return res.status(200).json({ department });
    }

    if (req.method === "DELETE") {
      if (!before.active) return res.status(200).json({ archived: true });
      await departmentRepository.archive(user.id, id, before.nameAr);
      return res.status(200).json({ archived: true, id });
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return res.status(500).json({ error: "The department request could not be completed." });
  }
}

export default withRequest("departments", handler);
