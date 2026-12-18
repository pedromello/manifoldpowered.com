import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";

const base = "http://127.0.0.1:47833";
const route = base + "/pt-BR/library/purchases";
const output = process.env.STAGING_EVIDENCE;
const before = process.argv.includes("--before");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    reducedMotion: "reduce",
    serviceWorkers: "block",
    hasTouch: true,
    timezoneId: "America/Sao_Paulo",
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 96)));
  await page.route("**/*", (r) =>
    new URL(r.request().url()).origin === base ? r.continue() : r.abort(),
  );
  const main = page.locator("main");
  const game = main.getByText("Órbita", { exact: true });
  const shot = async (name) => {
    if (!output) return;
    await page.mouse.move(4, 2);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.querySelectorAll("main img")]
          .filter((i) => i.getBoundingClientRect().top < innerHeight)
          .map((i) => i.decode()),
      );
    });
    await page.screenshot({
      path: join(output, name + ".png"),
      animations: "disabled",
      style: "nextjs-portal{visibility:hidden!important}",
    });
  };
  const load = async (width, height, link = route) => {
    await page.setViewportSize({ width, height });
    await page.goto(link, { waitUntil: "domcontentloaded", timeout: 70000 });
    await game.waitFor({ timeout: 25000 });
    await page
      .getByRole("button", { name: /Menu do usuário|User menu/ })
      .waitFor();
  };
  for (const [name, width, height] of [
    ["desktop", 1440, 960],
    ["celular", 390, 844],
  ]) {
    await load(width, height);
    await shot(name + (before ? "-antes" : "-depois"));
  }
  if (!before) {
    const row = main.getByRole("listitem").first();
    const details = row.getByRole("button", {
      name: /Detalhes da compra|Purchase details/,
    });
    const copy = row.getByRole("button", { name: "Copiar código da compra" });
    const checkFit = async (width) => {
      assert.ok(
        await main.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            [...el.querySelectorAll("li")].every(
              (li) => li.scrollWidth <= li.clientWidth + 1,
            ),
        ),
        width + "px overflow",
      );
    };
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (value) => {
            if (document.body.dataset.blockCopy)
              throw new Error("Clipboard blocked");
            document.body.dataset.testCopy = value;
          },
        },
      });
    });
    for (const width of [
      1440, 1280, 1024, 900, 768, 641, 540, 420, 390, 360, 320,
    ]) {
      await load(width, width === 1440 ? 960 : 844);
      assert.equal(await main.getByRole("listitem").count(), 6);
      assert.ok((await row.innerText()).includes("Via Estação Indie"));
      assert.ok((await row.innerText()).includes("49,90"));
      assert.equal(
        await row.getByRole("link").getAttribute("href"),
        "/pt-BR/item/orbita",
      );
      assert.equal(await copy.count(), 0);
      assert.equal(await details.getAttribute("aria-expanded"), "false");
      if (width < 641) await details.tap();
      else await details.press("Enter");
      assert.equal(await details.getAttribute("aria-expanded"), "true");
      await copy.waitFor();
      assert.ok((await row.innerText()).includes("18:24"));
      assert.ok((await row.innerText()).includes("BRL"));
      await checkFit(width);
      if (width === 390 || width === 1440)
        await shot(width === 390 ? "detalhes-celular" : "detalhes-desktop");
      await copy.click();
      await row.getByText("Copiado!").waitFor();
      assert.equal(
        await page.locator("body").getAttribute("data-test-copy"),
        await row.locator("code").innerText(),
      );
      await page.keyboard.press("Escape");
      assert.equal(await details.getAttribute("aria-expanded"), "false");
      assert.ok(await details.evaluate((el) => el === document.activeElement));
    }
    await load(1280, 840, base + "/library/purchases");
    await details.click();
    await row.getByText("Purchase ID").waitFor();
    await main.getByRole("link", { name: "Back to library" }).click();
    await page.waitForURL(base + "/library");
    await main.getByRole("link", { name: "Purchase history" }).click();
    await game.waitFor();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await load(1440, 960);
    await details.click();
    await row.evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
    );
    assert.ok(await row.locator("code").isVisible());
    await details.click();
    await page.emulateMedia({ reducedMotion: "reduce" });
    let mode = "empty";
    await page.route(base + "/api/v1/user/purchases?*", async (r) => {
      if (mode === "error") return r.fulfill({ status: 503, json: {} });
      const pageNumber = Number(
        new URL(r.request().url()).searchParams.get("page"),
      );
      const total = mode === "empty" ? 0 : 21;
      const purchase = {
        id: "d46ab303-7452-4aaa-8a6f-000000000007",
        game_id: "synthetic",
        game_title:
          pageNumber === 1
            ? "UmaAventuraComUmTituloMuitoCompridoSemEspacos"
            : "Unknown game",
        game_slug: null,
        game_banner: null,
        store_id: "missing",
        store_name: null,
        currency: "USD",
        price_at_sale: "12345.67",
        created_at: "2026-11-09T13:00:00Z",
      };
      return r.fulfill({
        json: {
          purchases: total ? [purchase] : [],
          pagination: {
            page: pageNumber,
            total,
            limit: 20,
            pages: Math.ceil(total / 20),
          },
        },
      });
    });
    await page.goto(route);
    await main.getByText("Nenhuma compra ainda").waitFor();
    await shot("vazio");
    mode = "error";
    await page.reload();
    await main.getByRole("alert").waitFor();
    mode = "pages";
    await main.getByRole("alert").getByRole("button").click();
    await row.getByText("Via uma Outlet").waitFor();
    await page.setViewportSize({ width: 320, height: 640 });
    await details.click();
    await checkFit(320);
    await page.evaluate(() => {
      document.body.dataset.blockCopy = "true";
    });
    await copy.click();
    await row
      .getByText("Selecione o código para copiar manualmente.")
      .waitFor();
    await checkFit(320);
    assert.equal(await row.getByRole("link").count(), 0);
    await main.getByRole("navigation").getByRole("button").last().click();
    await row.getByText("Jogo indisponível").waitFor();
    await main.getByRole("navigation").getByRole("button").first().click();
    await row.getByText(/UmaAventura/).waitFor();
    console.log(
      "11 widths, 2 locales, disclosures, copy, navigation, missing data, pagination, empty and retry passed",
    );
  }
  assert.deepEqual(errors, []);
  console.log(before ? "Before captured" : "After captured");
} finally {
  await browser.close();
}
