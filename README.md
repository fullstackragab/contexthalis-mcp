# Contexthalis

**Your project, remembered.**

Save ideas, decisions and context, then continue across AI conversations.

This repository contains public connection metadata for the hosted Contexthalis service. It does not contain the service backend.

## Connect

Add a remote MCP server in an OAuth-capable assistant using **https://contexthalis.com/mcp**. Sign in to Contexthalis and choose read and write permissions. Never put passwords or access tokens in the configuration.

Ask your assistant to create a project, recall its current memory, save what you discussed, or rename a project. Saving requires your explicit request. The assistant reads the current memory and prepares an evidenced update; Contexthalis validates and stores it. Repeating an identical accepted update does not consume another Smart Save.

## Tools

- `create_project`: create or find a project by name.
- `rename_project`: change its name while retaining the same project and memory.
- `load_project_memory`: recall current memory and preparation instructions.
- `save_project_memory`: validate and save an assistant-prepared update.

OAuth 2.1 with dynamic client registration and PKCE. Streamable HTTP transport. Requires a Contexthalis account. Free includes 2 projects and 10 Smart Saves monthly; Pro is $12/month for 20 projects and 200 Smart Saves. Recall and download remain available after saves run out. Billing is on the website only. No automatic paid AI fallback runs on the server.

Memories can omit details. Review important facts and correct them in your conversation. Image and file descriptions and links can be retained; original assets remain outside Contexthalis.

[Website](https://contexthalis.com) · [Connect guide](https://contexthalis.com/help) · [Privacy](https://contexthalis.com/privacy) · [Terms](https://contexthalis.com/terms) · [Pricing](https://contexthalis.com/pricing)

Contact: hello@contexthalis.com

Configuration files and documentation are MIT licensed. Contexthalis trademarks and brand assets remain owned by their respective owner; the license does not grant trademark rights. The hosted service is governed by its website terms.

## Registry and client links

[Listed on MCPTry](https://mcptry.com/servers/com.contexthalis/memory)

[![Listed on mcpservers.org](https://mcpservers.org/badge.svg)](https://mcpservers.org/servers/fullstackragab/contexthalis-mcp)

[Add to Kiro](https://kiro.dev/launch/mcp/add?name=Contexthalis&config=%7B%22url%22%3A%22https%3A%2F%2Fcontexthalis.com%2Fmcp%22%2C%22disabled%22%3Afalse%2C%22autoApprove%22%3A%5B%5D%7D) · [Glama hosted connector](https://glama.ai/mcp/connectors/com.contexthalis/memory)

The Glama page provides connection details and an MCP Inspector entry point; authenticated inspection needs your own OAuth consent. Listing is not a third-party security certification.
