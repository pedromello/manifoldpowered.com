import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import {
  allowedClients,
  authorization,
  callbackResult,
  dedicatedClients,
  chatGPT,
  codex,
} from "./policy.mjs";
import { startRequest, oauthClient, rotatingClient } from "./client.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testDatabase } from "./fixtures.mjs";
import { createApp } from "./app.mjs";
import { ownWishlist, verifier } from "./identity.mjs";
import { isolatedConfig } from "./isolated.mjs";

const origin = "https://staging.example.test";
const issuer = "https://auth.example.test/db/auth";
const web = new URL(issuer).origin;
const resource = origin + "/mcp";
const client = "test-local";
const config = {
  issuer,
  origin,
  resource,
  clients: allowedClients(client, true),
};
const key = await generateKeyPair("EdDSA");
const other = await generateKeyPair("EdDSA");
const keys = createLocalJWKSet({ keys: [await exportJWK(key.publicKey)] });
const now = Math.floor(Date.now() / 1000);
const claims = {
  iss: issuer,
  aud: resource,
  client_id: chatGPT,
  scope: "openid",
  sub: "a",
  iat: now,
  exp: now + 3600,
};
const sign = (data = {}, signingKey = key.privateKey) =>
  new SignJWT({ ...claims, ...data })
    .setProtectedHeader({ alg: "EdDSA" })
    .sign(signingKey);
const browser = (sub, changes = {}) =>
  sign({
    iss: web,
    aud: web,
    sub,
    client_id: undefined,
    scope: undefined,
    emailVerified: true,
    ...changes,
  });
const decision = { client: chatGPT, allow: true, offline: false };
const call = (args = {}, name = "read_wishlist") => ({
  method: "tools/call",
  params: { name, arguments: args },
});

