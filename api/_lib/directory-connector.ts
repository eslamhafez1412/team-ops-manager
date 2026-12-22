// Directory -> Manager bridge, read-only on the Directory side.
// Nothing here writes to Directory, and nothing writes to the Manager's own tables:
// the only rows touched are directory_snapshot / directory_member / directory_task.

import { createHmac, timingSafeEqual } from "node:crypto";

export const SNAPSHOT_SCHEMA = "directory.snapshot/1";

export interface DirectorySnapshot {
  schema: string;
  rev: number;
  counts?: Record<string, number>;
  departments?: { id: string; name: string }[];
  members: {
    id: string;
    name: string;
    kind?: string;
    title?: string;
    roles?: string[];
    departments?: string[];
    active?: boolean;
    availability?: string;
    avatarVersion?: string;
  }[];
  tasks: {
    id: string;
    title: string;
    status?: string;
    statusCode: string;
    assigneeId?: string;
    assigneeName?: string;
    departments?: string[];
    project?: string;
    dueAt?: string | null;
    updatedAt?: string | null;
  }[];
  drift?: string[];
}

export async function fetchSnapshot(
  baseUrl: string,
  key: string,
  ifNoneMatch?: string
): Promise<{ notModified: true } | { snapshot: DirectorySnapshot }> {
  const headers: Record<string, string> = { "x-directory-key": key, accept: "application/json" };
  if (ifNoneMatch) headers["if-none-match"] = ifNoneMatch;
  const response = await fetch(baseUrl.replace(/\/$/, "") + "/api/integration/v1/snapshot", {
    method: "GET",
    headers
  });
  if (response.status === 304) return { notModified: true };
  const body = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
  } & Partial<DirectorySnapshot>;
  if (!response.ok || !body.ok) {
    throw new Error(`directory snapshot failed: HTTP ${response.status} ${body.error ?? ""}`.trim());
  }
  return { snapshot: body as DirectorySnapshot };
}

export function validateSnapshot(snapshot: DirectorySnapshot): true {
  if (!snapshot || snapshot.schema !== SNAPSHOT_SCHEMA)
    throw new Error(`schema mismatch: ${snapshot?.schema}`);
  if (!Array.isArray(snapshot.members) || !Array.isArray(snapshot.tasks))
    throw new Error("members/tasks missing");
  if (typeof snapshot.rev !== "number") throw new Error("rev missing");
  if (snapshot.drift && snapshot.drift.length > 0) {
    // Field drift stops the sync instead of quietly showing partial data.
    const error = new Error(`schema drift: ${snapshot.drift.slice(0, 3).join(" | ")}`) as Error & {
      drift?: string[];
    };
    error.drift = snapshot.drift;
    throw error;
  }
  return true;
}

export function mapToMirror(snapshot: DirectorySnapshot) {
  return {
    departments: (snapshot.departments ?? []).map((department) => ({
      id: department.id,
      name: department.name
    })),
    members: snapshot.members.map((member) => ({
      directory_id: member.id,
      name: member.name,
      kind: member.kind ?? null,
      title: member.title ?? null,
      role_codes: Array.isArray(member.roles) ? member.roles : [],
      dept_codes: Array.isArray(member.departments) ? member.departments : [],
      active: Boolean(member.active),
      availability: member.availability ?? null,
      avatar_version: member.avatarVersion ?? null
    })),
    tasks: snapshot.tasks.map((task) => ({
      directory_id: task.id,
      title: task.title,
      status: task.status ?? null,
      status_code: task.statusCode,
      project: task.project ?? null,
      assignee_directory_id: task.assigneeId ?? null,
      assignee_name: task.assigneeName ?? null,
      dept_codes: Array.isArray(task.departments) ? task.departments : [],
      due_at: task.dueAt ?? null,
      updated_at: task.updatedAt ?? null
    }))
  };
}

