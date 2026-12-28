import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

test("exports only the requested project, decisions and latest snapshot", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "contexthalis-test-"));
  const client = new Client({ name: "test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
    env: { CONTEXTHALIS_DB_PATH: join(dir, "memory.db") },
  });
  t.after(async () => {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  });
  await client.connect(transport);
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result));
    return result.content[0].text;
  };
  const create = (slug, name, goal) => call("upsert_project", { slug, name, goal });
  const decision = (slug, title, rationale) => call("log_decision", {
    project_slug: slug, title, rationale, source_agent: "Synthetic agent",
  });
  const snapshot = (slug, summary, next_steps) => call("save_snapshot", {
    project_slug: slug, summary, next_steps, source_agent: "Synthetic agent",
  });
  const exportProject = (slug) => call("export_project_markdown", { project_slug: slug });

  await create("sample", "Example project", "Build a local test.\nPreserve 한국어.");
  await create("different", "Other project", "Not exported");
  await decision("sample", "First decision", "Reason one");
  for (let i = 0; i < 10; i++) {
    await decision("sample", `Intermediate decision ${i}`, "Additional history");
  }
  await decision("sample", "Second decision", "Reason two");
  await decision("different", "Unrelated decision", "Not exported");
  await snapshot("sample", "Obsolete snapshot", "Old steps");
  await snapshot("sample", "Current snapshot", "Run tests");
  const before = await call("get_project_context", { project_slug: "sample" });
  const output = await exportProject("sample");
  assert.equal(await call("get_project_context", { project_slug: "sample" }), before);
  assert.match(output, /^# Example project\n/);
  assert.match(output, /## Goal\n\nBuild a local test\.\nPreserve 한국어\./);
  assert.match(output, /## Decisions/);
  assert.match(output, /Second decision[\s\S]+Reason two[\s\S]+First decision[\s\S]+Reason one/);
  assert.match(output, /## Latest snapshot[\s\S]+Current snapshot[\s\S]+Run tests/);
  assert.doesNotMatch(output, /Obsolete snapshot|Old steps|Other project|Not exported|Unrelated decision/);

  await create("empty", "Empty project", "No history");
  assert.match(await exportProject("empty"), /No decisions recorded\.[\s\S]+No snapshots recorded\./);
  assert.match(await exportProject("missing"), /Project 'missing' not found/);
});
