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
    env: { CONTEXTHALIS_DB_PATH: join(dir, "memory.db"), CONTEXTHALIS_API_KEY: "" },
  });
  t.after(async () => {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  });
  await client.connect(transport);
  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result));
    assert.equal(result.content[0]?.type, "text");
    return result.content[0].text;
  };
  const create = (slug, name, goal) => call("upsert_project", { slug, name, goal });
  const decision = async (slug, title, rationale, extra = {}) => {
    const response = await call("log_decision", {
      project_slug: slug, title, rationale, source_agent: "Synthetic agent", ...extra,
    });
    assert.ok(response.startsWith(`Decision logged by Synthetic agent for '${slug}': ${title}.`), response);
  };
  const snapshot = (slug, summary, next_steps) => call("save_snapshot", {
    project_slug: slug, summary, next_steps, source_agent: "Synthetic agent",
  });
  const exportProject = (slug) => call("export_project_markdown", { project_slug: slug });

  await create("sample", "Example project", "Build a local test.\nPreserve 한국어.");
  await create("different", "Other project", "Not exported");
  const titles = ["Almanac", "Beacon", "Cobalt", "Dune", "Ember", "Fern",
    "Grove", "Harbor", "Indigo", "Jade", "Kite", "Lumen"];
  for (const title of titles) {
    await decision("sample", title, `Rationale for ${title}`);
  }
  await decision("different", "Unrelated decision", "Not exported");
  const conflict = JSON.parse(await call("log_decision", {
    project_slug: "sample", title: "Almanac revision", rationale: "Blocked overlap",
    source_agent: "Synthetic agent",
  }));
  assert.equal(conflict.conflict_detected, true);
  assert.equal(conflict.conflicting_decisions.length, 1);
  await snapshot("sample", "Obsolete snapshot", "Old steps");
  await snapshot("sample", "Current snapshot", "Run tests");
  const before = await call("get_project_context", { project_slug: "sample" });
  const output = await exportProject("sample");
  assert.equal(await call("get_project_context", { project_slug: "sample" }), before);
  assert.match(output, /^# Example project\n/);
  assert.match(output, /## Goal\n\nBuild a local test\.\nPreserve 한국어\./);
  assert.match(output, /## Decisions/);
  const history = output.split("## Decisions\n\n")[1].split("\n\n## Latest snapshot")[0];
  assert.deepEqual([...history.matchAll(/^### (.+)$/gm)].map((m) => m[1]), [...titles].reverse());
  for (const title of titles) assert.ok(history.includes(`Rationale for ${title}`));
  assert.equal((history.match(/Status: active\./g) || []).length, titles.length);
  assert.doesNotMatch(output, /Almanac revision|Blocked overlap/);
  assert.match(output, /## Latest snapshot[\s\S]+Current snapshot[\s\S]+Run tests/);
  assert.doesNotMatch(output, /Obsolete snapshot|Old steps|Other project|Not exported|Unrelated decision/);

  // A superseded record remains in the historical export, explicitly labeled.
  await decision("sample", "Revised Almanac", "Approved replacement", {
    supersede_decision_id: conflict.conflicting_decisions[0].id,
  });
  const revised = await exportProject("sample");
  assert.match(revised, /### Revised Almanac\n\n\*Status: active\./);
  assert.match(revised, /### Almanac\n\n\*Status: superseded\./);

  await create("empty", "Empty project", "No history");
  assert.match(await exportProject("empty"), /No decisions recorded\.[\s\S]+No snapshots recorded\./);
  assert.match(await exportProject("missing"), /Project 'missing' not found/);
});
