/**
 * Issue #4: the two values the server cannot start without, checked once before it
 * listens, so a missing or weak value is refused at boot instead of surfacing later as
 * a 503 on the first sign-in.
 *
 * The rules, in one place so they can be read and tested without a server:
 *
 *  - `AUTH_JWT_SECRET` missing or empty is fatal everywhere: no session can be signed.
 *  - `AUTH_JWT_SECRET` shorter than 32 characters is fatal in production and a warning
 *    elsewhere. Thirty-two is what `api/_lib/refresh.ts` already requires before it will
 *    issue a session, so a shorter value would boot and then refuse every sign-in.
 *  - `OWNER_PASSWORD` missing or empty is fatal everywhere: the seed creates the owner
 *    account with it, and an account created with no password is one nobody can use.
 *  - `OWNER_PASSWORD` from the list below is fatal in production and a warning elsewhere.
 *
 * Production is whichever name the deployment sets. The Docker image sets
 * `NODE_ENV=production` and docker-compose leaves `APP_ENV` at its `development`
 * default, so reading `APP_ENV` alone would treat a container as a laptop.
 *
 * A message names the variable and the reason and never the value, so a refused start
 * is safe to paste into a ticket or a log.
 */

export const MIN_SECRET_LENGTH = 32;

/** Values that ship in examples, or that a password spray tries first. */
export const WEAK_OWNER_PASSWORDS: readonly string[] = [
  "123456",
  "12345678",
  "123456789",
  "admin",
  "admin123",
  "change-me",
  "change-me-before-seeding",
  "changeme",
  "letmein",
  "owner",
  "passw0rd",
  "password",
  "password123",
  "qwerty",
  "root",
  "secret",
  "teamops",
  "test",
  "welcome"
];

export type BootVariable = "AUTH_JWT_SECRET" | "OWNER_PASSWORD";

export interface BootProblem {
  level: "fatal" | "warning";
  variable: BootVariable;
  message: string;
}

export interface BootEnv {
  AUTH_JWT_SECRET?: string | undefined;
  OWNER_PASSWORD?: string | undefined;
  APP_ENV?: string | undefined;
  NODE_ENV?: string | undefined;
}

function trimmed(value: string | undefined): string {
  return (value ?? "").trim();
}

/**
 * Production is whichever name the deployment actually sets: the Docker image sets
 * `NODE_ENV=production`, docker-compose leaves `APP_ENV` at `development`, and Vercel
 * sets `NODE_ENV=production`. Any one of them saying production counts.
 */
export function isProduction(env: BootEnv): boolean {
  return [env.APP_ENV, env.NODE_ENV]
    .map((value) => trimmed(value).toLowerCase())
    .some((value) => value === "production" || value === "prod");
}

/**
 * Every problem the given environment has, most serious first. An empty list means the
 * server may start.
 */
export function checkBootEnv(
  env: BootEnv,
  { production = isProduction(env) }: { production?: boolean } = {}
): BootProblem[] {
  const problems: BootProblem[] = [];
  const strictness = production ? "fatal" : "warning";

  const secret = trimmed(env.AUTH_JWT_SECRET);
  if (!secret) {
    problems.push({
      level: "fatal",
      variable: "AUTH_JWT_SECRET",
      message: "AUTH_JWT_SECRET is not set. Generate one with: openssl rand -hex 32"
    });
  } else if (secret.length < MIN_SECRET_LENGTH) {
    problems.push({
      level: strictness,
      variable: "AUTH_JWT_SECRET",
      message: `AUTH_JWT_SECRET is shorter than ${MIN_SECRET_LENGTH} characters. Generate one with: openssl rand -hex 32`
    });
  }

  const ownerPassword = trimmed(env.OWNER_PASSWORD);
  if (!ownerPassword) {
    problems.push({
      level: "fatal",
      variable: "OWNER_PASSWORD",
      message: "OWNER_PASSWORD is not set. Set the password the owner account is created with."
    });
  } else if (WEAK_OWNER_PASSWORDS.includes(ownerPassword.toLowerCase())) {
    problems.push({
      level: strictness,
      variable: "OWNER_PASSWORD",
      message:
        "OWNER_PASSWORD is a well-known default. Choose another value before the owner account is created."
    });
  }

  return problems;
}
