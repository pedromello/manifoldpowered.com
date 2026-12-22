# Reviewed itch.io catalog imports

From the store account menu or curation workspace, choose **Import from itch.io** and paste a project link. The private preview shows the available title, cover, short description, credited studio and platforms. Choose **Demo** or **Full game** and confirm. **Your submissions** shows the receipt and its review status after a reload. Repeating a canonical URL shows the existing receipt. The submitter cannot publish a game.

## Source and eligibility

The server requests the public project page over HTTPS. It reads sharing metadata and the project's own information panel as inert text, excludes creator-supplied rich HTML from the resulting card and restricts cover references to the itch.io image CDN. It neither executes the game nor fetches builds, screenshots from the description, arbitrary metadata endpoints, login pages or download links. Sharing markup can change or omit fields. Missing fields remain visibly missing. The private card identifies HTML5 as browser play. Downloads are identified only when the public file listing provides a platform indicator. Other platforms keep their generic platform label. None of these facts decides the edition. The contributor confirms demo or full game because a page can offer both.

The adapter makes one anonymous, time- and size-limited request to the canonical project URL. The project's own category links identify whether it is a game. Redirects, private or restricted responses, login gates and explicit exclusions prevent that source from being accepted. A page with inconclusive classification can be kept for private review. The server requires a game classification for publication.

## Review and publication

Open **Backoffice → Games → Pending**. Reviewers see the kinds of submissions they have permission to moderate. Search and pagination apply across those submissions. Choose **Approve** on an itch.io row to inspect its source, edition, title, description and cover. Correct missing or inaccurate fields and confirm creator permission or a license for the cover and source text. **Reject** records a reason and keeps the submission private. [itch.io terms for publishers and users](https://itch.io/docs/legal/terms)

Approval, audit and creation of the display-only catalog entry share one transaction. Each entry includes a Portuguese title fallback and a link to the original project. A repeated canonical URL returns a receipt. Existing games retain their content and ownership. Earlier proposals that name an existing game can remain pending or be rejected. Reviewers can refresh a missing or inconclusive snapshot directly from the project, including for pending submissions saved before source previews existed.

## Relationship to the other importers

Steam, Nintendo and PlayStation use the shared import layout, a provider-specific reference parser and gateway, normalized title, description and media fields, a rolling per-account quota and a stable provider identifier. Steam accepts an app ID or link, Nintendo resolves a regional store URL, and PlayStation requires an edition product URL. These importers can save a game immediately once the provider data has been accepted.

| Provider    | Identity used for deduplication            | Text and artwork                                                                                       |
| ----------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Steam       | Steam app ID                               | The strategy maps app details and resolves the Steam header image.                                     |
| Nintendo    | Regional product URL resolved to its NSUID | The strategy normalizes regional product copy and selects the product banner.                          |
| PlayStation | Edition product ID                         | The strategy normalizes short and long descriptions and selects an official cover image by media role. |
| itch.io     | Canonical creator project URL              | The strategy reads the project page's sharing metadata and validates the cover's itch.io CDN URL.      |

A contributor chooses the itch.io edition and receives a private receipt. Approved games appear in the public catalog. Each account has a rolling preview quota. Submitting and reviewing an itch.io game does not grant purchase, ownership or upload rights.

## Local verification

Use the versioned migrations in a dedicated local database. The browser regression exercises the account menu, project preview, receipt, pending games queue and anonymous catalog.

Run the local server against a dedicated database. For the synthetic browser regression only, start Next with `NODE_OPTIONS="--require=$PWD/tests/visual/itch-fixture-transport.cjs"`. Set `MANIFOLD_PREVIEW_ORIGIN`, `POSTGRES_HOST` and `POSTGRES_DB` to the same loopback server/database when running `npm run test:itch-browser`. Set `CHROMIUM_PATH` if using an installed Chromium, and optionally set `ITCH_VISUAL_CAPTURE_DIR` to save screenshots. Set `ITCH_VISUAL_MODE=live-newton` to preview Newton's Soccer from its real project URL without confirming a submission. The synthetic transport only answers the generated fixture project's routes.

## Updating an imported game

On a public, unmanaged itch.io catalog entry, an account with import permission can choose **Update from itch.io → Preview update → Submit update for review**. Check the edition, which defaults to the current catalog value. A normal import of the same URL still returns the original receipt. An explicit update has its own receipt and appears under **Games → Pending** as an update. Repeated requests share one pending decision without replacing the submitted snapshot.

The server verifies the existing game ID, canonical project URL and catalog-only status on submission and again on approval. The current page remains public during review and after rejection. Approval updates that same entry and its Portuguese fallback, preserving its slug, relationships and manual translations. Confirm reuse separately for the rich description and gallery. Unselected optional content and missing media are retained. Historical link suggestions cannot authorize updates.
