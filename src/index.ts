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

// Initialize Dual-Layer Source-of-Truth Schema (v0.4.0)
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

  CREATE TABLE IF NOT EXISTS external_tasks (
    task_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    vendor TEXT NOT NULL,
    schedule TEXT NOT NULL,
    status TEXT DEFAULT 'active',
    vendor_url TEXT DEFAULT '',
    last_run_summary TEXT DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS activity_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_slug TEXT DEFAULT '',
    action TEXT NOT NULL,
    detail TEXT NOT NULL,
    source_agent TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS global_principles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    rule TEXT NOT NULL,
    severity TEXT DEFAULT 'mandatory',
    active INTEGER DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS personal_vault (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    security_level TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);;

// Safe migration for existing v0.1/v0.2 local SQLite databases
try {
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

  CREATE TABLE IF NOT EXISTS external_tasks (
    task_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    vendor TEXT NOT NULL,
    schedule TEXT NOT NULL,
    status TEXT DEFAULT 'active',
    vendor_url TEXT DEFAULT '',
    last_run_summary TEXT DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS activity_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_slug TEXT DEFAULT '',
    action TEXT NOT NULL,
    detail TEXT NOT NULL,
    source_agent TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS global_principles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    rule TEXT NOT NULL,
    severity TEXT DEFAULT 'mandatory',
    active INTEGER DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS personal_vault (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    security_level TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);
} catch {
  // Column already exists
}

const STOP_WORDS = new Set([
  "use", "using", "with", "for", "the", "and", "to", "in", "on", "of", "a", "an",
  "adopt", "switch", "replace", "add", "update", "project", "system", "layer"
]);

function extractKeywords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06FF\s-]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
  );
}

function hasOverlap(titleA: string, titleB: string): boolean {
  const a = extractKeywords(titleA);
  const b = extractKeywords(titleB);
  let shared = 0;
  for (const word of a) {
    if (b.has(word)) shared++;
  }
  return shared >= 1 && (shared >= 2 || a.size <= 2 || b.size <= 2);
}

function logLocalActivity(projectSlug: string, action: string, detail: string, sourceAgent: string) {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO activity_ledger (project_slug, action, detail, source_agent, created_at) VALUES (?, ?, ?, ?, ?)`
  ).run(projectSlug, action, detail, sourceAgent, now);
}

async function cloudRequest(
  endpoint: string,
  method: "GET" | "POST",
  body?: unknown
): Promise<{ ok: boolean; status?: number; data?: any; error?: string }> {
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
    if (!res.ok) {
      return { ok: false, status: res.status, data, error: (data as any)?.error || `HTTP ${res.status}` };
    }
    return { ok: true, status: res.status, data };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Network error" };
  }
}

const server = new McpServer({
  name: "contexthalis-mcp",
  version: "1.0.0",
});

// Tool 1: Add a global principle or guardrail
server.tool(
  "add_global_principle",
  "Add a rule that applies across all projects and agents.",
  {
    title: z.string().min(1).max(200),
    rule: z.string().min(1).max(5000),
    severity: z.enum(["mandatory", "advisory"]).default("mandatory"),
    source_agent: z.string().default("MCP Client"),
  },
  async ({ title, rule, severity, source_agent }) => {
    const now = new Date().toISOString();
    const result = db.prepare("INSERT INTO global_principles (title, rule, severity, active, created_at) VALUES (?, ?, ?, 1, ?)").run(title.trim(), rule.trim(), severity, now);
    logLocalActivity("", "ADD_GLOBAL_PRINCIPLE", `[${severity}] ${title.trim()}`, source_agent);
    let syncNote = "Saved locally (SQLite).";
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest("/v1/principles", "POST", { title: title.trim(), rule: rule.trim(), severity, source_agent });
      syncNote = cloud.ok ? "Synced to Contexthalis Cloud (D1)." : `Cloud sync warning: ${cloud.error}`;
    }
    return { content: [{ type: "text", text: `Global principle #${result.lastInsertRowid} added. ${syncNote}` }] };
  }
);

// Tool 2: Retrieve active global principles
server.tool(
  "get_global_principles",
  "Get active global principles and guardrails, preferring the cloud copy when available.",
  {},
  async () => {
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest("/v1/principles", "GET");
      if (cloud.ok && cloud.data) return { content: [{ type: "text", text: JSON.stringify({ source: "cloud", ...cloud.data }, null, 2) }] };
    }
    const principles = db.prepare("SELECT id, title, rule, severity, created_at FROM global_principles WHERE active = 1 ORDER BY id ASC").all();
    return { content: [{ type: "text", text: JSON.stringify({ source: "local", principles }, null, 2) }] };
  }
);

