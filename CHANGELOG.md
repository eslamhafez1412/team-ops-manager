# Changelog

Every release lists what changed and why. Versions follow the tags in this repository.

## Unreleased

### Added

- **The web page can now do what the API does, not only read it.** `public/index.html` gained
  the task editor (create, edit, move the status along the same transition graph, assign an
  agent or a person, archive), the approval flow (request, decide with a note), agent and
  department editing, and, for the owner, accounts plus the audit log. Every control is
  gated by the same permission matrix the routes use, and every write carries the row
  `version`, so a stale screen is refused with `409` instead of overwriting a newer row.
  The page stays one static file with no build step and no new serverless function.

### Changed

- **The tab strip fits a phone again.** A global `button{width:100%}` rule also applied to
  the tab buttons, so each tab was as wide as the whole strip and only the first was visible
  at 390px. `.tab` now sets `width:auto`.


Five findings from a security review, with behavioural tests for the first two. Nothing is
released: this waits for the owner's approval, `main` is unchanged, and there is no tag.

### Security

- **A restart no longer overwrites the owner password.** `scripts/seed.mjs` used to hash
  `OWNER_PASSWORD` and write it over the account on every start, so a password chosen inside
  the app survived only until the next restart. The password is now written when the account
  is created, and afterwards only when `OWNER_PASSWORD_RESET=true`. That reset also bumps
  `tokenVersion` and revokes every open refresh token, so the sessions it replaces really end.
- **A failed attempt during an active lock no longer moves the lock.** `recordFailedLogin`
  counted and re-locked without looking at the lock it was already inside, so anyone could
  keep an account locked for as long as they kept trying. An attempt that arrives while the
  lock is active now returns the stored state unchanged.
- **The compose database is no longer open to the network.** `docker-compose.yml` published
  PostgreSQL on every interface and shipped a default password. The port is now bound to
  `127.0.0.1` and `POSTGRES_PASSWORD` is required, with no fallback.
- **`.env.example` no longer carries values that look usable.** `AUTH_JWT_SECRET` and
  `OWNER_PASSWORD` start empty, and `POSTGRES_PASSWORD` and `OWNER_PASSWORD_RESET` are
  documented there.
- **A failed maintenance step no longer returns its internal error.** `directory.ts` logged
  nothing and sent `error.message` to the caller; it now logs the error with the request id
  and answers with the step's own message only.

### Tests

- **`tests/security-fixes.test.mjs` covers both behavioural fixes.** It runs the real seeding
  script against a real PostgreSQL and a running API: a restart keeps a password changed
  inside the app, a reset ends the sessions that were open, attempts during a lock leave
  `lockedUntil` exactly where it was, and one failure after a lock does not lock again.
  Both tests fail on the previous code and pass with these fixes.

### Upgrading

- An existing Docker user must set `POSTGRES_PASSWORD` to the password their `db-data` volume
  was created with. The compose file no longer supplies one.

## v1.0.3

Released by Eslam Hafez.

**This release** covers the session-cache refresh with a test against a real Room database, stops a dispatched Android run without a signing key from failing CI, runs Android CI on every pull request to `main` (PRs #7 and #8), and adds the repository's community files: `CONTRIBUTING.md`, `SECURITY.md`, `README.ar.md`, the issue forms and the pull request template.

### Tests

- **A refresh that finishes after sign-out is now covered by a test.** `SessionCacheTest`
  drives the repository against a real Room database: the cache holds the signed-in
  account's tasks, a refresh captures its session, the user signs out, and the late result
  is handed to `cacheTasks`. Nothing is written. The test fails if the `stillCurrent` check
  in `cacheTasks` is removed, which is what the guard-only test could not catch. This
  closes the gap left open in issue #2 after v1.0.2; the fix itself shipped in that
  release.

### CI

- **A dispatched Android run without a signing key no longer fails.** The release build
  steps are skipped and the run reports that no APK was built, instead of stopping inside
  Gradle and leaving the workflow red. The Gradle release guard is unchanged: any path that
  tries to build a release without a key still stops.
- **Android CI runs on pull requests to `main`.** The workflow used to start only on a
  push to `main`, so a pull request could change the Android app without its debug build
  or its JVM tests running. Every pull request to `main` now runs both, with no path
  filter. The release job is unchanged and still runs only on a manual dispatch with the
  signing key present, so a pull request never reads a secret.

## v1.0.2

Released by Eslam Hafez.

### Security

- **Sign-out clears the device.** The cache of tasks, agents and the directory snapshot,
  and the queue of changes made offline, are deleted on sign-out. The next account on the
  phone does not inherit the previous one's tasks and does not replay its queued changes.
  Unsynced changes are lost with them, which is the trade-off that makes the second
  account safe.
- **A refresh that was already running cannot write after sign-out.** The session carries a
  generation number; work that started before the sign-out drops its result instead of
  putting the previous account's data back into the cache.
- **The background sync renews its own session.** It used to read only the access token,
  so an expired token produced a `401` it treated as a refusal and the queued change was
  marked as a conflict. It now loads the refresh token, renews, and a `401` it cannot
  recover leaves the queue untouched.
- **The rate limiter stops trusting `X-Forwarded-For`.** The header is written by the
  caller, so a client could change it on every request and never reach the limit. The key
  is the connection's own address; `TRUST_PROXY=true` switches it to the first hop behind a
  proxy that sets the header.
- **The lockout counter restarts when a lock expires**, and `429 LOCKED` is only returned
  to a caller who supplied the correct password. A locked account answers the same generic
  `401` as a wrong password to anyone else, so the response no longer says whether an
  account exists.
- **Update downloads are verified.** The manifest carries the SHA-256 of the APK; a file
  that does not match is deleted before the installer ever sees it.
- **One password policy.** A password needs 10 characters with a letter and a digit,
  whether the account is created with it or it is changed later.

### Added

- `TRUST_PROXY` in the environment table, and `UPDATE_APK_SHA256` in `.env.example`.
- `npm run dev` serves the web UI at `http://localhost:3000` (and `/login`); the service
  descriptor moved to `/api`.
- `-Papp.apiBaseUrl=…` overrides the Android API base URL at build time.
- Tests for each of the fixes above, on both sides: the API schema and lockout rules, the
  rate limiter's key, the session guard, and the download hash.

### Changed

- Node 22 is the minimum (`engines`, and the README badge).
- `package.json` 1.0.2; Android `versionName` 1.0.2, `versionCode` 2.

## v1.0.1

- Refusal messages name the roles the permission matrix actually grants, in every route.
- `tests/refusal-messages.test.mjs` holds each message to `PERMISSION_MATRIX`.
- `tests/create-task.test.mjs` pins the assignment rule: a person, an agent, both, or no
  task at all.
- CI actions moved to the Node 24 runtime: `checkout@v7`, `setup-node@v7`,
  `upload-artifact@v7`, `setup-java@v6`, `gradle/actions/setup-gradle@v5` (v5 stays because
  v6 relicenses its caching component).

## v1.0.0

The first tagged release: departments and agents, tasks with one owner and optimistic
versioning, approvals, an audit trail, one permission matrix, an offline Android client,
and a read-only directory mirror.
