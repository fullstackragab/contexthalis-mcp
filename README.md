# Contexthalis MCP Server (`contexthalis-mcp`)

> **Switch agents. Never start over.**  
> An independent, user-controlled memory & guardrails layer for AI coding assistants and agents—built on a **Source-of-Truth** architecture.

[![CI](https://github.com/fullstackragab/contexthalis-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/fullstackragab/contexthalis-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-green.svg)](https://nodejs.org)
[![MCP Compatible](https://img.shields.io/badge/MCP-Compatible-purple.svg)](https://modelcontextprotocol.io)
[![Glama MCP Server](https://glama.ai/mcp/servers/fullstackragab/contexthalis-mcp/badges/score.svg)](https://glama.ai/mcp/servers/fullstackragab/contexthalis-mcp)

---

## Why Contexthalis?

Modern developers constantly switch between **Claude**, **ChatGPT**, **Cursor**, **OpenAI Codex**, and **Windsurf**—either to leverage each tool's strengths or when hitting rate limits. Every switch usually forces you to re-explain your project goals, past architectural decisions, current progress, and personal workflow rules from scratch.

**Contexthalis** solves this with four core principles:
1. **Your Memory, Your Control:** Zero silent auto-logging. Agents only persist project context when you explicitly approve it.
2. **Global Principles & Guardrails (Constitution):** Define unconditional account-wide rules once (e.g., mandatory visual inspection of generated images, or zero paid actions without prior approval). They are auto-injected at the top of every project recall across all connected agents.
3. **Dual-Layer Source-of-Truth Architecture:**
   - **Shared Read/Write Layer:** Projects, conflict-aware architectural decisions (`ACTIVE` / `SUPERSEDED`), and handoff snapshots live in Contexthalis and sync across all connected AI tools.
   - **Read-Only External Mirror:** Vendor-owned workflows (such as scheduled tasks inside ChatGPT) are mirrored read-only with direct links back to the native platform—eliminating two-way sync conflicts.
4. **Zero-Friction Local-First Storage + Optional Cloud Sync:** Runs locally out of the box using Node.js 22+ native `node:sqlite`, and seamlessly syncs with **Cloudflare D1 & Workers** when `CONTEXTHALIS_API_KEY` is configured.

---

## Quick Start

### Prerequisites
- **Node.js 22.0.0 or higher** (uses built-in `node:sqlite`—zero native C++ build dependencies).

### Installation
```bash
git clone https://github.com
cd contexthalis-mcp
npm install
npm run build
```

---

## Configure with AI Clients (Cursor, Claude Desktop, ChatGPT Desktop, OpenAI Codex, Windsurf)

### 1. Cursor / OpenAI Codex Desktop / Windsurf (`mcp.json`)
Add the following entry to your MCP configuration file (`~/.cursor/mcp.json`, `~/.codeium/windsurf/mcp_config.json`, or via **Customize -> MCPs -> Add a Custom MCP Server** in Codex):

```json
{
  "mcpServers": {
    "contexthalis": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/contexthalis-mcp/dist/index.js"],
      "env": {
        "CONTEXTHALIS_DB_PATH": "/OPTIONAL/CUSTOM/PATH/memory.db",
        "CONTEXTHALIS_API_KEY": "OPTIONAL_CLOUD_API_KEY"
      }
    }
  }
}
```

### 2. Claude Desktop (`claude_desktop_config.json`)
Open **Settings -> Desktop app -> Extensions -> Edit config**, add the same `mcpServers` JSON block above into `claude_desktop_config.json`, and restart Claude Desktop.

### 3. OpenAI Codex CLI (`~/.codex/config.toml`)
```toml
[mcp_servers.contexthalis]
command = "node"
args = ["/ABSOLUTE/PATH/TO/contexthalis-mcp/dist/index.js"]
```

*(By default, your local SQLite database is stored safely at `~/.contexthalis/memory.db`. Get a free optional cloud sync key at [https://contexthalis.com](https://contexthalis.com)).*

---

## Available MCP Tools (`v0.7.0`)

| Tool | Description |
| :--- | :--- |
| `add_global_principle` | Register an unconditional global rule or guardrail (`mandatory` or `advisory`) across all projects and agents. |
| `get_global_principles` | Retrieve all active global principles and mandatory guardrails. |
| `upsert_project` | Create or update a project's name, core goal, and active status. |
| `log_decision` | Record a technical decision with rationale, pre-commit conflict detection, and `ACTIVE` / `SUPERSEDED` lifecycle tracking. |
| `save_snapshot` | Save a structured handoff summary and next steps before switching agents. |
| `get_project_context` | Retrieve mandatory global guardrails, project goal, latest snapshot, active decisions, and superseded history in one call. |
| `export_project_markdown` | Export the locally stored goal, all decisions (including their status, newest first), and latest snapshot as Markdown text. No files are written. |
| `mirror_external_task` | Mirror read-only metadata for external scheduled tasks (e.g., ChatGPT tasks) with direct vendor links. |
| `get_activity_ledger` | Inspect the auditable chronological log of all agent actions across projects. |
| `save_personal_vault` | Save or update structured personal/professional records (`public` or `private` tiers) with smart CV decomposition. |
| `get_personal_vault` | Retrieve personal vault records by category; `restricted` items require a 3-minute human browser unlock. |
| `request_secure_input` | Generate a one-time encrypted browser input URL for storing `restricted` data without chat history exposure. |
| `search_memory` | Search by keyword (Arabic & English) across projects, decisions, snapshots, guardrails, and non-restricted vault items. |

---

## Roadmap

- [x] **v0.1.0 — Local-First Core:** Zero-dependency `node:sqlite` MCP server with projects, decisions, and handoff snapshots.
- [x] **v0.2.0 — Hybrid Cloud Sync:** Optional synchronization with Cloudflare D1 & Workers (`CONTEXTHALIS_API_KEY`) and live web dashboard.
- [x] **v0.3.0 — Pre-Commit Conflict Detection:** Semantic overlap checks before logging decisions with `ACTIVE` vs. `SUPERSEDED` lifecycle management.
- [x] **v0.4.0 — Read-Only External Tasks & Activity Ledger:** Mirror external scheduled tasks without sync conflicts and audit all agent mutations.
- [x] **v0.5.0 — Global Principles & Guardrails:** Account-wide constitution auto-injected into every project recall across all connected AI agents.
- [x] **v0.6.0 — Personal Vault MCP:** Tiered identity & career vault (`public`, `private`, `restricted`) with `AES-GCM` encryption and 3-minute human-in-the-loop unlock links.
- [x] **v0.7.0 — Universal Memory Search:** Bilingual keyword search (`search_memory`) across all memory layers plus instant view filtering in the Cloud Console.

---

## Contributing

Contributions are welcome! Check out [CONTRIBUTING.md](CONTRIBUTING.md) and look for issues labeled `good first issue` to get started.

## License

MIT © [Abdelfattah Ragab](https://github.com)