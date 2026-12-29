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
    status TEXT DEFAULT 'active',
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

// Safe migration for existing v0.1.0/v0.2.0 local SQLite databases
try {
  db.exec(`ALTER TABLE decisions ADD COLUMN status TEXT DEFAULT 'active';`);
} catch {
  // Column already exists
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "use", "using", "adopt", "add", "set", "make",
  "from", "into", "that", "this", "will", "should", "must", "based", "over",
  "instead", "architecture", "system", "project", "layer", "data", "service"
]);

function extractKeywords(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(words);
}

interface DecisionRow {
  id: number;
  title: string;
  rationale: string;
  source_agent: string;
  status: string;
  created_at: string;
}

function findLocalConflicts(existing: DecisionRow[], newTitle: string, newRationale: string) {
  const newTokens = extractKeywords(`${newTitle} ${newRationale}`);
  if (newTokens.size === 0) return [];

  const matches: Array<DecisionRow & { overlap_keywords: string[] }> = [];
  for (const dec of existing) {
    const oldTokens = extractKeywords(`${dec.title} ${dec.rationale}`);
    const overlap = [...newTokens].filter((t) => oldTokens.has(t));
    if (overlap.length >= 2 || (overlap.length === 1 && newTokens.size <= 3 && oldTokens.size <= 3)) {
      matches.push({ ...dec, overlap_keywords: overlap });
    }
  }
  return matches;
}

async function cloudRequest(
  endpoint: string,
  method: "GET" | "POST",
  body?: unknown
): Promise<{ ok: boolean; status: number; data?: any; error?: string }> {
  if (!CLOUD_API_KEY) return { ok: false, status: 0, error: "Local-only mode" };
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
    if (!res.ok) {
      return { ok: false, status: res.status, data, error: (data as any)?.error || `HTTP ${res.status}` };
    }
    return { ok: true, status: res.status, data };
  } catch (err: any) {
    return { ok: false, status: 0, error: err?.message || "Network error" };
  }
}

const server = new McpServer({
  name: "contexthalis-mcp",
  version: "0.3.0",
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

// Tool 2: Log an architectural or product decision with Pre-Commit Conflict Detection (v0.3.0)
server.tool(
  "log_decision",
  "Log an important technical or product decision. Performs pre-commit conflict detection against active decisions unless force=true or supersede_decision_id is provided.",
  {
    project_slug: z.string().describe("Project identifier"),
    title: z.string().describe("Short title of the decision"),
    rationale: z.string().describe("Why this decision was made and what alternatives were rejected"),
    source_agent: z.string().describe("Name of the AI tool logging this (e.g., 'Claude', 'Cursor', 'Codex')"),
    force: z.boolean().optional().default(false).describe("Set to true only after user confirms keeping both decisions despite overlap"),
    supersede_decision_id: z.number().int().optional().describe("ID of an existing active decision to mark as 'superseded' when replacing it with user approval"),
  },
  async ({ project_slug, title, rationale, source_agent, force, supersede_decision_id }) => {
    const now = new Date().toISOString();

    // 1. Pre-Commit Conflict Check (Local SQLite)
    if (!force && !supersede_decision_id) {
      const activeLocal = db
        .prepare("SELECT id, title, rationale, source_agent, COALESCE(status, 'active') as status, created_at FROM decisions WHERE project_slug = ? AND COALESCE(status, 'active') = 'active' ORDER BY id DESC")
        .all(project_slug) as unknown as DecisionRow[];

      const conflicts = findLocalConflicts(activeLocal, title, rationale);
      if (conflicts.length > 0) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  conflict_detected: true,
                  action_required:
                    "STOP: Potential conflict detected with existing active decision(s). Present these conflicting decisions to the user and ask whether to: (1) supersede an existing decision by calling log_decision again with supersede_decision_id=<id>, (2) keep both by calling with force=true, or (3) cancel.",
                  conflicting_decisions: conflicts,
                },
                null,
                2
              ),
            },
          ],
        };
      }
    }

    // 2. Check Cloud Conflict if API key is active
    let cloudSyncNote = "Saved locally.";
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest("/v1/decisions", "POST", {
        project_slug,
        title,
        rationale,
        source_agent,
        force: Boolean(force),
        supersede_decision_id: supersede_decision_id || null,
      });

      if (cloud.status === 409 && cloud.data?.conflict_detected) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  conflict_detected: true,
                  source: "cloud",
                  action_required:
                    "STOP: Cloud conflict detected with existing active decision(s). Ask the user whether to supersede an existing decision ID (supersede_decision_id=<id>) or force commit (force=true).",
                  conflicting_decisions: cloud.data.conflicting_decisions,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      cloudSyncNote = cloud.ok ? "Synced to Cloud." : `Saved locally (Cloud sync warning: ${cloud.error}).`;
    }

    // 3. Persist locally
    db.prepare(`
      INSERT OR IGNORE INTO projects (slug, name, goal, status, updated_at)
      VALUES (?, ?, 'Auto-created project context', 'active', ?)
    `).run(project_slug, project_slug, now);

    if (supersede_decision_id) {
      db.prepare("UPDATE decisions SET status = 'superseded' WHERE project_slug = ? AND id = ?").run(
        project_slug,
        supersede_decision_id
      );
    }

    const res = db
      .prepare(`
        INSERT INTO decisions (project_slug, title, rationale, source_agent, status, created_at)
        VALUES (?, ?, ?, ?, 'active', ?)
      `)
      .run(project_slug, title, rationale, source_agent, now);

    const supersedeNote = supersede_decision_id ? ` (Superseded decision #${supersede_decision_id})` : "";
    return {
      content: [
        {
          type: "text",
          text: `Decision #${res.lastInsertRowid} logged as ACTIVE by ${source_agent} for '${project_slug}': ${title}${supersedeNote}. ${cloudSyncNote}`,
        },
      ],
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

// Tool 4: Retrieve full project context (separating active vs superseded decisions)
server.tool(
  "get_project_context",
  "Retrieve project goal, latest snapshot, and active architectural decisions to resume work without starting over.",
  {
    project_slug: z.string().describe("Project identifier to load"),
  },
  async ({ project_slug }) => {
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest(`/v1/context/${encodeURIComponent(project_slug)}`, "GET");
      if (cloud.ok && cloud.data) {
        const allDecisions = cloud.data.recent_decisions || [];
        const activeDecisions = allDecisions.filter((d: any) => (d.status || "active") === "active");
        const supersededDecisions = allDecisions.filter((d: any) => d.status === "superseded");
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  source: "cloud",
                  project: cloud.data.project,
                  latest_snapshot: cloud.data.latest_snapshot,
                  active_decisions: activeDecisions,
                  superseded_decisions: supersededDecisions,
                },
                null,
                2
              ),
            },
          ],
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

    const allDecisions = db
      .prepare("SELECT id, title, rationale, source_agent, COALESCE(status, 'active') as status, created_at FROM decisions WHERE project_slug = ? ORDER BY id DESC LIMIT 15")
      .all(project_slug) as unknown as DecisionRow[];

    const activeDecisions = allDecisions.filter((d) => d.status === "active");
    const supersededDecisions = allDecisions.filter((d) => d.status === "superseded");

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              source: "local",
              project,
              latest_snapshot: latestSnapshot || null,
              active_decisions: activeDecisions,
              superseded_decisions: supersededDecisions,
            },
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
