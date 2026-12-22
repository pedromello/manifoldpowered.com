import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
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
    async function instance() {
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
      return hostedStore(config, client, () => time);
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
  },
);
