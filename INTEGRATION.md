# Integration and review notes

Canonical MCP endpoint: https://contexthalis.com/mcp (Streamable HTTP).
OAuth authorize: https://contexthalis.com/authorize; token: https://contexthalis.com/oauth/token; DCR: https://contexthalis.com/oauth/register. PKCE is used. Request memory:read for recall and memory:write for create, rename and prepared saves. No static secret is included in configuration. Access token lifetime: 15 minutes; refresh lifetime: 30 days.

MCP SDK negotiates 2025-11-25, with compatibility for 2025-06-18 and 2025-03-26. Tool discovery is account-authorized. Account service limiter: 120 operations/minute; some tool workflows invoke multiple operations. On rate_limited wait one minute, back off with jitter, and preserve the accepted write identity on replay. Stale update errors require rereading current memory and preparing against it.

## Synthetic evaluation

Create Review Atlas; recall preparation instructions; save evidenced project facts; replay the identical accepted update (no_change, no additional charge); update a planned fact to completed against the current base; rename the same project ID; recall to confirm current state. Negative cases: a read-only grant must reject writes, another account project must be not_found, and recall-only Markdown must not be accepted as a prepared save. Never include customer data in tests.

The public walkthrough uses real captured UI and verified protocol responses, with annotations: https://contexthalis.com/review/contexthalis-0.2.2.mp4 . It is not a continuous recording or proof of testing every MCP client.

## Service boundaries

Cloudflare hosts storage and runtime. Account-scoped memory, sources, revisions and operational records are stored. Original images and binary files stay outside the service. Current core saves do not invoke server AI. No customer-selectable data residency, end-to-end encryption, independent SOC 2/ISO certification, 24/7 response commitment or formal deprecation notice SLA is claimed. Support, incident reports and complete data/deletion requests: hello@contexthalis.com. See the website privacy policy and terms for retention and backup limitations.

The repository provides public connection metadata and documentation, not the proprietary backend. Billing is on the website only. Test access can be coordinated through an approved secure channel; never post credentials in public issues.