function fixture(t) {
  let time = now;
  const db = testDatabase(config, () => time);
  t.after(() => db.close());
  const app = createApp(config, db, {}, keys);
  const headers = {
    host: new URL(origin).host,
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  const send = (path, bearer, body, extra = {}) =>
    app.request(origin + path, {
      method: "POST",
      headers: {
        ...headers,
        ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
        ...extra,
      },
      body: JSON.stringify(body),
    });
  const permission = (token, body, overrides) =>
    send("/permissions", token, body, { origin, ...overrides });
  const rpc = (token, body = call(), extra) =>
    send("/mcp", token, { jsonrpc: "2.0", id: 1, ...body }, extra);
  async function grant(sub, options = {}) {
    const token = await browser(sub);
    assert.equal((await permission(token, { prepare: true })).status, 204);
    assert.equal(
      (await permission(token, { ...decision, ...options })).status,
      204,
    );
    return token;
  }
  async function games(token) {
    const r = await rpc(token);
    assert.equal(r.status, 200);
    const result = (await r.json()).result;
    assert.ok(!result.isError);
    return JSON.parse(result.content[0].text);
  }
  return { rpc, permission, grant, games, advance: (n) => (time += n), app };
}

test("401 and RFC 9728 discovery on both paths, no cookie login", async (t) => {
  const { app, rpc } = fixture(t);
  const r = await rpc(null, call(), { cookie: "session_id=synthetic" });
  assert.equal(r.status, 401);
  assert.ok(
    r.headers
      .get("WWW-Authenticate")
      .includes(
        'resource_metadata="' +
          origin +
          '/.well-known/oauth-protected-resource/mcp"',
      ),
  );
  for (const suffix of ["", "/mcp"]) {
    const meta = await app.request(
      origin + "/.well-known/oauth-protected-resource" + suffix,
      { headers: { host: new URL(origin).host } },
    );
    assert.deepEqual(await meta.json(), {
      resource,
      authorization_servers: [issuer],
      scopes_supported: ["openid", "offline_access"],
    });
  }
  assert.equal((await rpc(null, call(), { origin: web })).status, 403);
  assert.equal(
    (await rpc(null, call(), { host: "other.example.test" })).status,
    403,
  );
});

test("local-only discovery and challenge request just the renewal scope", async (t) => {
  const profile = { ...config, clients: allowedClients(client) };
  const store = testDatabase(profile);
  t.after(() => store.close());
  const app = createApp(profile, store, {}, keys);
  const headers = { host: new URL(origin).host };
  const response = await app.request(resource, { method: "POST", headers });
  assert.equal(response.status, 401);
  assert.match(
    response.headers.get("www-authenticate"),
    /, scope="offline_access"$/,
  );
  for (const suffix of ["", "/mcp"]) {
    const metadata = await app.request(
      origin + "/.well-known/oauth-protected-resource" + suffix,
      { headers },
    );
    assert.deepEqual((await metadata.json()).scopes_supported, [
      "offline_access",
    ]);
  }
});

test("isolated HTTPS rejects missing configuration, the local client and unlisted subjects", async () => {
  const env = {
    MCP_TEST_ORIGIN: origin,
    MCP_TEST_ISSUER:
      "https://ep-example.neonauth.us-east-1.aws.neon.tech/db/auth",
    MCP_TEST_SUBJECTS_SHA256: ["a", "b"]
      .map((s) => createHash("sha256").update(s).digest("hex"))
      .join(","),
  };
  assert.throws(() => isolatedConfig({}));
  assert.throws(() =>
    isolatedConfig({ ...env, STAGING_ISSUER: env.MCP_TEST_ISSUER }),
  );
  assert.throws(() =>
    isolatedConfig({ ...env, MCP_TEST_ORIGIN: "http://staging.example.test" }),
  );
  assert.throws(() =>
    isolatedConfig({
      ...env,
      MCP_TEST_SUBJECTS_SHA256:
        env.MCP_TEST_SUBJECTS_SHA256 +
        "," +
        env.MCP_TEST_SUBJECTS_SHA256.split(",")[0],
    }),
  );
  const profile = isolatedConfig(env);
  assert.deepEqual(
    profile.clients.map((c) => c.id),
    [chatGPT, codex],
  );
  const auth = verifier(profile, keys);
  const webOrigin = new URL(profile.issuer).origin;
  for (const sub of ["a", "b", "unlisted"]) {
    const verified = await auth.web(
      "Bearer " + (await browser(sub, { iss: webOrigin, aud: webOrigin })),
    );
    const delegated = await auth.delegated(
      "Bearer " +
        (await sign({
          sub,
          iss: profile.issuer,
          client_id: codex,
          scope: "offline_access",
        })),
    );
    assert.equal(!!verified, sub !== "unlisted");
    assert.equal(!!delegated, sub !== "unlisted");
  }
  assert.equal(
    await auth.delegated(
      "Bearer " +
        (await sign({
          iss: profile.issuer,
          client_id: client,
          scope: "offline_access",
        })),
    ),
    null,
  );
});

test("access JWT requires EdDSA, exact issuer and audience, valid time, subject, allowed client and scopes", async (t) => {
  const { rpc, grant } = fixture(t);
  await grant("a");
  for (const bad of [
    { iss: web },
    { iss: issuer + "/" },
    { iss: web + "/other/auth" },
    { iss: "https://accounts.google.com" },
    { aud: resource + "/" },
    { aud: chatGPT },
    { aud: origin },
    { aud: [resource, web] },
    { aud: [resource, issuer + "/oauth2/userinfo"] },
    { aud: undefined },
    { iat: undefined },
    { iat: now + 1000 },
    { exp: undefined },
    { exp: now - 1 },
    { nbf: now + 3600 },
    { sub: " " },
    { sub: undefined },
    { client_id: undefined },
    { client_id: client + "x" },
    { scope: "offline_access" },
    { azp: "different" },
    { scope: "" },
    { scope: "openid email" },
    { scope: "wishlist:read" },
    { cnf: { jkt: "x" } },
  ])
    assert.equal((await rpc(await sign(bad))).status, 401, JSON.stringify(bad));
  for (const bad of [
    await sign({}, other.privateKey),
    await browser("a"),
    "opaque",
    "a.b.c",
  ])
    assert.equal((await rpc(bad)).status, 401);
  assert.equal((await rpc(await sign({ aud: [resource] }))).status, 200);
});

test("local renewal scope requires a matching grant and sole MCP audience", async (t) => {
  const { grant, rpc, games } = fixture(t);
  const local = { client_id: client, scope: "offline_access" };
  const access = await sign(local);
  assert.equal((await rpc(access)).status, 403);
  await grant("a", { client, offline: true });
  assert.deepEqual(await games(access), ["Órbita 1", "Farol 1"]);
  assert.equal((await rpc(await sign({ ...local, sub: "b" }))).status, 403);
  for (const extra of [
    { scope: "openid offline_access" },
    { scope: "openid" },
    { client_id: codex },
    { client_id: chatGPT },
    { aud: [resource, issuer + "/oauth2/userinfo"] },
    { aud: [resource, web] },
    { aud: web },
  ])
    assert.equal((await rpc(await sign({ ...local, ...extra }))).status, 401);
  const listed = await (await rpc(access, { method: "tools/list" })).json();
  assert.deepEqual(listed.result.tools[0]._meta.securitySchemes[0].scopes, [
    "offline_access",
  ]);
});

test("only a verified web identity at the app origin manages grants", async (t) => {
  const { permission } = fixture(t);
  const jwt = await browser("a");
  for (const bad of [
    await sign(),
    null,
    await browser("a", { emailVerified: false }),
    await browser("a", { banned: true }),
    await browser("a", { iss: issuer }),
    await browser("a", { aud: issuer }),
    await browser("a", { aud: [web, resource] }),
    await browser("a", { exp: now - 1 }),
    await browser("a", { sub: "" }),
  ])
    assert.equal((await permission(bad, { prepare: true })).status, 401);
  assert.equal((await permission(jwt, decision)).status, 403);
  assert.equal((await permission(jwt, decision, { origin: web })).status, 403);
  assert.equal(
    (await permission(jwt, { ...decision, user_id: "b" })).status,
    400,
  );
  assert.equal(
    (await permission(jwt, { ...decision, client: chatGPT + "/" })).status,
    400,
  );
});

test("default deny, separate client, resource, time and offline permission, immediate local revocation", async (t) => {
  const { permission, rpc, advance, grant } = fixture(t);
  const access = await sign();
  const jwt = await browser("a");
  assert.equal((await rpc(access)).status, 403);
  await grant("a", { allow: false });
  assert.equal((await rpc(access)).status, 403);
  await grant("a");
  assert.equal((await rpc(access)).status, 200);
  assert.equal((await rpc(await sign({ client_id: codex }))).status, 403);
  assert.equal((await rpc(await sign({ iat: now - 60 }))).status, 403);
  assert.equal(
    (await rpc(await sign({ scope: "openid offline_access" }))).status,
    403,
  );
  await permission(jwt, { ...decision, allow: false });
  assert.equal((await rpc(access)).status, 403);
  await grant("a", { client: codex, offline: true });
  const refreshed = await sign({
    client_id: codex,
    scope: "offline_access openid",
  });
  assert.equal((await rpc(refreshed)).status, 200);
  advance(901);
  assert.equal((await rpc(refreshed)).status, 200);
  const list = await (await permission(jwt, { list: true })).json();
  assert.equal(list.connections.length, 1);
  const [entry] = list.connections;
  assert.equal(entry.kind, "codex");
  assert.equal(entry.automatic, true);
  assert.equal(entry.lastUsedAt, (now + 901) * 1000);
  assert.equal(
    (await permission(await browser("b"), { revoke: entry.id })).status,
    404,
  );
  assert.equal((await permission(refreshed, { revoke: entry.id })).status, 401);
  assert.equal(
    (await permission(jwt, { revoke: entry.id, user_id: "a" })).status,
    400,
  );
  assert.equal((await rpc(refreshed)).status, 200);
  assert.equal((await permission(jwt, { revoke: entry.id })).status, 204);
  assert.equal((await rpc(refreshed)).status, 403);
  assert.equal(
    (
      await rpc(
        await sign({
          client_id: codex,
          scope: "openid offline_access",
          jti: "new",
        }),
      )
    ).status,
    403,
  );
});

test("grants survive a restart, stale revocations cannot remove a new connection", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "man29-grants-"));
  const file = join(folder, "connections.sqlite");
  const account = { issuer: web, subject: "a" };
  const token = {
    issuer,
    subject: "a",
    resource,
    client,
    offline: true,
    issuedAt: now,
  };
  const first = testDatabase(config, () => now, file);
  first.prepare(account);
  first.decide(account, client, true, true);
  const id = first.permitted(token);
  first.close();
  const second = testDatabase(config, () => now + 86400, file);
  t.after(() => second.close());
  t.after(() => rm(folder, { force: true, recursive: true }));
  assert.ok(id);
  assert.equal(second.permitted(token), id);
  assert.equal(second.revoke(account, id), true);
  second.decide(account, client, true, true);
  assert.equal(second.revoke(account, id), false);
  assert.equal(second.permitted(token), null);
  assert.equal(second.permitted({ ...token, issuedAt: now + 86400 }), null);
  assert.ok(second.permitted({ ...token, issuedAt: now + 86401 }));
});

