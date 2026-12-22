// Model C: a task is assigned to a person, to an agent, or to both — never to nobody.
//
// The rule lives in createTaskSchema, so it runs before any handler sees the body.
// These tests pin the schema itself: a human-only task must be accepted without an
// agent, and a task with no assignee at all must be refused.
import test from "node:test";
import assert from "node:assert/strict";
import { createTaskSchema } from "../dist/api/_lib/schemas.js";

const base = {
  title: "Prepare the launch checklist",
  departmentId: "ops",
  deliverable: "A checklist the owner can read",
  acceptanceCriteria: ["Every step names an owner"]
};

test("a human-only task is accepted without an agent", () => {
  const parsed = createTaskSchema.safeParse({ ...base, assignedUserId: "person-a" });
  assert.equal(parsed.success, true, parsed.error?.issues?.[0]?.message);
  assert.equal(parsed.data?.assigneeAgentId, undefined);
});

test("an explicit null agent still describes a human-only task", () => {
  const parsed = createTaskSchema.safeParse({
    ...base,
    assignedUserId: "person-a",
    assigneeAgentId: null
  });
  assert.equal(parsed.success, true, parsed.error?.issues?.[0]?.message);
});

test("an agent-only task is still accepted", () => {
  const parsed = createTaskSchema.safeParse({ ...base, assigneeAgentId: "writer-agent" });
  assert.equal(parsed.success, true, parsed.error?.issues?.[0]?.message);
});

test("a hybrid task is accepted", () => {
  const parsed = createTaskSchema.safeParse({
    ...base,
    assigneeAgentId: "writer-agent",
    assignedUserId: "person-a"
  });
  assert.equal(parsed.success, true, parsed.error?.issues?.[0]?.message);
});

test("a task with no assignee is refused", () => {
  const parsed = createTaskSchema.safeParse({ ...base, assigneeAgentId: null, assignedUserId: null });
  assert.equal(parsed.success, false);
  const messages = (parsed.error?.issues ?? []).map((issue) => issue.message);
  assert.ok(
    messages.includes("A task needs an assignee: a person, an agent, or both."),
    `unexpected issues: ${JSON.stringify(messages)}`
  );
});
