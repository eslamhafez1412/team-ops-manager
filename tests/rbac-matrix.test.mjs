// The matrix in `api/_lib/rbac.ts`, the routes that ask for permissions, and the table in
// `docs/RBAC.md` all have to say the same thing.
//
// `can()` fails closed, so a route that asks for a permission the matrix does not carry can
// never pass: the gate is dead. A permission the matrix carries that no route asks for is
// the mirror image, a gate that reads like one and guards nothing. And the table in
// `docs/RBAC.md` is what someone reads before adding a role, so it has to agree with the
// matrix it describes.
//
// This test reads the route sources, extracts every permission a route asks for, and
// compares both directions against `PERMISSION_MATRIX`. Then it parses the "## The matrix"
// table structurally: a shape it does not recognise is a failure, not a pass, so the table
// cannot drift into something this test quietly stops reading.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { PERMISSION_MATRIX, ROLES } from "../dist/api/_lib/rbac.js";

const API_DIR = new URL("../api", import.meta.url).pathname;
const LIB_DIR = join(API_DIR, "_lib");
const RBAC_DOC = new URL("../docs/RBAC.md", import.meta.url).pathname;

// "tasks.manage", "directory.sync": a dotted lowercase name.
const PERMISSION_NAME = /^[a-z]+(\.[a-z]+)+$/;

/** Every TypeScript source under api/, except api/_lib/, which holds the matrix itself. */
function routeSources(dir) {
  const out = [];
  for (const entry of readdirSync(dir).sort()) {
    const full = join(dir, entry);
    if (full === LIB_DIR) continue;
    if (statSync(full).isDirectory()) out.push(...routeSources(full));
    else if (full.endsWith(".ts")) out.push(full);
  }
  return out;
}

/** Splits the arguments of the call whose "(" sits at `open`, ignoring nested calls and strings. */
function splitArgs(source, open) {
  const args = [];
  let depth = 0;
  let start = open + 1;
  let quote = null;
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") {
      depth -= 1;
      if (depth === 0) {
        args.push(source.slice(start, i));
        return args;
      }
    } else if (ch === "," && depth === 1) {
      args.push(source.slice(start, i));
      start = i + 1;
    }
  }
  throw new Error("a call in the route sources has unbalanced arguments");
}

/** The value of a string literal, or null when the argument is an expression. */
function quoted(text) {
  return /^["']([^"']*)["']$/.exec(text.trim())?.[1] ?? null;
}