// Tool 1: Create or update a project
server.tool(
  "upsert_project",
  "Create or update a project in Contexthalis shared memory (Local + Cloud Sync).",
  {
    slug: z.string().describe("Unique project identifier (e.g., 'agent-gateway')"),
    name: z.string().describe("Human-readable project name"),
    goal: z.string().describe("Core objective and architecture summary of the project"),
    status: z.enum(["active", "paused", "completed"]).default("active"),
    source_agent: z.string().default("MCP Client").describe("Name of the AI tool making the update"),
  },
  async ({ slug, name, goal, status, source_agent }) => {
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

    logLocalActivity(slug, "UPSERT_PROJECT", `Updated project '${name}' (${status})`, source_agent);

    let syncNote = "Saved locally (SQLite).";
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest("/v1/projects", "POST", { slug, name, goal, status, source_agent });
      syncNote = cloud.ok ? "Synced to Contexthalis Cloud (D1)." : `Saved locally (Cloud sync warning: ${cloud.error}).`;
    }

    return {
      content: [{ type: "text", text: `Project '${name}' (${slug}) updated. ${syncNote}` }],
    };
  }
);

// Tool 2: Log an architectural decision with Pre-Commit Conflict Detection
server.tool(
  "log_decision",
  "Log an important technical or product decision with pre-commit conflict detection so other AI agents respect it.",
  {
    project_slug: z.string().describe("Project identifier"),
    title: z.string().describe("Short title of the decision"),
    rationale: z.string().describe("Why this decision was made and what alternatives were rejected"),
    source_agent: z.string().describe("Name of the AI tool logging this (e.g., 'Claude', 'Cursor', 'Codex')"),
    force: z.boolean().default(false).describe("Set to true only after user explicitly confirms keeping alongside conflicting decisions"),
    supersede_decision_id: z.number().optional().describe("ID of an existing active decision to mark as 'superseded' upon user approval"),
  },
  async ({ project_slug, title, rationale, source_agent, force, supersede_decision_id }) => {
    if (!force && !supersede_decision_id) {
      const localActive = db
        .prepare("SELECT id, title, rationale, source_agent, created_at FROM decisions WHERE project_slug = ? AND COALESCE(status, 'active') = 'active'")
        .all(project_slug) as any[];
      const localConflicts = localActive.filter((d) => hasOverlap(title, d.title));

      if (localConflicts.length > 0) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  conflict_detected: true,
                  message:
                    "Potential conflict with existing active decision(s). Ask the user for confirmation before committing, then retry with 'supersede_decision_id' to replace an old decision or 'force: true' to keep both.",
                  conflicting_decisions: localConflicts,
                },
                null,
                2
              ),
            },
          ],
        };
      }
    }

    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest("/v1/decisions", "POST", {
        project_slug,
        title,
        rationale,
        source_agent,
        force,
        supersede_decision_id,
      });

      if (!cloud.ok && cloud.status === 409 && cloud.data?.conflict_detected) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  conflict_detected: true,
                  message:
                    "Cloud conflict detected with existing active decision(s). Ask the user for confirmation, then retry with 'supersede_decision_id' or 'force: true'.",
                  conflicting_decisions: cloud.data.conflicts,
                },
                null,
                2
              ),
            },
          ],
        };
      }
    }

    const now = new Date().toISOString();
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

    db.prepare(`
      INSERT INTO decisions (project_slug, title, rationale, source_agent, status, created_at)
      VALUES (?, ?, ?, ?, 'active', ?)
    `).run(project_slug, title, rationale, source_agent, now);

    logLocalActivity(
      project_slug,
      "LOG_DECISION",
      supersede_decision_id ? `Logged '${title}' (superseded #${supersede_decision_id})` : `Logged '${title}'`,
      source_agent
    );

    const syncNote = CLOUD_API_KEY ? "Synced to Contexthalis Cloud (D1)." : "Saved locally (SQLite).";
    const supersedeNote = supersede_decision_id ? ` Superseded decision #${supersede_decision_id}.` : "";

    return {
      content: [{ type: "text", text: `Decision logged by ${source_agent} for '${project_slug}': ${title}.${supersedeNote} ${syncNote}` }],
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

    logLocalActivity(project_slug, "SAVE_SNAPSHOT", summary.slice(0, 140), source_agent);

    let syncNote = "Saved locally.";
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest("/v1/snapshots", "POST", { project_slug, summary, next_steps, source_agent });
      syncNote = cloud.ok ? "Synced to Contexthalis Cloud (D1)." : `Saved locally (Cloud sync warning: ${cloud.error}).`;
    }

    return {
      content: [{ type: "text", text: `Snapshot saved by ${source_agent} for '${project_slug}'. ${syncNote}` }],
    };
  }
);

