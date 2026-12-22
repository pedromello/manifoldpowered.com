import test from "node:test";
import { createLocalJWKSet, generateKeyPair, exportJWK, SignJWT } from "jose";
import { createApp } from "../app.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { chromium } from "playwright-core";
import { isolatedConfig } from "../isolated.mjs";
import { chatGPT, codex } from "../policy.mjs";
import { ownWishlist } from "../identity.mjs";
import { makePool } from "./entry.mjs";
import { hostedStore } from "./store.mjs";

const settings = {
  MCP_TEST_ORIGIN: "https://mcp.example.test",
  MCP_TEST_ISSUER:
    "https://ep-example.neonauth.us-east-1.aws.neon.tech/db/auth",
  MCP_TEST_SUBJECTS_SHA256: ["a", "b"]
    .map((s) => createHash("sha256").update(s).digest("hex"))
    .join(","),
};
const config = isolatedConfig(settings);
const { origin, issuer, resource } = config;
const web = (subject) => ({ issuer: new URL(issuer).origin, subject });
const token = (subject, issuedAt = 10, client = chatGPT) => ({
  issuer,
  subject,
  resource,
  client,
  offline: true,
  issuedAt,
});

test("hosted profile refuses unknown subjects and never queries the store", async () => {
  const store = hostedStore(config, {
    query() {
      assert.fail("unexpected database call");
    },
  });
  assert.equal(await store.permitted(token("unknown")), null);
  assert.equal(await store.decide(web("c"), codex, true, true), false);
  assert.equal(await store.decide(web("a"), chatGPT, true, false), false);
  assert.equal(await store.decide(web("a"), "local", true, true), false);
  assert.equal(
    await store.permitted({ ...token("a"), resource: origin }),
    null,
  );
  assert.equal(await store.permitted({ ...token("a"), issuer: origin }), null);
  assert.equal(await store.permitted({ ...token("a"), offline: false }), null);
  assert.equal(await ownWishlist(store.reader, token("unknown")), null);
  for (const [subject, n] of [
    ["a", 1],
    ["b", 2],
  ]) {
    assert.deepEqual(await ownWishlist(store.reader, token(subject)), [
      { game_id: "\u00d3rbita " + n },
      { game_id: "Farol " + n },
    ]);
  }
});

test("database connection pins the runtime role and verifies TLS", async () => {
  const connection =
    "postgresql://man29_mcp_runtime:fixture@ep-example.us-east-1.aws.neon.tech/neondb";
  for (const change of [
    undefined,
    connection.replace("man29_mcp_runtime", "owner"),
    connection.replace(".neon.tech", ".example.test"),
    connection.replace("neondb", "shop"),
  ])
    assert.throws(() => makePool(change));
  const pool = makePool(connection + "?sslmode=disable");
  assert.equal(pool.options.ssl.rejectUnauthorized, true);
  await pool.end();
});

test("built function fails closed and exposes only the dedicated profile", async () => {
  const { default: app } = await import("../.state/host-dist/api/index.mjs");
  const get = (path, host = new URL(origin).host) =>
    app.fetch(new Request(origin + path, { headers: { host } }));
  delete process.env.MCP_GRANTS_URL;
  assert.equal((await get("/mcp")).status, 503);
  Object.assign(process.env, settings, {
    MCP_GRANTS_URL:
      "postgresql://man29_mcp_runtime:fixture@ep-example.us-east-1.aws.neon.tech/neondb",
  });
  assert.equal((await get("/mcp")).status, 401);
  assert.equal((await get("/mcp", "example.test")).status, 403);
  assert.equal((await get("/callback")).status, 404);
  const metadata = await (
    await get("/.well-known/oauth-protected-resource/mcp")
  ).json();
  assert.deepEqual(metadata, {
    resource,
    authorization_servers: [issuer],
    scopes_supported: ["offline_access"],
  });
  for (const path of [
    "/login",
    "/consent",
    "/account/connections",
    "/browser.js",
    "/style.css",
    "/orbita.webp",
  ]) {
    const r = await get(path);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "no-store");
    if (path === "/browser.js") {
      const script = await r.text();
      assert.ok(script.includes(issuer));
      for (const privateValue of [
        process.env.MCP_GRANTS_URL,
        settings.MCP_TEST_SUBJECTS_SHA256,
        "ep-placeholder",
      ])
        assert.equal(script.includes(privateValue), false);
    }
  }
});