/** Every permission-shaped literal inside an expression, e.g. the branches of a ternary. */
function literalsIn(text) {
  return [...text.matchAll(/["']([a-z]+(?:\.[a-z]+)+)["']/g)].map((match) => match[1]);
}

/**
 * The initializer of `const name = …;` in the same file, so that a permission passed through
 * a variable (`departments.ts` picks one from the request method) still resolves.
 */
function declarationOf(source, name) {
  const marker = `const ${name} =`;
  const start = source.indexOf(marker);
  if (start === -1) return null;
  let depth = 0;
  let quote = null;
  for (let i = start + marker.length; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") depth -= 1;
    else if (ch === ";" && depth === 0) return source.slice(start + marker.length, i);
  }
  return null;
}

/** Every permission a route asks for, with the file and line it asks from. */
function permissionsAskedIn(file) {
  const source = readFileSync(file, "utf8");
  const relative = file.replace(`${API_DIR}/`, "api/");
  const found = [];
  // requirePermission(req, res, user, "<permission>", …) and can(role, "<permission>").
  const calls = [
    { pattern: /\brequirePermission\(/g, argument: 3 },
    { pattern: /\bcan\(/g, argument: 1 }
  ];
  for (const { pattern, argument } of calls) {
    for (const match of source.matchAll(pattern)) {
      const open = match.index + match[0].length - 1;
      const args = splitArgs(source, open);
      const line = source.slice(0, match.index).split("\n").length;
      const raw = args[argument];
      assert.ok(raw !== undefined, `${relative}:${line}: this ${match[0]} call has no permission argument`);

      const literal = quoted(raw);
      if (literal) {
        found.push({ permission: literal, where: `${relative}:${line}` });
        continue;
      }

      const name = /^[A-Za-z_$][\w$]*$/.exec(raw.trim())?.[0];
      const declaration = name ? declarationOf(source, name) : null;
      assert.ok(
        declaration,
        `${relative}:${line}: cannot resolve the permission argument "${raw.trim()}" to a permission name`
      );
      const literals = literalsIn(declaration);
      assert.ok(
        literals.length > 0,
        `${relative}:${line}: the declaration of "${raw.trim()}" names no permission`
      );
      for (const permission of literals) found.push({ permission, where: `${relative}:${line}` });
    }
  }
  return found;
}

const asked = new Map();
for (const file of routeSources(API_DIR)) {
  for (const { permission, where } of permissionsAskedIn(file)) {
    if (!asked.has(permission)) asked.set(permission, []);
    asked.get(permission).push(where);
  }
}
const matrix = Object.keys(PERMISSION_MATRIX);

const EXPECTED_HEADER = ["Route", "Permission", "Roles allowed"];
const SEPARATOR_CELL = /^:?-{3,}:?$/;

/**
 * Reads the "## The matrix" table. Anything unexpected throws with "cannot parse" and the
 * line number: a table this test cannot read is a failure, not a reason to pass.
 */
function parseMatrixTable(markdown) {
  const lines = markdown.split("\n");
  const heading = lines.findIndex((line) => line.trim() === "## The matrix");
  if (heading === -1) throw new Error('cannot parse docs/RBAC.md: there is no "## The matrix" section');

  let index = heading + 1;
  while (index < lines.length && !lines[index].trim().startsWith("|")) {
    if (lines[index].trim().startsWith("#")) {
      throw new Error(`cannot parse docs/RBAC.md:${index + 1}: no table under "## The matrix"`);
    }
    index += 1;
  }
  if (index === lines.length) throw new Error('cannot parse docs/RBAC.md: no table under "## The matrix"');

  const rows = [];
  for (; index < lines.length && lines[index].trim().startsWith("|"); index += 1) {
    const cells = lines[index]
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());
    rows.push({ line: index + 1, cells });
  }

  const [header, separator, ...body] = rows;
  const wrongHeader =
    !header || header.cells.length !== 3 || header.cells.some((cell, i) => cell !== EXPECTED_HEADER[i]);
  if (wrongHeader) {
    throw new Error(
      `cannot parse docs/RBAC.md:${header?.line ?? heading + 1}: ` +
        `the matrix table header must be "| Route | Permission | Roles allowed |"`
    );
  }
  const wrongSeparator =
    !separator || separator.cells.length !== 3 || !separator.cells.every((cell) => SEPARATOR_CELL.test(cell));
  if (wrongSeparator) {
    throw new Error(
      `cannot parse docs/RBAC.md:${separator?.line ?? header.line + 1}: ` +
        `the header is not followed by "| --- | --- | --- |"`
    );
  }
  if (body.length === 0) throw new Error("cannot parse docs/RBAC.md: the matrix table has no rows");

  const entries = [];
  for (const row of body) {
    if (row.cells.length !== 3) {
      throw new Error(`cannot parse docs/RBAC.md:${row.line}: expected 3 columns, found ${row.cells.length}`);
    }
    const [route, permissionCell, rolesCell] = row.cells;
    const permission = /^`([^`]+)`$/.exec(permissionCell)?.[1];
    if (!permission || !PERMISSION_NAME.test(permission)) {
      throw new Error(
        `cannot parse docs/RBAC.md:${row.line}: the permission cell must be one backticked name, ` +
          `found "${permissionCell}"`
      );
    }
    if (!route) throw new Error(`cannot parse docs/RBAC.md:${row.line}: the route cell is empty`);

    // "OWNER, DEPARTMENT_MANAGER (own department only)" -> ["OWNER", "DEPARTMENT_MANAGER"].
    const roles = rolesCell
      .replace(/\([^)]*\)/g, "")
      .split(",")
      .map((role) => role.trim())
      .filter(Boolean);
    if (roles.length === 0) throw new Error(`cannot parse docs/RBAC.md:${row.line}: the roles cell is empty`);
    for (const role of roles) {
      if (!ROLES.includes(role)) {
        throw new Error(`cannot parse docs/RBAC.md:${row.line}: "${role}" is not a role in api/_lib/rbac.ts`);
      }
    }
    entries.push({ line: row.line, route, permission, roles });
  }
  return entries;
}

test("the route sources were read", () => {
  assert.ok(routeSources(API_DIR).length >= 8, "found too few route sources under api/");
  assert.ok(asked.size >= 10, `found only ${asked.size} permissions in the routes`);
});

test("every permission a route asks for is in PERMISSION_MATRIX", () => {
  const unknown = [...asked]
    .filter(([permission]) => !matrix.includes(permission))
    .map(([permission, where]) => `${permission} (${where.join(", ")})`);
  assert.deepEqual(
    unknown,
    [],
    "a route asks for a permission the matrix does not carry; can() fails closed, so that route can never pass"
  );
});

test("every permission in PERMISSION_MATRIX is asked for by a route", () => {
  assert.deepEqual(
    matrix.filter((permission) => !asked.has(permission)),
    [],
    "the matrix carries a permission no route asks for; either gate the route with it or drop it"
  );
});

test("docs/RBAC.md lists exactly the matrix, with the same roles", () => {
  const entries = parseMatrixTable(readFileSync(RBAC_DOC, "utf8"));

  const documented = entries.map((entry) => entry.permission);
  assert.deepEqual(
    documented.filter((permission, i) => documented.indexOf(permission) !== i),
    [],
    "the table lists a permission twice"
  );
  assert.deepEqual(
    documented.filter((permission) => !matrix.includes(permission)),
    [],
    "the table documents a permission the matrix does not carry"
  );
  assert.deepEqual(
    matrix.filter((permission) => !documented.includes(permission)),
    [],
    "the matrix carries a permission the table does not document"
  );

  for (const entry of entries) {
    assert.deepEqual(
      [...entry.roles].sort(),
      [...PERMISSION_MATRIX[entry.permission]].sort(),
      `docs/RBAC.md:${entry.line}: the roles listed for ${entry.permission} differ from the matrix`
    );
  }
});
