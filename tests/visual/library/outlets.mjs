import assert from "node:assert/strict";
import { reviewCreatorPicker } from "./creator-picker.mjs";

await reviewCreatorPicker(
  "/store/mine",
  "Estação Indie",
  async ({ page, main, base, route, load, rows, filter, shot, checkFit }) => {
    const draft = filter("Rascunhos (2)");
    const all = filter("Todas (5)");
    const published = filter("Publicadas (3)");
    assert.equal(
      await main.getByRole("heading", { name: "Minhas Outlets" }).count(),
      1,
    );
    assert.equal(
      await main
        .getByRole("link", { name: "Nova Outlet" })
        .getAttribute("href"),
      "/pt-BR/store/new?new=1",
    );
    assert.equal(
      await rows.first().getByRole("link").getAttribute("href"),
      "/pt-BR/store/estacao-indie/manage",
    );
    assert.equal(await rows.getByText("Proprietário").count(), 2);
    assert.equal(await rows.getByText("Membro").count(), 3);
    assert.equal(await rows.last().getByText("P", { exact: true }).count(), 1);
    assert.equal(await main.locator("img").count(), 4);
    assert.equal(
      await main.evaluate((el) => el.getAnimations({ subtree: true }).length),
      0,
    );
    for (const width of [
      1440, 1280, 1024, 900, 768, 641, 540, 420, 390, 360, 320,
    ]) {
      await page.setViewportSize({ width, height: width === 1440 ? 960 : 844 });
      await checkFit(width);
      if (width < 641) await draft.tap();
      else await draft.press("Enter");
      assert.equal(await draft.getAttribute("aria-pressed"), "true");
      assert.equal(await rows.count(), 2);
      assert.equal(await rows.getByText("Rascunho").count(), 2);
      await checkFit(width);
      if (width === 390) await shot("rascunhos");
      await published.press("Space");
      assert.equal(await published.getAttribute("aria-pressed"), "true");
      assert.equal(await rows.count(), 3);
      assert.equal(await rows.getByText("Publicada").count(), 3);
      await all.click();
      assert.equal(await rows.count(), 5);
      await page.keyboard.press("Tab");
      assert.ok(
        await published.evaluate((el) => document.activeElement === el),
      );
    }
    await load(1280, 840, base + "/store/mine");
    await main.getByRole("heading", { name: "My Outlets" }).waitFor();
    await filter("Drafts (2)").click();
    assert.equal(await rows.getByText("Draft", { exact: true }).count(), 2);
    assert.equal(
      await rows.first().getByRole("link").getAttribute("href"),
      "/store/lado-b/manage",
    );
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await filter("All (5)").click();
    await rows
      .last()
      .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    assert.equal(await rows.count(), 5);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 740 });
    let status = 503;
    const special = {
      id: "sample-a",
      name: "UmaOutletComNomeMuitoLongoSemEspacosParaTestarOLayout",
      slug: "sample-a",
      owner_id: "sample",
      status: "PUBLISHED",
      logo_url: "/images/missing-test-logo.png",
    };
    let stores = [
      special,
      {
        ...special,
        id: "sample-b",
        slug: "sample-b",
        name: "Outra",
        logo_url: null,
      },
    ];
    await page.route(base + "/api/v1/stores", (r) =>
      r.fulfill({ status, json: { stores } }),
    );
    await page.goto(route);
    await main.getByRole("alert").waitFor();
    status = 200;
    await main.getByRole("button", { name: "Tentar novamente" }).click();
    await rows.first().getByText("U", { exact: true }).waitFor();
    assert.equal(await main.getByRole("group").count(), 0);
    await checkFit(320);
    await shot("nome-longo");
    stores = [special];
    await page.goto(route);
    await page.waitForURL(base + "/pt-BR/store/sample-a/manage");
    stores = [];
    await page.goto(route);
    await page.waitForURL(base + "/pt-BR/store/new");
    status = 401;
    await page.goto(route);
    await page.waitForURL(
      (url) =>
        url.pathname === "/pt-BR/login" &&
        url.searchParams.get("callbackUrl") === "/store/mine",
    );
    console.log(
      "11 widths, 2 locales, keyboard, touch, filters, roles, logos, retry and redirects passed",
    );
  },
);
