/** Exercise the Portuguese storefront and moderation UI against a local Next.js server. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright-core";
import { z } from "zod";
import { isItchCoverUrl } from "lib/itch";
import {
  itchPreviewResultSchema,
  itchReceiptSchema,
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

const fixture = randomUUID();
const title = `Itch browser fixture ${fixture}`;
const source = `https://manifold-fixtures.itch.io/${fixture}`;
const flappyPaper = "https://angus-studio.itch.io/flappy-paper";
const fixtureCover =
  "https://img.itch.zone/aW1nLzEyMzQ1Ni5wbmc=/315x250%23c/test.png";
const unavailableCover = fixtureCover.replace("/test.png", "/unavailable.png");
const captureDir = process.env.ITCH_VISUAL_CAPTURE_DIR;
const importPath = "/api/v1/items/games/itch-import";
const reviewPath = "/api/v1/backoffice/itch-submissions";

async function account(role: "submitter" | "reviewer") {
  const username = `${role}-${fixture.slice(0, 18)}`;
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
    viewport: { width: 1360, height: 900 },
    serviceWorkers: "block",
  });
  actor.setDefaultTimeout(45000);
  await actor.route("**/*", (route) => {
    const url = route.request().url();
    if (url === unavailableCover) return route.fulfill({ status: 404 });
    if (url === fixtureCover) {
      return route.fulfill({
        path: join(process.cwd(), "public/images/brand/icon-192x192.png"),
        contentType: "image/png",
      });
    }
    if (
      new URL(url).origin === origin.origin ||
      (process.env.ITCH_VISUAL_LIVE_FLAPPY === "1" && isItchCoverUrl(url))
    )
      return route.continue();
    return route.abort();
  });
  if (token) {
    await actor.addCookies([
      { name: "session_id", value: token, url: origin.origin },
    ]);
    const currentUser = await actor.request.get("/api/v1/user", {
      maxRedirects: 0,
    });
    assert.equal(
      currentUser.status(),
      200,
      "The local server must accept the session created in its test database.",
    );
  }
  return actor;
}

async function enterFromStore(
  actor: BrowserContext,
  link: string,
  path: string,
) {
  const page = await actor.newPage();
  await page.goto("/pt-BR/store", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Menu do usuário" }).first().click();
  await page.getByRole("link", { name: link, exact: true }).click();
  await page.waitForURL(new URL(path, origin).href);
  return page;
}

async function previewProject(page: Page, url: string) {
  await page.getByLabel("URL do projeto no itch.io").fill(url);
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname === importPath + "/preview",
    ),
    page.getByRole("button", { name: "Ver prévia do projeto" }).click(),
  ]);
  return response;
}

async function screenshot(page: Page, fileName: string) {
  if (!captureDir) return;
  await mkdir(captureDir, { recursive: true });
  await page.screenshot({ path: join(captureDir, fileName), fullPage: true });
}

async function inspectLiveFlappyPaper(page: Page) {
  const response = await previewProject(page, flappyPaper);
  assert.equal(
    response.status(),
    200,
    "The live Flappy Paper preview must return HTTP 200.",
  );
  const { metadata } = itchPreviewResultSchema.parse(await response.json());
  const preview = page.getByRole("region", { name: "Prévia privada" });
  assert.equal(metadata.project_url, flappyPaper);
  assert.equal(metadata.title, "Flappy Paper");
  assert.equal(metadata.studio, "Angus Game Studio");
  assert.deepEqual(
    new Set(metadata.platforms),
    new Set(["HTML5", "Windows", "macOS"]),
  );
  assert.ok(
    metadata.summary?.trim(),
    "Flappy Paper must include a summary from the source.",
  );
  assert.ok(
    metadata.cover_url && isItchCoverUrl(metadata.cover_url),
    "Flappy Paper must include a valid itch.io cover.",
  );
  await preview
    .getByRole("heading", { name: "Flappy Paper", exact: true })
    .waitFor();
  await preview.getByText("Por Angus Game Studio").waitFor();
  await preview
    .getByText("Jogável no navegador (HTML5)", { exact: true })
    .waitFor();
  if (metadata.download_platforms?.length) {
    await preview
      .getByText("Plataformas com download", { exact: true })
      .waitFor();
  }
  await preview.getByText(metadata.summary, { exact: true }).waitFor();
  const cover = preview.locator('img[alt="Capa do projeto no itch.io"]');
  await cover.waitFor({ state: "visible" });
  assert.equal(await cover.getAttribute("src"), metadata.cover_url);
  const width = await cover.evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    return image.naturalWidth;
  });
  assert.ok(
    width > 0,
    "The live Flappy Paper cover must decode with nonzero width.",
  );
  await screenshot(page, "flappy-paper-live-preview.png");
  console.log(
    "Live Flappy Paper preview:",
    JSON.stringify({
      title: metadata.title,
      cover: Boolean(metadata.cover_url),
      summary: Boolean(metadata.summary),
      studio: metadata.studio,
      platforms: metadata.platforms,
      discovery: metadata.discovery,
    }),
  );
  await preview
    .getByRole("button", { name: "Alterar link do projeto" })
    .click();
}

