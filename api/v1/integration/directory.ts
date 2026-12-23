import { childLogger } from "../../_lib/logger.js";
import { requestIdOf } from "../../_lib/http.js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { Pool } from "pg";
import { requireUser } from "../../_lib/auth.js";
import { requirePermission } from "../../_lib/rbac.js";
import {
  autoLink,
  fetchSnapshot,
  mapToMirror,
  mintAvatarToken,
  previewModel,
  validateSnapshot,
  verifyAvatarToken,
  type DirectorySnapshot
} from "../../_lib/directory-connector.js";

// One function, five modes, because the Hobby plan caps a deployment at 12
// serverless functions and this project is at the limit:
//   POST ?mode=sync              owner/coordinator: pull the Directory snapshot into the mirror
//   GET  ?mode=preview           owner/coordinator: what the mirror holds, with avatar URLs
//   GET  ?mode=avatar&id=…&t=…   signed avatar passthrough
//   POST ?mode=migrate           one-time, INIT_TOKEN guarded: create/upgrade the mirror tables
//   GET  ?mode=verify            INIT_TOKEN guarded: prove directory_sync cannot touch Manager tables
//
// Sync and preview connect as directory_sync, which is denied every Manager table
// ("User", "ApprovalRequest", "AuditEvent", "Task", "Department", "Agent").
// Nothing in this file writes to Directory.

const MANAGER_TABLES = ["User", "ApprovalRequest", "AuditEvent", "Task", "Department", "Agent"];
const MIRROR_TABLES = ["directory_snapshot", "directory_member", "directory_task", "directory_link_log"];
const PRIVILEGES = ["SELECT", "INSERT", "UPDATE", "DELETE"] as const;

// The mirror role's URL. PGHOST/PGDATABASE are write-only on this project, so the
// URL is assembled at runtime unless an explicit DIRECTORY_SYNC_DATABASE_URL is set.
function syncConnectionString(): string | null {
  if (process.env.DIRECTORY_SYNC_DATABASE_URL) return process.env.DIRECTORY_SYNC_DATABASE_URL;
  const password = process.env.DIRECTORY_SYNC_PASSWORD;
  const host = process.env.PGHOST;
  const database = process.env.PGDATABASE;
  if (!password || !host || !database) return null;
  return `postgresql://directory_sync:${encodeURIComponent(password)}@${host}/${database}?sslmode=require`;
}

function adminConnectionString(): string | null {
  return process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? null;
}

async function withPool<T>(connectionString: string, work: (pool: Pool) => Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString, max: 1 });
  try {
    return await work(pool);
  } finally {
    await pool.end().catch(() => undefined);
  }
}