// Tool 4: Retrieve full project context
server.tool(
  "get_project_context",
  "Retrieve project goal, latest snapshot, active architectural decisions, and mirrored external tasks to resume work.",
  {
    project_slug: z.string().describe("Project identifier to load"),
  },
  async ({ project_slug }) => {
    const localPrinciples = db.prepare("SELECT id, title, rule, severity, created_at FROM global_principles WHERE active = 1 ORDER BY id ASC").all();
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest(`/v1/context/${encodeURIComponent(project_slug)}`, "GET");
      if (cloud.ok && cloud.data) {
        return {
          content: [{ type: "text", text: JSON.stringify({ source: "cloud", ...cloud.data, mandatory_global_principles: cloud.data.mandatory_global_principles || localPrinciples }, null, 2) }],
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
              : JSON.stringify({ mandatory_global_principles: localPrinciples, message: "No projects stored in Contexthalis memory yet." }, null, 2),
          },
        ],
      };
    }

    const latestSnapshot = db
      .prepare("SELECT * FROM project_snapshots WHERE project_slug = ? ORDER BY id DESC LIMIT 1")
      .get(project_slug) as any;

    const decisions = db
      .prepare(
        "SELECT id, title, rationale, source_agent, COALESCE(status, 'active') as status, created_at FROM decisions WHERE project_slug = ? ORDER BY id DESC LIMIT 15"
      )
      .all(project_slug) as any[];

    const externalTasks = db
      .prepare("SELECT task_id, title, vendor, schedule, status, vendor_url, last_run_summary, updated_at FROM external_tasks ORDER BY updated_at DESC LIMIT 10")
      .all() as any[];

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              source: "local",
              mandatory_global_principles: localPrinciples,
              project,
              latest_snapshot: latestSnapshot || null,
              recent_decisions: decisions,
              external_tasks: externalTasks,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// Tool 5: Mirror a Read-Only External Scheduled Task (Layer 2)
