# Database

PostgreSQL through Prisma. The schema is in `prisma/schema.prisma`; every change lands
as a migration in `prisma/migrations/`.

## Entities

| Model | Purpose |
| --- | --- |
| `User` | Accounts, role, password hash, lockout counters, `tokenVersion` |
| `RefreshToken` | One row per issued refresh token; only the SHA-256 hash is stored |
| `Department` | Name, description, `isPrivate` |
| `Agent` | Provider, role, capabilities, connection status, department |
| `Task` | Assignee, deliverable, acceptance criteria, status, priority, due date, `version` |
| `ApprovalRequest` | One decision on a task: pending, approved or rejected |
| `AuditEvent` | Actor, action, entity, details, time |

## Conventions

- `version` on `Task` and `ApprovalRequest` is an optimistic lock: an update carries the
  version it read, and a mismatch is a `409` rather than a silent overwrite.
- Archive, never delete. `Task.archivedAt` keeps the audit trail readable.
- Enum values are part of the API contract (`TaskStatus`, `UserRole`, …). Adding a value
  is a migration; renaming one is a breaking change.
- The directory mirror tables (`db/directory-bridge/`) are deliberately outside Prisma:
  they belong to a restricted role and are managed by their own SQL.

## Commands

```bash
npx prisma validate
npx prisma generate
npx prisma migrate dev --name change_name   # local development
npx prisma migrate deploy                   # any deployed environment
```

Run migrations against the unpooled connection (`DATABASE_URL_UNPOOLED`); the pooled URL
is for the running API only.
