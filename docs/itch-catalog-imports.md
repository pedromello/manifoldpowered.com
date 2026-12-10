# Reviewed itch.io catalog imports

An activated user opens **Import from itch.io** in the account menu or the curation workspace, enters a public project URL and a title, previews the suggestion and confirms it. Confirmation creates a private receipt. **Your submissions** shows its current status, including after a new session. Submitting again returns the same receipt and its original title. A suggested Manifold game slug is optional.

Moderators with `review:itch_submission:any` open **itch.io submissions** in the backoffice. A delegated reviewer can also enter from the account menu. Verify the exact project in itch.io Search or Browse, confirm it is a video game, check which edition the project offers, and record the listing evidence. Choose **Demo** or **Full game**. Leave the proposal pending if any check is unresolved. A known unlisted project stays private in this version, including when a submitter claims to be its creator. The workflow has no creator-consent verification path. [itch.io indexing guide](https://itch.io/docs/creators/getting-indexed)

Approval creates a public, unclaimed, display-only game, or links the itch.io edition to a visible game explicitly selected by the reviewer. Linking preserves the target's ownership, price, content and other store identifiers. There is one itch.io edition per catalog entry. Rejection closes the proposal privately. The backoffice audit log records the decision and evidence. The public catalog shows the approved title, project URL and edition. The contributor's original suggestion stays in their receipt.

The itch.io server-side API documents title, short text, classification, platform traits and a cover URL for projects accessible through an authenticated account. Its project-list endpoint covers projects that account uploaded or can edit. The import therefore uses manual entry and review. It leaves optional metadata and images blank on a new entry. [itch.io server-side API reference](https://itch.io/docs/api/serverside)

## Persistence and access

The community endpoint is `/api/v1/items/games/itch-import`. The pending queue is at `/api/v1/backoffice/itch-submissions`. Both lists accept a one-based `page` and return up to 25 rows with an optional `next_page`. The queue groups identical canonical URLs. Receipts are unique per account and proposal. Submitting the URL of an approved project returns its linked entry only while the game is visible. An already-decided proposal cannot be published a second time.

The server applies the same per-account, per-provider rolling quota as the existing store imports. Duplicate confirmations count. Accounts exempt from the quota still record attempts. A moderator's decision locks the proposal and, when linking, the selected game. Publication, the decision and its audit record commit together.

Use the project's standard migrations and feature backfill when rolling out this change. The new migration is `20261210150000_add_reviewed_itch_submissions`. Existing activated accounts need `import:itch_game`; existing administrators need `review:itch_submission:any`. The standard backfill is `npm run features:backfill`.

## Browser regression

With the local app and a dedicated migrated PostgreSQL database running, run `npm run test:itch-browser`. Set `POSTGRES_DB` to the same local database as the app and `MANIFOLD_PREVIEW_ORIGIN` to its loopback HTTP origin. Use `CHROMIUM_PATH` for an installed Chromium binary, or install the matching Chromium via `npx playwright-core install chromium`. The test uses generated accounts and a synthetic project. It exercises the Portuguese confirmation and duplicate messages, the pending receipt, delegated moderation and the anonymous catalog page. It also checks the catalog before approval. No itch.io credentials are required.