test("a concurrent 403 discards late reads and revokes a pending rotation", async () => {
  const rotation = Promise.withResolvers();
  const late = Promise.withResolvers();
  const revoked = [];
  let ms = 0;
  let calls = 0;
  const read = rotatingClient(
    {
      wishlist: async () => (++calls === 1 ? late.promise : { status: 403 }),
      renew: () => rotation.promise,
      revoke: async (token) => revoked.push(token),
    },
    { access_token: "first", refresh_token: "old", expires_in: 60 },
    () => ms,
  );
  const pending = read();
  const denied = read();
  ms = 31000;
  const renewing = read();
  assert.deepEqual(await denied, { status: 403 });
  late.resolve({ status: 200, games: ["Synthetic"] });
  rotation.resolve(
    Response.json({ access_token: "second", refresh_token: "new" }),
  );
  for (const result of [await pending, await renewing, await read()])
    assert.deepEqual(result, { status: 403 });
  assert.equal(calls, 2);
  assert.deepEqual(revoked, ["old", "new"]);
});

test("on-demand rotation is single-flight, uses the latest refresh and stops on 403", async () => {
  let n = 0,
    ms = 0,
    deny = false,
    revoked;
  const pair = () => ({
    expires_in: 3600,
    access_token: "test-access-" + n,
    refresh_token: "test-refresh-" + n,
  });
  const read = rotatingClient(
    {
      renew: async (refresh) => {
        assert.equal(refresh, pair().refresh_token);
        n++;
        return Response.json(pair());
      },
      wishlist: async (access) => ({
        status: deny ? 403 : access === pair().access_token ? 200 : 401,
      }),
      revoke: async (refresh) => {
        revoked = refresh;
      },
    },
    pair(),
    () => ms,
  );
  ms = 901000;
  assert.equal((await read()).status, 200);
  assert.equal(n, 0);
  ms = 3600000;
  assert.deepEqual(await Promise.all([read(), read()]), [
    { status: 200 },
    { status: 200 },
  ]);
  assert.equal(n, 1);
  ms += 3600000;
  assert.equal((await read()).status, 200);
  assert.equal(n, 2);
  deny = true;
  assert.equal((await read()).status, 403);
  assert.equal(revoked, pair().refresh_token);
  ms += 3600000;
  assert.equal((await read()).status, 403);
  assert.equal(n, 2);
});

