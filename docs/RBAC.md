# RBAC — the permission matrix (Phase 1.2)

Every API route asks `requirePermission(req, res, user, "<permission>")` from
`api/_lib/rbac.ts` before it does anything. There is no inline role test left in a
handler, so the whole matrix is this one table and a new route cannot be added
without naming a permission.

A refused request answers `403` with `{ error, permission }` and writes an
`authz.denied` row to the audit log (actor, role, permission, method, path). If the
audit write itself fails the refusal still stands.

| Route | Permission | Roles allowed |
| --- | --- | --- |
| `GET /api/v1/me` | `me.read` | every role |
| `GET /api/v1/users` | `users.read` | OWNER |
| `POST/PATCH/DELETE /api/v1/users` | `users.manage` | OWNER |
| `GET /api/v1/audit` | `audit.read` | OWNER, AUDITOR |
| `GET /api/v1/departments` | `departments.read` | every role |
| `POST/PATCH/DELETE /api/v1/departments` | `departments.manage` | OWNER, DEPARTMENT_MANAGER |
| `GET /api/v1/agents` | `agents.read` | every role |
| `POST/PATCH/DELETE /api/v1/agents` | `agents.manage` | OWNER, MANAGER |
| `GET /api/v1/tasks` | `tasks.read` | every role (a non-manager only sees their own tasks) |
| `POST/PATCH /api/v1/tasks` | `tasks.manage` | OWNER, COORDINATOR |
| `DELETE /api/v1/tasks` (archive) | `tasks.archive` | OWNER |
| `GET /api/v1/approvals` | `approvals.read` | every role (scoped to the caller) |
| `POST /api/v1/approvals` | `approvals.request` | OWNER, COORDINATOR |
| `PATCH /api/v1/approvals` (decide) | `approvals.decide` | OWNER |
| `GET /api/v1/integration/directory` | `directory.read` | every role |
| `POST /api/v1/integration/directory` (sync) | `directory.sync` | OWNER, COORDINATOR |


## The four gates, exactly as the plan writes them

| Gate | Permission | Roles |
| --- | --- | --- |
| `/api/v1/users` | `users.read`, `users.manage` | OWNER |
| `/api/v1/audit` | `audit.read` | OWNER, AUDITOR |
| `/api/v1/departments` | `departments.manage` | OWNER, DEPARTMENT_MANAGER |
| `/api/v1/agents` | `agents.manage` | OWNER, MANAGER |

`AUDITOR`, `DEPARTMENT_MANAGER` and `MANAGER` were added to the `UserRole` enum
(migration `20261222010000_plan_roles`) and are assignable when an account is created.
The four original roles are unchanged.

Consequence worth knowing: reading `/api/v1/users` and `/api/v1/audit` used to be open to
COORDINATOR. The matrix above is the plan's literal wording, so those two reads are now
OWNER (+AUDITOR for the log) only.
