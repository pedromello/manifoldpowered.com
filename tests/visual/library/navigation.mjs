import assert from "node:assert/strict";
import { reviewCreatorPicker } from "./creator-picker.mjs";

await reviewCreatorPicker(
  "/studio",
  "Casa Amarela",
  async ({ page, main, base, route, load, shot }) => {
    const nav = page.getByRole("navigation", {
      name: "Navegação da área de criadores",
    });
    const link = (scope, name) =>
      scope.getByRole("link", { name, exact: true });
    const more = nav.getByRole("button", { name: "Mais", exact: true });
    const sheet = page.getByRole("dialog", { name: "Mais opções" });
    const collapse = page.getByRole("button", {
      name: "Recolher barra lateral",
    });
    const expand = page.getByRole("button", { name: "Expandir barra lateral" });
    const destinations = [
      ["Minhas Outlets", "/store/mine"],
      ["Meus Studios", "/studio"],
    ];
    const actions = [
      ["Criar Outlet", "/store/new?new=1"],
      ["Criar Studio", "/onboarding/create"],
      ["Reivindicar jogo", "/studio/ownership-claims"],
      ["Voltar à loja", "/store"],
    ];
    async function checkLinks(scope, paths) {
      for (const [name, href] of paths) {
        const item = link(scope, name);
        assert.equal(await item.getAttribute("href"), "/pt-BR" + href);
        const box = await item.boundingBox();
        assert.ok(box && box.height >= 44 && box.width >= 44, name);
        assert.ok(
          await item.evaluate((el) => {
            const { left, top, width, height } = el.getBoundingClientRect();
            return el.contains(
              document.elementFromPoint(left + width / 2, top + height / 2),
            );
          }),
          name + " is covered",
        );
        assert.ok(
          await item.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          name,
        );
      }
    }
    const closeSheet = async () => {
      await sheet.waitFor({ state: "hidden" });
      await nav
        .locator("button[aria-haspopup='dialog'][aria-expanded='false']")
        .waitFor();
      assert.equal(await more.getAttribute("aria-expanded"), "false");
    };
    await more.tap();
    await sheet.waitFor();
    await shot("celular-mais");
    await checkLinks(sheet, actions);
    assert.ok(
      await sheet.evaluate(
        (el) => el.matches(":modal") && el.contains(document.activeElement),
      ),
    );
    await page.keyboard.press("Escape");
    await closeSheet();
    assert.ok(await more.evaluate((el) => document.activeElement === el));
    await more.press("Enter");
    await sheet.waitFor();
    await page.touchscreen.tap(20, 24);
    await closeSheet();
    for (const width of [
      320, 360, 390, 430, 640, 768, 1023, 1024, 1280, 1440,
    ]) {
      await page.setViewportSize({ width, height: width === 1440 ? 960 : 844 });
      assert.equal(await nav.count(), 1);
      await checkLinks(nav, destinations);
      assert.equal(await nav.locator("[aria-current=page]").count(), 1);
      assert.equal(
        await link(nav, "Meus Studios").getAttribute("aria-current"),
        "page",
      );
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (width < 1024) {
        assert.equal(await collapse.count(), 0);
        await more.tap();
        await sheet.waitFor();
        await checkLinks(sheet, actions);
        assert.equal(
          await sheet.evaluate(
            (el) => el.getAnimations({ subtree: true }).length,
          ),
          0,
        );
        await sheet.getByRole("button", { name: "Fechar" }).tap();
        await closeSheet();
      } else {
        assert.equal(await more.count(), 0);
        await checkLinks(nav, actions);
        await collapse.press("Enter");
        await expand.waitFor();
        assert.equal(await expand.getAttribute("aria-expanded"), "false");
        await checkLinks(nav, [...destinations, ...actions]);
        if (width === 1440) {
          await shot("desktop-recolhido");
          const create = link(nav, "Criar Studio");
          await create.focus();
          await create.locator("span").evaluate((el) => {
            const box = el.getBoundingClientRect();
            if (
              getComputedStyle(el).opacity !== "1" ||
              box.x < 76 ||
              box.right > innerWidth
            )
              throw new Error("Compact label is clipped");
          });
          await shot("desktop-foco");
        }
        await expand.press("Space");
        await collapse.waitFor();
      }
    }
    await link(nav, "Minhas Outlets").click();
    await main
      .getByRole("heading", { name: "Minhas Outlets" })
      .waitFor({ timeout: 35000 });
    assert.equal(
      await link(nav, "Minhas Outlets").getAttribute("aria-current"),
      "page",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await link(nav, "Meus Studios").tap();
    await page.waitForURL(route);
    await main.getByRole("heading", { name: "Meus Studios" }).waitFor();
    await more.tap();
    await sheet.waitFor();
    await page.setViewportSize({ width: 1024, height: 768 });
    await sheet.waitFor({ state: "hidden" });
    await collapse.waitFor();
    await page.setViewportSize({ width: 700, height: 320 });
    await more.tap();
    await sheet.waitFor();
    await link(sheet, "Voltar à loja").scrollIntoViewIfNeeded();
    await sheet.getByRole("button", { name: "Fechar" }).tap();
    await closeSheet();
    await load(390, 844, base + "/studio");
    const english = page.getByRole("navigation", {
      name: "Creator workspace navigation",
    });
    await english.getByRole("button", { name: "More" }).tap();
    const menu = page.getByRole("dialog", { name: "More options" });
    assert.equal(
      await link(menu, "Claim a game").getAttribute("href"),
      "/studio/ownership-claims",
    );
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await load(1440, 960);
    await collapse.click();
    await expand.waitFor();
    await page
      .locator("aside")
      .first()
      .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    assert.equal((await page.locator("aside").first().boundingBox()).width, 76);
    await page.setViewportSize({ width: 390, height: 844 });
    await more.tap();
    await sheet.waitFor();
    await sheet.evaluate((el) =>
      Promise.all(el.getAnimations().map((a) => a.finished)),
    );
    await checkLinks(sheet, actions);
    await page.keyboard.press("Escape");
    await closeSheet();
    console.log(
      "Creator navigation: 10 widths, 2 locales, links, keyboard, touch, reduced motion, resizing and modal dismissal passed",
    );
  },
);
