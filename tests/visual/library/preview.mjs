// Run from the project root. Only this loopback server uses the synthetic collection.
// No sign-in, database, downloads from storage or external API calls.
import next from "next";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const hostname = "127.0.0.1",
  port = 47833,
  host = hostname + ":" + port;
const games = [
  [
    "orbita",
    "Órbita",
    "Nebulosa Studio",
    "2026-12-15",
    ["Windows", "Linux", "macOS"],
  ],
  ["farol", "O Último Farol", "Maré Alta", "2026-11-24", ["Windows"]],
  ["vale", "Vale do Sol", "Casa Amarela", "2026-10-09", ["Windows", "macOS"]],
  ["ronin", "Caminho do Ronin", "Tinta Rubra", "2026-09-21", ["Windows"]],
  ["serra", "Serra Turbo", "Curva Sul", "2026-08-05", ["Windows", "Linux"]],
  ["lume", "Lume", "Estúdio Vagalume", "2026-07-18", ["Windows"]],
];
const rows = games.map(([slug, title, developer_name, date]) => ({
  id: slug,
  acquired_at: date + "T15:00:00Z",
  game: {
    slug,
    title,
    developer_name,
    media: { banner: "/covers/" + slug + ".webp" },
  },
}));
const files = games.map(([slug, title, , , platforms], index) =>
  platforms.map((platform, n) => ({
    id: slug + "-" + n,
    game_id: slug,
    display_name: title,
    platform,
    version: "1." + (index + 1) + ".0",
    size_bytes: String(1024 * 1024 * (240 + index * 42 + n * 8)),
  })),
);
const app = next({ dev: true, webpack: true, hostname, port });
const handle = app.getRequestHandler();
await app.prepare();
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://" + host);
  const path = url.pathname;
  res.setHeader("Cache-Control", "no-store");
  function json(data) {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(data));
  }
  if (req.headers.host !== host || req.method !== "GET")
    return res.writeHead(403).end();
  if (path === "/api/v1/user")
    return json({
      id: "sample",
      username: "Teste",
      features: ["read:library", "read:own_sale"],
    });
  if (path === "/api/v1/store-follows") return json({ stores: [] });
  if (path === "/api/v1/library") {
    const size = Math.max(1, Number(url.searchParams.get("limit")) || 20);
    const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
    return json({
      games: rows.slice((page - 1) * size, page * size),
      pagination: {
        total_items: rows.length,
        total_pages: Math.ceil(rows.length / size),
        current_page: page,
        items_per_page: size,
      },
    });
  }
  for (const [i, [slug]] of games.entries()) {
    if (path === "/covers/" + slug + ".webp") {
      const data = await readFile(new URL(slug + ".webp", import.meta.url));
      return res.writeHead(200, { "Content-Type": "image/webp" }).end(data);
    }
    if (path === "/api/v1/games/" + slug + "/files") return json(files[i]);
    for (const file of files[i]) {
      if (path === "/api/v1/library/download/" + file.id)
        return json({ download_url: "/sample/" + file.id + ".txt" });
      if (path === "/sample/" + file.id + ".txt")
        return res
          .writeHead(200, {
            "Content-Type": "text/plain; charset=utf-8",
            "Content-Disposition": 'attachment; filename="manifold-teste.txt"',
          })
          .end(
            "Biblioteca da Manifold · Arquivo de teste · " +
              file.display_name +
              " · " +
              file.platform,
          );
    }
  }
  if (path === "/")
    return res.writeHead(302, { Location: "/pt-BR/library" }).end();
  if (
    path === "/pt-BR/library" ||
    path === "/library" ||
    path === "/favicon.ico" ||
    path.startsWith("/_next/static/") ||
    (path === "/_next/image" &&
      url.searchParams.get("url") === "/images/brand/manifold-logo.png") ||
    path.startsWith("/_next/webpack-hmr") ||
    path.startsWith("/images/") ||
    path.startsWith("/fonts/") ||
    /^\/_next\/data\/development\/(en|pt-BR)\/library\.json$/.test(path)
  )
    return handle(req, res);
  if (path.startsWith("/api/") || path.startsWith("/_next/"))
    return res.writeHead(404).end();
  res
    .writeHead(404, { "Content-Type": "text/html; charset=utf-8" })
    .end(
      '<p>Esta prévia local mostra apenas a Biblioteca.</p><a href="/pt-BR/library">Voltar à Biblioteca</a>',
    );
});
server.on("upgrade", (request, socket, head) => {
  if (
    request.headers.host !== host ||
    !request.url.startsWith("/_next/webpack-hmr")
  )
    return socket.destroy();
  return app.getUpgradeHandler()(request, socket, head);
});
server.listen(port, hostname);
