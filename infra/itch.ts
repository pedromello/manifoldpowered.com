import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { NotFoundError, ServiceError, ValidationError } from "infra/errors";
import { isItchCoverUrl, parseItchProjectUrl } from "lib/itch";
import type { ItchMetadata } from "contracts/itch-submissions";

type Element = DefaultTreeAdapterTypes.Element;
type Parent = DefaultTreeAdapterTypes.ParentNode;
type Node = DefaultTreeAdapterTypes.Node;
type TextNode = DefaultTreeAdapterTypes.TextNode;
export type ItchTransport = (
  url: string,
  init: RequestInit,
) => Promise<Response>;

function unavailable() {
  return new NotFoundError({
    message: "This itch.io project is unavailable for sharing.",
    action: "Choose a publicly listed project with an accessible project page.",
  });
}
function invalidResponse(cause?: unknown) {
  return new ServiceError({
    message: "The itch.io project metadata could not be read.",
    action: "Try again later or check the public itch.io project URL.",
    cause,
  });
}

const maxDocumentBytes = 512 * 1024;
const noIndex = /\b(?:noindex|none)\b/i;

/** Both the headers and the decoded body share the caller's deadline. */
async function getHtml(
  url: string,
  request: ItchTransport,
  signal: AbortSignal,
): Promise<string> {
  const response = await request(url, {
    method: "GET",
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    headers: { Accept: "text/html", "Accept-Language": "en" },
    signal,
  });
  const body = response.body;
  if (
    [401, 403, 404, 410].includes(response.status) ||
    noIndex.test(response.headers.get("x-robots-tag") ?? "")
  ) {
    await body?.cancel().catch(() => undefined);
    throw unavailable();
  }
  if (!body) throw invalidResponse();
  const reader = body.getReader();
  try {
    if (
      response.redirected ||
      (response.url && response.url !== url) ||
      response.status !== 200 ||
      !/^text\/html\s*(?:;|$)/i.test(
        response.headers.get("content-type") ?? "",
      ) ||
      response.headers.has("content-disposition") ||
      Number(response.headers.get("content-length")) > maxDocumentBytes
    )
      throw invalidResponse();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const chunks: string[] = [];
    let bytes = 0;
    for (;;) {
      const result = await reader.read();
      if (result.done) return chunks.join("") + decoder.decode();
      bytes += result.value.byteLength;
      if (bytes > maxDocumentBytes) throw invalidResponse();
      chunks.push(decoder.decode(result.value, { stream: true }));
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

const attr = (element: Element, name: string) =>
  element.attrs.find((a) => a.name === name)?.value ?? "";
const classes = (node: Element) => attr(node, "class").split(/\s+/);
const hasClass = (node: Element, name: string) => classes(node).includes(name);
const isElement = (node: Node): node is Element => "tagName" in node;
const excludedTags = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "iframe",
  "svg",
  "math",
]);
const userHtml = new Set([
  "user_formatted",
  "formatted_description",
  "comments_widget",
  "game_comments_widget",
]);

/** Do not traverse project descriptions, comments, embedded pages or scripts. */
function elements(root: Parent): Element[] {
  const found: Element[] = [];
  const stack: Node[] = [...root.childNodes].reverse();
  while (stack.length) {
    const node = stack.pop();
    if (
      !node ||
      !isElement(node) ||
      excludedTags.has(node.tagName) ||
      classes(node).some((c) => userHtml.has(c))
    )
      continue;
    found.push(node);
    for (let i = node.childNodes.length - 1; i >= 0; i--)
      stack.push(node.childNodes[i]);
  }
  return found;
}

function plain(value: string, limit: number): string | null {
  const normalized = value.replace(/\s+/gu, " ").trim();
  if (
    !normalized ||
    normalized.length > limit ||
    /[<>\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(normalized)
  )
    return null;
  return normalized;
}

function textContent(element: Element) {
  return element.childNodes
    .filter((node): node is TextNode => node.nodeName === "#text")
    .map((node) => node.value)
    .join("");
}
function unique<T>(values: T[]): T | null {
  return values.length === 1 ? values[0] : null;
}

interface ProjectPage {
  metadata: Pick<
    ItchMetadata,
    | "title"
    | "summary"
    | "studio"
    | "cover_url"
    | "platforms"
    | "download_platforms"
    | "classification"
    | "edition"
  >;
  id: string;
  genres: string[];
  tags: string[];
}

const platformNames = new Set([
  "HTML5",
  "Windows",
  "macOS",
  "Linux",
  "Android",
  "iOS",
]);
type DownloadPlatform = NonNullable<ItchMetadata["download_platforms"]>[number];
const downloadLabels = new Map<string, DownloadPlatform>([
  ["windows", "Windows"],
  ["macos", "macOS"],
  ["mac os x", "macOS"],
  ["os x", "macOS"],
  ["linux", "Linux"],
  ["android", "Android"],
  ["ios", "iOS"],
]);
const uploadIcons = new Map<string, DownloadPlatform>([
  ["icon-windows8", "Windows"],
  ["icon-tux", "Linux"],
  ["icon-android", "Android"],
]);

function ancestor(node: Element | null, name: string): Element | null {
  let parent = node?.parentNode;
  while (parent && "tagName" in parent) {
    if (hasClass(parent, name)) return parent;
    parent = parent.parentNode;
  }
  return null;
}

/** A project can list a platform without offering a downloadable build for it. */
function uploadPlatforms(dom: Element[]): DownloadPlatform[] {
  const platforms = new Set<DownloadPlatform>();
  for (const icon of dom.filter((node) => hasClass(node, "icon"))) {
    const group = ancestor(icon, "download_platforms");
    const upload = ancestor(group, "upload");
    if (!ancestor(upload, "upload_list_widget")) continue;

    const labels = [attr(icon, "title"), attr(icon, "aria-label")].filter(
      Boolean,
    );
    const indicators = labels.map((label) =>
      downloadLabels.get(
        label
          .toLowerCase()
          .replace(/^download for /, "")
          .trim(),
      ),
    );
    for (const name of classes(icon)) {
      const platform = uploadIcons.get(name);
      if (platform) indicators.push(platform);
    }
    const platform = unique([...new Set(indicators)]);
    // The Apple icon alone cannot distinguish macOS from iOS.
    if (
      platform &&
      (!hasClass(icon, "icon-apple") ||
        platform === "macOS" ||
        platform === "iOS")
    )
      platforms.add(platform);
  }
  return [...platforms];
}
const categoryLink =
  /^https:\/\/itch\.io\/(games|game-assets|tools|comics|books|soundtracks|physical-games|game-mods|other)(?:\/([a-z0-9-]{1,80}))?\/?$/;

function projectPage(html: string, projectUrl: string): ProjectPage {
  const dom = elements(parse(html));
  const head = dom.find((node) => node.tagName === "head");
  if (!head) throw invalidResponse();
  const metaTags = head.childNodes
    .filter(isElement)
    .filter((n) => n.tagName === "meta");
  function meta(key: string) {
    const tags = metaTags.filter(
      (n) => (attr(n, "property") || attr(n, "name")).toLowerCase() === key,
    );
    return unique(tags.map((n) => attr(n, "content")));
  }
  if (
    metaTags.some(
      (tag) =>
        /^(robots|googlebot)$/i.test(attr(tag, "name")) &&
        noIndex.test(attr(tag, "content")),
    ) ||
    dom.some(
      (n) =>
        n.tagName === "input" && attr(n, "type").toLowerCase() === "password",
    )
  )
    throw unavailable();
  if (
    metaTags.some((tag) => attr(tag, "http-equiv").toLowerCase() === "refresh")
  )
    throw invalidResponse();
  const canonicals = head.childNodes
    .filter(isElement)
    .filter(
      (n) =>
        n.tagName === "link" &&
        attr(n, "rel").toLowerCase().split(/\s+/).includes("canonical"),
    )
    .map((n) => attr(n, "href"));
  canonicals.push(
    ...metaTags
      .filter((tag) => attr(tag, "property").toLowerCase() === "og:url")
      .map((tag) => attr(tag, "content")),
  );
  if (
    canonicals.some(
      (reference) => parseItchProjectUrl(reference) !== projectUrl,
    )
  )
    throw invalidResponse();
  const id = /^games\/(\d{1,12})$/.exec(meta("itch:path") ?? "")?.[1];
  const panel = unique(
    dom.filter((n) => hasClass(n, "game_info_panel_widget")),
  );
  if (!id || !panel) throw invalidResponse();
  const rows = new Map<string, Element[]>();
  for (const row of elements(panel).filter((node) => node.tagName === "tr")) {
    const cells = row.childNodes
      .filter(isElement)
      .filter((n) => n.tagName === "td");
    if (cells.length === 2) {
      const heading = textContent(cells[0]).trim();
      if (rows.has(heading)) throw invalidResponse();
      rows.set(
        heading,
        elements(cells[1]).filter((n) => n.tagName === "a"),
      );
    }
  }
  const linksFor = (heading: string) =>
    (rows.get(heading) ?? [])
      .map((n) => attr(n, "href").match(categoryLink))
      .filter((match) => match !== null);
  const references = ["Status", "Platforms", "Genre", "Tags"].flatMap(linksFor);
  const categories = new Set(references.map((parts) => parts[1]));
  const classification =
    categories.size !== 1
      ? "unknown"
      : categories.has("games")
        ? "game"
        : "other";
  const slugs = (heading: string, prefix: string) =>
    linksFor(heading)
      .map((parts) => parts[2] || "")
      .filter((value) => value.startsWith(prefix))
      .map((value) => value.slice(prefix.length))
      .filter((s) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s));
  const titleNode = unique(
    dom.filter((n) => n.tagName === "h1" && hasClass(n, "game_title")),
  );
  const author = unique(rows.get("Author") ?? []);
  const studio =
    author &&
    attr(author, "href").replace(/\/$/, "") === new URL(projectUrl).origin
      ? plain(textContent(author), 255)
      : null;
  const openGraphTitle = meta("og:title") ?? "";
  const suffix = studio ? " by " + studio : null;
  const fallbackTitle =
    suffix && openGraphTitle.endsWith(suffix)
      ? openGraphTitle.slice(0, -suffix.length)
      : openGraphTitle;
  const title =
    (titleNode && plain(textContent(titleNode), 255)) ||
    plain(fallbackTitle, 255);
  const cover = meta("og:image");
  const downloads = uploadPlatforms(dom);
  return {
    id,
    genres: slugs("Genre", "genre-"),
    tags: slugs("Tags", "tag-"),
    metadata: {
      title,
      studio,
      summary: plain(meta("og:description") ?? "", 300),
      cover_url: cover && isItchCoverUrl(cover) ? cover : null,
      platforms: [
        ...new Set(
          (rows.get("Platforms") ?? [])
            .map((n) => textContent(n).trim())
            .filter((value) => platformNames.has(value)),
        ),
      ],
      ...(downloads.length ? { download_platforms: downloads } : {}),
      classification,
      edition:
        title && /(?:\[demo\]|\(demo\)|[-–—]\s+(?:free\s+)?demo)$/i.test(title)
          ? "demo"
          : null,
    },
  };
}

function browseCandidates(page: ProjectPage, projectUrl: string): string[] {
  const titleWords = new Set(
    new URL(projectUrl).pathname.slice(1).split(/[-_]/),
  );
  // A tag in the project's slug is often more selective than generic tags such as "2D".
  const tags = Array.from(new Set(page.tags)).sort(
    (a, b) => Number(titleWords.has(b)) - Number(titleWords.has(a)),
  );
  const base = "https://itch.io/games";
  const genre = page.genres[0];
  const prefix = genre ? base + "/genre-" + genre : base;
  return [
    ...new Set([
      ...tags.slice(0, 2).map((tag) => prefix + "/tag-" + tag),
      prefix,
    ]),
  ];
}

/** Count only the title of the grid's own game card, with the same provider project ID. */
function browseCard(
  html: string,
  projectUrl: string,
  id: string,
): Element | null {
  const grid = unique(
    elements(parse(html)).filter((n) => hasClass(n, "browse_game_grid")),
  );
  if (!grid) return null;
  const cards = elements(grid).filter(
    (n) => hasClass(n, "game_cell") && attr(n, "data-game_id") === id,
  );
  const card = unique(cards);
  if (!card) return null;
  const link = unique(
    elements(card).filter(
      (n) =>
        n.tagName === "a" && hasClass(n, "title") && hasClass(n, "game_link"),
    ),
  );
  return link && parseItchProjectUrl(attr(link, "href")) === projectUrl
    ? card
    : null;
}

export async function readItchMetadata(
  projectUrl: string,
  request: ItchTransport,
): Promise<ItchMetadata> {
  if (parseItchProjectUrl(projectUrl) !== projectUrl)
    throw new ValidationError({
      message: "Invalid itch.io project reference.",
      action: "Use the canonical public itch.io project URL.",
    });
  const signal = AbortSignal.timeout(8000);
  let page: ProjectPage;
  try {
    page = projectPage(await getHtml(projectUrl, request, signal), projectUrl);
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ServiceError)
      throw error;
    throw invalidResponse(error);
  }
  const snapshot: ItchMetadata = {
    project_url: projectUrl,
    ...page.metadata,
    discovery: "unverified",
    listing_evidence_url: null,
    captured_at: new Date().toISOString(),
  };
  if (snapshot.classification !== "game") return snapshot;
  for (const candidate of browseCandidates(page, projectUrl)) {
    try {
      const card = browseCard(
        await getHtml(candidate, request, signal),
        projectUrl,
        page.id,
      );
      if (card) {
        const summary = unique(
          elements(card).filter((n) => hasClass(n, "game_text")),
        );
        if (summary)
          snapshot.summary =
            plain(textContent(summary), 300) ?? snapshot.summary;
        return {
          ...snapshot,
          discovery: "verified",
          listing_evidence_url: candidate,
        };
      }
    } catch {
      break;
    }
  }
  return snapshot;
}
