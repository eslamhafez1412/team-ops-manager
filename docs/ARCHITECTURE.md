# Architecture

The diagrams live in [the README](../README.md); this file records the decisions behind them.

## Layers

| Layer | Lives in | Owns |
| --- | --- | --- |
| Clients | `android/`, `public/` | Presentation and a local cache. Never the authority. |
| HTTP | `api/*.ts`, `src/server.ts` | Routing, request id, security headers, JSON limits. |
| Authentication | `api/_lib/auth.ts`, `tokens.ts`, `refresh.ts` | Who is calling, and whether the session is still valid. |
| Authorization | `api/_lib/rbac.ts` | One matrix: route → permission → roles. |
| Domain | `src/core/`, `api/_lib/services/` | Task workflow, approval policy, transitions. |
| Persistence | `prisma/`, `api/_lib/repositories/` | PostgreSQL through Prisma, see [DATABASE.md](DATABASE.md); no SQL in handlers. |
| Audit | `api/_lib/logger.ts`, `AuditEvent` | Every write and every refusal, with actor and time. |

## Trust model

- A registered agent record describes an intended role. It is not proof that the agent
  is connected; the default status is `PLANNED` and the UI shows it that way.
- Every request is authorized on the server. The Android app can render from its local
  database, but it never decides what the user may do.
- Refusals are audited (`authz.denied`) even when the request itself fails.
- Assignment is a shape, not a flag: a task belongs to a person, an agent, or both, and
  that shape decides who executes it, who follows up and who can see it (Model C, see
  [RBAC.md](RBAC.md#model-c--assignment-visibility-and-accountability)).
- The directory mirror is read-only and uses a role denied every manager table, so a
  bug in the connector cannot write to the manager's own data.

## Deliberate omissions

No third-party identity provider, no message queue, no background worker fleet. A single
Postgres instance and a serverless function surface are enough for a team-sized workload,
and they keep the whole system readable. Add the pieces when a measured limit demands it,
not before.