async function submit(page: Page, url: string, expectedCode: 201 | 200) {
  const previewResponse = await previewProject(page, url);
  assert.equal(
    previewResponse.status(),
    200,
    "Start the local test server with tests/visual/itch-fixture-transport.cjs preloaded.",
  );
  const { metadata } = itchPreviewResultSchema.parse(
    await previewResponse.json(),
  );
  assert.equal(metadata.title, title);
  assert.equal(metadata.discovery, "verified");
  assert.equal(metadata.project_url, source);
  const preview = page.getByRole("region", { name: "Prévia privada" });
  await preview.getByRole("heading", { name: title, exact: true }).waitFor();
  await preview.getByText("Por Manifold Browser Fixtures").waitFor();
  await preview
    .getByRole("img", { name: "Capa do projeto no itch.io" })
    .evaluate((img) => (img as HTMLImageElement).decode());
  await preview
    .getByRole("combobox", { name: "Edição no itch.io" })
    .selectOption("demo");
  if (expectedCode === 201)
    await screenshot(page, "itch-synthetic-private-preview.png");
  const [response] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname === importPath,
    ),
    preview.getByRole("button", { name: "Confirmar importação" }).click(),
  ]);
  assert.equal(response.status(), expectedCode);
  const receipt = itchReceiptSchema.parse(await response.json());
  assert.equal(receipt.project_url, source);
  assert.equal(receipt.status, "PENDING");
  assert.equal(receipt.game_slug, null);
  const message =
    expectedCode === 201
      ? "Jogo importado com sucesso. Ele ainda não está público. Assim que a moderação aprovar, ele aparecerá no catálogo."
      : "Este jogo já foi importado e aguarda a revisão da moderação.";
  await page.getByRole("status").getByText(message, { exact: true }).waitFor();
  return receipt;
}

