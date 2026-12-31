# Contexthalis (`v1.0.0`)

**One Source of Truth Across Every AI Agent & Engineering Team.**  
Contexthalis is an open-core **Personal & Engineering Context Engine** built on the **Model Context Protocol (MCP)**. It synchronizes project architecture, handoff snapshots, conflict-aware decisions, global guardrails, and an `AES-GCM` encrypted personal vault across **ChatGPT, Claude, Cursor, and Codex** — via **Zero-Install Remote MCP** or **Local-First SQLite**.

---

## Two Ways to Connect

### Option 1: Zero-Install Remote MCP (Cloud — Recommended)
Connect directly from **ChatGPT Desktop**, **Claude Web/Mobile**, or **Cursor** without installing Node.js or running a local runtime:
1. Create a free account at **[contexthalis.com/dashboard](https://contexthalis.com/dashboard)** and generate an API key in **Workspace Settings -> API Keys**.
2. Add a **Streamable HTTP** MCP server in your AI client:
   - **URL:** `https://contexthalis.com`
   - **Header:** `Authorization: Bearer <YOUR_API_KEY>`

### Option 2: Local-First + Hybrid Cloud Sync (`stdio`)
Run locally with zero-dependency `node:sqlite` (works offline) and optionally sync with your cloud console:
```json
{
  "mcpServers": {
    "contexthalis": {
      "command": "npx",
      "args": ["-y", "contexthalis-mcp"],
      "env": {
        "CONTEXTHALIS_API_KEY": "ctx_live_YOUR_API_KEY"
      }
    }
  }
}
```

---

## Core Capabilities (`v1.0.0`)

- **Team & Company Workspaces:** Create shared workspaces for engineering teams, invite teammates with role-based access (`Owner`, `Admin`, `Member`), and scope API keys per workspace — while keeping each member's **Personal Vault** strictly private.
- **Project Memory & Handoff Snapshots:** Switch seamlessly between ChatGPT, Claude, Cursor, and Codex without re-explaining your codebase or next steps.
- **Pre-Commit Conflict Detection:** Detects semantic overlap before logging new decisions and tracks `ACTIVE` vs. `SUPERSEDED` lifecycle history.
- **Global Principles & Guardrails:** Workspace-wide invariants (`mandatory` or `advisory`) automatically injected into every project recall.
- **Tiered Personal Vault (`AES-GCM`):** Store career skills, experience, projects, and contact info once with zero auto-injection; `restricted` identity records require a 3-minute human approval link to read.
- **Bilingual Universal Search (`search_memory`):** Keyword search across projects, decisions, snapshots, guardrails, and non-restricted vault items.
- **Zero Vendor Lock-in:** Selective human-readable **Markdown (`.md`)** export and full **JSON Backup & Restore**.

---

## Available MCP Tools (14 Deterministic Tools)

| Tool | Description |
| :--- | :--- |
| `list_projects` | List all projects stored in the active Contexthalis workspace. |
| `upsert_project` | Create or update a project's name, core goal, and active status. |
| `get_project_context` | Retrieve mandatory global guardrails, project goal, latest snapshot, active decisions, and superseded history in one call. |
| `log_decision` | Record an architectural decision with rationale and `ACTIVE` / `SUPERSEDED` lifecycle tracking. |
| `save_snapshot` | Save a structured handoff summary and next steps before switching agents. |
| `export_project_markdown` | Export a project's goal, latest snapshot, and decision history as clean Markdown. |
| `add_global_principle` | Register an unconditional global rule or guardrail (`mandatory` or `advisory`). |
| `get_global_principles` | Retrieve all active global principles and mandatory guardrails. |
| `save_personal_vault` | Save or update structured personal/professional records (`public` or `private` tiers). |
| `get_personal_vault` | Retrieve personal vault records by category; `restricted` items require a 3-minute human unlock link. |
| `request_secure_input` | Generate a one-time encrypted browser input URL for storing `restricted` data without chat exposure. |
| `mirror_scheduled_task` | Mirror read-only metadata for external scheduled tasks with direct vendor links. |
| `get_activity_ledger` | Inspect the auditable chronological log of all agent actions and security events. |
| `search_memory` | Search by keyword across projects, decisions, snapshots, guardrails, and non-restricted vault items. |

---

## Roadmap

- [x] **v0.1.0 — Local-First Core:** Zero-dependency `node:sqlite` MCP server with projects, decisions, and handoff snapshots.
- [x] **v0.2.0 — Hybrid Cloud Sync:** Optional synchronization with Cloudflare D1 & Workers and live web dashboard.
- [x] **v0.3.0 — Pre-Commit Conflict Detection:** Semantic overlap checks with `ACTIVE` vs. `SUPERSEDED` decision lifecycle.
- [x] **v0.4.0 — External Tasks Mirror & Activity Ledger:** Read-only external task visibility and auditable agent logs.
- [x] **v0.5.0 — Global Principles & Guardrails:** Account-wide constitution auto-injected into every project recall.
- [x] **v0.6.0 — Personal Vault MCP:** Tiered identity & career vault (`public`, `private`, `restricted`) with `AES-GCM` encryption and 3-minute human unlock links.
- [x] **v0.7.0 — Universal Search & Markdown Export:** Cross-layer keyword search (`search_memory`) and `export_project_markdown`.
- [x] **v0.8.0 — Account Console & Selective Export:** Dedicated settings shell with selective Markdown export and JSON backup/restore.
- [x] **v0.9.0 — Member Auth, Multi-Key Management & Remote MCP:** Email/password accounts (`PBKDF2`), revocable multi-agent API keys, and 14-tool Streamable HTTP endpoint (`https://contexthalis.com`).
- [x] **v1.0.0 — Team Workspaces & General Availability:** Multi-tenant company workspaces, member invitations, workspace-scoped API keys, and production console.

---

## Contributing

Contributions are welcome! Check out [CONTRIBUTING.md](CONTRIBUTING.md) and look for issues labeled `good first issue` to get started.

## License

MIT © [Abdelfattah Ragab](https://github.com)