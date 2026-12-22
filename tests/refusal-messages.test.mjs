// A refusal must name the roles that actually hold the permission.
//
// Every `requirePermission(...)` call carries a human message. That message is what a
// refused caller reads, so it has to agree with the matrix in `api/_lib/rbac.ts` — a
// stale sentence is a small lie about the system. This test reads the route sources,
// pulls each permission and its message, and compares the roles the message names with
// the roles `PERMISSION_MATRIX` grants for that permission. Change either one alone and
// the build fails until they agree again.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { PERMISSION_MATRIX } from "../dist/api/_lib/rbac.js";

const API_DIR = new URL("../api", import.meta.url).pathname;

// The words a message may use for each role.
const ROLE_WORDS = {
  OWNER: /\bowner\b/i,
  COORDINATOR: /\bcoordinator\b/i,
  AGENT: /\bagent\b/i,
  REVIEWER: /\breviewer\b/i,
  AUDITOR: /\bauditor\b/i,
  DEPARTMENT_MANAGER: /\bdepartment manager\b|\bmanager of the (?:task's |their )?department\b/i,
  MANAGER: /\bmanager\b/i
};

// "manager of the task's department" and "department manager" name DEPARTMENT_MANAGER,
// so they are removed before the narrower MANAGER word is tested.
const DEPARTMENT_MANAGER_PHRASE = /\bdepartment manager\b|\bmanager of the (?:task's |their )?department\b/gi;

function sourceFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (full.endsWith(".ts")) out.push(full);
  }
  return out;
}

/** Every requirePermission(...) call that carries a literal permission and message. */
function refusalCalls(file) {
  const source = readFileSync(file, "utf8");
  const calls = [];
  const marker = "requirePermission(";
  let index = source.indexOf(marker);
  while (index !== -1) {
    let depth = 0;
    let end = index + marker.length - 1;
    for (let i = end; i < source.length; i += 1) {
      if (source[i] === "(") depth += 1;
      else if (source[i] === ")") {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    const args = source.slice(index + marker.length, end);
    const permission = /["']([a-z]+\.[a-z]+)["']/.exec(args)?.[1];
    // Double quotes first: a message can contain an apostrophe ("the task's department").
    const message = /"(Only [^"]+)"/.exec(args)?.[1] ?? /'(Only [^']+)'/.exec(args)?.[1];
    if (permission && message) calls.push({ file: file.replace(API_DIR, "api"), permission, message });
    index = source.indexOf(marker, end);
  }
  return calls;
}

const calls = sourceFiles(API_DIR).flatMap(refusalCalls);

test("the API has refusal messages to check", () => {
  assert.ok(calls.length >= 8, `found only ${calls.length} refusal messages`);
});

for (const { file, permission, message } of calls) {
  test(`${file}: the "${permission}" refusal names exactly the roles the matrix grants`, () => {
    const allowed = PERMISSION_MATRIX[permission];
    assert.ok(allowed, `${permission} is not a permission in PERMISSION_MATRIX`);

    for (const role of allowed) {
      const word = ROLE_WORDS[role];
      assert.ok(word, `no wording defined for role ${role}`);
      assert.match(message, word, `"${message}" must name ${role}`);
    }

    // AGENT is left out of the negative sweep: "agent" is a domain noun here (an agent
    // record), not a role name, so "change agent assignments" is not a role claim.
    const withoutDepartmentManager = message.replace(DEPARTMENT_MANAGER_PHRASE, " ");
    for (const role of Object.keys(ROLE_WORDS).filter((name) => name !== "AGENT")) {
      if (allowed.includes(role)) continue;
      const word = ROLE_WORDS[role];
      const subject = role === "MANAGER" ? withoutDepartmentManager : message;
      assert.doesNotMatch(subject, word, `"${message}" must not name ${role}, which the matrix excludes`);
    }
  });
}
