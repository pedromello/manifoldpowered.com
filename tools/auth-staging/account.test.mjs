// Run only with a disposable MAN-29 Postgres database and synthetic grants.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { join, basename } from "node:path";
import { chromium } from "playwright-core";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { testDatabase } from "./fixtures.mjs";
import { createApp } from "./app.mjs";
import { allowedClients, codex, chatGPT } from "./policy.mjs";

const env = process.env;
const site = "http://127.0.0.1:47831",
  origin = "http://localhost:47827";
const issuer = "https://ep-example.neonauth.us-east-1.aws.neon.tech/db/auth";
const resource = origin + "/mcp";
const endpoint = site + "/api/v1/user/connections";

test(
  "Manifold user menu → connected apps → revoke only that user's grant, including previously issued tokens",
  { skip: env.RUN_MAN29_ACCOUNT_TEST !== "1", timeout: 180000 },
  async (t) => {
    assert.ok(
      env.POSTGRES_HOST === "127.0.0.1" &&
        env.POSTGRES_PORT === "47832" &&
        env.POSTGRES_DB === "man29_test" &&
        env.MCP_ACCOUNT_ORIGIN === site &&
        env.STAGING_ISSUER === issuer &&
        basename(env.MCP_GRANTS_DB) === "integration.sqlite",
    );
    const { Client } = await import("pg");
    const { PrismaPg } = await import("@prisma/adapter-pg");
    const { PrismaClient } = await import("../../generated/prisma/client.ts");
    const database = {
      host: "127.0.0.1",
      port: 47832,
      database: "man29_test",
      user: "postgres",
      password: env.POSTGRES_PASSWORD,
      ssl: false,
    };
    const db = new Client(database);
    const reader = new PrismaClient({ adapter: new PrismaPg(database) });
    await db.connect();
    const config = {
      origin,
      resource,
      issuer,
      clients: allowedClients(null, true),
    };
    const store = testDatabase(config, undefined, env.MCP_GRANTS_DB);
    const pair = await generateKeyPair("EdDSA");
    const keys = createLocalJWKSet({ keys: [await exportJWK(pair.publicKey)] });
    const app = createApp(config, { ...store, reader }, {}, keys);
    const accounts = [];
    t.after(async () => {
      try {
        for (const { id, web } of accounts) {
          for (const grant of store.list(web)) store.revoke(web, grant.id);
          await db.query("DELETE FROM wishlist_items WHERE user_id=$1", [id]);
          await db.query("DELETE FROM sessions WHERE user_id=$1", [id]);
          await db.query("DELETE FROM users WHERE id=$1", [id]);
        }
      } finally {
        store.close();
        await reader.$disconnect();
        await db.end();
      }
    });
    for (const prefix of ["luna", "sol"]) {
      const id = randomUUID(),
        cookie = randomBytes(48).toString("hex");
      const web = { issuer: new URL(issuer).origin, subject: randomUUID() };
      const name = prefix + id.slice(0, 6);
      await db.query(
        "INSERT INTO users(id, username, email, features, updated_at) VALUES($1,$2,$3,$4,NOW())",
        [
          id,
          name,
          name + "@example.test",
          [
            "read:session",
            "read:user:self",
            "read:library",
            "read:store_follow",
            "create:session",
          ],
        ],
      );
      accounts.push({ id, web, cookie });
      await db.query(
        "INSERT INTO sessions(id, token, user_id, expires_at, updated_at) VALUES($1,$2,$3,NOW()+interval '10 minutes',NOW())",
        [randomUUID(), cookie, id],
      );
      await db.query(
        "INSERT INTO neon_identities(issuer,subject,user_id) VALUES($1,$2,$3)",
        [web.issuer, web.subject, id],
      );
      await reader.wishlistItem.create({
        data: { user_id: id, game_id: "test-" + prefix },
      });
      store.prepare(web);
      for (const client of [chatGPT, codex])
        store.decide(web, client, true, true);
    }
    const [a, b] = accounts;
    async function signed(user, client) {
      return new SignJWT({ client_id: client, scope: "openid offline_access" })
        .setProtectedHeader({ alg: "EdDSA" })
        .setSubject(user.web.subject)
        .setIssuer(issuer)
        .setAudience(resource)
        .setIssuedAt()
        .setExpirationTime("1h")
        .sign(pair.privateKey);
    }
    async function read(token, expectedGame) {
      const response = await app.request(resource, {
        method: "POST",
        headers: {
          host: "localhost:47827",
          authorization: "Bearer " + token,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "read_wishlist", arguments: {} },
        }),
      });
      if (response.status === 200) {
        const { result } = await response.json();
        assert.ok(result && !result.isError && result.content.length === 1);
        const games = JSON.parse(result.content[0].text);
        if (expectedGame) assert.deepEqual(games, [expectedGame]);
      }
      return response.status;
    }
    const existing = await signed(a, chatGPT);
    assert.equal(await read(existing, "test-luna"), 200);
    assert.equal(await read(await signed(b, chatGPT), "test-sol"), 200);
    assert.equal((await fetch(endpoint)).status, 401);
    const request = (user, body, from = site) =>
      fetch(endpoint, {
        method: body ? "DELETE" : "GET",
        redirect: "error",
        headers: {
          cookie: "session_id=" + user.cookie,
          origin: from,
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    const list = await request(a);
    assert.equal(list.status, 200);
    const entries = (await list.json()).connections;
    assert.equal(entries.length, 2);
    assert.ok(!JSON.stringify(entries).includes(a.web.subject));
    const id = entries.find((item) => item.kind === "chatgpt").id;
    assert.equal((await request(b, { id })).status, 404);
    assert.equal(
      (await request(a, { id }, "https://other.example.test")).status,
      403,
    );
    assert.equal((await request(a, { id, user_id: b.id })).status, 400);
    assert.equal(await read(existing), 200);
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true,
    });
    t.after(() => browser.close());
    const ctx = await browser.newContext({
      hasTouch: true,
      viewport: { width: 1440, height: 960 },
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    await ctx.addCookies([
      {
        url: site,
        name: "session_id",
        value: a.cookie,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.name));
    page.setDefaultTimeout(45000);
    await page.route("**/*", (r) =>
      new URL(r.request().url()).origin === site ? r.continue() : r.abort(),
    );
    async function shot(name) {
      if (env.STAGING_EVIDENCE)
        await page.screenshot({
          path: join(env.STAGING_EVIDENCE, name + ".png"),
          animations: "disabled",
          // Exclude the Next dev toolbar from screenshots, never from the running app.
          style: "nextjs-portal { visibility: hidden !important; }",
        });
    }
    await page.goto(site + "/pt-BR/library", {
      waitUntil: "domcontentloaded",
      timeout: 90000,
    });
    await page
      .locator(
        'button[aria-label="Menu do usuário"]:visible,button[aria-label="User menu"]:visible',
      )
      .first()
      .click();
    const link = page
      .locator("header")
      .getByRole("link", { name: "Aplicativos conectados" });
    await link.waitFor();
    await shot("menu");
    await link.click();
    const remove = page.getByRole("button", { name: "Desconectar ChatGPT" });
    await remove.waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.getByText("Último acesso").first().waitFor();
    await shot("aplicativos");
    const help = page.locator("main details summary");
    await help.press("Enter");
    await page.locator("main details[open] p").waitFor();
    await shot("renovacao");
    await help.press("Enter");
    await remove.click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await shot("confirmacao");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(
      await remove.evaluate((node) => node === document.activeElement),
      true,
    );
    assert.equal(await read(existing), 200);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await remove.waitFor();
    await page.evaluate(() => document.fonts.ready);
    await shot("conta-celular");
    await remove.tap();
    await dialog.waitFor();
    const sheet = await dialog.boundingBox();
    assert.ok(Math.abs(sheet.y + sheet.height - 844) < 1);
    await shot("confirmacao-celular");
    await dialog
      .getByRole("button", { name: "Desconectar", exact: true })
      .click();
    await page.getByText("ChatGPT desconectado.").waitFor();
    assert.equal(await read(existing), 403);
    assert.equal(await read(await signed(a, chatGPT)), 403);
    assert.equal(await read(await signed(a, codex)), 200);
    assert.equal(await read(await signed(b, chatGPT), "test-sol"), 200);
    await shot("revogado");
    await page.reload();
    await page.getByRole("button", { name: "Desconectar Codex" }).click();
    await dialog
      .getByRole("button", { name: "Desconectar", exact: true })
      .click();
    await page.getByText("Nenhum aplicativo conectado").waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    await shot("sem-aplicativos");
    assert.equal(store.list(a.web).length, 0);
    assert.equal(store.list(b.web).length, 2);
    assert.deepEqual(errors, []);
  },
);
