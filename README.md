# Team Ops Manager

[العربية](README.ar.md) · **English**

[![Core checks](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/core-checks.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/core-checks.yml)
[![Android CI](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/android.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/android.yml)
[![Integration](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/integration.yml/badge.svg)](https://github.com/eslamhafez1412/team-ops-manager/actions/workflows/integration.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](package.json)

**Maintainer:** Eslam Hafez

The server is the product: every rule (task state transitions, approvals, RBAC, audit) lives there, the Android app is a thin UI over its API, and the web page is for signing in, reading, and changing your password.

## Quick Start

```bash
git clone https://github.com/eslamhafez1412/team-ops-manager.git
cd team-ops-manager
cp .env.example .env
# then fill in three values in .env:
#   AUTH_JWT_SECRET    at least 32 characters (openssl rand -hex 32)
#   POSTGRES_PASSWORD  letters and digits only, it is placed in a URL
#   OWNER_PASSWORD     the password the first owner account is created with
docker compose up --build
```

Then open http://localhost:3000.

`docker compose up` does not start without those three values. The compose file marks each one as required (`${VAR:?}`), and an empty value counts as missing, so copying `.env.example` on its own is not enough: the stack stops before anything is built.

Migrations and the seed run on their own. The container applies `prisma migrate deploy`, then creates the departments, the agents and the owner account from `config/` and the `.env` values (`SEED_ON_START`, on by default). No external services are needed: no S3, SMTP, OAuth or push account.

This path is exercised in CI. The `docker compose up` job in `.github/workflows/integration.yml` writes a `.env` with the same three variables, runs `docker compose up -d --build`, waits for `http://localhost:3000/api/health` to answer, checks that `/` serves the HTML page and `/login` answers `200`, and then signs in as the owner account from `.env`. That sign-in is what proves the migrations and the seed ran.

### Without Docker

```bash
npm install
cp .env.example .env          # fill in the values
npx prisma migrate deploy     # create the schema
npm run seed                  # departments, agents, first owner
npm run dev                   # http://localhost:3000
```

That path needs Node.js 22 or newer (`engines` in `package.json`) and PostgreSQL 16. Building the Android app needs JDK 17 and the Android SDK at compile SDK 35.

### Checks

```bash
npm test             # build + unit and contract tests
npm run typecheck    # API and core types
npm run db:validate  # Prisma schema
npm run lint         # ESLint
npm run format:check # Prettier
```

The HTTP tests in `tests/` are integration tests against a running deployment. They skip themselves unless `API_BASE_URL`, `API_OWNER_EMAIL` and `API_OWNER_PASSWORD` are set.

### The Android app

`android/` is a Kotlin and Jetpack Compose app (minSdk 26, targetSdk 35) with an Arabic RTL UI, Room for the local database, WorkManager for the sync queue and an in-app update check against `/app-update.json`.

```bash
cd android
./gradlew :app:assembleDebug        # debug APK
./gradlew :app:testDebugUnitTest    # Robolectric: startup and rendered screens
```

Both URLs have a default in `android/app/build.gradle.kts` and can be overridden from the command line without editing it: `-Papp.apiBaseUrl=http://192.168.1.10:3000` and `-Papp.updateManifestUrl=https://…/app-update.json`.

**Signing.** The key never lives in this repository. A release build reads it from the environment (`ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`), so an unsigned APK cannot look ready to publish; debug builds and pull requests need no key at all.

**Update feed.** `scripts/publish-update.mjs` writes the APK and the manifest together and sets the four `UPDATE_*` variables the manifest function reads, including the APK's SHA-256. The app refuses to install a download that does not match it.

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

- **The server is the product.** The rules are pure functions in `src/core/`: the task state transitions and their gates in `src/core/task-workflow.ts`, who may see which task in `src/core/task-visibility.ts`, and the owner-only approval decision in `src/core/approval-policy.ts`. The API applies them: `api/_lib/services/task-service.ts` turns visibility into a query filter and writes the task audit rows, `api/_lib/services/approval-service.ts` adds the database rules over the approval policy and writes the approval audit rows, and `api/_lib/rbac.ts` holds the permission matrix and records every refused request as `authz.denied`. The same handler modules run on Vercel, one function per file under `api/`, and on Express in the container through `src/server.ts` (`Dockerfile`).
- **Android is a thin UI.** `android/app/src/main/java/io/github/eslamhafez1412/teamops/data/Api.kt` is HTTP and JSON only, with no domain rules. A change made offline is queued in Room and WorkManager (`data/local/OfflineRepository.kt`, `sync/SyncWorker.kt`) and replayed through the same API, so the cache is never treated as the truth: a 409 conflict reloads from the server.
- **Every rule the client shows is a copy of a server rule, and the copies are not all exact.** The transition graph is exact. The completion pre-check is looser: any loaded `APPROVED` approval counts, and the owner-only rule is not checked. The role gates disagree with the matrix in both directions: the agent and member buttons go to `OWNER` and `COORDINATOR`, while the server lets `OWNER` and `MANAGER` manage agents and only `OWNER` manage accounts, and the new-task button is hidden from `DEPARTMENT_MANAGER`, which the matrix allows. None of these copies changes server state; only the server's handler does.
- **The web writes what the API allows, and only that.** `public/index.html` is still one static page, but it now carries the same operations the API exposes: creating and editing a task, moving its status, assigning it, requesting and deciding an approval, and creating or editing agents and departments, plus the owner's accounts and the audit log. Every control is shown only to a role the permission matrix already allows, and every write goes through the same route and the same `version` check as the Android client, so a stale screen gets a `409` instead of overwriting a newer row.

**Guarantees**

- Every task and approval update carries a `version`; a writer that read an older one gets a `409` instead of silently overwriting the newer row ([docs/DATABASE.md](docs/DATABASE.md)).
- Every change to an account, an agent, a department, a task or an approval writes an audit row with `actor`, `action`, `entity`, `before`/`after` details and the time, and a refused request writes one too.
- The directory mirror is opt-in and read-only: it stays off until `DIRECTORY_BASE_URL` and its restricted role are set, and that role is denied every manager table ([docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)).

The data model is in [docs/DATABASE.md](docs/DATABASE.md): a task's assignee, deliverable, acceptance criteria, priority and due date; a department holding people, agents and tasks; an agent's provider, role, capabilities and connection status.

### The request path

```mermaid
flowchart TD
  R[Request] --> T{"Valid bearer token?"}
  T -- no --> X1["401"]
  T -- yes --> U{"Account active?"}
  U -- no --> X2["403"]
  U -- yes --> V{"Token version current?"}
  V -- no --> X3["401"]
  V -- yes --> P{"Permission granted<br/>for this route?"}
  P -- no --> X4["403 + authz.denied audit row"]
  P -- yes --> H[Handler runs]
  H --> AU["Audit event written"]
```

The matrix itself is in [docs/RBAC.md](docs/RBAC.md): route, permission, roles.

### API

Interactive schema: `GET /api/openapi.json` (OpenAPI 3, generated from `api/openapi.ts`).

| Route | Gate |
| --- | --- |
| `GET /api/health` | none |
| `GET /api/v1/me` | authenticated |
| `GET /api/v1/tasks` | authenticated; the list is scoped to the tasks the actor may see |
| `POST`, `PATCH /api/v1/tasks` | `tasks.manage` |
| `DELETE /api/v1/tasks` | `tasks.archive` |
| `GET /api/v1/approvals` | authenticated; scoped to the actor's tasks |
| `POST /api/v1/approvals` | `approvals.request` |
| `PATCH /api/v1/approvals` | `approvals.decide` |
| `GET /api/v1/agents` | authenticated; a private agent is listed for the owner only |
| `POST`, `PATCH`, `DELETE /api/v1/agents` | `agents.manage` |
| `GET /api/v1/departments` | authenticated |
| `POST /api/v1/departments` | `departments.create` |
| `PATCH /api/v1/departments` | `departments.update` |
| `DELETE /api/v1/departments` | `departments.delete` |
| `GET /api/v1/users` | `users.read` |
| `POST`, `PATCH`, `DELETE /api/v1/users` | `users.manage` |
| `GET /api/v1/audit` | `audit.read` |
| `GET /api/v1/integration/directory`, `POST ?mode=sync` | `OWNER` or `COORDINATOR`, checked in the handler; `mode=reveal` is `OWNER` only |
| `POST /api/v1/auth/login`, `refresh`, `logout`, `change-password` | public / self |

A route marked authenticated is still scoped in the service: the task list, the approval list and the private agents are filtered by the actor, not by the client. The permission names above are the ones a handler asks RBAC for, and a refusal there writes the `authz.denied` row.

### Screenshots

<p align="center">
<img src="docs/screenshots/office-phone.png" width="230" alt="Directory mirror screen">
<img src="docs/screenshots/task-detail.png" width="230" alt="Task detail with the status controls">
<img src="docs/screenshots/agents-full.png" width="230" alt="Agents per department">
</p>

<p align="center"><sub>Drawn by the app's own screenshot test in CI, with the starter's sample data.</sub></p>

### Security notes

- Secrets come from the environment only; `.env` and `.env.*` are ignored except the example file.
- Login failures are indistinguishable (unknown email, wrong password, inactive account) and an unknown email pays the same hashing cost as a known one.
- The directory mirror role is denied every manager table (`REVOKE ALL` in `db/directory-bridge/schema.sql`); the connector only reads and only touches its own mirror tables.
- Refused requests are audited as `authz.denied` even when the request itself fails.
- Found a vulnerability? Report it privately as [SECURITY.md](SECURITY.md) describes; please do not open a public issue.

## Repository layout

| Path | What it is |
| --- | --- |
| `api/` | the server: the HTTP handlers (`api/v1/*`), auth and tokens, RBAC, domain services and repositories, the directory mirror |
| `src/` | the rules and the entry point: `src/core/` (task workflow, visibility, approval policy, types), the boot environment guard, and `src/server.ts`, the Express server that mounts the same handlers |
| `android/` | the Android client: Kotlin and Compose, the HTTP client, the Room cache and the WorkManager sync worker |
| `public/` | the web page: one static `index.html`, plain JavaScript, served by the server and by Vercel |
| `prisma/` | the PostgreSQL schema and its Prisma migrations |
| `db/directory-bridge/` | the SQL for the read-only mirror tables and the restricted role |
| `config/` | the departments and agents the seed creates |
| `scripts/` | the seed and the APK update publisher |
| `tests/` | the test suite behind `npm test` |
| `docs/` | architecture, authentication, RBAC, database notes and screenshots |
| `docker-compose.yml` | PostgreSQL 16 plus the app image; the database is published on `127.0.0.1:5432` only, the app on `:3000` |

## Authentication flow

```mermaid
sequenceDiagram
  autonumber
  participant C as Client
  participant A as API
  participant D as Database
  C->>A: POST /api/v1/auth/login {email, password}
  A->>D: load user, verify scrypt hash
  A-->>C: access token (15-30 min) + refresh token (30 days)
  C->>A: GET /api/v1/tasks · Authorization: Bearer …
  A->>A: verify signature, load user, check permission
  A-->>C: 200
  Note over C,A: access token expired
  C->>A: POST /api/v1/auth/refresh {refreshToken}
  A->>D: look up token hash, rotate it
  A-->>C: new access token + new refresh token
  Note over A,D: replaying a rotated refresh token revokes every live refresh token for that account
  C->>A: POST /api/v1/auth/logout · Bearer access token
  A->>D: put the token's jti on the denylist until its own exp
  A-->>C: 200 { revoked }
```

Local accounts only: scrypt password hashes, HS256 access tokens whose lifetime the server clamps to 15-30 minutes, and rotating refresh tokens where only the SHA-256 hash is stored. A refresh token lives 30 days by default and the server clamps the configured value to 1-90.

**The web page is the exception:** it sends `X-Client-Type: web` at login to receive an access token only; other clients (Android, curl) receive a refresh token. The page has no way to revoke a refresh token, so it is not given one — a script on the page cannot carry off a thirty-day session — and the person signs in again when the access token runs out. The header value is compared after trimming and lowercasing, so `Web` counts as the web. Every login that does issue a refresh token writes one log line with the header value (or `missing`), so a page that forgets it is visible instead of silent.

Signing out ends the access token itself: the server puts its `jti` on a denylist until the moment the token would have expired, so it stops working at once instead of when its 15 to 30 minutes run out. A client that keeps a refresh token, like the Android app, sends it in the body and the server revokes that too. The page clears its own copy first either way, so a failed call never leaves it signed in.

Sign-in is locked after five wrong passwords for 15 minutes. A locked account answers the same generic `401` as a wrong password to anyone who does not already know the password; only a caller who supplies the correct one is told `429 LOCKED`. When the lock expires the counter starts over, so one more mistake does not lock the account again. The burst limiter in front of it keys on the connection's address, not on `X-Forwarded-For` unless `TRUST_PROXY` says a proxy sets that header.

A password change revokes every refresh token for the account and bumps its token version, which retires every access token issued before it.

## Environment variables

No secret belongs in the repository. Names only, see `.env.example`:

| Variable | Purpose |
| --- | --- |
| `POSTGRES_USER`, `POSTGRES_DB` | Database user and name in `docker-compose.yml`. Default `teamops` and `team_ops_manager` |
| `POSTGRES_PASSWORD` | Password of the database in `docker-compose.yml`. Required, with no default. Letters and digits only, because it is placed in the connection URL. For an existing `db-data` volume, the password that volume was created with |
| `POSTGRES_PORT` | Host port the database is published on, default `5432`, bound to `127.0.0.1` only |
| `DATABASE_URL` | Pooled PostgreSQL connection used by the API |
| `DATABASE_URL_UNPOOLED` | Direct connection used by Prisma migrations |
| `AUTH_JWT_SECRET` | HS256 signing key, at least 32 characters. Required |
| `AUTH_ACCESS_TOKEN_TTL_SECONDS` | Access token lifetime, clamped to 900-1800 |
| `AUTH_REFRESH_TOKEN_TTL_DAYS` | Refresh token lifetime, clamped to 1-90 |
| `OWNER_EMAIL`, `OWNER_DISPLAY_NAME`, `OWNER_PASSWORD` | Bootstrap of the first owner account. `OWNER_PASSWORD` is required and is used when the account is created, and on a restart only with `OWNER_PASSWORD_RESET=true` |
| `OWNER_PASSWORD_RESET` | `true` for one start only: rewrites the owner password from `OWNER_PASSWORD` and ends every open session. Left `false`, a restart leaves the password set inside the app alone |
| `SEED_ON_START` | `true` in `docker-compose.yml` by default: the container runs the seed on start |
| `APP_BASE_URL` | Public base URL used by the update manifest and the links it returns |
| `PORT` | Host port the app is published on, default `3000` |
| `APP_ENV`, `NODE_ENV` | `production` makes the boot check strict; either name saying production counts. The compose stack sets both to `development` |
| `LOG_LEVEL` | Log level. Defaults to `info` in production and `debug` elsewhere |
| `TRUST_PROXY` | `true` behind a proxy that sets `X-Forwarded-For`, so the rate limiter keys on the client address instead of the connection's. Off by default: the header is otherwise a value the caller writes |
| `DIRECTORY_BASE_URL`, `DIRECTORY_INTEGRATION_KEY` | Optional directory connector: where the snapshot comes from |
| `DIRECTORY_SYNC_PASSWORD`, `DIRECTORY_SYNC_DATABASE_URL` | Credentials of the restricted role that owns the mirror tables |
| `DIRECTORY_PRIVATE_AGENTS`, `AVATAR_TOKEN_SECRET`, `INIT_TOKEN` | Private members, signed avatar links, and the one-time guard on the directory `migrate` and `verify` modes |
| `UPDATE_VERSION_CODE`, `UPDATE_VERSION_NAME`, `UPDATE_APK_FILE`, `UPDATE_APK_SHA256` | Written by `scripts/publish-update.mjs`, read by the update manifest |

## Troubleshooting

The first run fails loudly on purpose: a missing setting stops the server instead of half-working. These are the messages you are most likely to meet.

| Symptom | Cause and fix |
| --- | --- |
| `Environment variable not found: DATABASE_URL` | Prisma reads `.env` from the repository root. `cp .env.example .env` first. |
| `Error: P1001: Can't reach database server` | `DATABASE_URL` points at nothing. Start PostgreSQL and check host, port and credentials. |
| `Error: P3005: The database schema is not empty` | `migrate dev` on a database that already has tables. Use `npx prisma migrate deploy`, or reset a throwaway database with `npx prisma migrate reset`. |
| `docker compose up` stops with `set POSTGRES_PASSWORD in .env` | The compose file ships no default database password. Set `POSTGRES_PASSWORD` in `.env`; for an existing volume, the password it was created with. |
| Login answers `503 Authentication service is not configured.` | `AUTH_JWT_SECRET` is missing or shorter than 32 characters. The Express server refuses to start when it is missing and warns when it is short, and every sign-in is then refused with this 503. Generate one with `openssl rand -hex 32`. |
| The owner password changed inside the app is refused after a restart | An older build rewrote the password from `OWNER_PASSWORD` on every start. This build only does that with `OWNER_PASSWORD_RESET=true`; sign in with the password set inside the app. |
| `npm run seed` prints `no owner credentials in env; skipped owner provisioning` | `OWNER_EMAIL` or `OWNER_PASSWORD` is empty. The seed reads `.env`, so fill them there and run it again. |
| Login answers `401 Invalid email or password.` for the account you just seeded | The owner was never created (previous row), or the email differs in casing or whitespace. |
| `npm test` skips the integration suites | They need a running deployment: set `API_BASE_URL`, `API_OWNER_EMAIL` and `API_OWNER_PASSWORD`. |
| Android: `SDK location not found` | Set `ANDROID_HOME`, or add `sdk.dir=...` to `android/local.properties`, which is git-ignored. |
| The Android app never loads, or the connection is refused | `API_BASE_URL` still points at the example host. Build with `-Papp.apiBaseUrl=http://<your-host>:3000`, the property `android/app/build.gradle.kts` reads, or change the default there. |
| `/app-update.json` answers `503` | `UPDATE_VERSION_CODE`, `UPDATE_VERSION_NAME`, `UPDATE_APK_FILE` and `UPDATE_APK_SHA256` are not set for that environment. |
| A Vercel Hobby deployment stops at the function limit | `api/` holds 15 route files and Vercel creates one function per file; Hobby allows 12 per deployment. Deploying here needs either a single-function layout (e.g. Express as one handler) or a different host. |

## License

MIT. See [LICENSE](LICENSE). Contributions: [CONTRIBUTING.md](CONTRIBUTING.md), under the [Code of Conduct](CODE_OF_CONDUCT.md).
