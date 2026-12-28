# Contexthalis MCP Server (`contexthalis-mcp`)

> **Switch agents. Never start over.**  
> *Your Memory. Your Agents. Your Continuity.*

**Contexthalis** is an independent, user-controlled memory layer for AI assistants and coding agents. Instead of re-explaining your project architecture, past decisions, and current progress every time you switch between **Claude**, **Cursor**, **ChatGPT**, or **Codex**, `contexthalis-mcp` provides a unified **Model Context Protocol (MCP)** server that keeps your context portable and persistent.

ðŸŒ **Website & Cloud Platform:** [contexthalis.com](https://contexthalis.com)

---

## Core Principles

1. **User-Owned Memory:** You own your contextâ€”not the AI vendor.
2. **No Silent Scraping or Auto-Logging:** Conversations are never saved automatically. Agents only persist decisions and snapshots when you explicitly instruct or approve them.
3. **Source-of-Truth Architecture:**
   - **Shared Read/Write Layer:** Projects, architectural decisions, and handoff snapshots live in Contexthalis so any connected agent can read and update them seamlessly.
   - **Read-Only Mirror Layer *(Roadmap)*:** External platform states (such as scheduled tasks inside ChatGPT) are mirrored for unified visibility without sync conflicts.
4. **Zero-Dependency Local Storage:** Built on Node.js 22+ native `node:sqlite` for instant local execution with zero native C++ build friction.

---

## Available MCP Tools (`v0.2.0`)

| Tool Name | Description |
| :--- | :--- |
| `upsert_project` | Create or update a project's core goal, slug, and status. |
| `log_decision` | Record an architectural or product decision along with its rationale and the source agent (`Claude`, `Cursor`, etc.). |
| `save_snapshot` | Save a structured handoff snapshot (current progress + exact next steps) before switching tools or hitting rate limits. |
| `get_project_context` | Retrieve the project goal, latest snapshot, and recent decisions to resume work immediately in a new session. |

---

## Quick Start

### Prerequisites
- **Node.js 22.0.0** or higher (uses built-in `node:sqlite`).

### Local Installation & Build
```bash
git clone https://github.com/fullstackragab/contexthalis-mcp
cd contexthalis-mcp
npm install
npm run build
```

### Configure with AI Clients (Cursor, Claude Desktop, OpenAI Codex, Windsurf)

#### 1. Cursor / OpenAI Codex Desktop / Windsurf (`mcp.json`)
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

#### 2. OpenAI Codex CLI (`~/.codex/config.toml`)
Add the following block to your `config.toml`:

```toml
[mcp_servers.contexthalis]
command = "node"
args = ["/ABSOLUTE/PATH/TO/contexthalis-mcp/dist/index.js"]
```

#### 3. Claude Desktop (`claude_desktop_config.json`)
Add the same `mcpServers` JSON block above into your `claude_desktop_config.json` file and restart Claude Desktop.

*(By default, your local SQLite database is stored safely at `~/.contexthalis/memory.db`.)*

## Roadmap

- [x] **v0.1.0 â€” Local-First Core:** Native `node:sqlite` storage with `upsert_project`, `log_decision`, `save_snapshot`, and `get_project_context`.
- [ ] **v0.2.0 â€” Hybrid Cloud Sync:** Optional synchronization with **Cloudflare D1** & **Workers** via `CONTEXTHALIS_API_KEY` for multi-device continuity.
- [ ] **v0.3.0 â€” Read-Only Tasks & Activity Ledger:** Track external scheduled tasks across platforms and maintain an auditable `AI Activity Ledger`.
- [ ] **v0.4.0 â€” Semantic Memory & Local Importer:** Vectorized context retrieval (`Cloudflare Vectorize`) and a CLI importer with interactive review before uploading.

---

## Contributing

Contributions are welcome! Whether you want to add integration guides for other MCP clients (Windsurf, Zed, Cline, Codex CLI), improve test coverage, or build new storage adapters, feel free to open an issue or submit a Pull Request.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-adapter`)
3. Commit your changes (`git commit -m 'Add support for ...'`)
4. Push to the branch (`git push origin feature/amazing-adapter`)
5. Open a Pull Request

---

## License

MIT License â€” see [LICENSE](./LICENSE) for details.

