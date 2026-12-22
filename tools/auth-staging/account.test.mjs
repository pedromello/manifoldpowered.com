// Real Next, Postgres, browser and MCP transport. Only the OAuth issuer is simulated.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { codex, chatGPT } from "./policy.mjs";

const env = process.env;
const site = "http://127.0.0.1:47831",
  issuer = "http://127.0.0.1:47835/test/auth";
const resource = site + "/api/v1/mcp";
const endpoint = site + "/api/v1/user/connections";
const features = [
  "read:session",
  "read:user:self",
  "read:library",
  "read:store_follow",
  "read:wishlist",
  "create:session",
];

test(
  "Manifold API and MCP share store policies, grants, account isolation and revocation",
  { skip: env.RUN_MAN29_ACCOUNT_TEST !== "1", timeout: 240000 },
  async (t) => {
    assert.ok(
      env.POSTGRES_HOST === "127.0.0.1" &&
        env.POSTGRES_PORT === "47833" &&
        env.POSTGRES_DB === "man29_disposable" &&
        env.MANIFOLD_PREVIEW_ORIGIN === site &&
        env.NEXT_PUBLIC_NEON_AUTH_URL === issuer,
    );
    const { Client } = await import("pg");
    const db = new Client({
      host: "127.0.0.1",
      port: 47833,
      database: env.POSTGRES_DB,
      user: "postgres",
      password: env.POSTGRES_PASSWORD,
      ssl: false,
    });
    await db.connect();
    t.after(() => db.end());
    const pair = await generateKeyPair("EdDSA");
    const jwks = JSON.stringify({ keys: [await exportJWK(pair.publicKey)] });
    const as = createServer((req, res) => {
      if (req.url !== "/test/auth/.well-known/jwks.json") {
        res.writeHead(404);
        return res.end();
      }
      res.setHeader("content-type", "application/json");
      res.end(jwks);
    });
    as.listen(47835, "127.0.0.1");
    await once(as, "listening");
    t.after(() => as.close());
    const accounts = [];
    for (const prefix of ["luna", "sol"]) {
      const id = randomUUID(),
        cookie = randomBytes(48).toString("hex"),
        subject = randomUUID(),
        sid = randomUUID(),
        name = prefix + id.slice(0, 6);
      await db.query(
        "INSERT INTO users(id, username,email,features,updated_at) VALUES ($1,$2,$3,$4,NOW())",
        [id, name, name + "@example.test", features],
      );
      await db.query(
        "INSERT INTO sessions(id,token,user_id,expires_at,updated_at) VALUES ($1,$2,$3,NOW()+interval '10 minutes',NOW())",
        [randomUUID(), cookie, id],
      );
      await db.query(
        "INSERT INTO neon_identities(issuer,subject,user_id) VALUES ($1,$2,$3)",
        [new URL(issuer).origin, subject, id],
      );
      const game = randomUUID();
      await db.query(
        "INSERT INTO games(id,title,slug,description,detailed_description,status,price,developer_name,updated_at) VALUES($1,$2,$3,'test','test','ACTIVE',9,'studio',NOW())",
        [game, "test-" + prefix, name],
      );
      await db.query(
        "INSERT INTO wishlist_items(id,user_id,game_id) VALUES ($1,$2,$3)",
        [randomUUID(), id, game],
      );
      accounts.push({ id, cookie, web: { subject }, sid });
    }
    const [a, b] = accounts;
    async function signed(user, client, claims = {}) {
      const origin = new URL(issuer).origin;
      return new SignJWT({
        iss: client ? issuer : origin,
        aud: client ? resource : origin,
        sub: user.web.subject,
        ...(client
          ? { client_id: client, sid: user.sid, scope: "offline_access" }
          : { emailVerified: true }),
        ...claims,
      })
        .setProtectedHeader({ alg: "EdDSA" })
        .setIssuedAt()
        .setExpirationTime("1h")
        .sign(pair.privateKey);
    }
    function oauthRequest(client) {
      const q = new URLSearchParams({
        client_id: client,
        redirect_uri:
          client === chatGPT
            ? "https://chatgpt.com/connector_platform_oauth_redirect"
            : "http://127.0.0.1:45555/callback",
        resource,
        state: randomUUID(),
        scope: "offline_access",
        response_type: "code",
        code_challenge_method: "S256",
        code_challenge: randomBytes(32).toString("base64url"),
      });
      for (const key of [...q.keys()]) q.append("ba_param", key);
      q.append("ba_param", "ba_param");
      q.set("sig", "simulated");
      return q;
    }
    async function grant(user, client, options = {}) {
      return fetch(resource + "/consent", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: site,
          authorization: "Bearer " + (await signed(user)),
        },
        body: JSON.stringify({
          action: "approve",
          purpose: "wishlist:read:store:v1",
          session: user.sid,
          request: oauthRequest(client).toString(),
          ...options,
        }),
      });
    }
    async function rpc(method, params, token) {
      const response = await fetch(resource, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...(token ? { authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      assert.equal(response.status, 200, method);
      const body = await response.json();
      assert.ok(body.result, method);
      return body.result;
    }
    const call = (name, args, token) =>
      rpc("tools/call", { name, arguments: args }, token);
    async function result(name, args, token) {
      const r = await call(name, args, token);
      assert.ok(!r.isError, r.isError ? r.content[0].text : "ok");
      return JSON.parse(r.content[0].text);
    }
    async function read(token, expected) {
      const r = await call("read_wishlist", {}, token);
      if (r.isError) return 403;
      if (expected)
        assert.deepEqual(JSON.parse(r.content[0].text).titles, [expected]);
      return 200;
    }
    assert.equal(
      (await fetch(resource + "/metadata")).status,
      200,
      "metadata endpoint",
    );
    const meta = await fetch(
      site + "/.well-known/oauth-protected-resource/api/v1/mcp",
      { redirect: "manual" },
    );
    assert.equal(meta.status, 200, "discovery rewrite");
    assert.equal((await meta.json()).resource, resource);
    assert.ok(
      (
        await rpc("initialize", {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "test", version: "1" },
        })
      ).capabilities.tools,
    );
    const { tools } = await rpc("tools/list", {});
    assert.deepEqual(
      tools.map((t) => t.name),
      ["search_games", "read_wishlist"],
    );
    assert.equal(tools[0].securitySchemes[0].type, "noauth");
    assert.equal(tools[1]._meta.securitySchemes[0].type, "oauth2");
    assert.ok((await call("read_wishlist", {}))._meta["mcp/www_authenticate"]);
    const pub = await result("search_games", {});
    assert.equal(pub.games.length, 2);
    assert.equal(
      (await result("search_games", { q: "test-luna" })).games.length,
      1,
    );
    assert.deepEqual(
      pub.games.map((g) => g.title),
      (await (await fetch(site + "/api/v1/games")).json()).games.map(
        (g) => g.title,
      ),
    );
    assert.equal(await read(await signed(a, chatGPT)), 403);
    assert.equal(
      (await grant(a, chatGPT, { purpose: "synthetic" })).status,
      400,
    );
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true,
    });
    t.after(() => browser.close());
    // Use the real store consent UI and Neon SDK. Only the issuer and
    // return destination are intercepted. No navigation leaves loopback.
    async function capture(target, name) {
      if (!env.STAGING_EVIDENCE) return;
      await target.screenshot({
        path: join(env.STAGING_EVIDENCE, name + ".png"),
        animations: "disabled",
        style: "nextjs-portal { visibility: hidden !important; }",
      });
    }
    async function decision(accept) {
      const context = await browser.newContext({
        serviceWorkers: "block",
        viewport: accept
          ? { width: 390, height: 844 }
          : { width: 1280, height: 800 },
        reducedMotion: accept ? "reduce" : "no-preference",
      });
      const page = await context.newPage();
      const q = oauthRequest(chatGPT);
      const destination = new URL(q.get("redirect_uri"));
      destination.searchParams.set("state", q.get("state"));
      destination.searchParams.set("iss", issuer);
      if (accept) destination.searchParams.set("code", "local");
      else destination.searchParams.set("error", "access_denied");
      const gate = Promise.withResolvers();
      let decisions = 0;
      let decided = false;
      let signedIn = false;
      await page.route("**/*", async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin === site) return route.continue();
        if (url.href === destination.href)
          return route.fulfill({ status: 200, body: "Finished" });
        if (url.origin !== new URL(issuer).origin) return route.abort();
        const headers = {
          "access-control-allow-origin": site,
          "access-control-allow-credentials": "true",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers":
            req.headers()["access-control-request-headers"] || "content-type",
        };
        if (req.method() === "OPTIONS")
          return route.fulfill({ status: 204, headers });
        const send = (json) => route.fulfill({ headers, json });
        if (url.pathname.endsWith("/get-session") && !signedIn)
          return send(null);
        if (url.pathname.endsWith("/get-session"))
          return send({
            user: { id: b.web.subject },
            session: {
              id: b.sid,
              expiresAt: new Date(Date.now() + 600000).toISOString(),
            },
          });
        if (url.pathname.endsWith("/token"))
          return send({ token: await signed(b) });
        if (url.pathname.endsWith("/oauth2/consent")) {
          const body = req.postDataJSON();
          decided =
            body.accept === accept &&
            new URLSearchParams(body.oauth_query).get("sig") === "simulated";
          decisions++;
          await gate.promise;
          return send({ redirect: true, url: destination.href });
        }
        return route.abort();
      });
      const main = page.locator("main");
      const noOverflow = () =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
      const visit = async (path, query) =>
        page.goto(site + path + "?" + query, {
          waitUntil: "domcontentloaded",
          timeout: 90000,
        });
      await visit("/pt-BR/mcp/login", oauthRequest(codex));
      await main
        .getByRole("button", { name: "Entrar com Google" })
        .waitFor({ timeout: 25000 });
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await noOverflow());
      assert.equal(await page.locator("#cookie-heading").count(), 0);
      assert.equal(
        await main.getByRole("heading", { name: "Entrar na Manifold" }).count(),
        1,
      );
      assert.match(await main.innerText(), /Codex/);
      const art = page.locator("[data-paused] > svg");
      const motionStates = () =>
        art.evaluate((el) => [
          ...new Set(
            el.getAnimations({ subtree: true }).map((a) => a.playState),
          ),
        ]);
      const pause = page.getByRole("button", { name: "Pausar movimento" });
      if (accept) {
        assert.ok(await pause.isHidden());
        assert.deepEqual(await motionStates(), []);
      } else {
        assert.deepEqual(await motionStates(), ["running"]);
        await pause.click();
        const resume = page.getByRole("button", { name: "Retomar movimento" });
        await resume.waitFor();
        assert.deepEqual(await motionStates(), ["paused"]);
        await resume.click();
        await pause.waitFor();
        assert.deepEqual(await motionStates(), ["running"]);
      }
      await capture(page, accept ? "login-mobile" : "login-desktop");
      signedIn = true;
      if (!accept) {
        await visit("/mcp/consent", oauthRequest(codex));
        await main.getByRole("button", { name: "Allow read access" }).waitFor();
        assert.match(await main.innerText(), /this device/);
        await capture(page, "codex-en");
        // An invalid flow never displays an approval action.
        await visit("/pt-BR/mcp/consent", "invalid=1");
        await main.getByRole("alert").waitFor();
        assert.equal(await main.getByRole("button").count(), 0);
        await capture(page, "invalid-request");
      }
      await visit("/pt-BR/mcp/consent", q);
      const primary = main.getByRole("button", { name: "Autorizar leitura" });
      const secondary = main.getByRole("button", { name: "Recusar" });
      await primary.waitFor({ timeout: 20000 });
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await noOverflow());
      assert.equal(
        await main
          .getByRole("heading", { name: "Conectar ao ChatGPT?" })
          .count(),
        1,
      );
      const body = await main.innerText();
      assert.match(body, /Ler sua lista de desejos/);
      assert.match(body, /Apenas os títulos, sem alterar a lista/);
      assert.match(body, /renovar o acesso automaticamente/);
      assert.match(body, /Aplicativos conectados/);
      assert.doesNotMatch(
        body,
        /50|por página|127\.0\.0\.1|retorno para|chatgpt\.com/i,
      );
      const card = main.locator("section");
      const motion = await card.evaluate(
        (e) => getComputedStyle(e).animationName,
      );
      assert.equal(motion === "none", accept);
      assert.equal(
        await primary.evaluate(
          (e) => getComputedStyle(e).transitionDuration === "0s",
        ),
        accept,
      );
      if (accept) {
        await page.setViewportSize({ width: 320, height: 568 });
        assert.ok(await noOverflow());
        await capture(page, "consent-small");
        await page.setViewportSize({ width: 390, height: 844 });
      }
      await capture(page, accept ? "consent-mobile" : "consent-desktop");
      await secondary.focus();
      if (accept) await page.keyboard.press("Tab");
      assert.ok(
        await (accept ? primary : secondary).evaluate(
          (el) => el === document.activeElement,
        ),
      );
      await card.evaluate((el) =>
        Promise.all(el.getAnimations().map((animation) => animation.finished)),
      );
      const before = await card.boundingBox();
      await page.keyboard.press("Enter");
      try {
        await main
          .getByRole("button", { name: accept ? "Autorizando…" : "Recusando…" })
          .waitFor({ timeout: 5000 });
        assert.equal(await main.locator("button:disabled").count(), 2);
        const pending = await card.boundingBox();
        assert.equal(pending.height, before.height);
        assert.ok(Math.abs(before.y - pending.y) < 1);
        await page.keyboard.press("Enter");
        await capture(page, accept ? "consent-pending" : "decline-pending");
      } finally {
        gate.resolve();
      }
      await page.waitForURL(destination.href, { timeout: 15000 });
      assert.equal(decided, true);
      assert.equal(decisions, 1);
      await context.close();
    }
    await decision(false);
    assert.equal(await read(await signed(b, chatGPT)), 403);
    assert.equal((await result("search_games", {})).games.length, 2);
    await decision(true);
    assert.equal(await read(await signed(b, chatGPT), "test-sol"), 200);
    for (const user of accounts)
      for (const client of [chatGPT, codex]) {
        assert.equal((await grant(user, client)).status, 200);
        assert.equal(await read(await signed(user, client)), 200);
      }
    for (const changes of [
      { sid: b.sid },
      { sid: undefined },
      { iss: "https://other.example.test" },
      { aud: site + "/api/mcp" },
      { aud: [resource, issuer + "/userinfo"] },
      { scope: "openid offline_access" },
      { scope: "" },
      { azp: codex },
      { sub: randomUUID() },
      { client_id: "unknown" },
    ]) {
      assert.equal(await read(await signed(a, chatGPT, changes)), 403);
    }
    const existing = await signed(a, chatGPT);
    assert.equal(await read(await signed(a)), 403);
    const expired = await new SignJWT({
      iss: issuer,
      sub: a.web.subject,
      aud: resource,
      client_id: chatGPT,
      sid: a.sid,
      scope: "offline_access",
    })
      .setProtectedHeader({ alg: "EdDSA" })
      .setIssuedAt(1000)
      .setExpirationTime(1100)
      .sign(pair.privateKey);
    assert.equal(await read(expired), 403);
    for (const [token, title] of [
      [existing, "test-luna"],
      [await signed(b, chatGPT), "test-sol"],
    ]) {
      await Promise.all([read(token, title), read(existing, "test-luna")]).then(
        (values) => assert.deepEqual(values, [200, 200]),
      );
    }
    const invalid = await fetch(resource, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://other.example.test",
      },
      body: "{}",
    });
    assert.equal(invalid.status, 403);
    assert.equal(await read(existing, "test-luna"), 200);
    const empty = await db.query(
      "UPDATE games SET status='PRIVATE' WHERE title='test-luna'",
    );
    assert.equal(empty.rowCount, 1);
    assert.deepEqual((await result("read_wishlist", {}, existing)).titles, []);
    await db.query("UPDATE games SET status='ACTIVE' WHERE title='test-luna'");
    const firstItem = randomUUID();
    await db.query(
      "INSERT INTO wishlist_items(id,user_id,game_id,added_at) SELECT $1,$2,id,now()+interval '2 seconds' FROM games WHERE title='test-sol'",
      [firstItem, a.id],
    );
    const first = await result("read_wishlist", { limit: 1 }, existing);
    assert.deepEqual(first.titles, ["test-sol"]);
    assert.ok(first.next_cursor);
    assert.deepEqual(
      (await result("read_wishlist", { cursor: first.next_cursor }, existing))
        .titles,
      ["test-luna"],
    );
    assert.ok(
      (
        await call(
          "read_wishlist",
          { cursor: first.next_cursor },
          await signed(b, chatGPT),
        )
      ).isError,
    );
    assert.ok(
      (await call("read_wishlist", { user_id: b.id }, existing)).isError,
    );
    await db.query("DELETE FROM wishlist_items WHERE id=$1", [firstItem]);
    const ownUrl = site + "/api/v1/user/wishlist";
    assert.equal((await fetch(ownUrl)).status, 401);
    const session = { headers: { cookie: "session_id=" + a.cookie } };
    assert.equal((await fetch(ownUrl + "?user_id=other", session)).status, 400);
    assert.deepEqual((await (await fetch(ownUrl, session)).json()).titles, [
      "test-luna",
    ]);
    await db.query(
      "UPDATE users SET features=ARRAY['read:wishlist'] WHERE id=$1",
      [a.id],
    );
    assert.equal(await read(existing), 403);
    assert.equal((await fetch(ownUrl, session)).status, 403);
    await db.query("UPDATE users SET features=$1 WHERE id=$2", [
      features,
      a.id,
    ]);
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
    const shot = (name) => capture(page, name);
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
    assert.equal((await (await request(a)).json()).connections.length, 0);
    assert.equal((await (await request(b)).json()).connections.length, 2);
    assert.equal((await grant(a, chatGPT)).status, 403);
    const fresh = { ...a, sid: randomUUID() };
    assert.equal((await grant(fresh, chatGPT)).status, 200);
    assert.equal(await read(await signed(fresh, chatGPT)), 200);
    assert.equal(await read(await signed(a, chatGPT)), 403);
    // Freeze a read after the first permission check, revoke A, then
    // let the query finish. Nothing private may cross the response boundary.
    await db.query("BEGIN");
    let pending;
    try {
      await db.query("LOCK TABLE wishlist_items IN ACCESS EXCLUSIVE MODE");
      pending = read(await signed(fresh, chatGPT));
      let blocked = false;
      for (let i = 0; i < 100 && !blocked; i++) {
        const { rowCount } = await db.query(
          "SELECT 1 FROM pg_locks WHERE relation='wishlist_items'::regclass AND NOT granted",
        );
        blocked = rowCount > 0;
        if (!blocked) await new Promise((resolve) => setTimeout(resolve, 40));
      }
      assert.ok(blocked, "waiting for the in-flight read");
      const { connections } = await (await request(a)).json();
      assert.equal((await request(a, { id: connections[0].id })).status, 204);
    } finally {
      await db.query("ROLLBACK");
    }
    assert.equal(await pending, 403);
    assert.equal(await read(await signed(b, chatGPT), "test-sol"), 200);
    assert.deepEqual(errors, []);
  },
);