const DDL_V1 = [
  `CREATE TABLE IF NOT EXISTS directory_snapshot (
     id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
     rev int NOT NULL, schema text NOT NULL, payload jsonb NOT NULL,
     fetched_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS directory_member (
     directory_id text PRIMARY KEY, name text NOT NULL, role text, department text,
     active boolean NOT NULL DEFAULT true,
     manager_user_id text REFERENCES "User"(id) ON DELETE SET NULL,
     synced_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS directory_task (
     directory_id text PRIMARY KEY, title text NOT NULL, status text, status_code text NOT NULL,
     assignee_directory_id text, assignee_name text, department text, due_at date,
     updated_at timestamptz, gone boolean NOT NULL DEFAULT false,
     synced_at timestamptz NOT NULL DEFAULT now())`,
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directory_sync') THEN
       CREATE ROLE directory_sync NOLOGIN;
     END IF;
   END $$`
];

const DDL_V2 = [
  `CREATE TABLE IF NOT EXISTS directory_link_log (
     id bigserial PRIMARY KEY, directory_id text NOT NULL,
     target_kind text NOT NULL DEFAULT 'user', target_id text, method text NOT NULL,
     at timestamptz NOT NULL DEFAULT now())`,
  `ALTER TABLE IF EXISTS directory_member
     ADD COLUMN IF NOT EXISTS kind text,
     ADD COLUMN IF NOT EXISTS title text,
     ADD COLUMN IF NOT EXISTS availability text,
     ADD COLUMN IF NOT EXISTS avatar_version text,
     ADD COLUMN IF NOT EXISTS manager_agent_id text,
     ADD COLUMN IF NOT EXISTS link_method text,
     ADD COLUMN IF NOT EXISTS linked_at timestamptz,
     ADD COLUMN IF NOT EXISTS needs_review boolean NOT NULL DEFAULT false,
     ADD COLUMN IF NOT EXISTS review_candidates int NOT NULL DEFAULT 0,
     ADD COLUMN IF NOT EXISTS role_codes text[] NOT NULL DEFAULT '{}',
     ADD COLUMN IF NOT EXISTS dept_codes text[] NOT NULL DEFAULT '{}',
     ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT false,
     ADD COLUMN IF NOT EXISTS revealed_at timestamptz,
     ADD COLUMN IF NOT EXISTS revealed_by text`,
  `ALTER TABLE IF EXISTS directory_task ADD COLUMN IF NOT EXISTS project text`,
  `ALTER TABLE IF EXISTS directory_task ADD COLUMN IF NOT EXISTS dept_codes text[] NOT NULL DEFAULT '{}'`,
  `ALTER TABLE IF EXISTS directory_task ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT false`,
  `ALTER TABLE IF EXISTS directory_task ADD COLUMN IF NOT EXISTS revealed_at timestamptz`,
  `ALTER TABLE IF EXISTS directory_task ADD COLUMN IF NOT EXISTS revealed_by text`,
  // The Manager's own privacy flags for the private agent and its department.
  `ALTER TABLE IF EXISTS "Agent" ADD COLUMN IF NOT EXISTS "isPrivate" boolean NOT NULL DEFAULT false`,
  `ALTER TABLE IF EXISTS "Department" ADD COLUMN IF NOT EXISTS "isPrivate" boolean NOT NULL DEFAULT false`,
  `CREATE OR REPLACE FUNCTION mq_norm_name(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
     SELECT btrim(regexp_replace(
       lower(translate(regexp_replace(coalesce(t,''), '[\u064B-\u0650\u065F\u0640]', '', 'g'), 'أإآٱىة', 'اااايه')),
       '\\s+', ' ', 'g'));
   $$`
];

const GRANTS = [
  `GRANT USAGE ON SCHEMA public TO directory_sync`,
  `GRANT SELECT, INSERT, UPDATE ON directory_snapshot, directory_member, directory_task, directory_link_log TO directory_sync`,
  `GRANT USAGE, SELECT ON SEQUENCE directory_link_log_id_seq TO directory_sync`,
  `REVOKE ALL ON "User", "ApprovalRequest", "AuditEvent", "Task", "Department", "Agent" FROM directory_sync`
];

async function migrate(res: VercelResponse) {
  const admin = adminConnectionString();
  if (!admin) return res.status(503).json({ error: "The database is not configured." });
  const password = process.env.DIRECTORY_SYNC_PASSWORD;
  if (!password) return res.status(503).json({ error: "DIRECTORY_SYNC_PASSWORD is not configured." });

  const applied: string[] = [];
  await withPool(admin, async (pool) => {
    for (const statement of [...DDL_V1, ...DDL_V2, ...GRANTS]) {
      await pool.query(statement);
      applied.push(statement.split("\n")[0]!.trim().slice(0, 64));
    }
    // The role stays NOLOGIN until it has a password; the value never leaves the server.
    await pool.query(`ALTER ROLE directory_sync WITH LOGIN PASSWORD '${password.replace(/'/g, "''")}'`);
  });

  const columns = await withPool(admin, async (pool) => {
    const { rows } = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name LIKE 'directory\\_%'
        ORDER BY table_name, ordinal_position`
    );
    return rows;
  });
  const tables = [...new Set(columns.map((row) => row.table_name))];

  return res.status(200).json({ ok: true, applied, directoryTables: tables, columnCount: columns.length });
}

async function verifyPrivileges(res: VercelResponse) {
  const connection = syncConnectionString();
  if (!connection) return res.status(503).json({ error: "The sync database role is not configured." });

  const rows = await withPool(connection, async (pool) => {
    const result: { table: string; kind: string; privileges: Record<string, boolean> }[] = [];
    for (const [kind, tables] of [
      ["manager", MANAGER_TABLES],
      ["mirror", MIRROR_TABLES]
    ] as const) {
      for (const table of tables) {
        const record: Record<string, boolean> = {};
        for (const privilege of PRIVILEGES) {
          const { rows: answer } = await pool.query<{ allowed: boolean }>(
            "SELECT has_table_privilege('directory_sync', $1, $2) AS allowed",
            [`public."${table}"`, privilege]
          );
          record[privilege] = Boolean(answer[0]?.allowed);
        }
        result.push({ table, kind, privileges: record });
      }
    }
    return result;
  });

  const leaks = rows.filter((row) => row.kind === "manager" && Object.values(row.privileges).some(Boolean));
  return res.status(200).json({ ok: leaks.length === 0, rows, leaks: leaks.map((row) => row.table) });
}

async function sync(res: VercelResponse) {
  const baseUrl = process.env.DIRECTORY_BASE_URL;
  const key = process.env.DIRECTORY_INTEGRATION_KEY;
  const connection = syncConnectionString();
  if (!baseUrl || !key) return res.status(503).json({ error: "The Directory endpoint is not configured." });
  if (!connection) return res.status(503).json({ error: "The sync database role is not configured." });

  let snapshot: DirectorySnapshot;
  try {
    const result = await fetchSnapshot(baseUrl, key);
    if ("notModified" in result) return res.status(200).json({ ok: true, notModified: true });
    snapshot = result.snapshot;
    validateSnapshot(snapshot);
  } catch (error) {
    const drift = (error as { drift?: string[] }).drift ?? null;
    return res.status(drift ? 422 : 502).json({ ok: false, error: String((error as Error).message), drift });
  }

  const mapped = mapToMirror(snapshot);

  // Linking needs account names. They are read once over the app connection
  // (read-only, two columns) because the mirror role is denied "User"/"Agent";
  // every write below still goes through directory_sync.
  const admin = adminConnectionString();
  const candidates = admin
    ? await withPool(admin, async (pool) => {
        // This project's User table stores the name as displayName.
        const users = await pool.query<{ id: string; name: string }>(
          'SELECT id, "displayName" AS name FROM "User" WHERE active = true'
        );
        // A disabled agent is not a linking target: it would make a name ambiguous.
        const agents = await pool.query<{ id: string; name: string }>(
          `SELECT id, name FROM "Agent" WHERE status <> 'DISABLED'`
        );
        return { users: users.rows, agents: agents.rows };
      })
    : { users: [], agents: [] };

  const summary = await withPool(connection, async (pool) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      for (const member of mapped.members) {
        await client.query(
          `INSERT INTO directory_member (directory_id,name,kind,title,role_codes,dept_codes,active,availability,avatar_version,synced_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
           ON CONFLICT (directory_id) DO UPDATE SET name=EXCLUDED.name, kind=EXCLUDED.kind,
             title=EXCLUDED.title, role_codes=EXCLUDED.role_codes, dept_codes=EXCLUDED.dept_codes,
             active=EXCLUDED.active, availability=EXCLUDED.availability,
             avatar_version=EXCLUDED.avatar_version, synced_at=now()`,
          [
            member.directory_id,
            member.name,
            member.kind,
            member.title,
            member.role_codes,
            member.dept_codes,
            member.active,
            member.availability,
            member.avatar_version
          ]
        );
      }
      for (const task of mapped.tasks) {
        await client.query(
          `INSERT INTO directory_task (directory_id,title,status,status_code,project,assignee_directory_id,assignee_name,dept_codes,due_at,updated_at,gone,synced_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false,now())
           ON CONFLICT (directory_id) DO UPDATE SET title=EXCLUDED.title, status=EXCLUDED.status,
             status_code=EXCLUDED.status_code, project=EXCLUDED.project,
             assignee_directory_id=EXCLUDED.assignee_directory_id, assignee_name=EXCLUDED.assignee_name,
             dept_codes=EXCLUDED.dept_codes, due_at=EXCLUDED.due_at, updated_at=EXCLUDED.updated_at,
             gone=false, synced_at=now()`,
          [
            task.directory_id,
            task.title,
            task.status,
            task.status_code,
            task.project,
            task.assignee_directory_id,
            task.assignee_name,
            task.dept_codes,
            task.due_at,
            task.updated_at
          ]
        );
      }
      await client.query(
        `INSERT INTO directory_snapshot (id,rev,schema,payload,fetched_at) VALUES (1,$1,$2,$3,now())
         ON CONFLICT (id) DO UPDATE SET rev=EXCLUDED.rev, schema=EXCLUDED.schema,
           payload=EXCLUDED.payload, fetched_at=now()`,
        [snapshot.rev, snapshot.schema, JSON.stringify(snapshot)]
      );

      // Privacy lives on the member row only. Tasks the owner assigns directly are
      // ordinary tasks and stay visible; the Directory snapshot carries no assigner
      // field, so nothing here guesses one. Hiding a specific task is an explicit
      // owner action through ?mode=reveal.
      // Existence is public by default: the owner's private agent shows like any
      // other. Only her own output stays private, and that never reaches the
      // mirror. Set DIRECTORY_PRIVATE_AGENTS to hide a member row again.
      const privateNames = (process.env.DIRECTORY_PRIVATE_AGENTS ?? "")
        .split(",")
        .map((name) => name.trim().toLowerCase())
        .filter(Boolean);
      await client.query(
        `UPDATE directory_member
            SET is_private = (lower(btrim(name)) = ANY($1::text[]))
          WHERE is_private IS DISTINCT FROM (lower(btrim(name)) = ANY($1::text[]))`,
        [privateNames]
      );
      const { rows: privateCounts } = await client.query<{ members: string; tasks: string }>(
        `SELECT (SELECT count(*) FROM directory_member WHERE is_private) AS members,
                (SELECT count(*) FROM directory_task WHERE is_private AND gone = false) AS tasks`
      );

      // Linking reads the Manager's accounts through the mirror role on purpose:
      // it can see "User" and "Agent" only for reading names? It cannot, so the
      // candidate lists come from the app connection and are matched here.
      const { rows: linked } = await client.query(
        "SELECT directory_id, manager_user_id, manager_agent_id FROM directory_member"
      );
      const linkState = new Map<string, Record<string, unknown>>(
        linked.map((row) => [String(row.directory_id), row])
      );
      const links = autoLink(
        mapped.members.map((member) => ({
          ...member,
          manager_user_id: (linkState.get(member.directory_id)?.manager_user_id as string | null) ?? null,
          manager_agent_id: (linkState.get(member.directory_id)?.manager_agent_id as string | null) ?? null
        })),
        candidates.users,
        candidates.agents
      );
      for (const link of links.linked) {
        const column = link.kind === "agent" ? "manager_agent_id" : "manager_user_id";
        await client.query(
          `UPDATE directory_member SET ${column}=$2, link_method='auto:name', linked_at=now() WHERE directory_id=$1`,
          [link.directory_id, link.id]
        );
        await client.query(
          `INSERT INTO directory_link_log (directory_id,target_kind,target_id,method) VALUES ($1,$2,$3,'auto:name')`,
          [link.directory_id, link.kind, link.id]
        );
      }
      await client.query("COMMIT");

      return {
        linked: links.linked.length,
        ambiguous: links.ambiguous.length,
        unmatched: links.unmatched.length,
        privateMembers: Number(privateCounts[0]?.members ?? 0),
        privateTasks: Number(privateCounts[0]?.tasks ?? 0)
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  return res
    .status(200)
    .json({ ok: true, rev: snapshot.rev, counts: snapshot.counts ?? null, links: summary });
}

async function preview(req: VercelRequest, res: VercelResponse, isOwner: boolean) {
  const connection = syncConnectionString();
  if (!connection) return res.status(503).json({ error: "The sync database role is not configured." });
  const secret = process.env.AVATAR_TOKEN_SECRET;
  const origin = `https://${req.headers.host ?? "api.example.com"}`;

  // Private rows never leave the server for a non-owner, whatever the caller asks.
  // Owner sees everything. Everyone else sees a private row only when the owner
  // revealed that exact row, one at a time.
  const memberFilter = isOwner ? "" : "WHERE is_private = false OR revealed_at IS NOT NULL";
  const taskFilter = isOwner
    ? "WHERE gone = false"
    : "WHERE gone = false AND (is_private = false OR revealed_at IS NOT NULL)";

  const model = await withPool(connection, async (pool) => {
    const snapshot = await pool.query<{ rev: number; fetched_at: Date }>(
      "SELECT rev, fetched_at FROM directory_snapshot WHERE id = 1"
    );
    const members = await pool.query(
      `SELECT directory_id, name, kind, title, role_codes, dept_codes, active, availability,
              avatar_version, manager_user_id, manager_agent_id, link_method, linked_at,
              is_private, revealed_at, revealed_by, synced_at
         FROM directory_member ${memberFilter} ORDER BY name`
    );
    const tasks = await pool.query(
      `SELECT directory_id, title, status, status_code, project, assignee_directory_id, assignee_name,
              dept_codes, due_at, updated_at, gone, is_private, revealed_at, revealed_by, synced_at
         FROM directory_task ${taskFilter} ORDER BY due_at NULLS LAST`
    );
    const base = previewModel(snapshot.rows[0], members.rows, tasks.rows);
    const rows = members.rows.map((row) => ({
      ...row,
      linked_to: row.manager_agent_id ? "agent" : row.manager_user_id ? "user" : null,
      avatar_url:
        secret && row.avatar_version
          ? `${origin}/api/v1/integration/directory?mode=avatar&id=${encodeURIComponent(String(row.directory_id))}&t=${mintAvatarToken(secret, String(row.directory_id), String(row.avatar_version))}`
          : null
    }));
    return { ...base, members: rows };
  });

  return res.status(200).json(model);
}

async function avatar(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.AVATAR_TOKEN_SECRET;
  const baseUrl = process.env.DIRECTORY_BASE_URL;
  const key = process.env.DIRECTORY_INTEGRATION_KEY;
  const connection = syncConnectionString();
  if (!secret || !baseUrl || !key || !connection) return res.status(503).end();

  const id = String(req.query.id ?? "");
  const token = String(req.query.t ?? "");
  const version = await withPool(connection, async (pool) => {
    const { rows } = await pool.query<{ avatar_version: string | null }>(
      "SELECT avatar_version FROM directory_member WHERE directory_id = $1",
      [id]
    );
    return rows[0]?.avatar_version ?? null;
  });
  if (version === null) return res.status(404).end();
  if (!verifyAvatarToken(secret, id, version, token)) return res.status(401).end();

  const upstream = await fetch(`${baseUrl.replace(/\/$/, "")}/avatar/${encodeURIComponent(id)}`, {
    headers: { "x-directory-key": key }
  });
  if (!upstream.ok) return res.status(404).end();
  const bytes = Buffer.from(await upstream.arrayBuffer());
  res.setHeader("content-type", upstream.headers.get("content-type") ?? "image/jpeg");
  res.setHeader("cache-control", "private, max-age=600");
  return res.status(200).send(bytes);
}

// Owner-only switch that shows or hides one mirrored row. Nothing around it
// changes: revealing a member does not reveal her tasks, and vice versa.
async function reveal(req: VercelRequest, res: VercelResponse, actorId: string) {
  const connection = syncConnectionString();
  if (!connection) return res.status(503).json({ error: "The sync database role is not configured." });

  const body = (typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body ?? {})) as {
    kind?: string;
    id?: string;
    reveal?: boolean;
    private?: boolean;
  };
  const kind = body.kind === "task" ? "task" : body.kind === "member" ? "member" : null;
  const id = typeof body.id === "string" ? body.id : "";
  if (!kind || !id)
    return res.status(400).json({ error: "kind must be member or task, and id is required." });
  const table = kind === "task" ? "directory_task" : "directory_member";

  // private:true hides one row from everyone but the owner (and clears any reveal).
  // reveal:true shows one already-private row; reveal:false hides it again.
  const statement =
    body.private === true
      ? `UPDATE ${table} SET is_private = true, revealed_at = NULL, revealed_by = NULL WHERE directory_id = $1`
      : body.private === false
        ? `UPDATE ${table} SET is_private = false, revealed_at = NULL, revealed_by = NULL WHERE directory_id = $1`
        : `UPDATE ${table} SET revealed_at = $2, revealed_by = $3 WHERE directory_id = $1`;
  const values =
    body.private === true || body.private === false
      ? [id]
      : [id, body.reveal === false ? null : new Date().toISOString(), body.reveal === false ? null : actorId];

  const changed = await withPool(connection, async (pool) => {
    const { rowCount } = await pool.query(statement, values);
    return rowCount ?? 0;
  });

  if (!changed) return res.status(404).json({ error: "That mirrored row does not exist." });
  return res
    .status(200)
    .json({ ok: true, kind, id, private: body.private ?? null, reveal: body.reveal ?? null });
}

// One-time, INIT_TOKEN guarded: give the owner's private agent a real row in the
// Manager so the mirror has something to link to. Idempotent by fixed ids.
async function seedPrivateAgent(req: VercelRequest, res: VercelResponse) {
  const admin = adminConnectionString();
  if (!admin) return res.status(503).json({ error: "The database is not configured." });
  const body = (typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body ?? {})) as {
    name?: string;
    departmentNameAr?: string;
    provider?: string;
    role?: string;
    description?: string;
  };
  const name = (body.name ?? "Ozo").trim();
  const departmentNameAr = (body.departmentNameAr ?? "خاص").trim();
  const provider = (body.provider ?? "directory").trim();
  // The owner's own words for what she does; stored on the agent row as given.
  const role = (body.role ?? "سكرتيرة خاصة ليا — تنسيق مواعيد، ترتيب مهام").trim();
  if (!name || !departmentNameAr)
    return res.status(400).json({ error: "name and departmentNameAr are required." });

  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "private";
  const departmentId = `dept-private-${slug}`.slice(0, 60);
  const agentId = `agent-private-${slug}`.slice(0, 60);

  const result = await withPool(admin, async (pool) => {
    await pool.query(
      `INSERT INTO "Department" (id, "nameAr", description, active, "isPrivate", "createdAt")
       VALUES ($1,$2,$3,true,true,now())
       ON CONFLICT (id) DO UPDATE SET "isPrivate" = true, "nameAr" = EXCLUDED."nameAr"`,
      [departmentId, departmentNameAr, "قسم الوكيل الخاص — مرئي للمالك فقط"]
    );
    await pool.query(
      `INSERT INTO "Agent" (id, name, "isPrivate", provider, role, status, "departmentId", capabilities, "createdAt", "updatedAt")
       VALUES ($1,$2,true,$3,$4,'PLANNED'::"AgentConnectionStatus",$5,$6::jsonb,now(),now())
       ON CONFLICT (id) DO UPDATE SET "isPrivate" = true, "departmentId" = EXCLUDED."departmentId",
         name = EXCLUDED.name, role = EXCLUDED.role, capabilities = EXCLUDED.capabilities`,
      [
        agentId,
        name,
        provider,
        role,
        departmentId,
        JSON.stringify({ description: (body.description ?? role).trim(), source: "directory", private: true })
      ]
    );
    const { rows } = await pool.query<{ id: string; name: string; isPrivate: boolean }>(
      'SELECT id, name, "isPrivate" FROM "Agent" WHERE id = $1',
      [agentId]
    );
    return rows[0];
  });

  return res.status(200).json({ ok: true, departmentId, agent: result });
}

