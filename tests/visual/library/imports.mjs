import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";

const base = "http://127.0.0.1:47833";
const route = base + "/pt-BR/games/import";
const endpoint = base + "/api/v1/items/games/";
const output = process.env.STAGING_EVIDENCE;
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    reducedMotion: "reduce",
    serviceWorkers: "block",
    hasTouch: true,
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 100)));
  await page.route("**/*", (r) =>
    new URL(r.request().url()).origin === base ? r.continue() : r.abort(),
  );
  const main = page.getByRole("main");
  const field = main.getByRole("textbox");
  const submit = main.locator('button[type="submit"]');
  const shot = async (name) => {
    if (!output) return;
    await page.mouse.move(2, 2);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images]
          .filter(
            (i) =>
              i.getBoundingClientRect().width > 0 &&
              i.getBoundingClientRect().top < innerHeight,
          )
          .map((i) => i.decode()),
      );
    });
    await page.screenshot({
      path: join(output, name + ".png"),
      animations: "disabled",
    });
  };
  const load = async (width, height, link = route) => {
    await page.setViewportSize({ width, height });
    await page.goto(link, { waitUntil: "domcontentloaded", timeout: 80000 });
    await field.waitFor({ timeout: 26000 });
  };
  const ps =
    "https://store.playstation.com/pt-br/product/UP9000-PPSA21564_00-0000000000000000";
  const nintendo = "https://www.nintendo.com/pt-br/store/products/vale/";
  const itch = "https://mare-alta.itch.io/farol";
  const requests = [];
  page.on("request", (req) => {
    if (req.url().startsWith(endpoint))
      requests.push({
        path: req.url().slice(endpoint.length).split("?")[0],
        query: new URL(req.url()).searchParams,
        method: req.method(),
        body: req.postDataJSON(),
      });
  });
  const active = main.locator("li[data-active=true]");
  const store = main.getByRole("link", { name: "Ver na loja" });
  const history = main.getByText("Meus envios do itch.io", { exact: true });
  const edition = main.getByRole("combobox", { name: "Edição no itch.io" });
  const receipt = main.getByRole("region", { name: "Recibo privado" });
  const noOverflow = async () =>
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  for (const alias of ["steam", "playstation", "nintendo", "itch"]) {
    await load(390, 844, route.replace("/import", "/" + alias + "-import"));
    assert.equal(await main.locator("li[data-source]").count(), 4);
    assert.equal(await field.inputValue(), "");
  }
  await load(1440, 960, base + "/pt-BR/studio/casa-amarela/games/steam-import");
  await main.getByRole("link", { name: "Voltar ao Studio" }).waitFor();
  for (const width of [1440, 390, 320]) {
    await load(width, width === 1440 ? 960 : 844);
    for (const [source, input, href] of [
      ["steam", "400", "https://store.steampowered.com/app/400/"],
      ["playstation", ps + "?ref=demo", ps],
      ["nintendo", nintendo + "?ref=demo", nintendo],
      ["itch", itch + "/?utm_source=demo", itch],
    ]) {
      await field.fill(input);
      await field.blur();
      assert.equal(await active.getAttribute("data-source"), source);
      assert.equal(await store.getAttribute("href"), href);
      assert.ok(await submit.isEnabled());
      await noOverflow();
      if (width !== 320)
        await shot((width === 1440 ? "desktop" : "celular") + "-" + source);
    }
    await field.fill("https://invalid.test/" + nintendo);
    await submit.tap();
    await main.getByRole("alert").waitFor();
    assert.equal(await active.count(), 0);
    assert.equal(await store.count(), 0);
  }
  assert.equal(requests.length, 0);
  for (const [key, link, prop] of [
    ["nintendo", nintendo, "eshop_url"],
    ["playstation", ps, "store_url"],
  ]) {
    await load(390, 844);
    await field.fill(link + "?ref=demo");
    await submit.tap();
    await page.waitForURL(base + "/pt-BR/item/import-demo", { timeout: 35000 });
    const calls = requests.splice(0);
    assert.deepEqual(
      calls.map((c) => [c.method, c.path]),
      [
        ["POST", key + "-import"],
        ["GET", key + "-import"],
      ],
    );
    assert.equal(calls[0].query.get("locale"), "pt-BR");
    assert.deepEqual(calls[0].body, { [prop]: link });
    assert.equal(calls[1].query.get(prop), link);
  }
  await load(390, 844);
  await field.fill(itch + "/?utm_source=demo");
  await submit.tap();
  await main.getByRole("region", { name: "Prévia privada" }).waitFor();
  assert.deepEqual(
    requests.map((c) => [c.path, c.body]),
    [["itch-import/preview", { project_url: itch }]],
  );
  const confirm = main.getByRole("button", { name: "Confirmar importação" });
  assert.ok(await confirm.isDisabled());
  await edition.selectOption("full");
  await edition.blur();
  await noOverflow();
  await shot("itch-previa");
  await confirm.tap();
  await receipt.waitFor();
  const id = new URL(page.url()).searchParams.get("receipt");
  assert.ok(id);
  assert.equal(requests[1].path, "itch-import");
  assert.deepEqual(requests[1].body, {
    preview_id: "d46ab303-7452-4aaa-8a6f-000000000072",
    edition: "full",
  });
  await page.reload();
  await receipt.waitFor();
  await noOverflow();
  await shot("itch-recibo");
  await history.tap();
  await main.getByRole("link", { name: "O Último Farol" }).waitFor();
  await main.getByRole("link", { name: "Importar outro" }).tap();
  await field.waitFor();
  assert.equal(page.url(), route);
  const refresh = "d46ab303-7452-4aaa-8a6f-000000000094";
  await page.goto(
    base +
      "/pt-BR/games/itch-import?" +
      new URLSearchParams({ refresh, url: itch, edition: "demo" }),
  );
  await submit.tap();
  await edition.waitFor();
  assert.equal(await edition.inputValue(), "demo");
  await main
    .getByRole("button", { name: "Enviar atualização para revisão" })
    .tap();
  await receipt.waitFor();
  const update = requests.filter((c) => c.method === "POST").at(-1);
  assert.equal(update.body.refresh_game_id, refresh);
  assert.equal(update.body.edition, "demo");
  await page.route(base + "/api/v1/user", (r) =>
    r.fulfill({
      json: {
        id: "limited",
        username: "Teste",
        features: ["import:nintendo_game"],
      },
    }),
  );
  await load(320, 740);
  requests.length = 0;
  assert.deepEqual(await main.locator("li[data-source]").allTextContents(), [
    "Nintendo eShop",
  ]);
  assert.equal(await history.count(), 0);
  for (const input of ["400", itch, ps]) {
    await field.fill(input);
    await submit.tap();
    await main
      .getByText("Sua conta não tem permissão para importar desta loja.")
      .waitFor();
    assert.equal(await active.count(), 0);
  }
  await field.fill(nintendo);
  assert.equal(await active.getAttribute("data-source"), "nintendo");
  await page.goto(route + "?receipt=" + id);
  await main.getByRole("alert").waitFor();
  assert.equal(await receipt.count(), 0);
  assert.equal(requests.length, 0);
  assert.deepEqual(errors, []);
  console.log(
    "Four stores, canonical requests, legacy links, receipt, refresh, edition and restricted access passed",
  );
} finally {
  await browser.close();
}
