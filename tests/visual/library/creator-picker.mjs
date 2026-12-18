import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";

const base = "http://127.0.0.1:47833";
export async function reviewCreatorPicker(path, first, verify) {
  const route = base + "/pt-BR" + path;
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
    const firstName = main.getByText(first, { exact: true });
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
      await firstName.waitFor({ timeout: 25000 });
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
      const rows = main.getByRole("listitem");
      const filter = (name) => main.getByRole("button", { name });
      const checkFit = async (width) => {
        const overflow = await main.evaluate((el) => {
          const bounds = el.getBoundingClientRect();
          return [el, ...el.querySelectorAll("li a, button, h1")]
            .filter((item) => {
              const rect = item.getBoundingClientRect();
              return (
                item.scrollWidth > item.clientWidth + 1 ||
                rect.left < bounds.left ||
                rect.right > bounds.right
              );
            })
            .map((item) => [item.tagName, item.clientWidth, item.scrollWidth]);
        });
        assert.deepEqual(
          overflow,
          [],
          width + "px overflow " + JSON.stringify(overflow),
        );
      };
      await verify({
        page,
        main,
        base,
        route,
        load,
        rows,
        filter,
        shot,
        checkFit,
      });
    }
    assert.deepEqual(errors, []);
    console.log(before ? "Before captured" : path + " picker passed");
  } finally {
    await browser.close();
  }
}