function initTokenOk(req: VercelRequest): boolean {
  const expected = process.env.INIT_TOKEN;
  const provided = req.headers["x-init-token"];
  const token = Array.isArray(provided) ? provided[0] : provided;
  return Boolean(expected && expected.length >= 32 && typeof token === "string" && token === expected);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const mode = typeof req.query.mode === "string" ? req.query.mode : "";

  if (mode === "migrate" || mode === "verify" || mode === "seed") {
    const allowed = mode === "verify" ? "GET" : "POST";
    if (req.method !== allowed) {
      res.setHeader("Allow", allowed);
      return res.status(405).json({ error: "Method not allowed." });
    }
    if (!initTokenOk(req)) return res.status(404).json({ error: "Not found." });
    try {
      if (mode === "migrate") return await migrate(res);
      if (mode === "seed") return await seedPrivateAgent(req, res);
      return await verifyPrivileges(res);
    } catch (error) {
      childLogger(requestIdOf(req)).error({ err: error, mode }, "maintenance step failed");
      return res.status(500).json({ error: `The ${mode} step failed.` });
    }
  }

  if (mode === "avatar") {
    try {
      return await avatar(req, res);
    } catch (error) {
      return res
        .status(502)
        .json({ error: "The avatar could not be fetched.", detail: (error as Error).message });
    }
  }

  try {
    const user = await requireUser(req, res);
    if (!user) return;
    // The whole bridge is `directory.sync`: the same two roles the inline check named, and a
    // refusal now writes an authz.denied row like every other gated route.
    if (
      !(await requirePermission(
        req,
        res,
        user,
        "directory.sync",
        "Only the owner or coordinator can use the Directory bridge."
      ))
    ) {
      return;
    }

    if (mode === "sync") {
      if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return res.status(405).json({ error: "Method not allowed." });
      }
      return await sync(res);
    }
    if (mode === "reveal") {
      if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return res.status(405).json({ error: "Method not allowed." });
      }
      if (user.role !== "OWNER") {
        return res.status(403).json({ error: "Only the owner can reveal or hide a private row." });
      }
      return await reveal(req, res, user.id);
    }
    if (mode === "preview" || mode === "") {
      if (req.method !== "GET") {
        res.setHeader("Allow", "GET");
        return res.status(405).json({ error: "Method not allowed." });
      }
      return await preview(req, res, user.role === "OWNER");
    }
    return res
      .status(400)
      .json({ error: "mode must be sync, preview, reveal, avatar, migrate, seed or verify." });
  } catch (error) {
    return res.status(500).json({
      error: "The Directory bridge request could not be completed.",
      detail: (error as Error).message
    });
  }
}