async function publicSearch(anonymous: BrowserContext) {
  const response = await anonymous.request.get("/api/v1/games", {
    params: { q: title },
    maxRedirects: 0,
  });
  assert.equal(response.status(), 200);
  const catalog = z
    .object({
      games: z.array(z.object({ title: z.string(), slug: z.string() })),
    })
    .parse(await response.json());
  return catalog.games.filter((entry) => entry.title === title);
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  headless: true,
});
try {
  const submitter = await context(browser, await account("submitter"));
  const reviewer = await context(browser, await account("reviewer"));
  const anonymous = await context(browser);
  const page = await enterFromStore(
    submitter,
    "Importar do itch.io",
    "/pt-BR/games/itch-import",
  );
  let liveFailure: unknown;
  if (process.env.ITCH_VISUAL_LIVE_FLAPPY === "1") {
    try {
      await inspectLiveFlappyPaper(page);
    } catch (error) {
      liveFailure = error;
      console.error(
        "Live Flappy Paper check failed:",
        error instanceof Error ? error.message : error,
      );
      await page.reload({ waitUntil: "domcontentloaded" });
    }
  }
  const first = await submit(page, source, 201);
  await page.reload({ waitUntil: "domcontentloaded" });
  const own = page
    .getByRole("region", { name: "Seus envios" })
    .getByRole("listitem")
    .filter({ hasText: title });
  await own.getByText("Pendente", { exact: true }).waitFor();
  const duplicate = await submit(page, `${source}/?utm_source=browser`, 200);
  assert.equal(duplicate.id, first.id);
  assert.deepEqual(await publicSearch(anonymous), []);
  console.log(
    "Passed private preview, pending receipt after reload and duplicate confirmation.",
  );

  const backoffice = await enterFromStore(
    reviewer,
    "Envios do itch.io",
    "/pt-BR/backoffice/itch-imports",
  );
  const card = backoffice.getByRole("article").filter({
    has: backoffice.getByRole("heading", { name: title, exact: true }),
  });
  const edition = card.getByRole("combobox", { name: "Edição no itch.io" });
  assert.equal(await edition.inputValue(), "demo");
  assert.equal(await card.locator('[name="title"]').inputValue(), title);
  assert.equal(await card.locator('[name="reuse_basis"]').inputValue(), "");
  await card.locator('[name="reuse_basis"]').selectOption("creator_permission");
  assert.equal(await card.locator('[name="rights_note"]').inputValue(), "");
  const editFields = card.getByText("Editar os dados da ficha", {
    exact: true,
  });
  await editFields.click();
  const coverInput = card.locator('[name="cover_url"]');
  await coverInput.fill(unavailableCover);
  await card
    .getByText("Não foi possível carregar a imagem de capa.", { exact: true })
    .waitFor();
  const publishButton = card.getByRole("button", {
    name: "Publicar vínculo no catálogo",
  });
  assert.ok(
    await publishButton.isDisabled(),
    "A missing cover must block publication.",
  );
  await coverInput.fill(fixtureCover);
  await card
    .getByRole("img", { name: "Capa do projeto no itch.io" })
    .evaluate((img: HTMLImageElement) => img.decode());
  await editFields.click();
  await screenshot(backoffice, "itch-synthetic-review.png");
  const [response] = await Promise.all([
    backoffice.waitForResponse(
      (res) =>
        res.request().method() === "PATCH" &&
        new URL(res.url()).pathname.startsWith(reviewPath + "/"),
    ),
    card.getByRole("button", { name: "Publicar vínculo no catálogo" }).click(),
  ]);
  assert.equal(response.status(), 200);
  await backoffice
    .getByText("Vínculo publicado no catálogo.", { exact: true })
    .waitFor();
  const matches = await publicSearch(anonymous);
  assert.equal(
    matches.length,
    1,
    "Exactly one reviewed game should be discoverable.",
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await own.getByText("Aprovado", { exact: true }).waitFor();
  const itemPath = `/pt-BR/item/${matches[0].slug}`;
  assert.equal(
    await own
      .getByRole("link", { name: "Ver ficha no catálogo" })
      .getAttribute("href"),
    itemPath,
  );
  const item = await anonymous.newPage();
  await item.goto(itemPath, { waitUntil: "domcontentloaded" });
  await item
    .getByRole("heading", { level: 1, name: title, exact: true })
    .waitFor();
  await item
    .getByText("Fly a paper between the trees!", { exact: true })
    .first()
    .waitFor();
  await item
    .getByText("Manifold Browser Fixtures", { exact: true })
    .first()
    .waitFor();
  const cover = item
    .locator('img[alt]:not([alt=""])')
    .filter({ visible: true });
  const publishedCover = cover
    .and(item.locator(`img[src="${fixtureCover}"]`))
    .first();
  await publishedCover.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    if (!img.naturalWidth)
      throw new Error("The published fixture cover did not decode.");
  });
  const demo = item.getByRole("link", {
    name: "Ver demo no itch.io",
    exact: true,
  });
  assert.equal(await demo.getAttribute("href"), source);
  await screenshot(item, "itch-synthetic-published.png");
  console.log(
    `Passed private import, duplicate receipt, moderation and anonymous demo discovery for ${source}.`,
  );
  if (liveFailure) throw liveFailure;
} finally {
  await browser.close();
  await prisma.$disconnect();
}
