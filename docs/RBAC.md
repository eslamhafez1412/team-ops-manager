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
| `POST /api/v1/departments` | `departments.create` | OWNER |
| `PATCH /api/v1/departments` | `departments.update` | OWNER, DEPARTMENT_MANAGER (own department only) |
| `DELETE /api/v1/departments` | `departments.delete` | OWNER |
| `GET /api/v1/agents` | `agents.read` | every role |
| `POST/PATCH/DELETE /api/v1/agents` | `agents.manage` | OWNER, MANAGER |
| `GET /api/v1/tasks` | `tasks.read` | every role (a non-manager only sees their own tasks) |
| `POST/PATCH /api/v1/tasks` | `tasks.manage` | OWNER, COORDINATOR, DEPARTMENT_MANAGER (own department only) |
| `DELETE /api/v1/tasks` (archive) | `tasks.archive` | OWNER, DEPARTMENT_MANAGER (own department only) |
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
| `/api/v1/departments` | `departments.create`, `departments.update`, `departments.delete` | OWNER (create/delete); OWNER and the manager of that department (update) |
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
| Human task | — | set | the person | the same person | OWNER, COORDINATOR, the department manager, the assignee, REVIEWER of that department, AUDITOR |
| Agent task | set | — | the agent | the department manager (OWNER when the department has none) | OWNER, COORDINATOR, the agent's department manager, AUDITOR, REVIEWER of that department |
| Hybrid task | set | set | the agent | the assigned person | OWNER, COORDINATOR, the department manager, the assigned person, REVIEWER of that department, AUDITOR |
| No assignee | — | — | — | — | refused at creation with `400` |

Rules that follow from the table:

- **One department per manager (v1.0.0).** "Department manager" means an account whose
  `User.departmentId` is the task's department (migration
  `20261222190000_model_c_assignment`). If a manager ever needs several departments, that
  column becomes a join table; nothing else changes. An account that manages no department
  falls back to "only what is assigned to me", never to everything.
- **COORDINATOR sees every task**, human and agent alike: coordination needs both.
- **AUDITOR sees everything, read-only.** It holds no `tasks.manage` or `tasks.archive`.
- **REVIEWER sees the tasks of their own department, plus anything in `REVIEW`** from any
  department — that is the queue it is named for. A reviewer with no department sees only
  the review queue.
- **Rule 5 stays broad for v1.0.0.** Any task with an agent and no human assignee is created
  with `ownerApprovalRequired = true`, so it passes `approvals.request` → `approvals.decide`
  before it can close. Narrowing that to "external actions only" needs a column on `Agent`,
  because `requires_owner_approval_for_external_actions` lives in `config/agents.json` and
  is not stored per agent.
- **`MANAGER`** (agent management) has no implicit task visibility: it sees what is
  assigned to it.
- **A department manager manages tasks inside their department.** `DEPARTMENT_MANAGER`
  holds `tasks.manage` and `tasks.archive`, and the visibility rule is what narrows it:
  `PATCH /api/v1/tasks?id=…` and `DELETE /api/v1/tasks?id=…` load the task, apply the same
  rule the list applies, and answer `404 Task not found.` for a task outside the manager's
  department — `404` rather than `403` so the answer does not confirm that the task exists.
  The attempt is written to the audit log as `authz.denied` with `operation`
  (`task.update` or `task.archive`). Reading and writing therefore share one scope.
- **`isOwner` means the OWNER role**, not "may archive". Once a department manager holds
  `tasks.archive`, deriving the owner flag from that permission would have handed them the
  owner-only rules (acceptance criteria, evidence, approval transitions). `api/v1/tasks.ts`
  now asks `isOwner(user.role)`.
- **A department manager edits one department, not the organization.** `PATCH
  /api/v1/departments?id=…` is refused with `404 Department not found.` when the id is not
  the manager's own department, so the answer does not confirm that another department
  exists. Creating and deleting departments is the owner's, because both change the shape
  of the organization rather than its contents.
- **Approvals are read through the same rule as tasks.** A reader who cannot see a task
  cannot see the requests made about it; reading a request grants nothing, and deciding is
  still OWNER only.
- **A finished task takes no approval.** Requesting one on a `COMPLETED` or archived task
  answers `409`, and the decision re-checks the task state, so a decision cannot land on a
  task that closed while it was pending.
- **The manager's department is set on the account**: `POST /api/v1/users` and
  `PATCH /api/v1/users?id=…` accept `departmentId` (it must be an active department, and
  `null` clears it). An account with no department manages nothing.
