import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";

const base = "http://127.0.0.1:47833";
const route = base + "/pt-BR/games/import";
const studio = base + "/pt-BR/studio/casa-amarela/games/import";
const endpoint = base + "/api/v1/items/games/steam-import";
const output = process.env.STAGING_EVIDENCE;
const before = process.argv.includes("--before");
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
  for (const [name, width, height] of [
    ["desktop", 1440, 960],
    ["celular", 390, 844],
  ]) {
    await load(width, height);
    await shot(name + (before ? "-antes" : "-depois"));
  }
  if (!before) {
    const btn = (name) => main.getByRole("button", { name, exact: true });
    const detail = main.locator("form summary");
    const clear = btn("Limpar campo");
    const paste = btn("Colar");
    const calls = [];
    page.on("request", (req) => {
      if (req.url().startsWith(endpoint + "?"))
        calls.push({
          method: req.method(),
          url: new URL(req.url()),
          body: req.postDataJSON(),
        });
    });
    const checkFit = async (width) => {
      const clipped = await main.evaluate((el) =>
        [
          el,
          ...el.querySelectorAll(
            "form, label, summary, button, code, mark, h1",
          ),
        ]
          .filter((item) => item.scrollWidth > item.clientWidth + 1)
          .map((el) => [el.tagName, el.clientWidth, el.scrollWidth]),
      );
      assert.deepEqual(clipped, [], width + "px: " + JSON.stringify(clipped));
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    };
    assert.equal(await main.count(), 1);
    assert.equal(
      await main.getByRole("heading", { name: "Importar jogo" }).count(),
      1,
    );
    assert.equal(
      await main
        .getByRole("link", { name: "Voltar ao Manifold" })
        .getAttribute("href"),
      "/pt-BR/store",
    );
    assert.equal(
      await main.getByRole("link", { name: "Reivindicar propriedade" }).count(),
      0,
    );
    assert.ok(await submit.isDisabled());
    assert.ok(await field.isEditable());
    assert.equal(
      await main.evaluate((el) => el.getAnimations({ subtree: true }).length),
      0,
    );
    assert.equal(
      await page.locator("meta[name=robots]").getAttribute("content"),
      "noindex, nofollow",
    );
    for (const width of [
      1440, 1280, 1024, 900, 768, 640, 550, 430, 390, 360, 320,
    ]) {
      await page.setViewportSize({ width, height: width === 1440 ? 960 : 844 });
      await checkFit(width);
      if (width > 640) await detail.press("Enter");
      else await detail.tap();
      await main.getByText(/Na Steam, use/).waitFor();
      await checkFit(width);
      if (width === 390 || width === 1440)
        await shot(width === 390 ? "celular-ajuda" : "desktop-ajuda");
      await detail.press("Space");
      await field.fill(
        "https://store.steampowered.com/app/400/Portal/?l=portuguese",
      );
      assert.ok(await submit.isEnabled());
      assert.equal(
        await main
          .getByRole("link", { name: "Ver na loja" })
          .getAttribute("href"),
        "https://store.steampowered.com/app/400/",
      );
      await checkFit(width);
      if (width === 390 || width === 1440)
        await shot(width === 390 ? "celular-link" : "desktop-link");
      await clear.click();
      assert.ok(await field.evaluate((el) => el === document.activeElement));
      assert.equal(await field.inputValue(), "");
      assert.ok(await submit.isDisabled());
    }
    await field.fill("https://example.com/store.steampowered.com/app/400");
    await submit.tap();
    await main.getByRole("alert").waitFor();
    assert.equal(await field.getAttribute("aria-invalid"), "true");
    await checkFit(320);
    await shot("invalido");
    assert.equal(calls.length, 0);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          readText: async () => {
            if (document.body.dataset.clip === "block")
              throw new Error("Blocked");
            return " https://store.steampowered.com/app/620/?ref=test ";
          },
        },
      });
    });
    await load(390, 844);
    await page.evaluate(() => (document.body.dataset.clip = "block"));
    await paste.tap();
    await main.getByText("Cole diretamente no campo.").waitFor();
    assert.ok(await field.evaluate((el) => el === document.activeElement));
    await page.evaluate(() => delete document.body.dataset.clip);
    await paste.tap();
    await main.getByText("Steam · App ID 620", { exact: true }).waitFor();
    assert.equal(calls.length, 0);
    await submit.tap();
    await main.getByText("Atualizando o catálogo…").waitFor();
    assert.ok(await submit.isDisabled());
    assert.ok(!(await field.isEditable()));
    await field.press("Enter");
    await shot("celular-atualizando");
    await page.waitForURL(base + "/pt-BR/item/import-demo", { timeout: 35000 });
    await page.getByText("Simulação concluída").waitFor();
    assert.deepEqual(
      calls.map((c) => c.method),
      ["POST", "GET"],
    );
    assert.deepEqual(calls[0].body, { steam_app_id: "620" });
    assert.equal(calls[0].url.searchParams.get("locale"), "pt-BR");
    assert.equal(calls[1].url.searchParams.get("steam_app_id"), "620");
    assert.ok(calls[1].url.searchParams.has("operation_id"));

    await load(1440, 960, studio);
    assert.equal(await main.count(), 1);
    assert.equal(
      await main
        .getByRole("link", { name: "Voltar ao Studio" })
        .getAttribute("href"),
      "/pt-BR/studio/casa-amarela",
    );
    assert.equal(
      await main
        .getByRole("link", { name: "Reivindicar propriedade" })
        .getAttribute("href"),
      "/pt-BR/studio/ownership-claims",
    );
    await shot("studio");
    await page.setViewportSize({ width: 360, height: 740 });
    await checkFit(360);
    await shot("celular-studio");
    await page.route(endpoint + "?*", (r) =>
      r.fulfill({
        status: 429,
        json: { message: "Steam updates are busy. Try again shortly." },
      }),
    );
    await field.fill("400");
    await field.press("Enter");
    await main
      .getByText(
        "As atualizações da Steam estão ocupadas. Tente novamente em instantes.",
      )
      .waitFor();
    assert.equal(await field.inputValue(), "400");
    assert.ok(await submit.isEnabled());
    await clear.click();
    assert.equal(await main.getByRole("alert").count(), 0);

    await page.emulateMedia({ reducedMotion: "no-preference" });
    await load(390, 844, base + "/games/import");
    await main.getByRole("heading", { name: "Import Game" }).waitFor();
    await field.fill("400");
    await submit.click();
    await main
      .getByText("Steam updates are busy. Try again shortly.")
      .waitFor();
    assert.equal(calls.at(-1).url.searchParams.get("locale"), "en");
    assert.deepEqual(calls.at(-1).body, { steam_app_id: "400" });
    await checkFit(390);
    await page.unroute(endpoint + "?*");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(base + "/pt-BR/library", { timeout: 70000 });
    await page
      .getByRole("button", { name: "Menu do usuário", exact: true })
      .tap();
    const menu = page.getByRole("dialog");
    await menu.getByRole("link", { name: "Importar jogo", exact: true }).tap();
    await field.waitFor();
    assert.equal(page.url(), route);
    let status = 200;
    await page.route(base + "/api/v1/user", (r) =>
      r.fulfill({
        status,
        json: { id: "other", username: "Teste", features: [] },
      }),
    );
    await page.goto(route);
    await main.getByText("Ative sua conta para importar jogos.").waitFor();
    assert.equal(await field.count(), 0);
    status = 503;
    await page.goto(route);
    await main.getByRole("alert").waitFor();
    assert.equal(await field.count(), 0);
    status = 401;
    await page.goto(route);
    await page.waitForURL(
      (url) =>
        url.pathname === "/pt-BR/login" &&
        url.searchParams.get("callbackUrl") === "/games/import",
    );
    await page.goto(studio);
    await page.waitForURL(
      (url) =>
        url.pathname === "/pt-BR/login" &&
        url.searchParams.get("callbackUrl") ===
          "/studio/casa-amarela/games/import",
    );
    console.log(
      "11 widths, 2 locales, reduced motion, help, clipboard, validation, submit, polling, retry, studio and permissions passed",
    );
  }
  assert.deepEqual(errors, []);
  console.log(before ? "Before captured" : "Steam web import passed");
} finally {
  await browser.close();
}
