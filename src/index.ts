#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { DatabaseSync } from "node:sqlite";
import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";

// Initialize local storage directory (~/.contexthalis)
const defaultDir = path.join(os.homedir(), ".contexthalis");
const dbPath = process.env.CONTEXTHALIS_DB_PATH || path.join(defaultDir, "memory.db");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new DatabaseSync(dbPath);

// Initialize Source-of-Truth Schema (Compatible with Cloudflare D1)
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

const server = new McpServer({
  name: "contexthalis-mcp",
  version: "0.1.0",
});

// Tool 1: Create or update a project
server.tool(
  "upsert_project",
  "Create or update a project in Contexthalis shared memory (Source of Truth).",
  {
    slug: z.string().describe("Unique project identifier (e.g., 'contexthalis-core')"),
    name: z.string().describe("Human-readable project name"),
    goal: z.string().describe("Core objective and architecture summary of the project"),
    status: z.enum(["active", "paused", "completed"]).default("active"),
  },
  async ({ slug, name, goal, status }) => {
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT INTO projects (slug, name, goal, status, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET
        name = excluded.name,
        goal = excluded.goal,
        status = excluded.status,
        updated_at = excluded.updated_at
    `);
    stmt.run(slug, name, goal, status, now);

    return {
      content: [
        {
          type: "text",
          text: `Project '${name}' (${slug}) saved successfully at ${now}.`,
        },
      ],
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
    source_agent: z.string().describe("Name of the AI tool logging this (e.g., 'Claude', 'Cursor', 'ChatGPT')"),
  },
  async ({ project_slug, title, rationale, source_agent }) => {
    const now = new Date().toISOString();
    // Ensure project exists if not explicitly created first
    db.prepare(`
      INSERT OR IGNORE INTO projects (slug, name, goal, status, updated_at)
      VALUES (?, ?, 'Auto-created project context', 'active', ?)
    `).run(project_slug, project_slug, now);

    db.prepare(`
      INSERT INTO decisions (project_slug, title, rationale, source_agent, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(project_slug, title, rationale, source_agent, now);

    return {
      content: [
        {
          type: "text",
          text: `Decision logged by ${source_agent} for '${project_slug}': ${title}`,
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

    return {
      content: [
        {
          type: "text",
          text: `Snapshot saved by ${source_agent} for '${project_slug}'. Ready for seamless agent handoff.`,
        },
      ],
    };
  }
);

// Tool 4: Retrieve full project context
server.tool(
  "get_project_context",
  "Retrieve project goal, latest snapshot, and architectural decisions to resume work without starting over.",
  {
    project_slug: z.string().describe("Project identifier to load"),
  },
  async ({ project_slug }) => {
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

    const output = {
      project,
      latest_snapshot: latestSnapshot || null,
      recent_decisions: decisions,
    };

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(output, null, 2),
        },
      ],
    };
  }
);

// Tool 5: Export a readable, read-only project summary
server.tool(
  "export_project_markdown",
  "Export a project's goal, decisions, and latest snapshot as Markdown text.",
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
      .prepare("SELECT title, rationale, source_agent, created_at FROM decisions WHERE project_slug = ? ORDER BY id DESC")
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
            `*Recorded by ${decision.source_agent} on ${decision.created_at}.*\n\n` +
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

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("Fatal error in contexthalis-mcp:", error);
  process.exit(1);
});
