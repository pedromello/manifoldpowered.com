/** Exercise the Portuguese storefront, moderation and public catalog on a local Next.js server. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "playwright-core";
import { z } from "zod";
import { isItchCoverUrl } from "lib/itch";
import {
  itchPreviewResultSchema,
  itchReceiptSchema,
  type ItchMetadata,
} from "contracts/itch-submissions";
import { prisma } from "infra/database";
import activation from "models/activation";
import session from "models/session";
import user from "models/user";

const origin = new URL(
  process.env.MANIFOLD_PREVIEW_ORIGIN ||
    `http://127.0.0.1:${process.env.PORT || 3000}`,
);
const loopback = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
assert.ok(
  loopback.has(origin.hostname) &&
    origin.protocol === "http:" &&
    origin.href === origin.origin + "/",
  "Use a local HTTP origin without a path, credentials or query.",
);
assert.ok(
  loopback.has(process.env.POSTGRES_HOST || "") && process.env.POSTGRES_DB,
  "Use the local Next.js server's loopback PostgreSQL database.",
);
assert.notEqual(
  process.env.NODE_ENV,
  "production",
  "Use a local development or test environment.",
);

const mode = z
  .enum(["fixture", "live", "live-entry"])
  .parse(
    process.env.ITCH_VISUAL_MODE ||
      (process.env.ITCH_VISUAL_LIVE_FLAPPY === "1" ? "live" : "fixture"),
  );
const live = mode !== "fixture";
const runId = randomUUID();
const source = live
  ? "https://angus-studio.itch.io/flappy-paper"
  : `https://manifold-fixtures.itch.io/${runId}`;
const title = live ? "Flappy Paper" : "Paper Circuit";
const studio = live ? "Angus Game Studio" : "Manifold Browser Fixtures";
const edition = live ? "full" : "demo"; // Explicit contributor input in this local scenario.
const fixtureCover =
  "https://img.itch.zone/aW1nLzEyMzQ1Ni5wbmc=/315x250%23c/test.png";
const unavailableCover = fixtureCover.replace("/test.png", "/unavailable.png");
const captureDir = process.env.ITCH_VISUAL_CAPTURE_DIR
  ? join(process.env.ITCH_VISUAL_CAPTURE_DIR, mode + "-" + runId)
  : null;
const importPath = "/api/v1/items/games/itch-import";
const reviewPath = "/api/v1/backoffice/itch-submissions";
const slug =
  new URL(source).pathname.slice(1, 175).toLowerCase() +
  "-itch-" +
  createHash("sha256").update(source).digest("hex").slice(0, 16);
const itemPath = "/pt-BR/item/" + slug;
const viewport = { width: 1440, height: 900 };
const logEntries: object[] = [];

function record(check: string, details: Record<string, unknown> = {}) {
  const event = { check, ...details };
  logEntries.push(event);
  console.log(JSON.stringify(event));
}

async function account(role: "submitter" | "reviewer") {
  const username = `${role}-${runId.slice(0, 6)}`;
  const actor = await user.create({
    username,
    email: `${username}@example.test`,
    password: null,
  });
  await activation.activateUserByUserId(actor.id);
  if (role === "reviewer")
    await user.addFeatures(actor.id, ["review:itch_submission:any"]);
  return (await session.create(actor.id)).token;
}

async function context(browser: Browser, token?: string) {
  const actor = await browser.newContext({
    baseURL: origin.origin,
    locale: "pt-BR",
    viewport,
    deviceScaleFactor: 1,
    serviceWorkers: "block",
  });
  actor.setDefaultTimeout(45000);
  await actor.route("**/*", (route) => {
    const url = route.request().url();
    if (!live && url === unavailableCover)
      return route.fulfill({ status: 404 });
    if (!live && url === fixtureCover)
      return route.fulfill({
        path: join(process.cwd(), "public/images/brand/icon-192x192.png"),
        contentType: "image/png",
      });
    if (
      new URL(url).origin === origin.origin ||
      (mode === "live" && isItchCoverUrl(url))
    )
      return route.continue();
    return route.abort();
  });
  if (token) {
    await actor.addCookies([
      { name: "session_id", value: token, url: origin.origin },
    ]);
    const current = await actor.request.get("/api/v1/user", {
      maxRedirects: 0,
    });
    assert.equal(
      current.status(),
      200,
      "Use the database connected to this local server.",
    );
  }
  return actor;
}

