import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

async function startServer(t) {
  const client = new Client({ name: "memory-tests", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
    env: { CONTEXTHALIS_DB_PATH: ":memory:", CONTEXTHALIS_API_KEY: "" },
  }));

  async function call(name, args) {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, result.content[0]?.text);
    assert.equal(result.content[0]?.type, "text");
    return result.content[0].text;
  }

  return {
    call,
    context: async (slug) => JSON.parse(await call("get_project_context", { project_slug: slug })),
  };
}

test("get_project_context distinguishes an empty database from an unknown project", async (t) => {
  const { call } = await startServer(t);
  const emptyRes = await call("get_project_context", { project_slug: "missing" });
  assert.match(emptyRes, /No projects stored|not found/i);

  await call("upsert_project", { slug: "docs", name: "Docs", goal: "Write tutorials" });
  const unknownRes = await call("get_project_context", { project_slug: "missing" });
  assert.match(unknownRes, /not found[\s\S]*docs/i);
});

test("upsert_project applies defaults and updates the same slug", async (t) => {
  const { call, context } = await startServer(t);
  await call("upsert_project", { slug: "docs", name: "Docs", goal: "Write tutorials" });
  const initial = await context("docs");
  assert.equal(initial.source, "local");
  assert.equal(initial.project.goal, "Write tutorials");
  assert.equal(initial.project.status, "active");
  assert.equal(initial.latest_snapshot, null);
  assert.deepEqual(initial.recent_decisions, []);

  await call("upsert_project", { slug: "docs", name: "Guides", goal: "Revise manuals", status: "paused" });
  const updated = await context("docs");
  assert.equal(updated.project.name, "Guides");
  assert.equal(updated.project.goal, "Revise manuals");
  assert.equal(updated.project.status, "paused");
});

test("log_decision enforces pre-commit conflict detection and returns newest decisions", async (t) => {
  const { call, context } = await startServer(t);
  await call("log_decision", {
    project_slug: "docs",
    title: "Adopt SQLite local storage",
    rationale: "Zero dependency local storage",
    source_agent: "editor",
  });

  const conflictRaw = await call("log_decision", {
    project_slug: "docs",
    title: "Switch SQLite storage to Postgres",
    rationale: "Replacing local storage engine",
    source_agent: "reviewer",
  });
  const conflict = JSON.parse(conflictRaw);
  assert.equal(conflict.conflict_detected, true);
  assert.equal(conflict.conflicting_decisions.length, 1);

  for (let i = 1; i <= 15; i += 1) {
    await call("log_decision", {
      project_slug: "docs",
      title: `Choice ${i}`,
      rationale: "Main office",
      source_agent: "editor",
      force: true,
    });
  }

  const { recent_decisions } = await context("docs");
  assert.equal(recent_decisions.length, 15);
  assert.equal(recent_decisions[0].title, "Choice 15");
});

test("save_snapshot keeps the latest handoff separate for each project", async (t) => {
  const { call, context } = await startServer(t);
  const snapshot = {
    project_slug: "docs",
    summary: "Draft",
    next_steps: "Review",
    source_agent: "writer",
  };
  await call("save_snapshot", snapshot);
  await call("save_snapshot", { ...snapshot, summary: "Reviewed", next_steps: "Publish" });
  await call("save_snapshot", { ...snapshot, project_slug: "other", summary: "Unrelated" });

  await call("upsert_project", { slug: "docs", name: "Docs", goal: "Publish the guide" });
  const { project, latest_snapshot } = await context("docs");
  assert.equal(project.goal, "Publish the guide");
  assert.equal(latest_snapshot.summary, "Reviewed");
  assert.equal(latest_snapshot.next_steps, "Publish");
  assert.equal(latest_snapshot.source_agent, "writer");
});

test("global principles are auto-injected into get_project_context", async (t) => {
  const { call, context } = await startServer(t);
  await call("add_global_principle", {
    title: "Visual Inspection Gate",
    rule: "Inspect every generated image visually before approval",
    severity: "mandatory",
  });
  await call("upsert_project", { slug: "ui", name: "UI App", goal: "Build frontend" });

  const res = await context("ui");
  assert.equal(res.mandatory_global_principles.length, 1);
  assert.equal(res.mandatory_global_principles[0].title, "Visual Inspection Gate");
});