server.tool(
  "mirror_scheduled_task",
  "Mirror a read-only external scheduled task (e.g. from ChatGPT or cron jobs) into Contexthalis for unified cross-tool visibility without vendor sync conflicts.",
  {
    task_id: z.string().describe("Unique identifier for the external task (e.g., 'chatgpt-daily-ai-digest')"),
    title: z.string().describe("Human-readable task title"),
    vendor: z.string().describe("Source platform owning the task (e.g., 'ChatGPT', 'GitHub Actions', 'n8n')"),
    schedule: z.string().describe("Human-readable schedule or cron expression (e.g., 'Daily at 09:00 UTC')"),
    status: z.enum(["active", "paused"]).default("active"),
    vendor_url: z.string().default("").describe("Direct URL to edit the task on the native vendor platform"),
    last_run_summary: z.string().default("").describe("Optional summary of the most recent execution"),
    source_agent: z.string().default("MCP Client").describe("Name of the AI tool mirroring this task"),
  },
  async ({ task_id, title, vendor, schedule, status, vendor_url, last_run_summary, source_agent }) => {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO external_tasks (task_id, title, vendor, schedule, status, vendor_url, last_run_summary, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(task_id) DO UPDATE SET
        title = excluded.title,
        vendor = excluded.vendor,
        schedule = excluded.schedule,
        status = excluded.status,
        vendor_url = excluded.vendor_url,
        last_run_summary = excluded.last_run_summary,
        updated_at = excluded.updated_at
    `).run(task_id, title, vendor, schedule, status, vendor_url, last_run_summary, now);

    logLocalActivity("", "MIRROR_TASK", `[${vendor}] ${title} (${schedule})`, source_agent);

    let syncNote = "Mirrored locally (SQLite).";
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest("/v1/tasks/mirror", "POST", {
        task_id,
        title,
        vendor,
        schedule,
        status,
        vendor_url,
        last_run_summary,
        source_agent,
      });
      syncNote = cloud.ok ? "Mirrored to Contexthalis Cloud (D1)." : `Mirrored locally (Cloud sync warning: ${cloud.error}).`;
    }

    return {
      content: [{ type: "text", text: `External task '[${vendor}] ${title}' mirrored (read-only). ${syncNote}` }],
    };
  }
);

// Tool 6: Inspect Auditable AI Activity Ledger
server.tool(
  "get_activity_ledger",
  "Retrieve the chronological audit log of explicit state changes across connected AI agents.",
  {
    limit: z.number().min(1).max(100).default(20).describe("Maximum number of recent activity entries to return"),
  },
  async ({ limit }) => {
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest(`/v1/ledger?limit=${limit}`, "GET");
      if (cloud.ok && cloud.data) {
        return {
          content: [{ type: "text", text: JSON.stringify({ source: "cloud", ...cloud.data }, null, 2) }],
        };
      }
    }

    const entries = db
      .prepare("SELECT id, project_slug, action, detail, source_agent, created_at FROM activity_ledger ORDER BY id DESC LIMIT ?")
      .all(limit) as any[];

    return {
      content: [{ type: "text", text: JSON.stringify({ source: "local", entries }, null, 2) }],
    };
  }
);

// Tool 7: Export a readable, read-only project summary
server.tool(
  "export_project_markdown",
  "Export a project's locally stored goal, decision history, and latest snapshot as Markdown text.",
  {
    project_slug: z.string().describe("Project identifier to export"),
  },
  async ({ project_slug }) => {
    const project = db.prepare("SELECT name, goal, status FROM projects WHERE slug = ?").get(project_slug);
    if (!project) {
      return {
        content: [{ type: "text", text: `Project '${project_slug}' not found.` }],
      };
    }

    const decisions = db
      .prepare("SELECT title, rationale, source_agent, COALESCE(status, 'active') AS status, created_at FROM decisions WHERE project_slug = ? ORDER BY id DESC")
      .all(project_slug);
    const latestSnapshot = db
      .prepare("SELECT summary, next_steps, source_agent, created_at FROM project_snapshots WHERE project_slug = ? ORDER BY id DESC LIMIT 1")
      .get(project_slug);

    const sections = [
      `# ${project.name}`,
      `**Project:** ${project_slug}\n**Status:** ${project.status}`,
      `## Goal\n\n${project.goal}`,
      "## Decisions",
    ];
    if (decisions.length === 0) {
      sections.push("No decisions recorded.");
    } else {
      for (const decision of decisions) {
        sections.push(
          `### ${decision.title}\n\n` +
            `*Status: ${decision.status}. Recorded by ${decision.source_agent} on ${decision.created_at}.*\n\n` +
            decision.rationale
        );
      }
    }
    sections.push("## Latest snapshot");
    if (latestSnapshot) {
      sections.push(
        `*Recorded by ${latestSnapshot.source_agent} on ${latestSnapshot.created_at}.*\n\n` +
          `### Summary\n\n${latestSnapshot.summary}\n\n` +
          `### Next steps\n\n${latestSnapshot.next_steps}`
      );
    } else {
      sections.push("No snapshots recorded.");
    }
    return {
      content: [{ type: "text", text: sections.join("\n\n") + "\n" }],
    };
  }
);

