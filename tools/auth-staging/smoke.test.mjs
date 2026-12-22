import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { issuer, clientId, origin, resource, config } from "./config.mjs";
import {
  authorization,
  allowedClients,
  dedicatedClients,
  chatGPT,
  codex,
} from "./policy.mjs";
import { testDatabase } from "./fixtures.mjs";
import { createApp } from "./app.mjs";

// Avoid printing input URLs, client IDs, state or transport errors on failure.
function check(name, run) {
  test(name, async () => {
    try {
      await run();
    } catch (e) {
      throw new Error(
        e.code === "ERR_ASSERTION"
          ? "Unexpected staging response"
          : "Staging request failed",
      );
    }
  });
}
const request = (url, options) =>
  fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
    ...options,
  });
const random = () => randomBytes(32).toString("base64url");
async function authorize(changes = {}) {
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: origin + "/callback",
    response_type: "code",
    scope: "offline_access",
    prompt: "consent",
    resource,
    state: random(),
    code_challenge: createHash("sha256").update(random()).digest("base64url"),
    code_challenge_method: "S256",
  });
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) query.delete(name);
    else query.set(name, value);
  }
  const r = await request(issuer + "/oauth2/authorize?" + query, {
    headers: { Accept: "text/html", "Sec-Fetch-Mode": "navigate" },
  });
  const data = await r.json().catch(() => ({}));
  const loc = r.headers.get("location") || data.url;
  const url = loc && new URL(loc, issuer);
  const error = url?.searchParams.get("error") || data.error;
  if (url) {
    assert.ok(query.get("state") === url.searchParams.get("state"));
    if (error) assert.ok(url.searchParams.get("iss") === issuer);
  }
  return {
    query,
    url,
    error,
    login: !!url && url.origin + url.pathname === origin + "/login",
  };
}

check("Discovery, issuer, JWKS, S256, RFC 9207, CIMD and no DCR", async () => {
  for (const path of ["oauth-authorization-server", "openid-configuration"]) {
    const meta = await (await request(issuer + "/.well-known/" + path)).json();
    assert.ok(
      meta.issuer === issuer &&
        meta.jwks_uri === issuer + "/.well-known/jwks.json",
    );
    assert.ok(
      meta.authorization_endpoint === issuer + "/oauth2/authorize" &&
        meta.token_endpoint === issuer + "/oauth2/token",
    );
    assert.ok(meta.revocation_endpoint === issuer + "/oauth2/revoke");
    assert.equal(meta.client_id_metadata_document_supported, true);
    assert.equal(meta.authorization_response_iss_parameter_supported, true);
    assert.equal(meta.registration_endpoint, undefined);
    assert.deepEqual(meta.code_challenge_methods_supported, ["S256"]);
    assert.deepEqual(meta.scopes_supported.sort(), [
      "email",
      "offline_access",
      "openid",
      "profile",
    ]);
    assert.ok(meta.token_endpoint_auth_methods_supported.includes("none"));
  }
  const jwks = await (await request(issuer + "/.well-known/jwks.json")).json();
  assert.ok(jwks.keys.some((k) => k.kty === "OKP" && k.crv === "Ed25519"));
});
check("Google returns a redirect for the staging callback", async () => {
  const r = await request(issuer + "/sign-in/social", {
    method: "POST",
    headers: { origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      provider: "google",
      callbackURL: origin + "/",
      disableRedirect: true,
    }),
  });
  assert.equal(r.status, 200);
  const init = new URL((await r.json()).url);
  assert.ok(init.origin + init.pathname === issuer + "/sign-in/social/init");
  const next = await request(init, { headers: { Accept: "text/html" } });
  const url = new URL(next.headers.get("location"));
  assert.ok(url.origin === "https://accounts.google.com");
  assert.ok(url.searchParams.get("redirect_uri")?.startsWith("https://"));
});
check("Local client, signed login, state, resource and S256", async () => {
  const { login, url, query } = await authorize();
  assert.ok(login);
  const flow = authorization(url.searchParams, origin, config.clients);
  assert.equal(flow.scope, "offline_access");
  for (const [k, v] of query) assert.ok(url.searchParams.get(k) === v);
});
for (const invalid of [false, true])
  check(
    invalid ? "Reject invalid bearer" : "Challenge anonymous MCP",
    async () => {
      // Exercise this checkout without ever taking the other worktree's port.
      const db = testDatabase(config);
      try {
        const app = createApp(config, db, {});
        const headers = {
          host: new URL(origin).host,
          ...(invalid ? { Authorization: "Bearer invalid" } : {}),
        };
        const r = await app.request(resource, { method: "POST", headers });
        assert.equal(r.status, 401);
        if (config.clients.length === 1)
          assert.ok(
            r.headers
              .get("www-authenticate")
              .includes('scope="offline_access"'),
          );
        const metadata = r.headers
          .get("www-authenticate")
          .match(/resource_metadata="([^"]+)"/)[1];
        assert.ok(new URL(metadata).origin === origin);
        const m = await (await app.request(metadata, { headers })).json();
        if (config.clients.length === 1)
          assert.deepEqual(m.scopes_supported, ["offline_access"]);
        assert.ok(
          m.resource === resource && m.authorization_servers.includes(issuer),
        );
      } finally {
        db.close();
      }
    },
  );
for (const [name, changes, expected] of [
  ["wishlist:read", { scope: "openid wishlist:read" }, "invalid_scope"],
  [
    "missing PKCE",
    { code_challenge: null, code_challenge_method: null },
    "invalid_request",
  ],
  ["plain PKCE", { code_challenge_method: "plain" }, "invalid_request"],
  ["other resource", { resource: origin + "/other" }, "invalid_target"],
])
  check(name + " → " + expected, async () => {
    const { login, error } = await authorize(changes);
    assert.ok(!login && error === expected);
  });
check(
  "Missing resource reaches Neon login but is refused by the page",
  async () => {
    const { login, url } = await authorize({ resource: null });
    assert.ok(login);
    assert.throws(() =>
      authorization(url.searchParams, origin, config.clients),
    );
  },
);
for (const [name, id, redirect] of [
  ["ChatGPT", chatGPT, "https://chatgpt.com/connector_platform_oauth_redirect"],
  ["Codex", codex, "http://127.0.0.1:51372/callback"],
])
  check(name + " public CIMD → signed Neon login only", async () => {
    const doc = await (await request(id)).json();
    assert.ok(doc.client_id === id);
    assert.ok(doc.redirect_uris.includes(redirect.replace(":51372", "")));
    const { url, login } = await authorize({
      client_id: id,
      redirect_uri: redirect,
      scope: "openid offline_access",
    });
    assert.ok(login);
    authorization(url.searchParams, origin, allowedClients(null, true));
    const restricted = await authorize({
      client_id: id,
      redirect_uri: redirect,
      scope: "offline_access",
    });
    assert.ok(restricted.login);
    const signed = authorization(
      restricted.url.searchParams,
      origin,
      dedicatedClients(),
    );
    assert.equal(signed.scope, "offline_access");
    assert.equal(signed.client.id, id);
  });