async function screenshot(page: Page, name: string, controls: Locator[]) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const positions = await Promise.all(
    controls.map(async (control) => {
      await control.waitFor({ state: "visible" });
      const bounds = await control.boundingBox();
      assert.ok(bounds);
      return bounds;
    }),
  );
  const top = Math.min(...positions.map((bounds) => bounds.y));
  const bottom = Math.max(
    ...positions.map((bounds) => bounds.y + bounds.height),
  );
  if (top < 70 || bottom > viewport.height - 12) {
    await page.evaluate(
      (delta) => window.scrollBy({ top: delta, behavior: "instant" }),
      (top + bottom - viewport.height - 60) / 2,
    );
  }
  for (const control of controls) {
    const bounds = await control.boundingBox();
    assert.ok(
      bounds &&
        bounds.y >= 0 &&
        bounds.y + bounds.height <= viewport.height &&
        bounds.x >= 0 &&
        bounds.x + bounds.width <= viewport.width,
      `The ${name} control must fit inside the captured window (${JSON.stringify(bounds)}).`,
    );
  }
  if (captureDir) {
    const png = await page.screenshot({
      path: join(captureDir, name),
      fullPage: false,
      animations: "disabled",
    });
    assert.equal(png.readUInt32BE(16), viewport.width);
    assert.equal(png.readUInt32BE(20), viewport.height);
    record("screenshot", {
      name,
      width: viewport.width,
      height: viewport.height,
    });
  }
}

async function enterFromStore(
  actor: BrowserContext,
  link: string,
  path: string,
  captureMenu = false,
) {
  const page = await actor.newPage();
  await page.goto("/pt-BR/store", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Menu do usuário" }).first().click();
  const entry = page.getByRole("link", { name: link, exact: true });
  if (captureMenu) await screenshot(page, "01-menu.png", [entry]);
  await entry.click();
  await page.waitForURL(new URL(path, origin).href);
  return page;
}

async function decodedCover(cover: Locator) {
  await cover.waitFor({ state: "visible" });
  const width = await cover.evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    return image.naturalWidth;
  });
  assert.ok(width > 0, "The displayed cover must decode with nonzero width.");
  return width;
}

