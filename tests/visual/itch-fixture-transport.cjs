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
  "^https://manifold-fixtures\\.itch\\.io/(" + uniqueId + ")$",
);
const browse = new RegExp(
  "^https://itch\\.io/games/genre-adventure/tag-manifold-(" + uniqueId + ")$",
);

globalThis.fetch = async function fixtureFetch(input, options) {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const projectMatch = project.exec(url);
  const id = (projectMatch || browse.exec(url))?.[1];
  if (!id) return upstream(input, options);
  const template = readFileSync(
    join(fixtures, projectMatch ? "project.html" : "browse.html"),
    "utf8",
  );
  const html = template
    .replaceAll(
      "angus-studio.itch.io/flappy-paper",
      "manifold-fixtures.itch.io/" + id,
    )
    .replaceAll("angus-studio.itch.io", "manifold-fixtures.itch.io")
    .replaceAll("Flappy Paper", "Itch browser fixture " + id)
    .replaceAll("Angus Game Studio", "Manifold Browser Fixtures")
    .replaceAll(/tag-[a-z0-9-]+/g, "tag-manifold-" + id);
  const response = new Response(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
  Object.defineProperty(response, "url", { value: url });
  return response;
};
