import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
const output = process.env.STAGING_EVIDENCE;
const base = "http://127.0.0.1:47833",
  url = base + "/pt-BR/library";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
    hasTouch: true,
    acceptDownloads: true,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === base
      ? route.continue()
      : route.abort(),
  );
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    if (output)
      await page.screenshot({
        path: join(output, name + ".png"),
        animations: "disabled",
        style: "nextjs-portal{visibility:hidden!important}",
      });
  };
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.getByText("Órbita", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: /Baixar/ })
    .first()
    .waitFor();
  await page.evaluate(() =>
    Promise.all(
      [...document.querySelectorAll("main img")]
        .filter((i) => i.getBoundingClientRect().top < innerHeight)
        .map((i) => i.decode()),
    ),
  );
  const button = (name) => page.getByRole("button", { name, exact: true });
  const main = page.locator("main");
  const first = main.locator("article").first();
  const filter = main.getByRole("searchbox");
  const sort = main.getByRole("combobox");
  const covers = button("Ver capas");
  const list = button("Ver em lista");
  const ready = async () =>
    page.evaluate(() =>
      Promise.all(
        [...document.querySelectorAll("main img")].map((i) => i.decode()),
      ),
    );
  await main.getByRole("button", { name: "Ver arquivos de Órbita" }).waitFor();
  await ready();
  await shot("biblioteca");
  await covers.click();
  await shot("capas");
  await list.click();
  await button("Ver arquivos de Órbita").press("Enter");
  await page.getByText("macOS", { exact: true }).first().waitFor();
  await shot("arquivos");
  await button("Ocultar arquivos de Órbita").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await button("Ver arquivos de Órbita").waitFor();
  await ready();
  await shot("celular");
  await button("Ver arquivos de Órbita").tap();
  await shot("celular-arquivos");
  await button("Ocultar arquivos de Órbita").tap();
  await filter.fill("orbita");
  assert.equal(await main.locator("article").count(), 1);
  await filter.fill("mare alta");
  assert.match(await first.innerText(), /Farol/);
  await filter.fill("jogo inexistente");
  await main.getByText("Nenhum jogo encontrado na sua biblioteca").waitFor();
  await main.getByText("Limpar busca", { exact: true }).click();
  await sort.selectOption("oldest");
  assert.match(await first.innerText(), /Lume/);
  await sort.selectOption("title");
  assert.match(await first.innerText(), /Ronin/);
  await sort.selectOption("newest");
  assert.match(await first.innerText(), /Órbita/);
  const [sample] = await Promise.all([
    page.waitForEvent("download"),
    button("Baixar O Último Farol para Windows").click(),
  ]);
  assert.equal(sample.suggestedFilename(), "manifold-teste.txt");
  await sample.delete();
  await button("Ver arquivos de Órbita").click();
  const [linux] = await Promise.all([
    page.waitForEvent("download"),
    button("Baixar Órbita para Linux").click(),
  ]);
  assert.equal(linux.suggestedFilename(), "manifold-teste.txt");
  await linux.delete();
  await button("Ocultar arquivos de Órbita").click();
  for (const width of [320, 360, 390, 430, 600, 768, 900, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 900 });
    for (const view of [list, covers]) {
      await view.click();
      assert.equal(await view.getAttribute("aria-pressed"), "true");
      await button("Ver arquivos de Órbita").click();
      assert.ok(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            Array.from(document.querySelectorAll("main article")).every(
              (el) => el.scrollWidth <= el.clientWidth + 1,
            ),
        ),
        width + "px",
      );
      await button("Ocultar arquivos de Órbita").click();
    }
  }
  const libraryApi = base + "/api/v1/library?*";
  const games = Array.from({ length: 101 }, (_, i) => ({
    id: String(i),
    acquired_at: "2026-12-01T00:00:00Z",
    game:
      i === 3
        ? null
        : {
            title: i === 100 ? "Além do Horizonte" : "Jogo " + i,
            slug: i === 0 ? "farol" : "orbita",
            developer_name: "Estúdio",
          },
  }));
  const pages = new Set();
  await page.route(libraryApi, (route) => {
    const request = new URL(route.request().url());
    const n = Number(request.searchParams.get("page") || "1");
    pages.add(n);
    return route.fulfill({
      json: {
        games: games.slice((n - 1) * 100, n * 100),
        pagination: { total_pages: 2 },
      },
    });
  });
  await page.route(
    base + "/api/v1/games/farol/files",
    (route) => route.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await page.reload();
  await main.getByText("101 jogos", { exact: true }).waitFor();
  assert.deepEqual([...pages], [1, 2]);
  await main.getByText("Jogo indisponível", { exact: true }).waitFor();
  await button("Tentar novamente").click();
  await button("Baixar Jogo 0 para Windows").waitFor();
  assert.equal(await main.locator("article").count(), 12);
  await button("Mostrar mais jogos").click();
  assert.equal(await main.locator("article").count(), 24);
  await filter.fill("alem");
  await main.getByText("Além do Horizonte", { exact: true }).waitFor();
  assert.equal(await main.locator("article").count(), 1);
  await page.unroute(libraryApi);
  await page.route(
    libraryApi,
    (route) => route.fulfill({ json: { games: [] } }),
    { times: 1 },
  );
  await page.reload();
  await main.getByText("Sua biblioteca está vazia").waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot("vazia");
  await page.goto(base + "/library");
  await main
    .getByRole("heading", { name: "My Library", exact: true })
    .waitFor();
  await button("View files for Órbita").waitFor();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await button("View files for Órbita").click();
  await button("Download Órbita for Linux").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Library list/grid, two downloads, search, sort, 10 sizes, 101 games, missing games, retry, empty and English passed",
  );
} finally {
  await browser.close();
}
