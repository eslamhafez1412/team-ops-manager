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

## Model C — assignment, visibility and accountability

A task is assigned to a person, to an agent, or to both. The shape decides who executes
it, who follows up, and who may see it. The rule is written once as pure functions in
`src/core/task-visibility.ts` and unit-tested in `tests/visibility.test.mjs`; the API
translates the same rule into a query filter, and `tests/assignment.test.mjs` checks it
over HTTP.

| Shape | `assigneeAgentId` | `assignedUserId` | Executes | Follow-up | Visible to |
| --- | --- | --- | --- | --- | --- |
| Human task | — | set | the person | the same person | OWNER, the department manager, the assignee, REVIEWER/AUDITOR (audit scope) |
| Agent task | set | — | the agent | the department manager (OWNER when the department has none) | OWNER, COORDINATOR, the agent's department manager, AUDITOR (read) |
| Hybrid task | set | set | the agent | the assigned person | OWNER, COORDINATOR, the department manager, the assigned person, REVIEWER/AUDITOR |
| No assignee | — | — | — | — | refused at creation with `400` |

Rules that follow from the table:

- **Department manager** means an account whose `User.departmentId` is the task's
  department (migration `20261222190000_model_c_assignment`). An account that manages no
  department falls back to "only what is assigned to me", never to everything.
- **COORDINATOR does not see human-only tasks.** A task that belongs to one person is that
  person's and their department's; it is not part of the coordination queue. Agent and
  hybrid tasks are.
- **REVIEWER and AUDITOR read everything and write nothing** — they hold no
  `tasks.manage` or `tasks.archive`.
- **Rule 5, agent-only work needs a human path to closure.** A task created with an agent
  and no person gets `ownerApprovalRequired = true`, so it passes
  `approvals.request` → `approvals.decide` before it can close. Add a person and the task
  keeps whatever the caller asked for.
- **`MANAGER`** (agent management) has no implicit task visibility: it sees what is
  assigned to it.
- Visibility scopes the read. `POST`/`PATCH`/`DELETE` on a task stay with `tasks.manage`
  and `tasks.archive`, so a coordinator can still act on a task they cannot list.
