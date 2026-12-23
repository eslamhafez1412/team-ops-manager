import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireUser } from "./_lib/auth.js";
import { requirePermission } from "./_lib/rbac.js";
import { withRequest } from "./_lib/http.js";
import { PERMISSION_MATRIX } from "./_lib/rbac.js";

/**
 * Phase 4.1: the contract, served by the server itself. The Android client and the
 * contract test both read this, so a route that is added or gated differently shows up
 * here rather than in a wiki that drifts.
 */
const errorSchema = {
  type: "object",
  required: ["code", "message", "requestId"],
  properties: {
    code: { type: "string" },
    message: { type: "string" },
    error: { type: "string" },
    requestId: { type: "string" }
  }
};

const listParams = [
  { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200 } },
  { name: "offset", in: "query", schema: { type: "integer", minimum: 0 } }
];

/**
 * A documented path. `permission` is null when the route names no permission: the
 * health check, the auth endpoints, `/me`, and the two list routes whose access is
 * decided per row in the service rather than by the matrix (`/departments` and the
 * directory mirror). A per-method gate below still records its own permission.
 */
function path(summary: string, permission: string | null, methods: Record<string, unknown>) {
  const gateFields = permission
    ? {
        "x-permission": permission,
        "x-roles": PERMISSION_MATRIX[permission as keyof typeof PERMISSION_MATRIX] ?? []
      }
    : {};
  return {
    summary,
    ...gateFields,
    ...methods
  };
}

/**
 * One gate for one operation. A path whose methods are guarded by different permissions
 * (departments: read for every role, create and delete for the owner, update for the
 * manager of that department) records each gate where it belongs.
 */
function gate(permission: keyof typeof PERMISSION_MATRIX, operation: Record<string, unknown>) {
  return {
    ...operation,
    "x-permission": permission,
    "x-roles": PERMISSION_MATRIX[permission] ?? []
  };
}

