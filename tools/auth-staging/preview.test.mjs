import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { app } from "./preview.mjs";

const origin = "http://127.0.0.1:47829";
test("The review server cannot start a login, accept credentials or reach the MCP", async () => {
  const headers = { host: new URL(origin).host };
  const landing = await app.request(origin, { headers });
  assert.match(
    landing.headers.get("Content-Security-Policy"),
    /connect-src 'none'/,
  );
  assert.match(await landing.text(), /Simulação/);
  for (const path of [
    "/login",
    "/permissions",
    "/mcp",
    "/consent",
    "/callback",
  ]) {
    assert.equal(
      (await app.request(origin + path, { method: "POST", headers })).status,
      404,
    );
    assert.equal((await app.request(origin + path, { headers })).status, 404);
  }
  assert.equal(
    (await app.request(origin, { headers: { host: "other.example.test" } }))
      .status,
    403,
  );
});

test("Responsive review, keyboard navigation, gallery motion and reduced motion", async (t) => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block" });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.name));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      errors.push("external request");
      return route.abort();
    }
    const response = await app.request(url.href, {
      headers: { host: url.host },
    });
    return route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    });
  });
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const heading = page.getByRole("heading");
  const picker = page.getByLabel("Ver tela da simulação");
  async function scene(value) {
    await picker.selectOption(value);
    await page.waitForURL(origin + "/#" + value);
    await heading.waitFor();
    if (value === "aplicativos") await btn("Desconectar ChatGPT").waitFor();
    await page.waitForFunction(() =>
      document.title.startsWith(document.querySelector("h1").textContent),
    );
  }
  async function shot(name) {
    if (!process.env.STAGING_EVIDENCE) return;
    await page.screenshot({
      animations: "disabled",
      fullPage: !(await page.getByRole("dialog").isVisible()),
      path: join(process.env.STAGING_EVIDENCE, name + ".png"),
    });
  }
  await page.goto(origin);
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await heading.innerText(), "Conectar ao ChatGPT?");
  assert.ok(
    await page.evaluate(() =>
      Array.from(document.images).every((i) => i.naturalWidth > 0),
    ),
  );
  await btn("Pausar movimento").click();
  assert.ok(
    await page.evaluate(() =>
      document
        .querySelector(".art img")
        .getAnimations()
        .every((a) => a.playState === "paused"),
    ),
  );
  await btn("Retomar movimento").click();
  await btn("Próxima ilustração").press("Enter");
  assert.equal(await page.locator(".caption strong").innerText(), "Farol");
  await btn("Próxima ilustração").press("ArrowLeft");
  assert.equal(await page.locator(".caption strong").innerText(), "Órbita");
  await btn("Recusar").press("Enter");
  await page.getByText("Acesso recusado", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Voltar ao início" }).click();
  await btn("Sair da conta").click();
  await btn("Entrar com Google").click();
  await btn("Autorizar leitura").click();
  await page.getByText("Órbita 1", { exact: true }).waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await btn("Pausar movimento").waitFor({ state: "hidden" });
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [1024, 768],
    [820, 1180],
    [768, 1024],
    [600, 800],
    [390, 844],
    [360, 740],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    for (const name of [
      "consentimento",
      "codex",
      "login",
      "conta",
      "aplicativos",
      "leitura",
      "renovacao",
      "lista",
      "resultado",
      "recusa",
      "vazio",
      "erro",
    ]) {
      await scene(name);
      const state = await page.evaluate(() => {
        const header = document.querySelector("header").getBoundingClientRect();
        const main = document.querySelector("main").getBoundingClientRect();
        const emblem = document
          .querySelector(".screen>:first-child,main section>:first-child")
          .getBoundingClientRect();
        const control = document
          .querySelector(".environment")
          .getBoundingClientRect();
        const picker = document.querySelector("select");
        const rect = picker.getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          overlap: header.bottom > main.top && control.left < emblem.right,
          reachable:
            document.elementFromPoint(
              rect.left + rect.width / 2,
              rect.top + rect.height / 2,
            ) === picker,
          simulation: control.width > 0,
          animations: document.getAnimations().length,
        };
      });
      assert.deepEqual(
        state,
        {
          overflow: false,
          overlap: false,
          reachable: true,
          simulation: true,
          animations: 0,
        },
        name + " " + width + "px",
      );
      if (
        [390, 1440].includes(width) &&
        [
          "consentimento",
          "resultado",
          "login",
          "codex",
          "aplicativos",
          "vazio",
        ].includes(name)
      )
        await shot(name + "-" + width);
      if (name === "aplicativos") {
        const opener = btn("Desconectar ChatGPT");
        await opener.click();
        const dialog = page.getByRole("dialog", {
          name: "Desconectar o ChatGPT?",
        });
        await dialog.waitFor();
        assert.equal(
          await btn("Cancelar").evaluate(
            (node) => node === document.activeElement,
          ),
          true,
        );
        const box = await dialog.boundingBox();
        assert.ok(
          box.x >= 0 &&
            box.x + box.width <= width &&
            box.y >= 0 &&
            box.y + box.height <= height + 1,
        );
        if (width <= 560) assert.ok(Math.abs(box.y + box.height - height) < 1);
        if ([320, 390, 1440].includes(width))
          await shot("desconectar-" + width);
        await btn("Cancelar").click();
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        assert.ok(
          await opener.evaluate((node) => node === document.activeElement),
        );
      }
      if (name === "consentimento") {
        await page.locator("summary").press("Enter");
        assert.ok(await page.locator("dl").isVisible());
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        );
      }
    }
    if (width === 820) {
      await scene("codex");
      await btn("Próxima ilustração").click();
      await shot("tablet-farol");
      await btn("Ilustração anterior").click();
    }
  }
  await scene("aplicativos");
  await btn("Desconectar ChatGPT").click();
  await btn("Desconectar").click();
  await page.getByText("ChatGPT desconectado.").waitFor();
  assert.equal(await btn("Desconectar ChatGPT").count(), 0);
  await btn("Desconectar Codex").click();
  await btn("Desconectar").click();
  await page.getByText("Nenhum aplicativo conectado").waitFor();
  assert.deepEqual(errors, []);
});
