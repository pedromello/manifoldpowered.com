// Run with the isolated loopback library fixture. No account or database needed.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";

const base = "http://127.0.0.1:47833";
const output = process.env.STAGING_EVIDENCE;
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({
    hasTouch: true,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (ex) => errors.push(ex.name));
  page.setDefaultTimeout(7000);
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === base
      ? route.continue()
      : route.abort(),
  );
  let user = {
    id: "a",
    username: "Teste",
    features: ["read:library", "read:own_sale"],
  };
  const styles = new Map();
  let failSave = false;
  await context.route(base + "/api/v1/user", (route) =>
    route.fulfill({
      json: { ...user, avatar_style: styles.get(user.id) ?? "default" },
    }),
  );
  await context.route(base + "/api/v1/user/avatar", (route) => {
    const request = route.request();
    assert.equal(request.method(), "PATCH");
    assert.equal(request.headers()["x-expected-account"], user.id);
    const body = request.postDataJSON();
    assert.deepEqual(Object.keys(body), ["avatar_style"]);
    if (failSave) return route.fulfill({ status: 503, json: {} });
    styles.set(user.id, body.avatar_style);
    return route.fulfill({ json: body });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const trigger = button("Menu do usuário"),
    edit = button("Editar avatar"),
    save = button("Salvar avatar");
  const option = (name) => page.getByRole("radio", { name, exact: true });
  const dialog = page.getByRole("dialog");
  async function open(width, height) {
    await page.setViewportSize({ width, height });
    await page.goto(base + "/pt-BR/library", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    await trigger.waitFor();
    if (width <= 640) await trigger.tap();
    else await trigger.click();
    await edit.waitFor();
  }
  async function shot(name, desktop) {
    if (!output) return;
    await page.mouse.move(2, 7);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.querySelectorAll("dialog img, header button img")]
          .filter((el) => el.getBoundingClientRect().width)
          .map((el) => el.decode()),
      );
    });
    await page.screenshot({
      path: join(output, name + ".png"),
      animations: "disabled",
      style: "nextjs-portal{visibility:hidden!important}",
      clip: desktop ? { x: 1000, y: 0, width: 440, height: 640 } : undefined,
    });
  }
  async function sameAvatar(suffix) {
    await edit.waitFor();
    for (const target of [edit, trigger]) {
      const img = target.locator("img");
      if (!suffix) {
        assert.equal(await img.count(), 0);
        assert.ok(
          (await target.textContent()).startsWith(
            user.username[0].toUpperCase(),
          ),
        );
      } else {
        assert.ok((await img.getAttribute("src")).endsWith(suffix));
      }
    }
  }
  for (const [width, height] of [
    [1440, 960],
    [390, 844],
    [320, 568],
    [641, 480],
    [820, 1024],
    [1024, 768],
  ]) {
    const desktop = width === 1440;
    const capture = desktop || width === 390;
    const label = desktop ? "desktop" : "celular";
    await open(width, height);
    await sameAvatar(null);
    await edit.click();
    await option("Padrão").waitFor();
    assert.equal(await option("Padrão").isChecked(), true);
    assert.equal(await save.isDisabled(), true);
    assert.ok(
      await dialog.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          [...el.querySelectorAll("label")].every(
            (l) => l.scrollWidth <= l.clientWidth + 1,
          ),
      ),
      width + "px overflow",
    );
    if (capture) await shot("estilos-" + label, desktop);
    await page.keyboard.press("ArrowRight");
    assert.ok(await option("Arcade").isChecked());
    if (desktop)
      assert.ok(
        (await trigger.locator("img").getAttribute("src")).endsWith(
          "arcade/T.webp",
        ),
      );
    await page.keyboard.press("Escape");
    await sameAvatar(null);
    await page.waitForFunction(
      () =>
        document.activeElement?.getAttribute("aria-label") === "Editar avatar",
    );
    await edit.click();
    await option("Personagens").tap();
    await button("Cancelar").click();
    await sameAvatar(null);
    await edit.click();
    await option("Personagens").tap();
    if (capture) await shot("escolha-" + label, desktop);
    await save.tap();
    await sameAvatar("personagens/T.webp");
    if (capture) await shot("salvo-" + label, desktop);
    await open(width, height);
    await sameAvatar("personagens/T.webp");
    await edit.click();
    await option("Arcade").click();
    await save.click();
    await sameAvatar("arcade/T.webp");
    await edit.click();
    await option("Padrão").click();
    await save.click();
    await sameAvatar(null);
  }
  user.username = "Ágata";
  await open(1440, 960);
  await sameAvatar(null);
  await edit.click();
  await option("Arcade").click();
  await save.click();
  await sameAvatar("arcade/A.webp");
  user.id = "b";
  await open(1440, 960);
  await sameAvatar(null);
  user.id = "a";
  user.username = "7vidas";
  await open(390, 844);
  await sameAvatar("arcade/7.webp");
  user.username = "星";
  await open(390, 844);
  await sameAvatar("library/cartridges.webp");
  await edit.click();
  await option("Personagens").tap();
  await save.tap();
  await sameAvatar("account/pilot.webp");
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  user.username = "Teste";
  failSave = true;
  await open(1440, 960);
  await sameAvatar("personagens/T.webp");
  await edit.click();
  await option("Arcade").click();
  await save.click();
  await dialog.getByRole("alert").waitFor();
  await button("Cancelar").click();
  await sameAvatar("personagens/T.webp");
  failSave = false;
  await edit.click();
  await option("Arcade").click();
  await save.click();
  await sameAvatar("arcade/T.webp");
  assert.deepEqual(errors, []);
  console.log(
    "Avatar defaults, keyboard, touch, cancellation, saving, reloading, 2 accounts, fallback and blocked storage passed.",
  );
} finally {
  await browser.close();
}
