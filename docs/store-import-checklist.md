# Adding a store import provider

Treat the entire game lifecycle as the acceptance criteria for every provider. Document any unavailable source fields and the provider's publication policy before shipping.

- Implement `StoreImportStrategy` for canonical identity and a validated snapshot. Bound requests, restrict hosts, honor visibility, handle missing fields and rate limits, and never execute provider HTML.
- Wire the store menu and curation entry, localized preview and confirmation, account permissions, quotas, concurrent deduplication, and a durable result with a link back to the catalog.
- Verify title, summary, ordered description with supported animated GIFs, studio, platforms, edition, cover, screenshots, trailer and official store action on the actual game page. Check media rights and Portuguese fallback ordering.
- Include a localized **Update from [provider]** action on eligible games. Fetch fresh data for the bound source, enforce server-side permissions and refresh limits, and preserve identity, slug, ratings, wishlists, ownership, translations and unrelated editorial fields. A repeated initial import must never create a duplicate.
- Apply the same publication policy to updates as to new games. Immediate providers (Steam, Nintendo, PlayStation) retain their existing refresh policy. Reviewed providers (itch.io) must distinguish updates in **Backoffice → Games → Pending**, with scoped search, details, source link, reuse checks, approval, rejection, private receipts and audit. Keep the old entry public until atomic approval. Rejection or failure must leave it unchanged.
- Test the real menu and game-page action, repeated and concurrent submissions, unauthorized and stale decisions, missing media, failure recovery, and public visibility before and after decisions. Use isolated fixtures. See [reviewed imports](itch-catalog-imports.md).
