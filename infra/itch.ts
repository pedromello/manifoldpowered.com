import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { NotFoundError, ServiceError, ValidationError } from "infra/errors";
import { isItchCoverUrl, parseItchProjectUrl } from "lib/itch";
import {
  maxItchScreenshots,
  itchDescriptionLimits,
  type ItchDescription,
  type ItchMetadata,
} from "contracts/itch-submissions";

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
    action: "Choose a public itch.io project that is available for sharing.",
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
const lookupTimeoutMs = 8000;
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
  const reader = response.body?.getReader();
  const cancel = () => {
    void reader?.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    if (response.redirected || (response.url && response.url !== url))
      throw invalidResponse();
    if (
      [401, 403, 404, 410, 451].includes(response.status) ||
      noIndex.test(response.headers.get("x-robots-tag") ?? "")
    )
      throw unavailable();
    if (response.status === 429)
      throw new ServiceError({
        message:
          "itch.io is temporarily limiting requests. Please try again later.",
        action: "Wait before requesting another preview.",
      });
    if (
      !reader ||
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
      signal.throwIfAborted();
      if (result.done) return chunks.join("") + decoder.decode();
      bytes += result.value.byteLength;
      if (bytes > maxDocumentBytes) throw invalidResponse();
      chunks.push(decoder.decode(result.value, { stream: true }));
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader?.releaseLock();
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
function elements(root: Parent, descriptions?: Element[]): Element[] {
  const found: Element[] = [];
  const stack: Node[] = [...root.childNodes].reverse();
  while (stack.length) {
    const node = stack.pop();
    if (!node || !isElement(node) || excludedTags.has(node.tagName)) continue;
    if (classes(node).some((name) => userHtml.has(name))) {
      if (
        descriptions &&
        hasClass(node, "formatted_description") &&
        ancestor(node, "view_game_page")
      )
        descriptions.push(node);
      continue;
    }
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

/** Read only itch's gallery widgets. Never import embed HTML or request metadata URLs. */
function projectGallery(dom: Element[]): ItchMetadata["gallery"] {
  const column = unique(
    dom.filter(
      (node) => hasClass(node, "right_col") && ancestor(node, "view_game_page"),
    ),
  );
  if (!column) return;
  const widgets = column.childNodes.filter(isElement);
  const list = unique(
    widgets.filter((node) => hasClass(node, "screenshot_list")),
  );
  const screenshots = new Set<string>();
  for (const link of list?.childNodes.filter(isElement) ?? []) {
    if (
      link.tagName !== "a" ||
      !link.childNodes
        .filter(isElement)
        .some(
          (child) => child.tagName === "img" && hasClass(child, "screenshot"),
        )
    )
      continue;
    const url = attr(link, "href");
    if (isItchCoverUrl(url)) screenshots.add(url);
    if (screenshots.size === maxItchScreenshots) break;
  }

  const video = unique(widgets.filter((node) => hasClass(node, "video_embed")));
  const player =
    video &&
    unique(
      elements(video).filter((node) => hasClass(node, "video_embed_widget")),
    );
  const frame =
    player &&
    unique(
      player.childNodes
        .filter(isElement)
        .filter((node) => node.tagName === "iframe"),
    );
  const id =
    frame &&
    /^(?:https:)?\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/([\w-]{11})(?:[?#]|$)/.exec(
      attr(frame, "src"),
    )?.[1];
  if (!screenshots.size && !id) return;
  return {
    screenshots: [...screenshots],
    videos: id ? ["https://www.youtube.com/watch?v=" + id] : [],
  };
}

const paragraphTags = new Set([
  "div",
  "p",
  "li",
  "ul",
  "ol",
  "figure",
  "figcaption",
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);
const inlineTags = new Set([
  "a",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "s",
  "span",
  "small",
  "code",
  "sup",
  "sub",
]);

function readDescription(root: Element | null): ItchDescription {
  if (!root) return [];
  const limits = itchDescriptionLimits;
  const blocks: ItchDescription = [];
  let remaining = limits.text;
  let images = 0;
  let buffer = "";
  const flush = () => {
    const value = buffer
      .replace(/\s+/gu, " ")
      .trim()
      .slice(0, remaining)
      .replace(/[\uD800-\uDBFF]$/u, "")
      .trimEnd();
    buffer = "";
    if (
      value &&
      blocks.length < limits.blocks &&
      !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value)
    ) {
      blocks.push({ type: "paragraph", text: value });
      remaining -= value.length;
    }
  };

  // A null marker ends a paragraph. Iteration also bounds stack use on deeply nested markup.
  const nodes: (Node | null)[] = [...root.childNodes].reverse();
  while (nodes.length && blocks.length < limits.blocks) {
    const node = nodes.pop();
    if (!node) {
      flush();
      continue;
    }
    if (node.nodeName === "#text" && "value" in node) {
      buffer += node.value.slice(
        0,
        Math.min(remaining, limits.paragraph) - buffer.length,
      );
      continue;
    }
    if (
      !isElement(node) ||
      node.namespaceURI !== root.namespaceURI ||
      node.attrs.some((a) => a.name === "hidden")
    )
      continue;
    if (node.tagName === "img") {
      const url = attr(node, "src");
      if (images < limits.images && isItchCoverUrl(url)) {
        flush();
        if (blocks.length >= limits.blocks) break;
        const alt = plain(attr(node, "alt"), 255);
        blocks.push({ type: "image", url, ...(alt ? { alt } : {}) });
        images++;
      }
      continue;
    }
    if (node.tagName === "br") {
      flush();
      continue;
    }
    if (paragraphTags.has(node.tagName)) {
      flush();
      nodes.push(null);
    } else if (!inlineTags.has(node.tagName)) continue;
    for (let i = node.childNodes.length - 1; i >= 0; i--)
      nodes.push(node.childNodes[i]);
  }
  flush();
  return blocks;
}

function projectPage(html: string, projectUrl: string): ItchMetadata {
  const descriptions: Element[] = [];
  const dom = elements(parse(html), descriptions);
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
        (n.tagName === "input" &&
          attr(n, "type").toLowerCase() === "password") ||
        (n.tagName === "form" &&
          /^(?:https:\/\/itch\.io)?\/login(?:[?#]|$)/.test(attr(n, "action"))),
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
      if (
        ["Visibility", "Access", "Access control"].includes(heading) &&
        [cells[1], ...elements(cells[1])].some((node) =>
          /^(?:private|draft|restricted|password[- ]protected|unlisted(?: in search (?:&|and) browse)?)$/i.test(
            textContent(node).trim(),
          ),
        )
      )
        throw unavailable();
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
  const gallery = classification === "game" ? projectGallery(dom) : undefined;
  const body =
    classification === "game" ? readDescription(unique(descriptions)) : [];
  return {
    project_url: projectUrl,
    captured_at: new Date().toISOString(),
    ...(gallery ? { gallery } : {}),
    ...(body.length ? { rich_description: body } : {}),
    title,
    studio,
    summary:
      plain(meta("og:description") ?? "", maxDocumentBytes)
        ?.slice(0, 300)
        .replace(/[\uD800-\uDBFF]$/u, "")
        .trimEnd() || null,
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
  };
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
  const deadline = performance.now() + lookupTimeoutMs;
  const signal = AbortSignal.timeout(lookupTimeoutMs);
  try {
    const html = await getHtml(projectUrl, request, signal);
    const metadata = projectPage(html, projectUrl);
    signal.throwIfAborted();
    if (performance.now() >= deadline) throw invalidResponse();
    return metadata;
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ServiceError)
      throw error;
    throw invalidResponse(error);
  }
}