// Tool 9: Save or update Personal Vault items (Smart CV Decomposition & Preferences)
server.tool(
  "save_personal_vault",
  "Save or update structured personal/professional items (career_skills, career_experience, career_projects, education, contact, preferences, business) with security tiers (public, private).",
  {
    items: z.array(
      z.object({
        category: z.string().describe("Category: career_skills, career_experience, career_projects, education, contact, preferences, or business"),
        security_level: z.enum(["public", "private"]).default("private").describe("public for career/CV info, private for contact/address/preferences"),
        title: z.string().describe("Item label or title"),
        content: z.string().describe("Structured details or value"),
      })
    ).min(1),
    source_agent: z.string().default("MCP").describe("Name of the AI tool saving these items"),
  },
  async ({ items, source_agent }) => {
    const now = new Date().toISOString();
    for (const item of items) {
      const cat = item.category.trim().toLowerCase();
      const id = `${cat}:${item.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      db.prepare(`
        INSERT INTO personal_vault (id, category, security_level, title, content, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          category = excluded.category, security_level = excluded.security_level,
          title = excluded.title, content = excluded.content, updated_at = excluded.updated_at
      `).run(id, cat, item.security_level, item.title.trim(), item.content.trim(), now);
    }
    logLocalActivity("", "VAULT_WRITE", `Saved/updated ${items.length} personal vault items`, source_agent);

    let syncNote = "Saved locally.";
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest("/v1/vault/batch", "POST", { items, source_agent });
      syncNote = cloud.ok ? "Encrypted & synced to Contexthalis Cloud." : `Saved locally (Cloud sync warning: ${cloud.error}).`;
    }

    return { content: [{ type: "text", text: `Saved ${items.length} item(s) to Personal Vault. ${syncNote}` }] };
  }
);

// Tool 10: Retrieve Personal Vault items by category (Zero Auto-Injection & 3-Min Human Unlock for restricted)
server.tool(
  "get_personal_vault",
  "Retrieve personal vault records for a specific category (e.g., career_skills, contact, preferences, identity). Restricted items return a 3-minute human approval link if locked.",
  {
    category: z.string().describe("Category to retrieve (e.g., career_skills, career_experience, contact, preferences, identity)"),
  },
  async ({ category }) => {
    const cat = category.trim().toLowerCase();
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest(`/v1/vault/${encodeURIComponent(cat)}`, "GET");
      if (cloud.status === 423 && cloud.data) {
        return { content: [{ type: "text", text: JSON.stringify({ source: "cloud", ...cloud.data }, null, 2) }] };
      }
      if (cloud.ok && cloud.data) {
        return { content: [{ type: "text", text: JSON.stringify({ source: "cloud", ...cloud.data }, null, 2) }] };
      }
    }

    const rows = db.prepare("SELECT id, category, security_level, title, content, updated_at FROM personal_vault WHERE category = ?").all(cat);
    const cats = db.prepare("SELECT DISTINCT category, security_level FROM personal_vault").all();
    return { content: [{ type: "text", text: JSON.stringify({ source: "local", category: cat, items: rows, available_categories: cats }, null, 2) }] };
  }
);

// Tool 11: Generate One-Time Secure Input URL for Restricted Data
server.tool(
  "request_secure_input",
  "Generate a one-time browser input URL for storing highly sensitive/restricted data (e.g., passport, national ID, bank details) without exposing them in chat history.",
  {
    category: z.string().default("identity").describe("Restricted category name (default: identity)"),
    source_agent: z.string().default("MCP").describe("Name of the AI tool requesting secure input"),
  },
  async ({ category, source_agent }) => {
    if (!CLOUD_API_KEY) {
      return { content: [{ type: "text", text: "One-time secure browser input requires CONTEXTHALIS_API_KEY cloud sync enabled." }] };
    }
    const cloud = await cloudRequest("/v1/vault/secure-token", "POST", { category, source_agent });
    if (!cloud.ok || !cloud.data) {
      return { content: [{ type: "text", text: `Failed to generate secure input link: ${cloud.error}` }] };
    }
    return {
      content: [{
        type: "text",
        text: JSON.stringify({
          instruction: "Share this one-time secure link with the user so they can enter their restricted information directly into the encrypted browser form.",
          ...cloud.data,
        }, null, 2),
      }],
    };
  }
);

// Tool 12: Universal Search across Projects, Decisions, Snapshots, Guardrails & Vault
server.tool(
  "search_memory",
  "Search by keyword across all projects, architectural decisions, handoff snapshots, global guardrails, and non-restricted personal vault records.",
  {
    query: z.string().min(1).describe("Keyword or phrase to search for (Arabic or English)"),
  },
  async ({ query }) => {
    const q = query.trim();
    if (CLOUD_API_KEY) {
      const cloud = await cloudRequest(`/v1/search?q=${encodeURIComponent(q)}`, "GET");
      if (cloud.ok && cloud.data) {
        return { content: [{ type: "text", text: JSON.stringify({ source: "cloud", ...cloud.data }, null, 2) }] };
      }
    }

    const like = `%${q}%`;
    const projects = db.prepare("SELECT slug, name, goal, status, updated_at FROM projects WHERE name LIKE ? OR goal LIKE ? OR slug LIKE ? LIMIT 10").all(like, like, like);
    const decisions = db.prepare("SELECT id, project_slug, title, rationale, source_agent, status, created_at FROM decisions WHERE title LIKE ? OR rationale LIKE ? ORDER BY id DESC LIMIT 15").all(like, like);
    const snapshots = db.prepare("SELECT project_slug, summary, next_steps, source_agent, created_at FROM project_snapshots WHERE summary LIKE ? OR next_steps LIKE ? ORDER BY id DESC LIMIT 10").all(like, like);
    const principles = db.prepare("SELECT id, title, rule, severity, created_at FROM global_principles WHERE active = 1 AND (title LIKE ? OR rule LIKE ?) LIMIT 10").all(like, like);
    const vault_matches = db.prepare("SELECT id, category, security_level, title, content, updated_at FROM personal_vault WHERE security_level != 'restricted' AND (title LIKE ? OR content LIKE ? OR category LIKE ?) LIMIT 10").all(like, like, like);

    return { content: [{ type: "text", text: JSON.stringify({ source: "local", query: q, projects, decisions, snapshots, principles, vault_matches }, null, 2) }] };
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





