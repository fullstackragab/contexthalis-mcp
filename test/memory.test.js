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
    assert.equal(result.content[0].type, "text");
    return result.content[0].text;
  }

  return {
    call,
    context: async (slug) => JSON.parse(await call("get_project_context", { project_slug: slug })),
  };
}

test("get_project_context distinguishes an empty database from an unknown project", async (t) => {
  const { call } = await startServer(t);
  const missing = { project_slug: "missing" };
  assert.match(await call("get_project_context", missing), /No projects stored/);
  await call("upsert_project", { slug: "docs", name: "Docs", goal: "Write tutorials" });
  assert.match(await call("get_project_context", missing), /not found.*Available projects: docs/);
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

  const update = { slug: "docs", name: "Guide", goal: "Review examples", status: "paused" };
  await call("upsert_project", update);
  const { project } = await context("docs");
  assert.equal(project.slug, update.slug);
  assert.equal(project.name, update.name);
  assert.equal(project.goal, update.goal);
  assert.equal(project.status, update.status);
});

test("log_decision returns only the ten newest decisions for the requested project", async (t) => {
  const { call, context } = await startServer(t);
  const decision = { source_agent: "editor", rationale: "Works offline" };
  for (let i = 1; i <= 11; i++) {
    await call("log_decision", { ...decision, project_slug: "docs", title: `Choice ${i}` });
  }
  await call("log_decision", { ...decision, project_slug: "other", title: "Unrelated" });

  const { project, recent_decisions } = await context("docs");
  assert.equal(project.slug, "docs");
  assert.deepEqual(
    recent_decisions.map((entry) => entry.title),
    Array.from({ length: 10 }, (_, i) => `Choice ${11 - i}`),
  );
  assert.equal(recent_decisions[0].rationale, decision.rationale);
  assert.equal(recent_decisions[0].source_agent, decision.source_agent);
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
