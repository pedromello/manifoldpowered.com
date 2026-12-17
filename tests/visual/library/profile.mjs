import assert from "node:assert/strict";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const output = process.env.STAGING_EVIDENCE;
const before = process.argv.includes("--before");
const phase = before ? "antes" : "depois";
const base = "http://127.0.0.1:47833";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    reducedMotion: "reduce",
    serviceWorkers: "block",
    hasTouch: true,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === base
      ? route.continue()
      : route.abort(),
  );
  const trigger = page.getByRole("button", {
    name: "Menu do usuário",
    exact: true,
  });
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const link = (name) => page.getByRole("link", { name, exact: true });
  async function shot(name, clip) {
    if (!output) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: join(output, name + ".png"),
      clip,
      animations: "disabled",
      style: "nextjs-portal{visibility:hidden!important}",
    });
  }
  async function loadPage(width, height) {
    await page.setViewportSize({ width, height });
    await page.goto(base + "/pt-BR/library", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    await btn("Baixar O Último Farol para Windows").waitFor();
    await page.evaluate(() =>
      Promise.all(
        [...document.querySelectorAll("main img")].map((i) => i.decode()),
      ),
    );
    await trigger.waitFor();
  }
  for (const [name, width, height] of [
    ["desktop", 1440, 960],
    ["celular", 390, 844],
  ]) {
    await loadPage(width, height);
    if (name === "desktop") await trigger.click();
    else await trigger.tap();
    await link("Minha biblioteca").waitFor();
    await page.mouse.move(3, 7);
    await shot(name + "-" + phase);
    if (name === "desktop")
      await shot("detalhe-" + phase, {
        x: 1000,
        y: 0,
        width: 440,
        height: 640,
      });
    if (!before) {
      const dialog = page.getByRole("dialog");
      assert.equal(
        await dialog.evaluate((node) => node.matches(":modal")),
        name === "celular",
      );
      const library = dialog.getByRole("link", { name: "Minha biblioteca" });
      assert.equal(await library.getAttribute("aria-current"), "page");
      await dialog
        .getByRole("link", { name: "Histórico de compras" })
        .waitFor();
      await link("Aplicativos conectados").waitFor();
      assert.equal(await link("Administração").count(), 0);
      const imports = dialog.locator("summary");
      assert.equal(await link("Importar da Steam").count(), 0);
      if (name === "desktop") await imports.press("Enter");
      else await imports.tap();
      await link("Importar da Steam").waitFor();
      assert.equal(await link("Importar do itch.io").count(), 0);
      assert.match(
        await link("Importar da PlayStation Store").getAttribute("href"),
        /\/games\/playstation-import$/,
      );
      assert.match(
        await link("Importar da Nintendo eShop").getAttribute("href"),
        /\/games\/nintendo-import$/,
      );
      await shot("importar-" + name);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await trigger.getAttribute("aria-expanded"), "false");
      assert.ok(await trigger.evaluate((el) => el === document.activeElement));
      if (name === "celular") {
        await trigger.tap();
        await btn("Fechar").tap();
        await dialog.waitFor({ state: "hidden" });
        await trigger.tap();
        await page.touchscreen.tap(12, 88);
      } else {
        await trigger.press("Enter");
        await dialog.waitFor();
        await page.mouse.click(360, 120);
      }
      await dialog.waitFor({ state: "hidden" });
    }
  }
  if (!before) {
    let features = ["read:game:any", "import:itch_game"];
    await page.route(base + "/api/v1/user", (route) =>
      route.fulfill({
        json: {
          id: "sample",
          username: "JogadorComUmNomeMuitoCompridoParaOCabeçalho",
          features,
        },
      }),
    );
    const dialog = page.getByRole("dialog");
    for (const [width, height] of [
      [320, 568],
      [640, 480],
      [641, 480],
      [820, 1024],
      [1024, 768],
    ]) {
      await loadPage(width, height);
      await trigger.click();
      await dialog.locator("summary").click();
      await link("Importar do itch.io").waitFor();
      assert.equal(
        await dialog
          .getByRole("link", { name: "Histórico de compras" })
          .count(),
        0,
      );
      assert.match(
        await link("Administração").getAttribute("href"),
        /\/backoffice\/games$/,
      );
      const bounds = await dialog.boundingBox();
      assert.ok(
        bounds.x >= 0 &&
          bounds.y >= 0 &&
          bounds.x + bounds.width <= width + 1 &&
          bounds.y + bounds.height <= height + 1,
        width + "px",
      );
      assert.ok(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      await btn("Sair da conta").scrollIntoViewIfNeeded();
      assert.equal(
        await btn("Sair da conta").evaluate(
          (el) => el.getBoundingClientRect().bottom <= innerHeight + 1,
        ),
        true,
      );
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    }
    features = ["read:dashboard:any", "read:game:any"];
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await loadPage(1440, 960);
    await trigger.click();
    assert.match(
      await link("Administração").getAttribute("href"),
      /\/backoffice$/,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await dialog.waitFor({ state: "hidden" });
    await trigger.tap();
    let calls = 0;
    await page.route(base + "/api/v1/sessions", (route) => {
      assert.equal(route.request().method(), "DELETE");
      calls++;
      return route.fulfill({ status: 503, json: {} });
    });
    await btn("Sair da conta").tap();
    await dialog.getByRole("alert").waitFor();
    assert.equal(calls, 1);
    assert.equal(await btn("Sair da conta").isEnabled(), true);
    await btn("Fechar").tap();
    await page.goto(base + "/library");
    await btn("User menu").click();
    await link("My Library").waitFor();
    await dialog.locator("summary").click();
    await link("Import from Steam").waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    let signedOut = false;
    await page.route(base + "/api/v1/sessions", (route) => {
      assert.equal(route.request().method(), "DELETE");
      signedOut = true;
      return route.fulfill({ status: 200, json: {} });
    });
    await page.route(base + "/api/v1/user", (route) =>
      route.fulfill({
        status: signedOut ? 401 : 200,
        json: { id: "sample", username: "Teste", features: [] },
      }),
    );
    await page.route(base + "/store", (route) =>
      route.fulfill({ contentType: "text/html", body: "<main>Store</main>" }),
    );
    await btn("User menu").click();
    await btn("Sign out of account").click();
    await page.waitForURL(base + "/store", {
      timeout: 45000,
      waitUntil: "commit",
    });
    assert.equal(signedOut, true);
    console.log(
      "Profile navigation, permissions, short viewport, focus, touch and simulated sign-out passed",
    );
    if (output) await compare();
  }
  assert.deepEqual(errors, []);
  console.log(phase + " captured in desktop and mobile");
} finally {
  await browser.close();
}

// Render matched captures at native resolution, outside the application's UI.
async function compare() {
  for (const [screen, width, height] of [
    ["detalhe", 440, 640],
    ["celular", 390, 844],
    ["desktop", 1440, 960],
  ]) {
    const path = (key) => join(output, screen + "-" + key + ".png");
    if (!existsSync(path("antes"))) continue;
    const shots = await Promise.all(
      ["antes", "depois"].map((key) => readFile(path(key), "base64")),
    );
    const board = await browser.newPage({
      viewport: { width: 2 * width + 72, height: height + 92 },
    });
    await board.setContent(`<!DOCTYPE html><html lang="pt-BR"><meta charset="utf-8">
      <style>
        *{box-sizing:border-box;margin:0}body{display:flex;padding:24px;gap:24px;color:#f6f5f8;background:#19181e;font:600 19px/26px "Segoe UI",sans-serif}
        figcaption{margin-bottom:18px}figure:last-of-type figcaption{color:#c6a6ff}img{display:block;outline:1px solid #ffffff16}
      </style><body>${shots.map((png, i) => `<figure><figcaption>${i ? "Depois" : "Antes"}</figcaption><img src="data:image/png;base64,${png}" width="${width}" height="${height}" alt=""></figure>`).join("")}</body></html>`);
    await board.evaluate(() =>
      Promise.all([...document.images].map((image) => image.decode())),
    );
    await board.screenshot({ path: join(output, screen + "-comparacao.png") });
    await board.close();
  }
}
