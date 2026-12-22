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
const cover = "https://img.itch.zone/aW1nLzEyMzQ1Ni5wbmc=/315x250%23c/test.png";
const html = (body: string, init: ResponseInit = {}) =>
  new Response(body, { headers: { "content-type": "text/html" }, ...init });

function transport(project: string, expectedUrl = url) {
  return jest.fn(async (location: string, init: RequestInit) => {
    expect(init).toMatchObject({
      method: "GET",
      redirect: "error",
      credentials: "omit",
    });
    expect(location).toBe(expectedUrl);
    return html(project);
  });
}

test("reads the sharing metadata with a single GET of the canonical project URL", async () => {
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
    captured_at: expect.any(String),
  });
  expect(request.mock.calls.map(([location]) => location)).toEqual([url]);
});

test("prefills the catalog-length excerpt when the project supplies a longer description", async () => {
  const opening = "A".repeat(299);
  const project = fixture("project").replace(
    "Fly a paper between the trees!",
    opening + "🌲 The forest continues.",
  );
  const request = transport(project);
  const snapshot = await fetchItchMetadata(url, request);
  expect(snapshot.summary).toBe(opening);
  expect(request).toHaveBeenCalledTimes(1);
});

test("does not search for non-game assets", async () => {
  const request = jest.fn(async () => html(fixture("asset")));
  const result = await fetchItchMetadata(
    "https://kenney.itch.io/kenney-game-assets",
    request,
  );
  expect(result).toMatchObject({
    classification: "other",
  });
  expect(request).toHaveBeenCalledTimes(1);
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
  const result = await fetchItchMetadata(url, transport(body));
  expect(result).toMatchObject({
    summary: null,
    cover_url: null,
    studio: "Angus Game Studio",
    platforms: ["HTML5", "Windows"],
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
  [
    "login form",
    () =>
      html('<form action="https://itch.io/login?return_to=project"></form>'),
    "NotFoundError",
  ],
  [
    "document exclusion",
    () =>
      html(
        fixture("project").replace(
          "<head>",
          '<head><meta name="robots" content="NOINDEX, follow">',
        ),
      ),
    "NotFoundError",
  ],
  [
    "declared size exceeds the limit",
    () =>
      html(fixture("project"), {
        headers: { "content-type": "text/html", "content-length": "524289" },
      }),
    "ServiceError",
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

test("reports upstream rate limiting without retrying the project", async () => {
  const request = jest.fn(async () => html("", { status: 429 }));
  await expect(fetchItchMetadata(url, request)).rejects.toMatchObject({
    name: "ServiceError",
    message:
      "itch.io is temporarily limiting requests. Please try again later.",
  });
  expect(request).toHaveBeenCalledTimes(1);
});

test("never fetches an invalid or non-project URL", async () => {
  const request = jest.fn();
  await expect(
    fetchItchMetadata("https://itch.io/search?q=game", request),
  ).rejects.toMatchObject({ name: "ValidationError" });
  expect(request).not.toHaveBeenCalled();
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
  const request = transport(project);
  await fetchItchMetadata(url, request);
  expect(request.mock.calls.map(([location]) => location)).toEqual([url]);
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
  expect(request.mock.calls.map(([location]) => location)).toEqual([url]);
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

test("reads Newton's Soccer directly without consulting its tags, creator, builds, or listing", async () => {
  const reference = "https://angus-studio.itch.io/newtons-soccer";
  // Synthetic document based on the title, creator and platform shown on the public page.
  const project = fixture("project")
    .replaceAll(url, reference)
    .replaceAll("Flappy Paper", "Newton's Soccer — Alpha Version")
    .replace("Fly a paper between the trees!", "Use gravity to score.")
    .replace("genre-adventure", "genre-sports")
    .replace(">Adventure<", ">Sports<")
    .replace(
      '<a href="https://itch.io/games/platform-windows">Windows</a>,',
      "",
    )
    .replace('<a href="https://itch.io/games/platform-osx">macOS</a>', "")
    .replace(
      "Play the game.",
      '<a href="https://example.test/build.zip">Download</a><iframe src="https://example.test/embed"></iframe>',
    );
  const request = transport(project, reference);
  const result = await fetchItchMetadata(reference, request);
  expect(result).toMatchObject({
    project_url: reference,
    title: "Newton's Soccer — Alpha Version",
    studio: "Angus Game Studio",
    platforms: ["HTML5"],
    classification: "game",
    edition: null,
  });
  expect(result).not.toHaveProperty("discovery");
  expect(result).not.toHaveProperty("listing_evidence_url");
  expect(request.mock.calls.map(([location]) => location)).toEqual([reference]);
});

test.each([
  "Unlisted",
  "Restricted",
  "Private",
  "Draft",
  "Unlisted in search & browse",
])("rejects an explicit project visibility of %s", async (visibility) => {
  const markup = fixture("project").replace(
    "<table>",
    "<table><tr><td>Visibility</td><td><strong>" +
      visibility +
      "</strong></td></tr>",
  );
  await expect(fetchItchMetadata(url, transport(markup))).rejects.toMatchObject(
    { name: "NotFoundError" },
  );
});

test("ignores access claims, noindex and password inputs in creator descriptions or comments", async () => {
  const player =
    '<meta name="robots" content="noindex"><input type="password"><table><tr><td>Visibility</td><td>Unlisted</td></tr></table>';
  const markup = fixture("project")
    .replace("Play the game.", player)
    .replace(
      "</body>",
      '<div class="game_comments_widget">' +
        player +
        '</div><a href="https://itch.io/login">Log in to comment</a></body>',
    );
  await expect(
    fetchItchMetadata(url, transport(markup)),
  ).resolves.toMatchObject({ title: "Flappy Paper", classification: "game" });
});

test.each([401, 403, 404, 410, 451])(
  "does not inspect a blocked project or its links after HTTP %i",
  async (status) => {
    const request = jest.fn(async () => html(fixture("project"), { status }));
    await expect(fetchItchMetadata(url, request)).rejects.toMatchObject({
      name: "NotFoundError",
    });
    expect(request).toHaveBeenCalledTimes(1);
  },
);

test("rejects a mismatched final response URL even without a redirect flag", async () => {
  const response = html(fixture("project"));
  Object.defineProperty(response, "url", {
    value: "https://other.itch.io/not-this-game",
  });
  const request = jest.fn(async () => response);
  await expect(fetchItchMetadata(url, request)).rejects.toMatchObject({
    name: "ServiceError",
  });
  expect(request).toHaveBeenCalledTimes(1);
});

test("rejects an otherwise valid document after its shared deadline expires", async () => {
  const abort = new AbortController();
  const timeout = jest
    .spyOn(AbortSignal, "timeout")
    .mockReturnValue(abort.signal);
  try {
    const request = jest.fn(async (_location: string, init: RequestInit) => {
      expect(init.signal).toBe(abort.signal);
      abort.abort();
      return html(fixture("project"));
    });
    await expect(fetchItchMetadata(url, request)).rejects.toMatchObject({
      name: "ServiceError",
    });
    expect(timeout).toHaveBeenCalledWith(8000);
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    timeout.mockRestore();
  }
});

test("imports the trailer and ordered original screenshots only from the official sidebar", async () => {
  const first = cover.replace("test.png", "Shot%2F.png");
  const shot = (src: string) =>
    `<a href="${src}"><img class="screenshot" src="thumbnail"></a>`;
  const sidebar = `<div class="right_col column">
    <div class="video_embed"><div class="video_embed_widget"><iframe src="//www.youtube.com/embed/abcdefghijk?start=10"></iframe></div></div>
    <div class="screenshot_list">${shot(first)}${shot(cover)}${shot(first)}${shot("https://example.org/file.png")}</div></div>`;
  const page = fixture("project").replace(
    "</body>",
    `<div class="view_game_page"><div class="user_formatted">${sidebar}</div>${sidebar}</div></body>`,
  );
  const request = transport(page);
  const metadata = await fetchItchMetadata(url, request);
  expect(metadata.gallery).toEqual({
    screenshots: [first, cover],
    videos: ["https://www.youtube.com/watch?v=abcdefghijk"],
  });
  expect(request).toHaveBeenCalledTimes(1);
  const unsupported = await fetchItchMetadata(
    url,
    transport(
      page.replaceAll("www.youtube.com", "www.youtube.com.example.org"),
    ),
  );
  expect(unsupported.gallery?.videos).toEqual([]);
});
