# Contributing

Small project, few rules. By taking part you agree to the
[Code of Conduct](CODE_OF_CONDUCT.md).

1. **No secrets.** Keys, tokens, passwords and database URLs come from environment
   variables only. `.env*` is ignored except `.env.example`.
2. **Fail loudly.** Missing or wrong configuration stops the app with a clear message.
   No half-working mode, no silent fallback to a dangerous default.
3. **Everything that mattered is recorded.** A permission decision, a write, a delete:
   if you cannot read back what happened and why, the feature is not finished.
4. **One owner per task.** A task may gain contributors, but responsibility stays with
   one assignee, and it does not close without evidence.
5. **Keep the matrix honest.** A new route names its permission in
   `api/_lib/rbac.ts` and gets a row in `docs/RBAC.md` in the same change.
6. **Arabic RTL first.** The UI is Arabic and right-to-left. Check the direction of a
   new screen before calling it done.
7. **A refusal names the roles it means.** The message passed to `requirePermission(...)`
   is what a refused caller reads, so it must name the roles the matrix grants and no
   others. `tests/refusal-messages.test.mjs` checks every message against
   `PERMISSION_MATRIX`, so changing one without the other fails the build.

Before opening a pull request:

```bash
npm install
npm run db:validate
npm test
npm run typecheck
```

For the Android app:

```bash
cd android && gradle :app:assembleDebug :app:testDebugUnitTest
```

The workflows run on Node 24 actions. `gradle/actions/setup-gradle` is pinned to `v5` on
purpose: `v6` moved its caching component to a separate proprietary licence, which does
not belong in an MIT project. Moving past `v5` is a licensing decision, not a version bump.

Open an issue for anything larger than a typo so the design lands before the code.

## Reporting a problem

Something here broke the [Code of Conduct](CODE_OF_CONDUCT.md)? Report it through the
[Code of Conduct report form](https://forms.gle/DTkj8p9kXf3x2UVz9). Reports go to the solo maintainer and to nobody else,
are read confidentially, and never show up in a public issue or pull request. No contact
address is published in this repository; the form is the only channel.
