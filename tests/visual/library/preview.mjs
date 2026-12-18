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
// Stand-in logos for the creator pickers. Some items have no image.
const logo = (background, shapes) =>
  "data:image/svg+xml," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="${background}" d="M0 0h64v64H0z"/>${shapes}</svg>`,
  );
const stores = [
  [
    "estacao-indie",
    "Estação Indie",
    "sample",
    "PUBLISHED",
    logo(
      "#bba4ff",
      '<g transform="rotate(-32 32 32)" fill="#281752"><circle cx="32" cy="32" r="17"/><ellipse cx="32" cy="32" rx="27" ry="7" stroke="#bba4ff" stroke-width="6" fill="none"/><ellipse cx="32" cy="32" rx="28" ry="8" stroke="#281752" stroke-width="3" fill="none"/></g><path fill="#fff" d="M17 6q0 8 8 8-8 0-8 8 0-8-8-8 8 0 8-8"/>',
    ),
  ],
  [
    "lado-b",
    "Lado B",
    "sample",
    "DRAFT",
    logo(
      "#ffa36e",
      '<circle fill="#301520" cx="32" cy="32" r="22"/><g fill="#ffa36e"><circle cx="32" cy="32" r="8"/><path d="M14 32a18 18 0 0 1 11-16l1 3a15 15 0 0 0-9 13zm36 0a18 18 0 0 1-11 16l-1-3a15 15 0 0 0 9-13z"/></g><circle cx="32" cy="32" r="2" fill="#301520"/>',
    ),
  ],
  [
    "clube-do-vale",
    "Clube do Vale",
    "team",
    "PUBLISHED",
    logo(
      "#124239",
      '<circle cx="32" cy="30" r="19" fill="#ffdc80"/><path fill="#64d79e" d="M5 49 24 24l19 25z"/><path fill="#124239" d="m17 49 24-24 19 24z"/><path fill="#c3f8bd" d="m23 49 18-18 17 18z"/>',
    ),
  ],
  [
    "mare-alta",
    "Maré Alta",
    "team",
    "PUBLISHED",
    logo(
      "#3c59c2",
      '<path fill="#b3eeff" d="M6 39Q17 38 25 24T52 16Q40 16 32 30T6 39"/><path fill="#fff" d="M11 47Q24 50 34 33T58 25Q47 26 40 40T11 47"/>',
    ),
  ],
  ["ponto-de-encontro", "Ponto de Encontro", "team", "DRAFT", null],
].map(([slug, name, owner_id, status, logo_url]) => ({
  id: slug,
  slug,
  name,
  owner_id,
  status,
  logo_url,
}));
const studios = [
  [
    "casa-amarela",
    "Casa Amarela",
    "sample",
    false,
    logo(
      "#ffda75",
      '<path fill="#51263b" d="M10 31 32 10l22 21v21H10z"/><path fill="#ffda75" d="M24 52V38a8 8 0 0 1 16 0v14z"/><circle cx="32" cy="22" r="3" fill="#fff2cf"/>',
    ),
  ],
  [
    "nebulosa-studio",
    "Nebulosa Studio",
    "sample",
    true,
    logo(
      "#47348e",
      '<path fill="#d8c3ff" d="M32 4Q36 28 59 32 36 36 32 60 28 36 5 32 28 28 32 4"/><circle cx="48" cy="15" r="5" fill="#ffc6a9"/><circle cx="14" cy="48" r="3" fill="#fff"/>',
    ),
  ],
  [
    "curva-sul",
    "Curva Sul",
    "team",
    false,
    logo(
      "#ff795e",
      '<path fill="none" stroke="#361938" stroke-width="7" d="M13 50V30a19 19 0 0 1 38 0v20M26 50V30a6 6 0 0 1 12 0v20"/>',
    ),
  ],
  [
    "estudio-vagalume",
    "Estúdio Vagalume",
    "team",
    false,
    logo(
      "#184942",
      '<g fill="#d4f9ac"><circle cx="32" cy="43" r="9"/><path d="M27 32C10 37 5 24 8 14c10 0 19 4 19 18m10 0c17 5 22-8 19-18-10 0-19 4-19 18"/></g><circle cx="32" cy="21" r="5" fill="#ffee7f"/>',
    ),
  ],
  ["tinta-rubra", "Tinta Rubra", "team", false, null],
].map(([slug, name, owner_id, is_publisher, logo_url]) => ({
  id: slug,
  slug,
  name,
  owner_id,
  is_publisher,
  logo_url,
}));
const purchases = games.map(([slug, title, , date], index) => {
  const outlet = [
    "Estação Indie",
    null,
    "Clube do Vale",
    null,
    "Estação Indie",
    null,
  ][index];
  return {
    id: "d46ab303-7452-4aaa-8a6f-00000000000" + (index + 1),
    game_id: slug,
    game_title: title,
    game_slug: slug,
    game_banner: "/covers/" + slug + ".webp",
    store_id: outlet ? "outlet-" + index : null,
    store_name: outlet,
    price_at_sale: ["49.90", "24.99", "39.90", "59.90", "32.50", "19.90"][
      index
    ],
    currency: "BRL",
    created_at: date + "T" + (21 - index) + ":24:00Z",
  };
});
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
// Keep the Next.js development badge off the mobile navigation targets.
process.env.MANIFOLD_VISUAL_PREVIEW = "1";
const app = next({ dev: true, webpack: true, hostname, port });
const handle = app.getRequestHandler();
await app.prepare();
// Simulated server-side account for the loopback fixture only.
let avatarStyle = "default";
// Only a fixed synthetic project can be stored by this single-account preview.
const demoProject = {
  project_url: "https://mare-alta.itch.io/farol",
  title: "O Último Farol",
  studio: "Maré Alta",
  summary: "Uma aventura na costa, entre ilhas e tempestades.",
  cover_url: null,
  platforms: ["Windows"],
  classification: "game",
  edition: null,
  captured_at: "2026-12-17T18:00:00.000Z",
};
const demoPreviewId = "d46ab303-7452-4aaa-8a6f-000000000072";
let demoReceipt = null;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://" + host);
  const path = url.pathname;
  res.setHeader("Cache-Control", "no-store");
  function json(data) {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(data));
  }
  if (req.headers.host !== host) return res.writeHead(403).end();
  // Simulate the import and its follow-up poll entirely on loopback.
  if (
    /^\/api\/v1\/items\/games\/(steam|nintendo|playstation)-import$/.test(path)
  ) {
    const operation_id = "d46ab303-7452-4aaa-8a6f-000000000099";
    if (req.method === "POST" && req.headers.origin === "http://" + host) {
      return json({ refresh: { state: "in_progress", operation_id } });
    }
    if (
      req.method === "GET" &&
      url.searchParams.get("operation_id") === operation_id
    )
      return json({
        slug: "import-demo",
        refresh: { state: "updated", operation_id },
      });
    return res.writeHead(403).end();
  }
  const itch = "/api/v1/items/games/itch-import";
  if (path === itch || path === itch + "/preview") {
    if (req.method === "GET" && path === itch) {
      const id = url.searchParams.get("receipt_id");
      return json({
        submissions:
          demoReceipt && (!id || demoReceipt.id === id) ? [demoReceipt] : [],
      });
    }
    if (req.method !== "POST" || req.headers.origin !== "http://" + host)
      return res.writeHead(403).end();
    if (path.endsWith("/preview"))
      return json({ preview_id: demoPreviewId, metadata: demoProject });
    res.statusCode = demoReceipt ? 200 : 201;
    demoReceipt = {
      id: "d46ab303-7452-4aaa-8a6f-000000000073",
      title: demoProject.title,
      project_url: demoProject.project_url,
      suggested_game_slug: null,
      status: "PENDING",
      game_slug: null,
    };
    return json(demoReceipt);
  }
  if (path === "/api/v1/user/avatar" && req.method === "PATCH") {
    if (
      req.headers.origin !== "http://" + host ||
      req.headers["x-expected-account"] !== "sample"
    )
      return res.writeHead(403).end();
    let raw = "";
    for await (const part of req) {
      raw += part;
      if (raw.length > 128) return res.writeHead(413).end();
    }
    try {
      const body = JSON.parse(raw);
      if (
        Object.keys(body).length !== 1 ||
        !["default", "arcade", "characters"].includes(body.avatar_style)
      )
        return res.writeHead(400).end();
      avatarStyle = body.avatar_style;
      return json({ avatar_style: avatarStyle });
    } catch {
      return res.writeHead(400).end();
    }
  }
  if (req.method !== "GET") return res.writeHead(403).end();
  if (path === "/api/v1/user")
    return json({
      id: "sample",
      username: "Teste",
      avatar_style: avatarStyle,
      features: [
        "read:library",
        "read:own_sale",
        "create:store",
        "create:studio",
        "import:steam_game",
        "import:playstation_game",
        "import:nintendo_game",
        "import:itch_game",
      ],
    });
  if (path === "/api/v1/studios")
    return json({
      studios,
      pagination: {
        page: 1,
        limit: studios.length,
        total: studios.length,
        pages: 1,
      },
    });
  if (path === "/api/v1/stores")
    return json({
      stores,
      pagination: {
        page: 1,
        limit: stores.length,
        total: stores.length,
        pages: 1,
      },
    });
  if (path === "/api/v1/store-follows") return json({ stores: [] });
  if (path === "/api/v1/user/purchases") {
    const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
    const limit = Math.max(1, Number(url.searchParams.get("limit")) || 20);
    return json({
      purchases: purchases.slice((page - 1) * limit, page * limit),
      pagination: {
        page,
        limit,
        total: purchases.length,
        pages: Math.ceil(purchases.length / limit),
      },
    });
  }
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
  if (path === "/pt-BR/item/import-demo" || path === "/item/import-demo") {
    const pt = path.startsWith("/pt-BR/");
    return res
      .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      .end(
        `<!doctype html><html lang="${pt ? "pt-BR" : "en"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Manifold · Import</title>
      <body style="background:#0b0812;color:#f6f5f8;font:16px/1.6 system-ui;padding:10vh 6vw">
      <main style="max-width:680px;margin:auto"><h1>${pt ? "Simulação concluída" : "Simulation complete"}</h1>
      <p>${pt ? "A prévia local termina aqui. Nenhum jogo foi adicionado ao catálogo." : "This is the end of the local preview. No game was added to the catalog."}</p>
      <a style="color:#c4aeff" href="${pt ? "/pt-BR" : ""}/games/import">${pt ? "Voltar à importação" : "Back to import"}</a></main></body></html>`,
      );
  }
  if (
    path === "/pt-BR/library" ||
    path === "/library" ||
    path === "/pt-BR/library/purchases" ||
    path === "/library/purchases" ||
    path === "/pt-BR/store/mine" ||
    path === "/store/mine" ||
    path === "/pt-BR/studio" ||
    path === "/studio" ||
    /^(\/pt-BR)?(\/studio\/casa-amarela)?\/games\/(import|steam-import|playstation-import|nintendo-import|itch-import)$/.test(
      path,
    ) ||
    path === "/favicon.ico" ||
    path.startsWith("/_next/static/") ||
    (path === "/_next/image" &&
      url.searchParams.get("url") === "/images/brand/manifold-logo.png") ||
    path.startsWith("/_next/webpack-hmr") ||
    path.startsWith("/images/") ||
    path.startsWith("/fonts/") ||
    /^\/_next\/data\/development\/(en|pt-BR)\/(library(\/purchases)?|store\/mine|studio|(studio\/casa-amarela\/)?games\/(import|steam-import|playstation-import|nintendo-import|itch-import))\.json$/.test(
      path,
    )
  )
    return handle(req, res);
  if (path.startsWith("/api/") || path.startsWith("/_next/"))
    return res.writeHead(404).end();
  res
    .writeHead(404, { "Content-Type": "text/html; charset=utf-8" })
    .end(
      '<meta charset="utf-8"><p>Esta página fica fora da prévia local.</p><a href="/pt-BR/library">Biblioteca</a> · <a href="/pt-BR/library/purchases">Histórico de compras</a> · <a href="/pt-BR/store/mine">Minhas Outlets</a> · <a href="/pt-BR/studio">Meus Studios</a> · <a href="/pt-BR/games/import">Importar jogo</a>',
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
