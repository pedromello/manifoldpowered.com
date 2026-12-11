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

/** A raster image in itch.io's image CDN format. The server never fetches it. */
export function isItchCoverUrl(value: string): boolean {
  const prefix = "https://img.itch.zone/";
  if (!value.startsWith(prefix) || value.length > 1024 || /\s/.test(value))
    return false;
  const parts = value.slice(prefix.length).split("/");
  if (parts.length !== 3) return false;
  const [imageId, size, filename] = parts;
  return (
    /^[A-Za-z0-9_-]{4,300}(?:={1,2}|(?:%3d){1,2})?$/i.test(imageId) &&
    /^(?:original|\d{1,4}x\d{1,4}(?:%23cb?|!)?)$/i.test(size) &&
    /^(?:[A-Za-z0-9_+-]|%(?:2b|2f|3d)){1,100}\.(?:png|jpe?g|gif|webp)$/i.test(
      filename,
    )
  );
}