async function submit(page: Page, expectedCode: 201 | 200) {
  const initial = expectedCode === 201;
  if (!initial)
    await page
      .getByLabel("URL do projeto no itch.io")
      .fill(source + "/?utm_source=browser");
  const [previewResponse] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname === importPath + "/preview",
    ),
    page.getByRole("button", { name: "Ver prévia do projeto" }).click(),
  ]);
  record("source-preview", {
    http: previewResponse.status(),
    canonical: source,
  });
  assert.equal(
    previewResponse.status(),
    200,
    "The selected source must return a genuine HTTP 200 preview.",
  );
  const { metadata } = itchPreviewResultSchema.parse(
    await previewResponse.json(),
  );
  assert.equal(metadata.project_url, source);
  assert.equal(metadata.title, title);
  assert.equal(metadata.studio, studio);
  assert.deepEqual(
    new Set(metadata.platforms),
    new Set(["HTML5", "Windows", "macOS"]),
  );
  assert.ok(
    metadata.summary?.trim(),
    "A source summary is required for this checkpoint.",
  );
  assert.ok(
    metadata.cover_url && isItchCoverUrl(metadata.cover_url),
    "A validated itch.io cover is required.",
  );
  const preview = page.getByRole("region", { name: "Prévia privada" });
  const heading = preview.getByRole("heading", { name: title, exact: true });
  await heading.waitFor();
  await preview.getByText("Por " + studio, { exact: true }).waitFor();
  await preview
    .getByText("Jogável no navegador (HTML5)", { exact: true })
    .waitFor();
  if (metadata.download_platforms?.length)
    await preview
      .getByText("Plataformas com download", { exact: true })
      .waitFor();
  await preview.getByText(metadata.summary!, { exact: true }).waitFor();
  const cover = preview.getByRole("img", {
    name: "Capa do projeto no itch.io",
  });
  assert.equal(await cover.getAttribute("src"), metadata.cover_url);
  const coverWidth = await decodedCover(cover);
  const editionField = preview.getByRole("combobox", {
    name: "Edição no itch.io",
  });
  await editionField.selectOption(edition);
  const confirm = preview.getByRole("button", { name: "Confirmar importação" });
  if (initial) {
    await confirm.scrollIntoViewIfNeeded();
    await screenshot(page, "03-previa.png", [
      heading,
      cover,
      editionField,
      confirm,
    ]);
    record("preview-metadata", {
      title,
      studio,
      platforms: metadata.platforms,
      downloadPlatforms: metadata.download_platforms ?? [],
      discovery: metadata.discovery,
      summary: metadata.summary,
      decodedCoverWidth: coverWidth,
      contributorEdition: edition,
    });
  }
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname === importPath,
    ),
    confirm.click(),
  ]);
  assert.equal(response.status(), expectedCode);
  const receipt = itchReceiptSchema.parse(await response.json());
  assert.equal(receipt.project_url, source);
  assert.equal(receipt.status, "PENDING");
  assert.equal(receipt.game_slug, null);
  const message = initial
    ? "Jogo importado com sucesso. Ele ainda não está público. Assim que a moderação aprovar, ele aparecerá no catálogo."
    : "Este jogo já foi importado e aguarda a revisão da moderação.";
  const notice = page.getByRole("status").getByText(message, { exact: true });
  await notice.waitFor();
  if (initial) {
    const pending = page
      .getByRole("region", { name: "Seus envios" })
      .getByText("Pendente", { exact: true });
    await pending.waitFor();
    await notice.scrollIntoViewIfNeeded();
    await screenshot(page, "04-recibo.png", [notice, pending]);
  }
  record("private-receipt", {
    http: expectedCode,
    status: receipt.status,
    message,
    publicSlug: receipt.game_slug,
  });
  return { receipt, metadata };
}

const catalogSchema = z.object({
  games: z.array(z.object({ title: z.string(), slug: z.string() })),
  pagination: z.object({ total: z.number() }),
});
async function verifyPublicVisibility(
  anonymous: BrowserContext,
  published: boolean,
) {
  const expectedCount = published ? 1 : 0;
  const statuses = await Promise.all(
    [itemPath, "/api/v1/items/games/" + slug + "?locale=pt-BR"].map(
      async (path) => {
        const response = await anonymous.request.get(path, { maxRedirects: 0 });
        assert.equal(
          response.status(),
          published ? 200 : 404,
          "Unexpected anonymous HTTP status for " + path,
        );
        return response.status();
      },
    ),
  );
  const counts: Record<string, number> = {};
  for (const [name, params] of Object.entries({
    catalog: { locale: "pt-BR" },
    search: { locale: "pt-BR", q: title },
    catalogAZ: { locale: "pt-BR", order: "title_asc" },
  })) {
    const response = await anonymous.request.get("/api/v1/games", {
      params,
      maxRedirects: 0,
    });
    assert.equal(response.status(), 200);
    const catalog = catalogSchema.parse(await response.json());
    const matches = catalog.games.filter(
      (game) => game.title === title && game.slug === slug,
    ).length;
    if (captureDir || live)
      assert.equal(
        catalog.pagination.total,
        expectedCount,
        "Use an empty, isolated capture database.",
      );
    assert.equal(
      matches,
      expectedCount,
      "Incorrect public match count for " + name,
    );
    counts[name] = matches;
  }
  record("anonymous-visibility", {
    published,
    itemPath,
    pageHttp: statuses[0],
    apiHttp: statuses[1],
    ...counts,
  });
}

