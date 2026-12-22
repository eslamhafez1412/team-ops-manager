## Summary

<!-- What changed and why? Link related issue(s) if any. -->

## Area

- [ ] API / Core / Server
- [ ] Auth / RBAC / Audit
- [ ] Database / Prisma / Directory Bridge
- [ ] Web UI
- [ ] Android App
- [ ] Docs / CI / Tooling

## Verification Checklist

- [ ] `npm run lint` passes
- [ ] `npm run format:check` passes
- [ ] `npm run db:validate` passes
- [ ] `npm run typecheck` passes
- [ ] `npm test` passes
- [ ] `cd android && gradle :app:assembleDebug :app:testDebugUnitTest` passes (if Android files changed)

## Contributor Rules Check

- [ ] No secrets, private keys, or personal data committed
- [ ] Errors fail loudly and relevant writes/denials are audited
- [ ] If permissions changed, both `api/_lib/rbac.ts` and `docs/RBAC.md` are updated together
- [ ] Arabic RTL layout verified (for UI changes)