export const spec = {
  openapi: "3.0.3",
  info: {
    title: "Team Ops Manager API",
    version: "1.1.0",
    description:
      "Phase 1-4: short-lived access tokens with rotating refresh tokens, a central RBAC matrix, optimistic locking on tasks and approvals, unified errors with a requestId, and paged lists."
  },
  servers: [{ url: "https://api.example.com" }],
  components: {
    securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
    schemas: {
      Error: errorSchema,
      Session: {
        type: "object",
        required: ["token", "expiresAt", "refreshToken"],
        properties: {
          token: { type: "string" },
          tokenType: { type: "string" },
          expiresAt: { type: "string", format: "date-time" },
          refreshToken: { type: "string" },
          refreshExpiresAt: { type: "string", format: "date-time" }
        }
      }
    }
  },
  paths: {
    "/api/health": path("Service health", null, {
      get: { summary: "Health", security: [], responses: { "200": { description: "available" } } }
    }),
    "/api/v1/auth/login": path("Sign in", null, {
      post: {
        summary: "Email and password in, access + refresh out",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["email", "password"],
                properties: { email: { type: "string" }, password: { type: "string" } }
              }
            }
          }
        },
        responses: {
          "200": {
            description: "session",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Session" } } }
          },
          "401": {
            description: "wrong credentials",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
          },
          "429": { description: "rate limited" }
        }
      }
    }),
    "/api/v1/auth/refresh": path("Rotate a session", null, {
      post: {
        summary: "Exchange a refresh token for a new pair",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["refreshToken"],
                properties: { refreshToken: { type: "string" } }
              }
            }
          }
        },
        responses: { "200": { description: "rotated" }, "401": { description: "expired, reused or unknown" } }
      }
    }),
    "/api/v1/auth/logout": path("Revoke a session", null, {
      post: {
        summary: "Revoke the refresh token",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["refreshToken"],
                properties: { refreshToken: { type: "string" } }
              }
            }
          }
        },
        responses: { "200": { description: "revoked" } }
      }
    }),
    "/api/v1/auth/change-password": path("Change a password", null, {
      post: {
        summary: "Change the password, revoke every session, return a fresh pair",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["currentPassword", "newPassword"],
                properties: {
                  currentPassword: { type: "string" },
                  newPassword: { type: "string", minLength: 10 }
                }
              }
            }
          }
        },
        responses: {
          "200": { description: "changed" },
          "400": { description: "weak or repeated password" },
          "401": { description: "wrong current password" }
        }
      }
    }),
    "/api/v1/me": path("The signed-in account", null, {
      get: {
        summary: "Who am I",
        responses: { "200": { description: "user" }, "401": { description: "no session" } }
      }
    }),
    "/api/v1/users": path("Accounts", "users.manage", {
      get: {
        summary: "List accounts",
        parameters: listParams,
        responses: { "200": { description: "users" }, "403": { description: "not the owner" } }
      },
      post: {
        summary: "Create an account",
        responses: {
          "201": { description: "created" },
          "400": { description: "invalid body" },
          "409": { description: "email exists" }
        }
      },
      patch: {
        summary: "Change role or active",
        parameters: [{ name: "id", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "updated" } }
      },
      delete: {
        summary: "Erase an account (identity removed, audit kept)",
        parameters: [{ name: "id", in: "query", required: true, schema: { type: "string" } }],
        responses: {
          "200": { description: "erased" },
          "409": { description: "pending approval names the account" }
        }
      }
    }),
    "/api/v1/audit": path("The audit log", "audit.read", {
      get: {
        summary: "List audit events",
        parameters: [
          ...listParams,
          { name: "taskId", in: "query", schema: { type: "string" } },
          { name: "entityType", in: "query", schema: { type: "string" } }
        ],
        responses: { "200": { description: "events" }, "403": { description: "not allowed" } }
      }
    }),
    "/api/v1/departments": path("Departments", null, {
      get: { summary: "List departments", responses: { "200": { description: "departments" } } },
      post: gate("departments.create", {
        summary: "Create a department",
        responses: { "201": { description: "created" }, "400": { description: "invalid body" } }
      }),
      patch: gate("departments.update", {
        summary: "Update a department",
        parameters: [{ name: "id", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "updated" } }
      }),
      delete: gate("departments.delete", {
        summary: "Archive a department",
        parameters: [{ name: "id", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "archived" } }
      })
    }),
    "/api/v1/agents": path("Agents", "agents.manage", {
      get: {
        summary: "List agents",
        parameters: listParams,
        responses: { "200": { description: "agents" } }
      },
      post: {
        summary: "Create an agent",
        responses: { "201": { description: "created" }, "400": { description: "invalid body" } }
      },
      patch: {
        summary: "Update an agent",
        parameters: [{ name: "id", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "updated" }, "409": { description: "open tasks" } }
      },
      delete: {
        summary: "Disable an agent",
        parameters: [{ name: "id", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "disabled" }, "409": { description: "open tasks" } }
      }
    }),
    "/api/v1/tasks": path("Tasks", "tasks.manage", {
      get: {
        summary: "List tasks (a non-manager only sees their own)",
        parameters: [...listParams, { name: "includeArchived", in: "query", schema: { type: "boolean" } }],
        responses: { "200": { description: "tasks" } }
      },
      post: {
        summary: "Create a task",
        responses: { "201": { description: "created" }, "400": { description: "invalid body" } }
      },
      patch: {
        summary: "Change a task",
        parameters: [{ name: "id", in: "query", required: true, schema: { type: "string" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  version: {
                    type: "integer",
                    description: "the version the caller read; a stale one is refused with 409"
                  },
                  status: { type: "string", enum: ["NEW", "IN_PROGRESS", "REVIEW", "COMPLETED", "BLOCKED"] },
                  evidence: { type: "array", items: { type: "string" } }
                }
              }
            }
          }
        },
        responses: {
          "200": { description: "updated" },
          "409": {
            description: "VERSION_CONFLICT or a refused transition",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } }
          }
        }
      },
      delete: {
        summary: "Archive a task (owner only)",
        parameters: [{ name: "id", in: "query", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "archived" }, "409": { description: "pending approval" } }
      }
    }),
    "/api/v1/approvals": path("Approval requests", "approvals.request", {
      get: {
        summary: "List approvals with a pending counter",
        parameters: [...listParams, { name: "taskId", in: "query", schema: { type: "string" } }],
        responses: { "200": { description: "approvals" } }
      },
      post: {
        summary: "Request an approval",
        responses: { "201": { description: "created" }, "409": { description: "one is already pending" } }
      },
      patch: {
        summary: "Decide (owner only)",
        parameters: [{ name: "id", in: "query", required: true, schema: { type: "string" } }],
        responses: {
          "200": { description: "decided" },
          "409": { description: "already decided or a stale version" }
        }
      }
    }),
    "/api/v1/integration/directory": path("The office mirror", null, {
      get: { summary: "Read the office snapshot", responses: { "200": { description: "office" } } },
      post: { summary: "Pull a fresh snapshot", responses: { "200": { description: "synced" } } }
    })
  }
};

async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed." });
  }
  const user = await requireUser(req, res);
  if (!user) return;
  if (
    !(await requirePermission(
      req,
      res,
      user,
      "audit.read",
      "Only the owner or an auditor can read the API contract."
    ))
  )
    return;
  return res.status(200).json(spec);
}

export default withRequest("openapi", handler);
