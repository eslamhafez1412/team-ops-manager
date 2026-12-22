import type { VercelRequest, VercelResponse } from "@vercel/node";
import { agentRepository } from "../_lib/repositories/agent-repository.js";
import { departmentRepository } from "../_lib/repositories/department-repository.js";
import { isOwner, requireUser } from "../_lib/auth.js";
import { requirePermission } from "../_lib/rbac.js";
import { ApiError, withRequest } from "../_lib/http.js";
import { parse } from "../_lib/validate.js";
import { page } from "../_lib/pagination.js";
import { createAgentSchema, updateAgentSchema } from "../_lib/schemas.js";

const statuses = ["PLANNED", "DISCONNECTED", "CONNECTED", "DISABLED"] as const;
type AgentStatus = (typeof statuses)[number];

type Body = Record<string, unknown>;

function readBody(value: unknown): Body | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Body) : null;
}

function textField(value: unknown, max = 120): string | null {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result.length > 0 && result.length <= max ? result : null;
}

async function handler(req: VercelRequest, res: VercelResponse) {
  const allowed = ["GET", "POST", "PATCH", "DELETE"];
  if (!allowed.includes(req.method ?? "")) {
    res.setHeader("Allow", allowed.join(", "));
    return res.status(405).json({ error: "Method not allowed." });
  }

  try {
    const user = await requireUser(req, res);
    if (!user) return;

    if (req.method === "GET") {
      // A private agent is the owner's alone: filtered here, not in the client.
      const pager = page(req, { defaultSize: 100 });
      const agents = await agentRepository.list(isOwner(user.role), pager.take, pager.skip);
      return res.status(200).json({ agents, limit: pager.limit, offset: pager.offset });
    }

    if (
      !(await requirePermission(
        req,
        res,
        user,
        "agents.manage",
        "Only the owner or a manager can change agent assignments."
      ))
    )
      return;

    const body = readBody(req.body);
    if (!body) return res.status(400).json({ error: "A JSON object body is required." });

    if (req.method === "POST") {
      parse(createAgentSchema, body);
      const name = textField(body.name);
      const provider = textField(body.provider);
      const role = textField(body.role);
      const departmentId = textField(body.departmentId, 128);
      const suppliedId = textField(body.id, 128);
      if (suppliedId !== null && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(suppliedId)) {
        return res
          .status(400)
          .json({ error: "id may contain only letters, digits, dashes and underscores." });
      }
      const id = suppliedId ?? crypto.randomUUID();

      if (!name || !provider || !role || !departmentId) {
        return res.status(400).json({ error: "name, provider, role, and departmentId are required." });
      }

      const department = await departmentRepository.findActive(departmentId);
      if (!department) return res.status(400).json({ error: "An active department is required." });

      const agent = await agentRepository.create(user.id, {
        id,
        name,
        provider,
        role,
        departmentId,
        status: "PLANNED",
        capabilities: []
      });
      return res.status(201).json({ agent });
    }

    const id = typeof req.query.id === "string" ? req.query.id.trim() : "";
    if (!id) return res.status(400).json({ error: "An agent id query parameter is required." });

    const before = await agentRepository.findById(id);
    if (!before) return res.status(404).json({ error: "Agent not found." });

    if (req.method === "PATCH") {
      parse(updateAgentSchema, body);
      const data: {
        name?: string;
        provider?: string;
        role?: string;
        departmentId?: string;
        status?: AgentStatus;
        isPrivate?: boolean;
      } = {};

      for (const field of ["name", "provider", "role"] as const) {
        if (Object.hasOwn(body, field)) {
          const value = textField(body[field]);
          if (!value)
            return res
              .status(400)
              .json({ error: field + " must be a non-empty string up to 120 characters." });
          data[field] = value;
        }
      }

      if (Object.hasOwn(body, "departmentId")) {
        const departmentId = textField(body.departmentId, 128);
        if (!departmentId) return res.status(400).json({ error: "departmentId is invalid." });
        const department = await departmentRepository.findActive(departmentId);
        if (!department) return res.status(400).json({ error: "An active department is required." });
        if (departmentId !== before.departmentId) {
          const openTasks = await agentRepository.openTaskCount(id);
          if (openTasks > 0) {
            return res.status(409).json({
              error: "This agent has open tasks. Finish or reassign them before changing its department."
            });
          }
        }
        data.departmentId = departmentId;
      }

      if (Object.hasOwn(body, "status")) {
        if (typeof body.status !== "string" || !statuses.includes(body.status as AgentStatus)) {
          return res.status(400).json({ error: "status is invalid." });
        }
        data.status = body.status as AgentStatus;
      }

      // Owner-only control: a private agent is hidden from every other member.
      if (Object.hasOwn(body, "isPrivate")) {
        if (typeof body.isPrivate !== "boolean") {
          return res.status(400).json({ error: "isPrivate must be true or false." });
        }
        data.isPrivate = body.isPrivate;
      }

      if (Object.keys(data).length === 0) {
        return res.status(400).json({ error: "Provide at least one supported field to update." });
      }

      const updated = await agentRepository.update(user.id, id, before, data);
      return res.status(200).json({ agent: updated });
    }

    if (req.method === "DELETE") {
      if (before.status === "DISABLED") return res.status(200).json({ disabled: true, id });
      const openTasks = await agentRepository.openTaskCount(id);
      if (openTasks > 0) {
        return res
          .status(409)
          .json({ error: "This agent has open tasks. Finish or reassign them before disabling it." });
      }
      await agentRepository.disable(user.id, id, before.status);
      return res.status(200).json({ disabled: true, id });
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return res.status(500).json({ error: "The agent request could not be completed." });
  }
}

export default withRequest("agents", handler);
