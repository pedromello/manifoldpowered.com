import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fetchItchMetadata } from "models/external_import/itch_strategy";
import { isItchCoverUrl } from "lib/itch";

const fixture = (name: string) =>
  readFileSync(
    join(__dirname, "../../fixtures/itch-metadata", name + ".html"),
    "utf8",
  );

const url = "https://angus-studio.itch.io/flappy-paper";
const browse = "https://itch.io/games/genre-adventure/tag-paper";
const cover = "https://img.itch.zone/aW1nLzEyMzQ1Ni5wbmc=/315x250%23c/test.png";
const html = (body: string, init: ResponseInit = {}) =>
  new Response(body, { headers: { "content-type": "text/html" }, ...init });

function transport(project: string, listing = fixture("browse")) {
  return jest.fn(async (location: string, init: RequestInit) => {
    expect(init).toMatchObject({
      method: "GET",
      redirect: "error",
      credentials: "omit",
    });
    if (location === url) return html(project);
    if (!location.startsWith("https://itch.io/games"))
      throw new Error("Unexpected origin");
    return html(listing);
  });
}

test("reads public project metadata and verifies its exact game card in a derived Games Browse page", async () => {
  const request = transport(fixture("project"));
  const result = await fetchItchMetadata(url + "?utm_source=catalog", request);
  expect(result).toEqual({
    project_url: url,
    title: "Flappy Paper",
    summary: "Fly a paper between the trees!",
    studio: "Angus Game Studio",
    cover_url: cover,
    platforms: ["HTML5", "Windows", "macOS"],
    classification: "game",
    edition: null,
    discovery: "verified",
    listing_evidence_url: browse,
    captured_at: expect.any(String),
  });
  expect(request.mock.calls.map(([location]) => location)).toEqual([
    url,
    browse,
  ]);
});

test("does not search for non-game assets", async () => {
  const request = jest.fn(async () => html(fixture("asset")));
  const result = await fetchItchMetadata(
    "https://kenney.itch.io/kenney-game-assets",
    request,
  );
  expect(result).toMatchObject({
    classification: "other",
    discovery: "unverified",
    listing_evidence_url: null,
  });
  expect(request).toHaveBeenCalledTimes(1);
});

test.each([
  ["off-grid anchor", '<a href="' + url + '">Flappy Paper</a>'],
  [
    "same name, other project",
    fixture("browse").replace(url, "https://someone-else.itch.io/flappy-paper"),
  ],
  ["different project ID", fixture("browse").replace("123456", "54321")],
  [
    "ambiguous title links",
    fixture("browse").replace(
      /<\/a\s*>/,
      '</a><a class="title game_link" href="' + url + '">Different name</a>',
    ),
  ],
])("keeps an unverified %s private", async (_label, listing) => {
  const request = transport(fixture("project"), listing);
  await expect(fetchItchMetadata(url, request)).resolves.toMatchObject({
    discovery: "unverified",
    listing_evidence_url: null,
  });
  expect(request.mock.calls.length).toBeLessThanOrEqual(4);
});

test("ignores creator HTML, unsafe metadata and unrecognized optional fields", async () => {
  const body = fixture("project")
    .replace(cover, "https://other.example/test.png")
    .replace("Fly a paper between the trees!", "&lt;img src=x&gt;")
    .replace("macOS</a>", "Unrecognized</a>")
    .replace(
      "Play the game.",
      '<a href="http://other.example/">other</a><div class="game_info_panel_widget"></div>',
    );
  const result = await fetchItchMetadata(url, transport(body, ""));
  expect(result).toMatchObject({
    summary: null,
    cover_url: null,
    studio: "Angus Game Studio",
    platforms: ["HTML5", "Windows"],
    discovery: "unverified",
  });
});

test.each([
  ["private page", () => html(fixture("restricted")), "NotFoundError"],
  ["missing project", () => html("", { status: 404 }), "NotFoundError"],
  [
    "password gate",
    () => html('<form><input type="password"></form>'),
    "NotFoundError",
  ],
  [
    "header exclusion",
    () =>
      html(fixture("project"), {
        headers: { "content-type": "text/html", "x-robots-tag": "noindex" },
      }),
    "NotFoundError",
  ],
  ["unrelated page", () => html("<h1>Not a project</h1>"), "ServiceError"],
  [
    "mismatched canonical",
    () =>
      html(
        fixture("project").replace(url, "https://other.itch.io/flappy-paper"),
      ),
    "ServiceError",
  ],
  [
    "redirect",
    () =>
      html("", {
        status: 302,
        headers: { location: "https://other.example/" },
      }),
    "ServiceError",
  ],
  ["large stream", () => html("x".repeat(512 * 1024 + 1)), "ServiceError"],
  [
    "non-HTML file",
    () => new Response("image", { headers: { "content-type": "image/png" } }),
    "ServiceError",
  ],
] as const)("stops on %s", async (_label, response, name) => {
  const request = jest.fn(async () => response());
  await expect(fetchItchMetadata(url, request)).rejects.toMatchObject({ name });
  expect(request).toHaveBeenCalledTimes(1);
});

test("never fetches an invalid or non-project URL", async () => {
  const request = jest.fn();
  await expect(
    fetchItchMetadata("https://itch.io/search?q=game", request),
  ).rejects.toMatchObject({ name: "ValidationError" });
  expect(request).not.toHaveBeenCalled();
});

test("retains private metadata when the official discovery service is unavailable", async () => {
  const request = async (location: string) =>
    location === url ? html(fixture("project")) : html("", { status: 503 });
  await expect(fetchItchMetadata(url, request)).resolves.toMatchObject({
    title: "Flappy Paper",
    discovery: "unverified",
    listing_evidence_url: null,
  });
});

