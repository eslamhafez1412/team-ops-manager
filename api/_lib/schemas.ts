import { z } from "zod";

/**
 * Phase 2.2: the request shapes, in one place. Every route parses its body through
 * one of these before it touches the database.
 */
export const loginSchema = z.object({
  email: z.string().trim().min(3).max(254).email(),
  password: z.string().min(1).max(200)
});

export const refreshSchema = z.object({
  refreshToken: z.string().trim().min(10).max(500)
});

/**
 * One policy for a password, wherever it is set: at least 10 characters, with a letter
 * and a digit. Creating an account and changing a password both go through it, and the
 * UI states the same rule.
 */
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z
    .string()
    .min(10)
    .max(200)
    .refine((value) => /[A-Za-z]/.test(value), { message: "Password needs a letter." })
    .refine((value) => /[0-9]/.test(value), { message: "Password needs a digit." })
});

const statusEnum = z.enum(["NEW", "IN_PROGRESS", "REVIEW", "COMPLETED", "BLOCKED"]);
const priorityEnum = z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]);

export const createTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    departmentId: z.string().trim().min(1).max(128),
    // Model C: an agent is optional, a person is optional, at least one is required.
    assigneeAgentId: z.string().trim().min(1).max(128).nullable().optional(),
    deliverable: z.string().trim().min(1).max(1000),
    acceptanceCriteria: z.array(z.string().trim().min(1).max(500)).min(1).max(30),
    evidence: z.array(z.string().trim().min(1).max(500)).max(30).optional(),
    description: z.string().trim().max(4000).nullable().optional(),
    priority: priorityEnum.optional(),
    assignedUserId: z.string().trim().min(1).max(128).nullable().optional(),
    dueAt: z.string().datetime().nullable().optional(),
    ownerApprovalRequired: z.boolean().optional()
  })
  .refine((value) => Boolean(value.assigneeAgentId) || Boolean(value.assignedUserId), {
    message: "A task needs an assignee: a person, an agent, or both.",
    path: ["assignedUserId"]
  });

export const updateTaskSchema = z.object({
  version: z.number().int().min(0).optional(),
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  priority: priorityEnum.optional(),
  dueAt: z.string().datetime().nullable().optional(),
  assignedUserId: z.string().trim().min(1).max(128).nullable().optional(),
  deliverable: z.string().trim().min(1).max(1000).optional(),
  acceptanceCriteria: z.array(z.string().trim().min(1).max(500)).min(1).max(30).optional(),
  evidence: z.array(z.string().trim().min(1).max(500)).max(30).optional(),
  status: statusEnum.optional()
});

export const createApprovalSchema = z.object({
  taskId: z.string().trim().min(1).max(128),
  reason: z.string().trim().min(1).max(1000)
});

export const decideApprovalSchema = z.object({
  version: z.number().int().min(0).optional(),
  approved: z.boolean(),
  decisionNote: z.string().trim().min(1).max(1000)
});

export const createUserSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
  email: z.string().trim().max(254).email(),
  role: z.string().trim().min(1).max(40),
  password: z
    .string()
    .min(10)
    .max(200)
    .refine((value) => /[A-Za-z]/.test(value), { message: "Password needs a letter." })
    .refine((value) => /[0-9]/.test(value), { message: "Password needs a digit." }),
  // Model C: the department a manager manages. Only DEPARTMENT_MANAGER uses it for scoping.
  departmentId: z.string().trim().min(1).max(128).nullable().optional()
});

export const updateUserSchema = z.object({
  role: z.string().trim().min(1).max(40).optional(),
  active: z.boolean().optional(),
  departmentId: z.string().trim().min(1).max(128).nullable().optional()
});

export const createDepartmentSchema = z.object({
  nameAr: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).nullable().optional()
});

export const updateDepartmentSchema = z.object({
  nameAr: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  isPrivate: z.boolean().optional()
});

export const createAgentSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(120),
  provider: z.string().trim().min(1).max(120),
  role: z.string().trim().min(1).max(120),
  departmentId: z.string().trim().min(1).max(128)
});

export const updateAgentSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  provider: z.string().trim().min(1).max(120).optional(),
  role: z.string().trim().min(1).max(120).optional(),
  departmentId: z.string().trim().min(1).max(128).optional(),
  status: z.enum(["PLANNED", "DISCONNECTED", "CONNECTED", "DISABLED"]).optional(),
  isPrivate: z.boolean().optional()
});