export interface PreviewModel {
  snapshot: { rev: number; fetched_at: string } | null;
  members: Record<string, unknown>[];
  tasks: Record<string, unknown>[];
  unlinked: string[];
  counts: { members: number; tasks: number };
}

export function previewModel(
  snapshotRow: { rev: number; fetched_at: Date | string } | undefined,
  memberRows: Record<string, unknown>[],
  taskRows: Record<string, unknown>[]
): PreviewModel {
  return {
    snapshot: snapshotRow
      ? { rev: snapshotRow.rev, fetched_at: new Date(snapshotRow.fetched_at).toISOString() }
      : null,
    members: memberRows,
    tasks: taskRows,
    // A member with no Manager account is shown as unlinked, never auto-created.
    unlinked: memberRows.filter((row) => row.manager_user_id === null).map((row) => String(row.directory_id)),
    counts: { members: memberRows.length, tasks: taskRows.length }
  };
}

// Arabic-aware name normalisation, so "أحمد" and "احمد" match.
export function normName(value: string): string {
  return String(value ?? "")
    .replace(/[\u064B-\u0650\u065F\u0640]/g, "")
    .toLowerCase()
    .replace(/[أإآٱىة]/g, (ch) => ({ أ: "ا", إ: "ا", آ: "ا", ٱ: "ا", ى: "ي", ة: "ه" })[ch] ?? ch)
    .replace(/\s+/g, " ")
    .trim();
}

export interface LinkCandidate {
  id: string;
  name: string;
}
export interface AutoLinkResult {
  linked: { directory_id: string; kind: "user" | "agent"; id: string }[];
  ambiguous: string[];
  unmatched: string[];
}

// A member is linked only when exactly one account (human or agent) carries the
// same normalised name. Ambiguity and misses leave the link column empty: no
// account is ever created, and nothing is guessed.
export function autoLink(
  members: {
    directory_id: string;
    name: string;
    manager_user_id?: string | null;
    manager_agent_id?: string | null;
  }[],
  users: LinkCandidate[],
  agents: LinkCandidate[]
): AutoLinkResult {
  const index = new Map<string, { kind: "user" | "agent"; id: string }[]>();
  const add = (list: LinkCandidate[], kind: "user" | "agent") => {
    for (const item of list) {
      const key = normName(item.name);
      if (!key) continue;
      index.set(key, [...(index.get(key) ?? []), { kind, id: item.id }]);
    }
  };
  add(users, "user");
  add(agents, "agent");

  const out: AutoLinkResult = { linked: [], ambiguous: [], unmatched: [] };
  for (const member of members) {
    if (member.manager_user_id || member.manager_agent_id) continue;
    const candidates = index.get(normName(member.name)) ?? [];
    if (candidates.length === 1) {
      out.linked.push({
        directory_id: member.directory_id,
        kind: candidates[0]!.kind,
        id: candidates[0]!.id
      });
    } else if (candidates.length > 1) {
      out.ambiguous.push(member.directory_id);
    } else {
      out.unmatched.push(member.directory_id);
    }
  }
  return out;
}

const AVATAR_TTL_SECONDS = 600;

export function mintAvatarToken(secret: string, memberId: string, version: string | null): string {
  const exp = Math.floor(Date.now() / 1000) + AVATAR_TTL_SECONDS;
  const signature = createHmac("sha256", secret)
    .update(`${memberId}|${version ?? ""}|${exp}`)
    .digest("base64url");
  return `${exp}.${signature}`;
}

export function verifyAvatarToken(
  secret: string,
  memberId: string,
  version: string | null,
  token: string
): boolean {
  const [expiry, signature] = String(token ?? "").split(".");
  const exp = Number(expiry);
  if (!exp || !signature) return false;
  if (exp * 1000 < Date.now()) return false;
  const want = createHmac("sha256", secret)
    .update(`${memberId}|${version ?? ""}|${exp}`)
    .digest("base64url");
  const a = Buffer.from(signature);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
