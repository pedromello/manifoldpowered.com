// Verify a public staging deployment without cookies, credentials or redirects.
// Only the configured resource and issuer receive requests. Never log signed URLs.
import { createHash, randomBytes } from "node:crypto";
import { dedicatedServer } from "./isolated.mjs";
import { authorization, renewalScope } from "./policy.mjs";

const { origin, resource, issuer, clients, mount } = dedicatedServer(
  process.env,
);
const endpoint = new URL(resource).pathname;
const random = () => randomBytes(32).toString("base64url");
const request = (url, options = {}) =>
  fetch(url, {
    credentials: "omit",
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
    ...options,
  });
function expect(value) {
  if (!value) throw new Error("Unexpected response");
}
let step = "resource";
try {
  for (const path of [
    "/login",
    "/consent",
    "/account/connections",
    "/browser.js",
    "/callback",
    "/mcp",
  ]) {
    step = path;
    const r = await request(path === "/mcp" ? resource : origin + mount + path);
    expect(
      r.status === (path === "/callback" ? 404 : path === "/mcp" ? 401 : 200),
    );
    expect(r.headers.get("cache-control")?.includes("no-store"));
    expect(
      r.headers
        .get("content-security-policy")
        ?.includes("frame-ancestors 'none'"),
    );
    if (path === "/mcp") {
      const challenge = r.headers.get("www-authenticate");
      expect(
        challenge?.includes(
          'resource_metadata="' +
            origin +
            "/.well-known/oauth-protected-resource" +
            endpoint +
            '"',
        ),
      );
      expect(challenge?.includes('scope="' + renewalScope + '"'));
    }
    await r.body?.cancel();
  }
  step = "protected resource metadata";
  for (const suffix of mount ? [endpoint] : ["", endpoint]) {
    const r = await request(
      origin + "/.well-known/oauth-protected-resource" + suffix,
    );
    expect(r.status === 200);
    const m = await r.json();
    expect(
      m.resource === resource &&
        m.authorization_servers?.length === 1 &&
        m.authorization_servers[0] === issuer,
    );
    expect(
      m.scopes_supported?.length === 1 &&
        m.scopes_supported[0] === renewalScope,
    );
  }
  step = "issuer discovery";
  const meta = await (
    await request(issuer + "/.well-known/oauth-authorization-server")
  ).json();
  expect(
    meta.issuer === issuer &&
      meta.authorization_endpoint === issuer + "/oauth2/authorize",
  );
  expect(
    meta.token_endpoint === issuer + "/oauth2/token" &&
      meta.jwks_uri === issuer + "/.well-known/jwks.json",
  );
  expect(
    meta.revocation_endpoint === issuer + "/oauth2/revoke" &&
      !meta.registration_endpoint,
  );
  expect(
    meta.client_id_metadata_document_supported === true &&
      meta.authorization_response_iss_parameter_supported === true,
  );
  expect(
    meta.code_challenge_methods_supported?.includes("S256") &&
      meta.scopes_supported?.includes(renewalScope),
  );
  console.log("HTTPS, resource, issuer, CIMD, S256 OK");
  if (meta.scopes_supported.includes("openid"))
    console.log(
      "Issuer advertises OIDC. Check actual client scopes before consent.",
    );
  for (const client of clients) {
    step = client.kind + " signed redirect";
    const q = new URLSearchParams({
      client_id: client.id,
      redirect_uri:
        client.kind === "chatgpt"
          ? "https://chatgpt.com/connector_platform_oauth_redirect"
          : "http://127.0.0.1:51372/callback",
      scope: renewalScope,
      resource,
      prompt: "consent",
      response_type: "code",
      state: random(),
      code_challenge: createHash("sha256").update(random()).digest("base64url"),
      code_challenge_method: "S256",
    });
    const r = await request(meta.authorization_endpoint + "?" + q, {
      headers: { Accept: "text/html", "Sec-Fetch-Mode": "navigate" },
    });
    const target = r.headers.get("location") || (await r.json()).url;
    const url = new URL(target, issuer);
    expect(url.origin + url.pathname === origin + mount + "/login");
    const flow = authorization(url.searchParams, origin, clients, resource);
    expect(
      flow.client.id === client.id &&
        flow.state === q.get("state") &&
        flow.redirect === q.get("redirect_uri") &&
        url.searchParams.get("code_challenge") === q.get("code_challenge"),
    );
    console.log(client.name, "constructed request reached signed login only");
  }
} catch {
  console.error("Staging preflight stopped at", step);
  process.exitCode = 1;
}
