# Repository instructions

## Manifold MCP and delegated access

Every tool is an adapter to the storefront API. Start with [the MCP contract and extension checklist](docs/mcp.md) and identify the existing operation, actor, required feature, allowed fields and side effects. The plugin calls `POST /api/v1/mcp`. Inside Next.js, REST and MCP call the same authorized operation in process. Keep Prisma, SQL, database credentials and duplicate business rules out of tools. If an operation is missing, implement it in the API first.

- Keep discovery public. Choose access per tool. `search_games` strips cookies and credentials and runs `publicCatalog` as a visitor even for a connected app. Refusing OAuth must leave public tools usable.
- For private data, verify the delegated Neon access token for the exact MCP resource and trusted client. Resolve the existing account link on the server. Never trust an account ID, email, web cookie or web JWT from a tool. Check current permissions, resource ownership and revocable consent for this operation on every call.
- `read_wishlist` returns only public titles on the caller's own list. Its consent does not cover another feature or a write. `offline_access` only requests renewal. Follow [CLAUDE.md](CLAUDE.md#manifold-mcp-tools) for changes to permissions.
- Test public access, REST parity, two-account isolation, refusal, permission removal and revocation with a still-valid token. Keep credentials, callback URLs with parameters, personal data and private results out of logs, fixtures and PRs.

## Confidential commercial integrations

- Treat the identity of any unannounced gift-card provider and the existence or status of related discussions as confidential.
- Do not put identifying names, domains, legal identifiers, logos, contract terms, or other clues in code, documentation, configuration, examples, tests, fixtures, screenshots, logs, branch names, commits, issues, pull requests, or comments.
- Use neutral names such as `gift_card_provider` and synthetic examples. Keep real counterparty details and documents in an approved private location outside this repository.
- Before publishing gift-card work, review the staged diff and any issue or pull request text for disclosures. If a public disclosure is found, stop publication and handle it privately; deleting a later commit does not remove earlier Git history.
- If a customer-facing or legal document requires identifying a provider, obtain explicit clearance for that disclosure before publishing it.