async function review(reviewer: BrowserContext, metadata: ItchMetadata) {
  assert.equal(
    metadata.discovery,
    "verified",
    "Publication requires verified listing evidence from the source.",
  );
  const page = await enterFromStore(
    reviewer,
    "Envios do itch.io",
    "/pt-BR/backoffice/itch-imports",
  );
  const card = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  const editionField = card.getByRole("combobox", {
    name: "Edição no itch.io",
  });
  assert.equal(
    await editionField.inputValue(),
    edition,
    "The reviewer must receive the contributor's edition.",
  );
  assert.equal(await card.locator('[name="title"]').inputValue(), title);
  assert.equal(
    await card.locator('[name="description"]').inputValue(),
    metadata.summary,
  );
  const basis = card.locator('[name="reuse_basis"]');
  assert.equal(await basis.inputValue(), "");
  await basis.selectOption("creator_permission");
  assert.equal(await card.locator('[name="rights_note"]').inputValue(), "");
  const publish = card.getByRole("button", {
    name: "Publicar vínculo no catálogo",
  });
  const reject = card.getByRole("button", { name: "Rejeitar", exact: true });
  const cover = card.getByRole("img", { name: "Capa do projeto no itch.io" });
  if (!live) {
    const editFields = card.getByText("Editar os dados da ficha", {
      exact: true,
    });
    await editFields.click();
    const coverInput = card.locator('[name="cover_url"]');
    await coverInput.fill(unavailableCover);
    await card
      .getByText("Não foi possível carregar a imagem de capa.", { exact: true })
      .waitFor();
    assert.ok(await publish.isDisabled());
    await coverInput.fill(fixtureCover);
    await decodedCover(cover);
    await editFields.click();
    record("moderator-cover-failure", {
      publicationBlocked: true,
      corrected: true,
    });
  }
  await decodedCover(cover);
  assert.ok(await publish.isEnabled());
  await publish.scrollIntoViewIfNeeded();
  await screenshot(page, "05-moderacao.png", [
    editionField,
    basis,
    reject,
    publish,
  ]);
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.request().method() === "PATCH" &&
        new URL(res.url()).pathname.startsWith(reviewPath + "/"),
    ),
    publish.click(),
  ]);
  assert.equal(response.status(), 200);
  record("moderation-response", { http: response.status() });
  await page
    .getByText("Vínculo publicado no catálogo.", { exact: true })
    .waitFor();
  record("moderation", {
    http: response.status(),
    status: "APPROVED",
    editionPrefilled: edition,
    titlePrefilled: true,
    descriptionPrefilled: true,
    reuseBasis: "creator_permission",
  });
}

