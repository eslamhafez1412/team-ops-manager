# Team Ops Manager

[العربية](README.ar.md) · **English**

[![Core checks](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/core-checks.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/core-checks.yml)
[![Android CI](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/android.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/android.yml)
[![Integration](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/integration.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/integration.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](package.json)

**Maintainer:** Eslam Hafez

A small self-hosted operations manager for a team that mixes people and AI agents: departments, tasks with exactly one owner, approvals, an audit trail, a permission matrix, and an Android app that keeps working offline.

It is not a framework and not a product. It is the architecture I keep reaching for when a team needs something more accountable than a shared spreadsheet, cleaned up as a starter you can read in an hour.

---

## What it does

- **Departments and agents.** A department holds people and agents. An agent is a record with a provider, a role, capabilities and a connection status; registering an agent does not pretend it is connected, and the UI says so.
- **Tasks.** One assignee, a deliverable, acceptance criteria, priority and due date. Status moves through `NEW → IN_PROGRESS → REVIEW → COMPLETED`, with `BLOCKED` reachable from anywhere. Every update carries a `version` field, so two writers cannot silently overwrite each other.
- **Approvals.** A task can require the owner's approval. Requesting and deciding are separate permissions, and a decision writes an audit event.
- **Audit log.** Every write records actor, action, entity, before/after details and time. Every refused request records `authz.denied` with the role and the permission it lacked.
- **Authentication.** Local accounts only. scrypt password hashes, HS256 access tokens, rotating refresh tokens where only the SHA-256 hash is stored, replay detection that revokes every live token for the account, and a 15-minute lockout after five failed attempts.
- **RBAC.** One permission matrix in `api/_lib/rbac.ts`. Handlers cannot run without naming a permission, so the matrix is the whole authorization story.
- **Offline Android.** The app reads and writes a local Room database and queues mutations in WorkManager, so a phone with no signal still works and syncs later.
- **Directory mirror (optional).** A connector pulls a read-only snapshot from an external office system into mirror tables, using a database role that is explicitly denied every table of the manager itself.

## Architecture

```mermaid
flowchart TB
  subgraph Clients
    A["Android app<br/>Kotlin · Compose · Room · WorkManager"]
    B["Web UI<br/>public/index.html"]
  end
  subgraph API["API (Express handlers, serverless)"]
    C["HTTP layer<br/>request id · security headers"]
    D["Authentication<br/>access + refresh tokens"]
    E["RBAC<br/>permission matrix"]
    F["Domain services<br/>tasks · approvals · audit"]
    G["Directory sync<br/>read-only mirror"]
  end
  H[("PostgreSQL<br/>Prisma migrations")]
  I["External directory<br/>HTTP snapshot"]
  A -->|"HTTPS · Bearer"| C
  B -->|"HTTPS · Bearer"| C
  C --> D --> E --> F --> H
  G --> H
  I --> G
```

Four layers: a client that never touches the database, an HTTP layer that only knows about requests, an authorization layer that runs before any handler, and domain services that own the rules.

Sign-in is locked after five wrong passwords for 15 minutes. A locked account answers the
same generic `401` as a wrong password to anyone who does not already know the password;
only a caller who supplies the correct one is told `429 LOCKED`. When the lock expires the
counter starts over, so one more mistake does not lock the account again. The burst
limiter in front of it keys on the connection's address, not on `X-Forwarded-For`.

## Authentication flow

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant A as API
  participant D as Database
  C->>A: POST /api/v1/auth/login {email, password}
  A->>D: load user, verify scrypt hash
  A-->>C: access token (15–30 min) + refresh token (30 days)
  C->>A: GET /api/v1/tasks · Authorization: Bearer …
  A->>A: verify signature, load user, check permission
  A-->>C: 200
  Note over C,A: access token expired
  C->>A: POST /api/v1/auth/refresh {refreshToken}
  A->>D: look up token hash, rotate it
  A-->>C: new access token + new refresh token
  Note over A,D: replaying a revoked refresh token revokes every live token for that account
  C->>A: POST /api/v1/auth/logout {refreshToken}
  A->>D: mark revoked
  A-->>C: 204
```

## Authorization (RBAC)

```mermaid
flowchart TD
  R[Request] --> T{"Valid bearer token?"}
  T -- no --> X1["401"]
  T -- yes --> U{"User active<br/>and token version current?"}
  U -- no --> X2["401"]
  U -- yes --> P{"Permission granted<br/>for this route?"}
  P -- no --> X3["403 + authz.denied audit row"]
  P -- yes --> H[Handler runs]
  H --> AU["Audit event written"]
```

The matrix itself is in [docs/RBAC.md](docs/RBAC.md): route → permission → roles.

## Offline sync (Android)

```mermaid
sequenceDiagram
  autonumber
  participant UI as Compose UI
  participant VM as ViewModel
  participant R as Room
  participant W as WorkManager
  participant A as API
  UI->>VM: user action
  VM->>R: write local row (pending)
  R-->>UI: Flow emission, screen updates
  W->>A: POST queued operation
  A-->>W: server state (or 409 on a version clash)
  W->>R: mark synced / keep the conflict for review
  R-->>UI: Flow emission
```

The device is a cache with a queue, never the source of authority: permissions are checked on the server for every request, and the app shows the server's answer once it arrives.

**Signing out deletes the cache and the queue.** Changes that have not synced yet are lost
with them, on purpose: the next account on the phone must not inherit the previous
account's tasks, and it must not replay its queued changes as its own. Sync before you sign
out if a change matters.

## Screenshots

<p align="center">
  <img src="docs/screenshots/office-phone.png" width="230" alt="Directory mirror screen">
  <img src="docs/screenshots/task-detail.png" width="230" alt="Task detail with the status controls">
  <img src="docs/screenshots/agents-full.png" width="230" alt="Agents per department">
</p>

<p align="center"><sub>Drawn by the app's own screenshot test in CI, with the starter's sample data.</sub></p>

## Screens

| Screen | What it shows |
| --- | --- |
| Overview | Counts, pending approvals, recent activity |
| Tasks | Board and list, status controls, task detail with evidence |
| Directory | Read-only mirror of the external office: members, tasks, last sync revision |
| Agents | Agents per department, connection status, capabilities |
| Departments | Departments and their members |
| Audit | The audit log with filters |
| Forms | Create task, request approval, add agent, add member, change password |
| Login | Email + password, refresh-token session |

## Requirements

| Tool | Version | Needed for |
| --- | --- | --- |
| Node.js | 22 or newer | the API, the tests and the build (`engines` in `package.json`) |
| PostgreSQL | 16 | the database; `prisma migrate deploy` creates the schema |
| JDK | 17 | building the Android app |
| Android SDK | platform 35, build-tools 35.0.0 | building the Android app |

Docker replaces the first two for a local run: `docker compose up --build` brings its own
PostgreSQL and Node.

## Run it with Docker

One command for a full stack: PostgreSQL, the API and the web UI.

```bash
cp .env.example .env          # set AUTH_JWT_SECRET (openssl rand -hex 32), POSTGRES_PASSWORD and OWNER_PASSWORD
docker compose up --build     # http://localhost:3000
```

The first start applies the migrations and creates the owner account from `.env`
(`SEED_ON_START=false` skips the seed). The database lives in the `db-data` volume; remove
it with `docker compose down -v` when you want a clean slate. Secrets stay in `.env`, which
is ignored by git — nothing is baked into the image or the compose file.

`POSTGRES_PASSWORD` has no default: the stack refuses to start without it, and the database
is published on `127.0.0.1` only. **If you already ran an older copy of this stack**, your
`db-data` volume was created with the old built-in password. Put that password in
`POSTGRES_PASSWORD` before the next `docker compose up`, or the API cannot reach the
database; the alternative is `docker compose down -v` and a fresh password, which deletes
the data.

A restart does not touch the owner password any more. It is rewritten from `OWNER_PASSWORD`
only when `OWNER_PASSWORD_RESET=true` for that one start, and that reset also ends every
open session.

## Run it locally

```bash
npm install
cp .env.example .env          # fill in the values
npx prisma migrate deploy     # create the schema
npm run seed                  # departments, agents, first owner
npm run dev                   # http://localhost:3000
```

Checks:

```bash
npm test             # build + unit and contract tests
npm run typecheck    # API and core types
npm run db:validate  # Prisma schema
npm run lint         # ESLint
npm run format:check # Prettier
```

The HTTP tests in `tests/` are integration tests against a running deployment. They skip themselves unless `API_BASE_URL`, `API_OWNER_EMAIL` and `API_OWNER_PASSWORD` are set.

## Environment variables

No secret belongs in the repository. Names only, see `.env.example`:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Pooled PostgreSQL connection used by the API |
| `DATABASE_URL_UNPOOLED` | Direct connection used by Prisma migrations |
| `AUTH_JWT_SECRET` | HS256 signing key, at least 32 characters |
| `AUTH_ACCESS_TOKEN_TTL_SECONDS` | Access token lifetime, clamped to 900–1800 |
| `AUTH_REFRESH_TOKEN_TTL_DAYS` | Refresh token lifetime, 1–90 |
| `OWNER_EMAIL`, `OWNER_DISPLAY_NAME`, `OWNER_PASSWORD` | Bootstrap of the first owner account. `OWNER_PASSWORD` is used when the account is created, and on a restart only with `OWNER_PASSWORD_RESET=true` |
| `OWNER_PASSWORD_RESET` | `true` for one start only: rewrites the owner password from `OWNER_PASSWORD` and ends every open session. Left `false`, a restart leaves the password set inside the app alone |
| `POSTGRES_PASSWORD` | Password of the database in `docker-compose.yml`. Required, with no default. Letters and digits only, because it is placed in the connection URL. For an existing `db-data` volume, the password that volume was created with |
| `APP_BASE_URL` | Public base URL used by the update manifest |
| `PORT`, `APP_ENV`, `LOG_LEVEL` | Runtime knobs |
| `TRUST_PROXY` | `true` behind a proxy that sets `X-Forwarded-For`, so the rate limiter keys on the client address instead of the connection's. Off by default: the header is otherwise a value the caller writes. |
| `DIRECTORY_BASE_URL`, `DIRECTORY_INTEGRATION_KEY` | Optional directory connector: where the snapshot comes from |
| `DIRECTORY_SYNC_PASSWORD`, `DIRECTORY_SYNC_DATABASE_URL` | Credentials of the restricted role that owns the mirror tables |
| `DIRECTORY_PRIVATE_AGENTS`, `AVATAR_TOKEN_SECRET`, `INIT_TOKEN` | Private members, signed avatar links, one-time migration guard |
| `UPDATE_VERSION_CODE`, `UPDATE_VERSION_NAME`, `UPDATE_APK_FILE` | Written by `scripts/publish-update.mjs`, read by the update manifest |

## API

Interactive schema: `GET /api/openapi.json` (OpenAPI 3, generated from `api/openapi.ts`).

| Route | Permission |
| --- | --- |
| `GET /api/health` | none |
| `GET /api/v1/me` | `me.read` |
| `GET /api/v1/tasks`, `POST`, `PATCH`, `DELETE` | `tasks.read`, `tasks.manage`, `tasks.archive` |
| `GET /api/v1/approvals`, `POST`, `PATCH` | `approvals.read`, `approvals.request`, `approvals.decide` |
| `GET /api/v1/agents`, `POST`, `PATCH`, `DELETE` | `agents.read`, `agents.manage` |
| `GET /api/v1/departments`, `POST`, `PATCH`, `DELETE` | `departments.read`, `departments.manage` |
| `GET /api/v1/users`, `POST`, `PATCH`, `DELETE` | `users.read`, `users.manage` |
| `GET /api/v1/audit` | `audit.read` |
| `GET /api/v1/integration/directory`, `POST ?mode=sync` | `directory.read`, `directory.sync` |
| `POST /api/v1/auth/login`, `refresh`, `logout`, `change-password` | public / self |

## Android app

`android/` is a Kotlin + Jetpack Compose app (minSdk 26, targetSdk 35) with Arabic RTL UI, Room for the local database, WorkManager for the sync queue and an in-app update check against `/app-update.json`.

```bash
cd android
gradle :app:assembleDebug        # debug APK
gradle :app:testDebugUnitTest    # Robolectric: startup + rendered screens
```

Both URLs have a default in `android/app/build.gradle.kts` and can be overridden from the command line without editing it: `-Papp.apiBaseUrl=http://192.168.1.10:3000` and `-Papp.updateManifestUrl=https://…/app-update.json`.

The application id is `io.github.eslamhafez1412.teamops`.

**Signing.** The key never lives in this repository. A release build reads it from the
environment and stops with a clear message when it is missing, so an unsigned APK can never
look ready to publish; debug builds and pull requests need no key at all.

```bash
export ANDROID_KEYSTORE_PATH=/path/outside/the/repo/release.jks
export ANDROID_KEYSTORE_PASSWORD=…   # from your password manager, never a file in the repo
export ANDROID_KEY_ALIAS=…
export ANDROID_KEY_PASSWORD=…
gradle :app:assembleRelease
```

**Update feed.** The manifest is served from GitHub Pages and the APK from GitHub Releases.
`scripts/publish-update.mjs` writes `app-update.json` next to the APK and sets the four
`UPDATE_*` variables the manifest function reads, including the APK's SHA-256 — the app
refuses to install a download that does not match it. Publishing waits for a signed APK.

## Repository layout

```
api/            serverless handlers and shared server modules (auth, rbac, audit, repos, services)
src/core/       pure domain logic: task workflow, approval policy, types
src/server.ts   the same handlers on a plain Express server for local runs
prisma/         schema and migrations
db/directory-bridge/  SQL for the read-only mirror tables
config/         seed data for departments and agents
public/         web UI
android/        Kotlin + Compose app
docs/           architecture, auth, RBAC, database, screenshots
```

## Security notes

- Secrets come from the environment only; `.env*` is ignored except the example file.
- Login failures are indistinguishable (unknown email, wrong password, inactive account) and unknown emails pay the same hashing cost.
- The directory mirror role is denied every manager table; the connector only reads and only touches its own mirror tables.
- Refused requests are audited even when the request itself fails.
- Found a vulnerability? Report it privately as [SECURITY.md](SECURITY.md) describes; please do not open a public issue.

## Troubleshooting

The first run fails loudly on purpose: a missing setting stops the server instead of
half-working. These are the messages you are most likely to meet.

| Symptom | Cause and fix |
| --- | --- |
| `Environment variable not found: DATABASE_URL` | Prisma reads `.env` from the repository root. `cp .env.example .env` first. |
| `Error: P1001: Can't reach database server` | `DATABASE_URL` points at nothing. Start PostgreSQL and check host, port and credentials. |
| `Error: P3005: The database schema is not empty` | `migrate dev` on a database that already has tables. Use `npx prisma migrate deploy`, or reset a throwaway database with `npx prisma migrate reset`. |
| Login answers `503 Authentication service is not configured.` | `AUTH_JWT_SECRET` is missing or shorter than 32 characters. Generate one with `openssl rand -hex 32` and restart. |
| The owner password changed inside the app is refused after a restart | An older build rewrote the password from `OWNER_PASSWORD` on every start. This build only does that with `OWNER_PASSWORD_RESET=true`; sign in with the password set inside the app. |
| `docker compose up` stops with `set POSTGRES_PASSWORD in .env` | The compose file no longer ships a default database password. Set `POSTGRES_PASSWORD` in `.env`; for an existing volume, the password it was created with. |
| `npm run seed` prints `no owner credentials in env; skipped owner provisioning` | `OWNER_EMAIL` / `OWNER_PASSWORD` are empty. The seed reads `.env`, so fill them there and run it again. |
| Login answers `401 Invalid email or password.` for the account you just seeded | The owner was never created (previous row), or the email differs in casing or whitespace. |
| `npm test` skips the integration suites | They need a running deployment: set `API_BASE_URL`, `API_OWNER_EMAIL` and `API_OWNER_PASSWORD`. |
| Vercel: `No more than 12 Serverless Functions on Hobby` | `api/` holds more route files than the plan allows. Route everything through one function (an Express app as a single handler) or use another host. |
| Android: `SDK location not found` | Set `ANDROID_HOME`, or add `sdk.dir=...` to `android/local.properties` (git-ignored). |
| Android app never loads / "connection refused" | `API_BASE_URL` still points at the example host. Build with `-Papp.apiBaseUrl=http://<your-host>:3000` (the property `android/app/build.gradle.kts` reads) or change the default there. |
| `/app-update.json` answers `503` | `UPDATE_VERSION_CODE`, `UPDATE_VERSION_NAME` and `UPDATE_APK_FILE` are not set for that environment. |
| `/api/v1/*` answers `404` behind a serverless router | The catch-all route is not wired. Map `/api/:path*` to the single function (see `vercel.json`). |

## License

MIT — see [LICENSE](LICENSE). Contributions: [CONTRIBUTING.md](CONTRIBUTING.md), under the
[Code of Conduct](CODE_OF_CONDUCT.md).
