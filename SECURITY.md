# Security Policy

## Supported Versions

Security fixes are applied to the latest commit on the `main` branch.

| Version | Supported |
| ------- | --------- |
| `main`  | Yes       |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues or pull requests.

Instead, report them privately using GitHub Security Advisories:
https://github.com/eslamhafez1412/team-ops-manager/security/advisories/new

Include as much of the following as you can:
- Affected file(s), endpoint(s), or Android component
- Steps to reproduce or a minimal proof of concept
- Expected vs. actual behavior and potential impact
- Any suggested fix (if available)

## Security Scope

Areas of particular interest for this project include:
- Authentication (`scrypt`, HS256 access tokens, rotating refresh tokens, replay detection, lockout)
- Authorization / RBAC (`api/_lib/rbac.ts` and enforcement across handlers)
- Audit log integrity (`authz.denied` and write/delete events)
- Directory mirror isolation (`db/directory-bridge/` read-only role boundaries)
- Secrets handling and Android offline storage/sync (`Room` / `WorkManager`)

## Disclosure Expectations

- Do not include real secrets, tokens, or personal data in reports.
- Please allow time for investigation and a fix before any public disclosure.