test("two synthetic accounts, reauthorization and no account selector", async (t) => {
  const { rpc, games, grant, permission } = fixture(t);
  const a = await sign(),
    b = await sign({ sub: "b", email: "same@example.test" });
  const webA = await grant("a");
  assert.equal((await rpc(b)).status, 403);
  await grant("b");
  assert.deepEqual(await games(a), ["Órbita 1", "Farol 1"]);
  assert.deepEqual(await games(b), ["Órbita 2", "Farol 2"]);
  assert.deepEqual(
    await games(await sign({ sub: "b", jti: "renewed" })),
    await games(b),
  );
  for (const arg of [
    { user_id: "b" },
    { subject: "b" },
    { email: "same@example.test" },
  ]) {
    const response = await (await rpc(a, call(arg))).json();
    assert.ok(response.error || response.result?.isError);
    assert.doesNotMatch(JSON.stringify(response), /Órbita|Farol/);
  }
  await permission(webA, { ...decision, allow: false });
  assert.equal((await rpc(a)).status, 403);
  assert.equal((await rpc(b)).status, 200);
});

test("MCP initialization and only one read-only tool", async (t) => {
  const { rpc, grant } = fixture(t);
  await grant("a");
  const token = await sign();
  const init = await (
    await rpc(token, {
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "unit", version: "1" },
      },
    })
  ).json();
  assert.ok(init.result.capabilities.tools);
  const { result } = await (await rpc(token, { method: "tools/list" })).json();
  assert.deepEqual(
    result.tools.map((x) => x.name),
    ["read_wishlist"],
  );
  assert.equal(result.tools[0].annotations.readOnlyHint, true);
  assert.deepEqual(result.tools[0]._meta.securitySchemes[0].scopes, ["openid"]);
  assert.equal(result.tools[0].inputSchema.additionalProperties, false);
  const bad = await (await rpc(token, call({}, "write_wishlist"))).json();
  assert.ok(bad.error || bad.result?.isError);
});

test("MAN-28 boundary only looks up verified origin and subject, fails closed if unlinked", async () => {
  const reader = {
    neonIdentity: {
      findUnique: async (input) => {
        assert.deepEqual(input, {
          where: { issuer_subject: { issuer: web, subject: "a" } },
          select: { user_id: true },
        });
        return null;
      },
    },
  };
  assert.equal(await ownWishlist(reader, { issuer, subject: "a" }), null);
});