test("mounted build scopes discovery, UI and challenge to one route", async () => {
  const { default: app } = await import("../.state/route-dist/index.mjs");
  const ingress = "internal.example.test";
  Object.assign(process.env, settings, {
    MCP_TEST_ROUTE: "/api/mcp",
    MCP_TEST_SUBJECTS_SHA256: settings.MCP_TEST_SUBJECTS_SHA256.split(",")[0],
    MCP_INGRESS_HOST: ingress,
    MCP_GRANTS_URL:
      "postgresql://man29_mcp_runtime:fixture@ep-example.us-east-1.aws.neon.tech/production",
  });
  const cfg = isolatedConfig(process.env);
  assert.equal(cfg.acceptsSubject("a"), true);
  assert.equal(cfg.acceptsSubject("b"), false);
  const get = (path, host = ingress) =>
    app.fetch(
      new Request("https://" + host + path, {
        headers: { host, cookie: "fixture=unused" },
      }),
    );
  for (const path of [
    "/",
    "/login",
    "/mcp",
    "/api/mcp/callback",
    "/.well-known/oauth-protected-resource",
  ])
    assert.equal((await get(path)).status, 404);
  assert.equal((await get("/api/mcp", "other.example.test")).status, 403);
  const metaPath = "/.well-known/oauth-protected-resource/api/mcp";
  const r = await get("/api/mcp");
  assert.equal(r.status, 401);
  assert.ok(
    r.headers.get("www-authenticate").includes(origin + metaPath + '"'),
  );
  assert.equal(
    (await (await get(metaPath)).json()).resource,
    origin + "/api/mcp",
  );
  for (const path of [
    "/api/mcp/login",
    "/api/mcp/consent",
    "/api/mcp/account",
    "/api/mcp/account/connections",
  ]) {
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);
    const html = await response.text();
    for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      assert.ok(url.startsWith("/api/mcp/"));
      assert.equal((await get(url)).status, 200);
    }
  }
  const css = await (await get("/api/mcp/style.css")).text();
  for (const [, url] of css.matchAll(/url\(["']?(\/[^"')]+)/g))
    assert.ok(url.startsWith("/api/mcp/"));
});

test(
  "Postgres 16: two instances share grants and reject stale reads",
  { skip: !process.env.MAN29_DISPOSABLE_PG_PASSWORD },
  async (t) => {
    const admin = new pg.Client({
      host: "127.0.0.1",
      port: 47833,
      database: "man29_disposable",
      user: "postgres",
      password: process.env.MAN29_DISPOSABLE_PG_PASSWORD,
    });
    await admin.connect();
    t.after(() => admin.end());
    await admin.query(
      await readFile(new URL("./schema.sql", import.meta.url), "utf8"),
    );
    await admin.query(
      "CREATE ROLE man29_mcp_runtime NOLOGIN; GRANT USAGE ON SCHEMA man29_mcp TO man29_mcp_runtime; GRANT SELECT,INSERT,UPDATE ON man29_mcp.grants TO man29_mcp_runtime",
    );
    let time = 10;
    async function instance(profile = config) {
      const client = new pg.Client({
        host: "127.0.0.1",
        port: 47833,
        database: "man29_disposable",
        user: "postgres",
        password: process.env.MAN29_DISPOSABLE_PG_PASSWORD,
      });
      await client.connect();
      t.after(() => client.end());
      await client.query("SET ROLE man29_mcp_runtime");
      return hostedStore(profile, client, () => time);
    }
    const a = await instance(),
      b = await instance();
    assert.equal(await a.permitted(token("a")), null);
    for (const [subject, client] of [
      ["a", chatGPT],
      ["a", codex],
      ["b", chatGPT],
    ])
      assert.ok(await a.decide(web(subject), client, true, true));
    const first = await b.permitted(token("a"));
    assert.ok(first);
    assert.equal(await b.permitted(token("a", 9)), null);
    assert.ok(await b.recordRead(first));
    assert.equal(
      (await a.list(web("a"))).find((c) => c.id === first).lastUsedAt,
      10000,
    );
    assert.equal(await b.revoke(web("b"), first), false);
    time++;
    assert.ok(await a.revoke(web("a"), first));
    assert.equal(await b.recordRead(first), false);
    assert.equal(await b.permitted(token("a")), null);
    assert.ok(await b.permitted(token("a", 10, codex)));
    assert.ok(await b.permitted(token("b")));
    assert.ok(await b.decide(web("a"), chatGPT, true, true));
    assert.equal(await a.permitted(token("a", 11)), null);
    time++;
    const next = await a.permitted(token("a", 12));
    assert.ok(next && next !== first);
    assert.equal(await a.revoke(web("a"), first), false);
    assert.ok(await a.decide(web("a"), chatGPT, false, true));
    assert.equal(await b.permitted(token("a", 12)), null);
    assert.equal((await b.list(web("a"))).length, 1);
    await t.test(
      "restricted real-list adapter with synthetic shop, identities and tokens",
      () => checkRealLists(admin, instance),
    );
  },
);

const route = "/api/mcp/wishlist";
const subjects = [1, 2, 3].map(
  (n) => "00000000-0000-4000-8000-00000000000" + n,
);
const digest = (sub) => createHash("sha256").update(sub).digest("hex");
const profile = {
  ...settings,
  MCP_TEST_ROUTE: route,
  MCP_TEST_SUBJECTS_SHA256: subjects.slice(0, 2).map(digest).join(","),
};
const pilot = isolatedConfig(profile);

test("real profile isolates discovery and consent from the fixture route", async (t) => {
  const { default: app } = await import("../.state/wishlist-dist/index.mjs");
  const get = (path) =>
    app.fetch(
      new Request(origin + path, { headers: { host: new URL(origin).host } }),
    );
  Object.assign(process.env, profile, {
    MCP_GRANTS_URL:
      "postgresql://man29_mcp_runtime:fixture@ep-example.us-east-1.aws.neon.tech/production",
    MCP_TEST_ROUTE: "/api/mcp",
  });
  assert.equal((await get(route)).status, 503);
  Object.assign(process.env, profile);
  assert.equal((await get("/api/mcp")).status, 410);
  assert.equal(
    (await get("/.well-known/oauth-protected-resource/api/mcp")).status,
    404,
  );
  assert.equal((await get(route)).status, 401);
  const metadata = await (
    await get("/.well-known/oauth-protected-resource" + route)
  ).json();
  assert.equal(metadata.resource, origin + route);
  const html = await (await get("/api/mcp/consent")).text();
  assert.match(html, /Lista real da loja/);
  assert.doesNotMatch(html, /jogos fict/);
  const js = await (await get("/api/mcp/browser.js")).text();
  assert.ok(js.includes("store-wishlist-v1"));
  assert.ok(!js.includes(profile.MCP_TEST_SUBJECTS_SHA256));
  await t.test(
    "Chrome: deny, block an ineligible account and approve explicit real-list consent",
    () => checkConsentPage(get),
  );
  assert.throws(() =>
    isolatedConfig({
      ...profile,
      MCP_TEST_SUBJECTS_SHA256: subjects.map(digest).join(","),
    }),
  );
});

async function checkRealLists(admin, instance) {
  await admin.query(`
    CREATE SCHEMA neon_auth;
    CREATE TABLE neon_auth."user"(id uuid PRIMARY KEY,"emailVerified" boolean,banned boolean);
    CREATE TABLE public.neon_identities(issuer text, subject text, user_id text);
    CREATE TABLE public.users(id text PRIMARY KEY,features text[]);
    CREATE TABLE public.wishlist_items(id text,user_id text,game_id text,added_at timestamp);
    CREATE TABLE public.games(id text,title text,status text);
    INSERT INTO public.games SELECT i::text,'Title '||i,'ACTIVE' FROM generate_series(1,53) i;
    INSERT INTO public.games VALUES ('hidden','Unlisted','INACTIVE'),('show','Show','ONLY_DISPLAY');
    INSERT INTO public.wishlist_items SELECT i::text,'u1',i::text,timestamp '2000-01-01'+i*interval '1 day' FROM generate_series(1,53) i;
    INSERT INTO public.wishlist_items VALUES ('55','u1','hidden',now()),('54','u1','show',now()),('100','u3','hidden',now());
  `);
  const webOrigin = new URL(issuer).origin;
  for (const [i, sub] of subjects.entries()) {
    const uid = "u" + (i + 1);
    await admin.query('INSERT INTO neon_auth."user" VALUES ($1,true,false)', [
      sub,
    ]);
    await admin.query("INSERT INTO public.neon_identities VALUES ($1,$2,$3)", [
      webOrigin,
      sub,
      uid,
    ]);
    await admin.query(
      "INSERT INTO public.users VALUES ($1,ARRAY['create:session','read:wishlist'])",
      [uid],
    );
  }
  const sql = async (file) => readFile(new URL(file, import.meta.url), "utf8");
  await admin.query(await sql("./wishlist.sql"));
  const enroll = await sql("./enroll.sql");
  const add = (slot, sub) =>
    admin.query(enroll, [slot, digest(sub), webOrigin, issuer, pilot.resource]);
  const [a, b, c] = subjects;
  const store = await instance(pilot);
  assert.equal(await store.prepare(web(a)), false);
  assert.equal(await store.decide(web(b), chatGPT, true, true), false);
  for (const [slot, sub] of [
    [1, a],
    [2, b],
  ])
    assert.equal((await add(slot, sub)).rowCount, 1);
  await assert.rejects(add(3, c), { code: "23514" });
  await assert.rejects(add(1, c), { code: "23505" });
  await admin.query("SET ROLE man29_mcp_runtime");
  for (const table of [
    "public.users",
    "public.neon_identities",
    "public.wishlist_items",
    "public.games",
    "man29_mcp.wishlist_pilot",
  ]) {
    await assert.rejects(admin.query("SELECT 1 FROM " + table), {
      code: "42501",
    });
  }
  await admin.query("RESET ROLE");
  const wrong = await instance(
    isolatedConfig({ ...profile, MCP_TEST_SUBJECTS_SHA256: digest(c) }),
  );
  assert.equal(await wrong.prepare(web(c)), false);
  assert.equal(await wrong.decide(web(c), chatGPT, true, true), false);
  const fixture = await instance(
    isolatedConfig({ ...profile, MCP_TEST_ROUTE: "/api/mcp" }),
  );
  assert.ok(await fixture.decide(web(a), chatGPT, true, true));
  assert.deepEqual(await store.list(web(a)), []);
  const key = await generateKeyPair("EdDSA");
  const keys = createLocalJWKSet({ keys: [await exportJWK(key.publicKey)] });
  const app = createApp(pilot, store, { html: "", files: {} }, keys);
  async function send(sub, body, aud = pilot.resource) {
    const isWeb = aud === webOrigin;
    const jwt = await new SignJWT({
      iss: isWeb ? webOrigin : issuer,
      sub,
      aud,
      ...(isWeb
        ? { emailVerified: true }
        : { client_id: chatGPT, scope: "offline_access" }),
    })
      .setProtectedHeader({ alg: "EdDSA" })
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(key.privateKey);
    return app.request(origin + (isWeb ? "/api/mcp/permissions" : route), {
      method: "POST",
      headers: {
        host: new URL(origin).host,
        origin,
        authorization: "Bearer " + jwt,
        "Content-Type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(body),
    });
  }
  const read = (sub, args = {}, aud) =>
    send(
      sub,
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "read_wishlist", arguments: args },
      },
      aud,
    );
  const grant = { client: chatGPT, offline: true, allow: true };
  assert.equal((await send(a, grant, webOrigin)).status, 400);
  assert.equal((await read(a)).status, 403);
  const decision = { ...grant, purpose: "store-wishlist-v1" };
  assert.equal((await send(c, decision, webOrigin)).status, 401);
  for (const sub of [a, b])
    assert.equal((await send(sub, decision, webOrigin)).status, 204);
  assert.equal((await read(a, {}, origin + "/api/mcp")).status, 401);
  assert.equal((await read(c)).status, 401);
  const result = async (sub) =>
    JSON.parse((await (await read(sub)).json()).result.content[0].text);
  assert.deepEqual(await result(a), [
    "Show",
    ...Array.from({ length: 49 }, (_, i) => "Title " + (53 - i)),
  ]);
  assert.deepEqual(await result(b), []);
  await admin.query(
    "INSERT INTO public.wishlist_items VALUES ('60','u2','1',now())",
  );
  assert.deepEqual(await result(b), ["Title 1"]);
  const invalid = await (await read(a, { user_id: "u2" })).json();
  assert.ok(invalid.error || invalid.result?.isError);
  const [{ id }] = await store.list(web(a));
  const delegate = (subject, issuedAt = 15, client = chatGPT) => ({
    ...token(subject, issuedAt, client),
    resource: pilot.resource,
  });
  for (const other of [delegate(b), delegate(a, 1), delegate(a, 15, codex)])
    assert.equal(await store.titles(other, id), null);
  for (const [table, field, bad, good, where] of [
    ['neon_auth."user"', "banned", "true", "false", "id::text=$1"],
    ['neon_auth."user"', '"emailVerified"', "false", "true", "id::text=$1"],
    [
      "public.users",
      "features",
      "ARRAY['create:session']",
      "ARRAY['create:session','read:wishlist']",
      "id='u1'",
    ],
    [
      "public.users",
      "features",
      "ARRAY['read:wishlist']",
      "ARRAY['create:session','read:wishlist']",
      "id='u1'",
    ],
    ["public.neon_identities", "user_id", "'u3'", "'u1'", "subject=$1"],
  ]) {
    const change = (value) =>
      admin.query(
        "UPDATE " + table + " SET " + field + "=" + value + " WHERE " + where,
        where.includes("$1") ? [a] : [],
      );
    await change(bad);
    assert.equal(await store.prepare(web(a)), false);
    assert.equal(await store.titles(delegate(a), id), null);
    await change(good);
  }
  assert.equal(await store.revoke(web(b), id), false);
  assert.ok(await store.revoke(web(a), id));
  assert.equal(await store.titles(delegate(a), id), null);
  assert.equal((await read(a)).status, 403);
  assert.deepEqual(await result(b), ["Title 1"]);
}

// Exercise the packaged page offline. The issuer and the callback are simulated.
async function checkConsentPage(get) {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const redirect = "https://chatgpt.com/connector_platform_oauth_redirect";
  const query = new URLSearchParams({
    client_id: chatGPT,
    redirect_uri: redirect,
    resource: pilot.resource,
    state: "test",
    scope: "offline_access",
    response_type: "code",
    code_challenge_method: "S256",
    code_challenge: "a".repeat(43),
  });
  for (const field of [...query.keys()]) query.append("ba_param", field);
  query.append("ba_param", "ba_param");
  query.set("sig", "fixture");
  try {
    for (const mode of ["deny", "ineligible", "approve"]) {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        serviceWorkers: "block",
      });
      page.setDefaultTimeout(8000);
      const events = [];
      await page.route("**/*", async (handler) => {
        const req = handler.request(),
          url = new URL(req.url());
        if (url.origin === origin) {
          if (url.pathname === "/api/mcp/permissions") {
            events.push(req.postDataJSON());
            return handler.fulfill({
              status: mode === "ineligible" ? 403 : 204,
            });
          }
          const response = await get(url.pathname);
          return handler.fulfill({
            status: response.status,
            headers: Object.fromEntries(response.headers),
            body: Buffer.from(await response.arrayBuffer()),
          });
        }
        if (url.origin + url.pathname === redirect) {
          events.push("redirect");
          return handler.fulfill({ body: "done" });
        }
        if (!url.href.startsWith(issuer + "/")) return handler.abort();
        const headers = {
          "access-control-allow-origin": origin,
          "access-control-allow-credentials": "true",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers":
            req.headers()["access-control-request-headers"] || "content-type",
        };
        const json = (body) => handler.fulfill({ headers, json: body });
        if (req.method() === "OPTIONS")
          return handler.fulfill({ status: 204, headers });
        switch (url.href.slice(issuer.length).split("?")[0]) {
          case "/get-session":
            return json({
              user: { id: "test" },
              session: {
                id: "test",
                expiresAt: new Date(Date.now() + 600000).toISOString(),
              },
            });
          case "/oauth2/public-client":
            return json({ client_id: chatGPT, redirect_uris: [redirect] });
          case "/token":
            return json({ token: "test" });
          case "/oauth2/consent": {
            const { accept } = req.postDataJSON();
            events.push(accept);
            const res = new URLSearchParams({
              iss: issuer,
              state: "test",
              ...(accept ? { code: "test" } : { error: "access_denied" }),
            });
            return json({ redirect: true, url: redirect + "?" + res });
          }
          default:
            return handler.abort();
        }
      });
      await page.goto(origin + "/api/mcp/consent?" + query);
      await page
        .getByText("Ler sua lista de desejos real da Manifold")
        .waitFor();
      await page.getByText(/até 50 títulos públicos com ChatGPT/).waitFor();
      assert.deepEqual(events, []);
      await page
        .getByRole("button", {
          name: mode === "deny" ? "Recusar" : "Autorizar leitura",
        })
        .click();
      if (mode === "ineligible") {
        await page.getByText("Conta indisponível para este teste").waitFor();
        assert.deepEqual(events, [{ prepare: true }]);
      } else {
        await page.waitForURL(redirect + "?*");
        assert.deepEqual(
          events,
          mode === "deny"
            ? [false, "redirect"]
            : [
                { prepare: true },
                true,
                {
                  client: chatGPT,
                  offline: true,
                  allow: true,
                  purpose: "store-wishlist-v1",
                },
                "redirect",
              ],
        );
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