async function exercise(browser: Browser) {
  if (captureDir || live) {
    assert.equal(
      await prisma.game.count(),
      0,
      "Use a fresh local capture database without previously published games.",
    );
    assert.equal(
      await prisma.itchSubmission.count(),
      0,
      "Use a fresh local capture database without earlier submissions.",
    );
    record("isolated-database", { games: 0, submissions: 0 });
  }
  const submitter = await context(browser, await account("submitter"));
  const page = await enterFromStore(
    submitter,
    "Importar do itch.io",
    "/pt-BR/games/itch-import",
    true,
  );
  const homeLink = page.getByRole("link", {
    name: "Voltar ao Manifold",
    exact: true,
  });
  await page.getByRole("banner").waitFor();
  assert.equal(await homeLink.getAttribute("href"), "/pt-BR/store");
  const urlField = page.getByLabel("URL do projeto no itch.io");
  await urlField.fill(source);
  assert.equal(
    await page.getByRole("combobox", { name: "Edição no itch.io" }).count(),
    0,
  );
  assert.equal(
    await urlField.locator("xpath=ancestor::form").getByRole("textbox").count(),
    1,
  );
  await screenshot(page, "02-url.png", [
    urlField,
    page.getByRole("button", { name: "Ver prévia do projeto" }),
  ]);
  if (mode === "live-entry") {
    record("stopped-before-network", {
      reason: "Entry-only mode. No live preview request was sent.",
      capturedStages: [1, 2],
      unverifiedStages: [3, 4, 5, 6],
    });
    return;
  }
  const first = await submit(page, 201);
  await homeLink.click();
  await page.waitForURL(new URL("/pt-BR/store", origin).href);
  await page.goto("/pt-BR/games/itch-import", {
    waitUntil: "domcontentloaded",
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  const own = page
    .getByRole("region", { name: "Seus envios" })
    .getByRole("listitem")
    .filter({ hasText: title });
  await own.getByText("Pendente", { exact: true }).waitFor();
  await page.getByRole("banner").waitFor();
  assert.equal(await homeLink.getAttribute("href"), "/pt-BR/store");
  const duplicate = await submit(page, 200);
  assert.equal(
    duplicate.receipt.id,
    first.receipt.id,
    "The same contributor must receive the original private receipt.",
  );
  record("duplicate", { sameReceipt: true, persistedAfterReload: true });
  const anonymous = await context(browser);
  await verifyPublicVisibility(anonymous, false);
  const reviewer = await context(browser, await account("reviewer"));
  await review(reviewer, first.metadata);
  await verifyPublicVisibility(anonymous, true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await own.getByText("Aprovado", { exact: true }).waitFor();
  assert.equal(
    await own
      .getByRole("link", { name: "Ver ficha no catálogo" })
      .getAttribute("href"),
    itemPath,
  );
  const item = await anonymous.newPage();
  const response = await item.goto(itemPath, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200);
  const heading = item.getByRole("heading", {
    level: 1,
    name: title,
    exact: true,
  });
  await heading.waitFor();
  await item
    .getByText(first.metadata.summary!, { exact: true })
    .first()
    .waitFor();
  await item.getByText(studio, { exact: true }).first().waitFor();
  const cover = item
    .locator(`img[src="${first.metadata.cover_url}"]`)
    .filter({ visible: true })
    .first();
  const publishedCoverWidth = await decodedCover(cover);
  const link = item.getByRole("link", {
    name: "Ver jogo no itch.io",
    exact: true,
  });
  assert.equal(await link.getAttribute("href"), source);
  const logo = link.locator("svg.tabler-icon-brand-itch");
  const badge = item
    .locator("aside")
    .getByText("Edição no itch.io · " + (live ? "Jogo completo" : "Demo"), {
      exact: true,
    });
  await screenshot(item, "06-ficha.png", [heading, link, logo, badge]);
  record("published-game", {
    title,
    studio,
    edition,
    source,
    itemPath,
    officialLink: await link.getAttribute("href"),
    linkLabel: "Ver jogo no itch.io",
    logo: "brand-itch",
    editionBadge: await badge.innerText(),
    decodedCoverWidth: publishedCoverWidth,
  });
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
});
try {
  if (captureDir) await mkdir(captureDir, { recursive: true });
  record("run", { mode, locale: "pt-BR", captureDir, source, viewport });
  await exercise(browser);
  record("completed", { fullFlow: mode !== "live-entry" });
} catch (error) {
  record("failed", {
    reason: error instanceof Error ? error.message : String(error),
  });
  throw error;
} finally {
  if (captureDir)
    await writeFile(
      join(captureDir, "verification.json"),
      JSON.stringify(logEntries, null, 2) + "\n",
    );
  await browser.close();
  await prisma.$disconnect();
}