test("PKCE S256, state and identical resource at authorize, code exchange and refresh", async () => {
  let saved;
  const url = new URL(
    await startRequest(
      { issuer, origin, client },
      { setItem: (k, v) => (saved = JSON.parse(v)) },
    ),
  );
  const q = url.searchParams;
  assert.equal(q.get("resource"), resource);
  assert.equal(q.get("state"), saved.state);
  assert.equal(q.get("scope"), "offline_access");
  assert.equal(q.get("code_challenge_method"), "S256");
  assert.equal(
    q.get("code_challenge"),
    createHash("sha256").update(saved.verifier).digest("base64url"),
  );
  assert.ok(!q.has("code_verifier"));
  const posts = [];
  const oauth = oauthClient(
    { issuer, origin, client },
    (url, { body, credentials }) => {
      assert.equal(credentials, "omit");
      posts.push({ url, body });
    },
  );
  await oauth.code("test-code", saved.verifier);
  await oauth.renew("test-refresh");
  await oauth.revoke("test-refresh");
  for (const { body, url } of posts.slice(0, 2)) {
    assert.equal(body.get("resource"), resource);
    assert.equal(url, issuer + "/oauth2/token");
    assert.equal(body.get("client_id"), client);
    assert.ok(!body.has("client_secret"));
  }
  assert.equal(posts[0].body.get("code_verifier"), saved.verifier);
  assert.equal(posts[2].url, issuer + "/oauth2/revoke");
  assert.equal(posts[2].body.get("token_type_hint"), "refresh_token");
});

test("exact CIMD client, callback, state and signed parameters, no resource omission", () => {
  const make = (id, redirect) => {
    const q = new URLSearchParams({
      client_id: id,
      redirect_uri: redirect,
      resource,
      scope: id === client ? "offline_access" : "openid",
      state: "s",
      response_type: "code",
      code_challenge: "A".repeat(43),
      code_challenge_method: "S256",
    });
    for (const k of [...q.keys()]) q.append("ba_param", k);
    q.set("sig", "test");
    return q;
  };
  for (const [id, redirect] of [
    [client, origin + "/callback"],
    [chatGPT, "https://chatgpt.com/connector_platform_oauth_redirect"],
    [codex, "http://127.0.0.1:60111/callback"],
  ]) {
    const q = make(id, redirect);
    assert.equal(authorization(q, origin, config.clients).client.id, id);
    if (id !== client) {
      assert.throws(() => authorization(q, origin, allowedClients(client)));
      assert.throws(() => authorization(q, origin, dedicatedClients()));
      const limited = new URLSearchParams(q);
      limited.set("scope", "offline_access");
      assert.equal(
        authorization(limited, origin, dedicatedClients()).client.id,
        id,
      );
      limited.set("scope", "openid offline_access");
      assert.throws(() => authorization(limited, origin, dedicatedClients()));
    }
    for (const [name, value] of [
      ["resource", null],
      ["resource", web],
      ["redirect_uri", redirect + "x"],
      ["client_id", id + "x"],
      ["code_challenge_method", "plain"],
      ["code_challenge", "x"],
      ["scope", "email openid"],
      ["scope", id === client ? "openid offline_access" : "offline_access"],
      ["state", ""],
      ["ba_param", null],
    ]) {
      const altered = new URLSearchParams(q);
      if (value === null) altered.delete(name);
      else altered.set(name, value);
      assert.throws(() => authorization(altered, origin, config.clients));
    }
    q.append("resource", resource);
    assert.throws(() => authorization(q, origin, config.clients));
  }
});

test("a 401 allows only one retry and invalid_grant ends automatic renewal", async () => {
  const initial = { access_token: "initial", refresh_token: "first" };
  let calls = 0;
  let renewals = 0;
  const read = rotatingClient(
    {
      async wishlist() {
        calls++;
        return { status: 401 };
      },
      async renew(refresh) {
        renewals++;
        if (refresh === "first")
          return Response.json({
            access_token: "new",
            refresh_token: "second",
          });
        assert.equal(refresh, "second");
        return Response.json({ error: "invalid_grant" }, { status: 400 });
      },
    },
    initial,
  );
  assert.equal((await read()).status, 401);
  assert.equal(calls, 2);
  assert.equal(renewals, 1);
  await assert.rejects(read(), /Renewal failed/);
  assert.equal((await read()).status, 403);
  assert.equal(calls, 3);
  assert.equal(renewals, 2);
});

test("RFC 9207 success, denial, wrong issuer, state and ambiguous callback", () => {
  const check = (values) =>
    callbackResult(
      new URLSearchParams({ iss: issuer, state: "s", ...values }),
      issuer,
      "s",
    );
  assert.equal(check({ code: "ok" }), "ok");
  assert.equal(check({ error: "access_denied" }), null);
  for (const bad of [
    { iss: web, code: "ok" },
    { state: "x", code: "ok" },
    { code: "", error: "access_denied" },
    { code: "ok", error: "access_denied" },
    {},
  ])
    assert.throws(() => check(bad));
});
