#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { DatabaseSync } from "node:sqlite";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";

// Configuration: Local SQLite + Optional Cloud Sync
const defaultDir = path.join(os.homedir(), ".contexthalis");
const dbPath = process.env.CONTEXTHALIS_DB_PATH || path.join(defaultDir, "memory.db");
const CLOUD_API_KEY = process.env.CONTEXTHALIS_API_KEY || "";
const CLOUD_API_URL = (process.env.CONTEXTHALIS_API_URL || "https://contexthalis.com").replace(/\/$/, "");

fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new DatabaseSync(dbPath);

// Initialize Local Source-of-Truth Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    slug TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    goal TEXT NOT NULL,
    status TEXT DEFAULT 'active',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_slug TEXT NOT NULL,
    title TEXT NOT NULL,
    rationale TEXT NOT NULL,
    source_agent TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_slug) REFERENCES projects(slug)
  );

  CREATE TABLE IF NOT EXISTS project_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_slug TEXT NOT NULL,
    summary TEXT NOT NULL,
    next_steps TEXT NOT NULL,
    source_agent TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_slug) REFERENCES projects(slug)
  );
`);

async function cloudRequest(endpoint: string, method: "GET" | "POST", body?: unknown): Promise<{ ok: boolean; data?: any; error?: string }> {
  if (!CLOUD_API_KEY) return { ok: false, error: "Local-only mode" };
  try {
    const res = await fetch(`${CLOUD_API_URL}${endpoint}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${CLOUD_API_KEY}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) return { ok: false, error: (data as any)?.error || `HTTP ${res.status}` };
    return { ok: true, data };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Network error" };
  }
}

const server = new McpServer({
  name: "contexthalis-mcp",
  version: "0.2.0",
});

// Tool 1: Create or update a project
server.tool(
  "upsert_project",
  "Create or update a project in Contexthalis shared memory (Local + Cloud Sync).",
  {
    slug: z.string().describe("Unique project identifier (e.g., 'contexthalis-core')"),
    name: z.string().describe("Human-readable project name"),
    goal: z.string().describe("Core objective and architecture summary of the project"),
    status: z.enum(["active", "paused", "completed"]).default("active"),
  },
  async ({ slug, name, goal, status }) => {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO projects (slug, name, goal, status, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        name = excluded.name,
        goal = excluded.goal,
        status = excluded.status,
        updated_at = excluded.updated_at
    `).run(slug, name, goal, status, now);

    let syncNote = "Saved locally (SQLite).";
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest("/v1/projects", "POST", { slug, name, goal, status });
      syncNote = cloud.ok ? "Synced to Contexthalis Cloud (D1)." : `Saved locally (Cloud sync warning: ${cloud.error}).`;
    }

    return {
      content: [{ type: "text", text: `Project '${name}' (${slug}) updated. ${syncNote}` }],
    };
  }
);

// Tool 2: Log an architectural or product decision
server.tool(
  "log_decision",
  "Log an important technical or product decision with its rationale so other AI agents respect it.",
  {
    project_slug: z.string().describe("Project identifier"),
    title: z.string().describe("Short title of the decision"),
    rationale: z.string().describe("Why this decision was made and what alternatives were rejected"),
    source_agent: z.string().describe("Name of the AI tool logging this (e.g., 'Claude', 'Cursor', 'Codex')"),
  },
  async ({ project_slug, title, rationale, source_agent }) => {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR IGNORE INTO projects (slug, name, goal, status, updated_at)
      VALUES (?, ?, 'Auto-created project context', 'active', ?)
    `).run(project_slug, project_slug, now);

    db.prepare(`
      INSERT INTO decisions (project_slug, title, rationale, source_agent, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(project_slug, title, rationale, source_agent, now);

    let syncNote = "Saved locally.";
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest("/v1/decisions", "POST", { project_slug, title, rationale, source_agent });
      syncNote = cloud.ok ? "Synced to Cloud." : `Saved locally (Cloud sync warning: ${cloud.error}).`;
    }

    return {
      content: [{ type: "text", text: `Decision logged by ${source_agent} for '${project_slug}': ${title}. ${syncNote}` }],
    };
  }
);

// Tool 3: Save a handoff snapshot
server.tool(
  "save_snapshot",
  "Save a user-approved context snapshot before switching AI agents or ending a session.",
  {
    project_slug: z.string().describe("Project identifier"),
    summary: z.string().describe("Current state, completed work, and modified files"),
    next_steps: z.string().describe("Exact next action items for the next AI agent"),
    source_agent: z.string().describe("Name of the AI tool saving the snapshot"),
  },
  async ({ project_slug, summary, next_steps, source_agent }) => {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR IGNORE INTO projects (slug, name, goal, status, updated_at)
      VALUES (?, ?, 'Auto-created project context', 'active', ?)
    `).run(project_slug, project_slug, now);

    db.prepare(`
      INSERT INTO project_snapshots (project_slug, summary, next_steps, source_agent, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(project_slug, summary, next_steps, source_agent, now);

    let syncNote = "Saved locally.";
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest("/v1/snapshots", "POST", { project_slug, summary, next_steps, source_agent });
      syncNote = cloud.ok ? "Synced to Cloud." : `Saved locally (Cloud sync warning: ${cloud.error}).`;
    }

    return {
      content: [{ type: "text", text: `Snapshot saved by ${source_agent} for '${project_slug}'. ${syncNote}` }],
    };
  }
);

// Tool 4: Retrieve full project context (Cloud-first when API key is configured, with local fallback)
server.tool(
  "get_project_context",
  "Retrieve project goal, latest snapshot, and architectural decisions to resume work without starting over.",
  {
    project_slug: z.string().describe("Project identifier to load"),
  },
  async ({ project_slug }) => {
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest(`/v1/context/${encodeURIComponent(project_slug)}`, "GET");
      if (cloud.ok && cloud.data) {
        return {
          content: [{ type: "text", text: JSON.stringify({ source: "cloud", ...cloud.data }, null, 2) }],
        };
      }
    }

    const project = db.prepare("SELECT * FROM projects WHERE slug = ?").get(project_slug) as any;
    if (!project) {
      const allProjects = db.prepare("SELECT slug, name, status FROM projects").all() as any[];
      return {
        content: [
          {
            type: "text",
            text: allProjects.length
              ? `Project '${project_slug}' not found. Available projects: ${allProjects.map((p) => p.slug).join(", ")}`
              : "No projects stored in Contexthalis memory yet.",
          },
        ],
      };
    }

    const latestSnapshot = db
      .prepare("SELECT * FROM project_snapshots WHERE project_slug = ? ORDER BY id DESC LIMIT 1")
      .get(project_slug) as any;

    const decisions = db
      .prepare("SELECT title, rationale, source_agent, created_at FROM decisions WHERE project_slug = ? ORDER BY id DESC LIMIT 10")
      .all(project_slug) as any[];

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            { source: "local", project, latest_snapshot: latestSnapshot || null, recent_decisions: decisions },
            null,
            2
          ),
        },
      ],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("Fatal error in contexthalis-mcp:", error);
  process.exit(1);
});
