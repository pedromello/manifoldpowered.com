import assert from "node:assert/strict";
import { reviewCreatorPicker } from "./creator-picker.mjs";

await reviewCreatorPicker(
  "/studio",
  "Casa Amarela",
  async ({ page, main, base, route, load, rows, filter, shot, checkFit }) => {
    const all = filter("Todos (5)");
    const owner = filter("Proprietário (2)");
    const member = filter("Membro (3)");
    const open = (i) => rows.nth(i).getByRole("link");

    await main.getByRole("heading", { name: "Meus Studios" }).waitFor();
    await all.waitFor();
    assert.equal(
      await main
        .getByRole("link", { name: "Novo Studio" })
        .getAttribute("href"),
      "/pt-BR/onboarding/create",
    );
    assert.equal(
      await open(0).getAttribute("href"),
      "/pt-BR/studio/casa-amarela",
    );
    assert.equal(await rows.getByText("Proprietário").count(), 2);
    assert.equal(await rows.getByText("Membro").count(), 3);
    assert.equal(await rows.getByText("Publicador").count(), 1);
    assert.equal(await rows.last().getByText("T", { exact: true }).count(), 1);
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
      if (width < 641) await member.tap();
      else await member.press("Enter");
      assert.equal(await member.getAttribute("aria-pressed"), "true");
      assert.equal(await rows.count(), 3);
      assert.equal(await rows.getByText("Membro").count(), 3);
      assert.equal(await rows.getByText("Publicador").count(), 0);
      assert.equal(
        await open(0).getAttribute("href"),
        "/pt-BR/studio/curva-sul",
      );
      await owner.press("Space");
      assert.equal(await owner.getAttribute("aria-pressed"), "true");
      assert.equal(await rows.count(), 2);
      assert.equal(await rows.getByText("Proprietário").count(), 2);
      await checkFit(width);
      if (width === 390) await shot("proprietario");
      await all.click();
      assert.equal(await rows.count(), 5);
      await page.keyboard.press("Tab");
      assert.ok(await owner.evaluate((el) => document.activeElement === el));
    }
    await page.getByRole("link", { name: "Minhas Outlets", exact: true }).tap();
    await main
      .getByRole("heading", { name: "Minhas Outlets" })
      .waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: "Menu do usuário" }).tap();
    await page
      .getByRole("dialog")
      .getByRole("link", { name: "Meus Studios" })
      .tap();
    await all.waitFor();
    assert.equal(page.url(), route);
    await load(1280, 840, base + "/studio");
    await main.getByRole("heading", { name: "My Studios" }).waitFor();
    await filter("Member (3)").click();
    assert.equal(await rows.getByText("Member", { exact: true }).count(), 3);
    assert.equal(await open(0).getAttribute("href"), "/studio/curva-sul");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await filter("All roles (5)").click();
    assert.equal(await rows.count(), 5);
    await rows
      .last()
      .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 740 });
    // A missing identity must not make the whole list look like memberships.
    const userEndpoint = base + "/api/v1/user";
    const unavailable = (r) => r.fulfill({ status: 503, json: {} });
    await page.route(userEndpoint, unavailable);
    await page.goto(route);
    await rows.last().waitFor();
    assert.equal(await main.getByRole("group").count(), 0);
    assert.equal(await rows.getByText(/Proprietário|Membro/).count(), 0);
    await page.unroute(userEndpoint, unavailable);
    let status = 503;
    const studio = {
      id: "a",
      slug: "sample-a",
      name: "UmStudioComNomeMuitoLongoSemEspacosParaTestarOLayout",
      owner_id: "team",
      logo_url: "/images/missing-test-logo.png",
      is_publisher: true,
    };
    let studios = [
      studio,
      {
        ...studio,
        id: "b",
        name: "Outro",
        slug: "sample-b",
        logo_url: null,
        is_publisher: false,
      },
    ];
    await page.route(base + "/api/v1/studios", (r) =>
      r.fulfill({ status, json: { studios } }),
    );
    await page.goto(route);
    await main.getByRole("alert").waitFor();
    assert.equal(page.url(), route);
    status = 200;
    await main.getByRole("button", { name: "Tentar novamente" }).click();
    await rows.first().getByText("U", { exact: true }).waitFor();
    assert.equal(await main.getByRole("group").count(), 0);
    await checkFit(320);
    await shot("nome-longo");
    studios = [studio];
    await page.goto(route);
    await page.waitForURL(base + "/pt-BR/studio/sample-a");
    studios = [];
    await page.goto(route);
    await page.waitForURL(base + "/pt-BR/onboarding/create");
    for (status of [401, 403]) {
      await page.goto(route);
      await page.waitForURL(
        (url) =>
          url.pathname === "/pt-BR/login" &&
          url.searchParams.get("callbackUrl") === "/studio",
      );
    }
    console.log(
      "11 widths, 2 locales, keyboard, touch, roles, publisher, logos, retry and redirects passed",
    );
  },
);
