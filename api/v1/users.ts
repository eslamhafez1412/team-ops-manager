import type { VercelRequest, VercelResponse } from "@vercel/node";
import { isOwner, requireUser } from "../_lib/auth.js";
import { requirePermission } from "../_lib/rbac.js";
import { badRequest, conflict, notFound, withRequest } from "../_lib/http.js";
import { userRepository } from "../_lib/repositories/user-repository.js";
import { hashPassword } from "../_lib/password.js";
import { parse } from "../_lib/validate.js";
import { page } from "../_lib/pagination.js";
import { createUserSchema, updateUserSchema } from "../_lib/schemas.js";

/**
 * Phase 2.1: the route validates and authorises; every query goes through
 * userRepository, so no Prisma statement is written here.
 */
const assignableRoles = [
  "COORDINATOR",
  "AGENT",
  "REVIEWER",
  "AUDITOR",
  "DEPARTMENT_MANAGER",
  "MANAGER"
] as const;
type AssignableRole = (typeof assignableRoles)[number];
const ROLE_LIST = "COORDINATOR, AGENT, REVIEWER, AUDITOR, DEPARTMENT_MANAGER or MANAGER";
const methods = ["GET", "POST", "PATCH", "DELETE"];

type Body = Record<string, unknown>;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : null;
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

/**
 * Model C: the department a manager is scoped to. It must exist and be active, and
 * clearing it is allowed (the account then sees only what is assigned to it).
 */
async function departmentFrom(body: Body): Promise<string | null> {
  if (!Object.hasOwn(body, "departmentId")) return null;
  if (body.departmentId === null) return null;
  const id = text(body.departmentId, 128);
  if (!id) throw badRequest("departmentId must be a department id or null.");
  const department = await userRepository.activeDepartment(id);
  if (!department) throw badRequest("The selected department must exist and be active.");
  return department.id;
}

async function handler(req: VercelRequest, res: VercelResponse) {
  if (!methods.includes(req.method ?? "")) {
    res.setHeader("Allow", methods.join(", "));
    return res.status(405).json({ error: "Method not allowed." });
  }

  const user = await requireUser(req, res);
  if (!user) return;

  if (req.method === "GET") {
    if (
      !(await requirePermission(
        req,
        res,
        user,
        "users.read",
        "Only the owner or coordinator can list accounts."
      ))
    )
      return;
    const includeDeleted = isOwner(user.role) && req.query.includeDeleted === "true";
    const pager = page(req, { defaultSize: 100 });
    const users = await userRepository.list(includeDeleted, pager.take, pager.skip);
    return res.status(200).json({ users, count: users.length, limit: pager.limit, offset: pager.offset });
  }

  if (!(await requirePermission(req, res, user, "users.manage", "Only the owner can manage accounts.")))
    return;

  if (req.method === "DELETE") {
    const targetId = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!targetId) throw badRequest("A user id query parameter is required.");

    const target = await userRepository.findById(targetId);
    if (!target) throw notFound("User not found.");
    if (target.id === user.id || target.role === "OWNER") {
      throw conflict("The owner account cannot be deleted.", "FORBIDDEN");
    }

    if (userRepository.isDeletedEmail(target.email)) {
      const redacted = await userRepository.redactHistoricalIdentityFor(user.id, target.id);
      return res
        .status(200)
        .json({ deleted: true, id: target.id, alreadyDeleted: true, redactedEvents: redacted });
    }

    const pending = await userRepository.pendingApprovalsFor(target.id);
    if (pending.length > 0) {
      throw conflict(
        "This account is named on an approval request that is still waiting for a decision. Decide it before deleting the account.",
        "PENDING_APPROVAL",
        { pendingApprovalIds: pending.map((a) => a.id) }
      );
    }

    const erased = await userRepository.eraseWithAudit(user.id, target);
    return res
      .status(200)
      .json({ deleted: true, id: erased.row.id, user: erased.row, redactedEvents: erased.redactedEvents });
  }

  const body = (req.body ?? null) as Body | null;
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw badRequest("A JSON object body is required.");

  if (req.method === "POST") {
    parse(createUserSchema, body);
    const displayName = text(body.displayName, 120);
    const rawEmail = text(body.email, 254);
    const password = typeof body.password === "string" ? body.password : "";
    const role = typeof body.role === "string" ? body.role.trim().toUpperCase() : "";

    if (!displayName) throw badRequest("displayName is required and must be at most 120 characters.");
    if (!rawEmail || !isEmail(rawEmail)) throw badRequest("A valid email is required.");
    if (password.length < 8 || password.length > 200)
      throw badRequest("The initial password must be between 8 and 200 characters.");
    if (role === "OWNER") throw badRequest("The OWNER role cannot be assigned when creating an account.");
    if (!assignableRoles.includes(role as AssignableRole))
      throw badRequest(`role must be one of ${ROLE_LIST}.`);

    const email = rawEmail.toLowerCase();
    const existing = await userRepository.findByEmail(email);
    if (existing) throw conflict("An account with this email already exists.");

    const departmentId = await departmentFrom(body);

    const passwordHash = await hashPassword(password);
    const created = await userRepository.create(user.id, {
      displayName,
      email,
      role,
      passwordHash,
      departmentId
    });
    return res.status(201).json({ user: created });
  }

  const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
  if (!id) throw badRequest("A user id query parameter is required.");

  const before = await userRepository.findById(id);
  if (!before) throw notFound("User not found.");

  parse(updateUserSchema, body);
  const data: { role?: AssignableRole; active?: boolean; departmentId?: string | null } = {};
  if (Object.hasOwn(body, "role")) {
    const role = typeof body.role === "string" ? body.role.trim().toUpperCase() : "";
    if (role === "OWNER") throw badRequest("The OWNER role cannot be assigned. There is exactly one owner.");
    if (!assignableRoles.includes(role as AssignableRole))
      throw badRequest(`role must be one of ${ROLE_LIST}.`);
    data.role = role as AssignableRole;
  }
  if (Object.hasOwn(body, "active")) {
    if (typeof body.active !== "boolean") throw badRequest("active must be true or false.");
    data.active = body.active;
  }
  if (Object.hasOwn(body, "departmentId")) {
    data.departmentId = await departmentFrom(body);
  }
  if (Object.keys(data).length === 0) throw badRequest("Provide role, active or departmentId to update.");
  if (before.role === "OWNER") {
    throw conflict("The owner cannot change their own role or deactivate their own account.", "FORBIDDEN");
  }

  const updated = await userRepository.update(user.id, id, before, data);
  return res.status(200).json({ user: updated });
}

export default withRequest("users", handler);
