// Match the submitted path before URL parsing can collapse dot segments.
const projectUrl =
  /^https:\/\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.itch\.io\/([a-z0-9][a-z0-9_-]*)\/?(?:\?([^#\s\\]*))?$/i;

const serviceSubdomains = new Set([
  "api",
  "assets",
  "cdn",
  "static",
  "uploads",
  "www",
]);
const trackingParameter =
  /^(?:utm_(?:id|source|medium|campaign|content|term)|fbclid|gclid)$/;

/** Canonical project reference only. Listing, consent and type require separate evidence. */
export function parseItchProjectUrl(input: string): string | null {
  const match = projectUrl.exec(input.trim());
  if (!match) return null;
  const [, subdomain, slug, query] = match;
  const creator = subdomain.toLowerCase();
  if (serviceSubdomains.has(creator)) return null;
  for (const key of new URLSearchParams(query).keys()) {
    if (!trackingParameter.test(key)) return null;
  }
  const canonical = `https://${creator}.itch.io/${slug}`;
  return canonical.length <= 512 ? canonical : null;
}