test.each([
  cover.replace("https:", "http:"),
  cover.replace("img.itch.zone", "img.itch.zone.other.example"),
  cover.replace("img.itch.zone", "user@img.itch.zone"),
  cover + "?leak=1",
  cover + "#fragment",
  cover.replace("/315x250%23c/", "/../"),
  cover.replace("test.png", "test.svg"),
  cover.replace("test.png", "file.zip"),
])("rejects non-cover URLs", (candidate) => {
  expect(isItchCoverUrl(candidate)).toBe(false);
});

test("leaves fields absent without inventing a creator, image, tagline, platform or edition", async () => {
  const minimal =
    '<meta name="itch:path" content="games/123456"><h1 class="game_title">Flappy Paper</h1><div class="game_info_panel_widget"><table></table></div>';
  const request = transport(minimal);
  await expect(fetchItchMetadata(url, request)).resolves.toMatchObject({
    title: "Flappy Paper",
    studio: null,
    summary: null,
    platforms: [],
    cover_url: null,
    classification: "unknown",
    edition: null,
    discovery: "unverified",
    listing_evidence_url: null,
  });
  expect(request).toHaveBeenCalledTimes(1);
});

test("keeps conflicting game and asset categories private", async () => {
  const project = fixture("project").replace(
    "/games/genre-adventure",
    "/game-assets/genre-adventure",
  );
  const request = transport(project);
  await expect(fetchItchMetadata(url, request)).resolves.toMatchObject({
    classification: "unknown",
    discovery: "unverified",
  });
  expect(request).toHaveBeenCalledTimes(1);
});

test("accepts an explicit demo edition in the title", async () => {
  const project = fixture("project").replace(
    /(<h1 class="game_title">)Flappy Paper/,
    "$1Flappy Paper [Demo]",
  );
  await expect(
    fetchItchMetadata(url, transport(project)),
  ).resolves.toMatchObject({ edition: "demo" });
});

test("never visits a location from an untrusted taxonomy link", async () => {
  const project = fixture("project").replace(
    /https:\/\/itch\.io\/games\/tag-[a-z0-9-]+/g,
    "https://external.example/download",
  );
  const request = transport(project, "");
  await fetchItchMetadata(url, request);
  expect(request.mock.calls.map(([location]) => location)).toEqual([
    url,
    "https://itch.io/games/genre-adventure",
  ]);
});

test.each([
  ["https://angus-studio.itch.io", "Flappy Paper", "Angus Game Studio"],
  ["https://someone-else.itch.io", "Flappy Paper by Angus Game Studio", null],
])(
  "reads an image-only heading's Open Graph title and removes only an attributable credit",
  async (author, title, studio) => {
    const project = fixture("project")
      .replace(
        /(<h1 class="game_title">)[\s\S]*?<\/h1>/,
        '$1<img alt=""><\/h1>',
      )
      .replace('href="https://angus-studio.itch.io"', 'href="' + author + '"');
    await expect(
      fetchItchMetadata(url, transport(project)),
    ).resolves.toMatchObject({ title, studio });
  },
);

test("does not invent a title when neither source supplies one", async () => {
  const project = fixture("project")
    .replace(/<h1 class="game_title">[\s\S]*?<\/h1>/, "")
    .replace("og:title", "unused:title");
  await expect(
    fetchItchMetadata(url, transport(project)),
  ).resolves.toMatchObject({ title: null });
});

test.each(["==", "%3D%3D"])(
  "allows a CDN image with ordinary or escaped base64 padding",
  (padding) => {
    expect(
      isItchCoverUrl(
        "https://img.itch.zone/aW1nLzE0NDIwOTQ2LmpwZw" +
          padding +
          "/original/4vMgEH.jpg",
      ),
    ).toBe(true);
  },
);

test("ignores browser redirects and refuses conflicting identity declarations", async () => {
  for (const markup of [
    '<meta http-equiv="refresh" content="0; url=https://other.example/">',
    '<meta property="og:url" content="' +
      url +
      '"><meta property="og:url" content="https://other.itch.io/game">',
  ]) {
    const request = transport(
      fixture("project").replace("<head>", "<head>" + markup),
    );
    await expect(fetchItchMetadata(url, request)).rejects.toMatchObject({
      name: "ServiceError",
    });
    expect(request).toHaveBeenCalledTimes(1);
  }
});

test("distinguishes browser play from upload-specific Windows and macOS badges without using filenames", async () => {
  const project = fixture("project").replace(
    "</body>",
    fixture("upload-platforms") + "</body>",
  );
  const request = transport(project);
  await expect(fetchItchMetadata(url, request)).resolves.toMatchObject({
    platforms: ["HTML5", "Windows", "macOS"],
    download_platforms: ["Windows", "macOS"],
    edition: null,
  });
  expect(request.mock.calls.map(([location]) => location)).toEqual([
    url,
    browse,
  ]);
});

test("ignores file names, icons outside upload rows, creator HTML and ambiguous upload badges", async () => {
  const widget =
    '<div class="upload_list_widget"><span class="download_platforms"><span class="icon icon-windows8"></span></span><div class="upload"><strong>game-win.zip</strong><span class="download_platforms"><span class="icon icon-apple"></span><span class="icon icon-tux" title="Download for Windows"></span></span></div></div>';
  const project = fixture("project").replace(
    "</body>",
    widget +
      '<div class="user_formatted">' +
      fixture("upload-platforms") +
      "</div></body>",
  );
  const result = await fetchItchMetadata(url, transport(project));
  expect(result.platforms).toEqual(["HTML5", "Windows", "macOS"]);
  expect(result).not.toHaveProperty("download_platforms");
  expect(result.edition).toBeNull();
});
