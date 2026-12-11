// Preload only on the local Next.js instance used by itch-import-review.ts.
const { readFileSync } = process.getBuiltinModule("node:fs");
const { join } = process.getBuiltinModule("node:path");

if (
  process.env.NODE_ENV === "production" ||
  !["localhost", "127.0.0.1", "::1"].includes(process.env.POSTGRES_HOST) ||
  !process.env.POSTGRES_DB
) {
  throw new Error(
    "Use the itch.io fixture transport with a local test database.",
  );
}

const fixtures = join(__dirname, "../fixtures/itch-metadata");
const upstream = globalThis.fetch;
const uniqueId = "[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}";
const project = new RegExp(
  "^https://manifold-fixtures\\.itch\\.io/(paper-circuit|signal-garden)-(" +
    uniqueId +
    ")$",
);

globalThis.fetch = async function fixtureFetch(input, options) {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const match = project.exec(url);
  if (!match) {
    if (url.startsWith("https://itch.io/"))
      throw new Error(
        "The direct project preview must not request a discovery page.",
      );
    return upstream(input, options);
  }
  const [, name, id] = match;
  const title =
    (name === "paper-circuit" ? "Paper Circuit" : "Signal Garden") +
    " · " +
    id.slice(0, 6);
  const summary =
    name === "paper-circuit"
      ? "Guide a paper plane along a winding woodland course."
      : "Build a garden of musical signals.";
  const template = readFileSync(join(fixtures, "project.html"), "utf8");
  const html = template
    .replaceAll("https://angus-studio.itch.io/flappy-paper", url)
    .replaceAll("angus-studio.itch.io", "manifold-fixtures.itch.io")
    .replaceAll("Flappy Paper", title)
    .replaceAll("Angus Game Studio", "Manifold Browser Fixtures")
    .replace("Fly a paper between the trees!", summary);
  const response = new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
  Object.defineProperty(response, "url", { value: url });
  return response;
};
