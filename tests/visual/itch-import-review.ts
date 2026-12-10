/** Exercise the Portuguese storefront and moderation UI against a local Next.js server. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright-core";
import { z } from "zod";
import { itchReceiptSchema } from "contracts/itch-submissions";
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
  await actor.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin.origin
      ? route.continue()
      : route.abort(),
  );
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

async function submit(page: Page, url: string, expectedCode: 201 | 200) {
  await page.getByLabel("URL do projeto no itch.io").fill(url);
  await page.getByLabel("Título", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Ver prévia do projeto" }).click();
  const preview = page.getByRole("region", { name: "Prévia privada" });
  await preview.getByText(source, { exact: true }).waitFor();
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
  await card.getByRole("button", { name: "Revisar para publicação" }).click();
  await card.getByRole("combobox").selectOption("demo");
  await card.getByLabel("Verifiquei que este projeto é um jogo.").check();
  await card
    .getByLabel(
      "Encontrei a URL exata deste projeto na busca ou nas listagens do itch.io.",
    )
    .check();
  // Synthetic listing evidence belongs to this local exercise only.
  await card
    .getByLabel("URL da busca ou listagem do itch.io usada como evidência")
    .fill(`https://itch.io/search?q=${fixture}`);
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
  const demo = item.getByRole("link", {
    name: "Ver demo no itch.io",
    exact: true,
  });
  assert.equal(await demo.getAttribute("href"), source);
  console.log(
    `Passed private import, duplicate receipt, moderation and anonymous demo discovery for ${source}.`,
  );
} finally {
  await browser.close();
  await prisma.$disconnect();
}
