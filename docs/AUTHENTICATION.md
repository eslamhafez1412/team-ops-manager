# Authentication

The API authenticates with a Bearer token that the API itself signs (HS256 JWT).
There is no third-party identity provider.

## Flow

1. `POST /api/v1/auth/login` with `{ "email": "...", "password": "..." }`.
2. The API looks up the provisioned `User` row by email, verifies the password against
   the stored scrypt hash (per-user random salt, N=16384, r=8, p=1, 64-byte key), and
   returns `{ token, tokenType, expiresAt, user }`.
3. Every other `/api/v1/*` route requires `Authorization: Bearer <token>`. The token's
   `sub` claim is the user's `authSubject`; the route loads the `User` row and rejects
   missing, inactive, or unknown accounts.

## Rules enforced in code

- Tokens are only accepted in the `Authorization` header, never in a query string.
- Login errors are generic (`Invalid email or password.`) and identical for unknown
  emails, wrong passwords, and inactive accounts. Unknown emails still pay the same
  scrypt cost so timing does not reveal whether an account exists.
- Five failed attempts lock the account for 15 minutes (`failedLoginCount`,
  `lockedUntil`); a per-instance limiter also caps bursts from one address. The limiter
  keys on the connection's own address; `X-Forwarded-For` is only read when `TRUST_PROXY`
  is set, because otherwise the caller chooses it and could change it on every attempt.
- The lock answers `429 LOCKED` only to a caller whose password already matched, so it
  does not tell anyone else that the account exists. When a lock expires the counter
  starts over, so one more bad password does not lock the account again immediately.
- A successful login resets the counters and writes an `auth.login` audit event.
- Roles are read from the database on every request; client-supplied roles are ignored.

## Configuration

| Variable | Purpose |
| --- | --- |
| `AUTH_JWT_SECRET` | HS256 signing key, at least 32 characters |
| `AUTH_ACCESS_TOKEN_TTL_SECONDS` | Access token lifetime in seconds, clamped to 900-1800, default 1200 (20 minutes) |
| `AUTH_REFRESH_TOKEN_TTL_DAYS` | Refresh token lifetime in days, clamped to 1-90, default 30 |
| `OWNER_EMAIL` / `OWNER_PASSWORD` / `OWNER_DISPLAY_NAME` | Used only by the one-time bootstrap to create the first owner |

There is deliberately no public owner-registration endpoint.
