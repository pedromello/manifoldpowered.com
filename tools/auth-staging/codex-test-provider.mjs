// Loopback-only authorization server double for testing the CLI's token POST.
// No real account, refresh token, browser, Google or Neon traffic.
import { createServer } from "node:http";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { codex } from "./policy.mjs";

export async function simulatedIssuer(scenario, scope = "openid") {
  let auth;
  const code = randomBytes(32).toString("base64url");
  const checks = {};
  const server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    const reply = (value) => res.end(JSON.stringify(value));
    if (req.url.startsWith("/.well-known/oauth-protected-resource")) {
      return reply({
        resource,
        authorization_servers: [issuer],
        scopes_supported: [scope],
      });
    }
    if (req.url.includes("/.well-known/")) {
      return reply({
        issuer,
        authorization_endpoint: issuer + "/oauth2/authorize",
        token_endpoint: issuer + "/oauth2/token",
        client_id_metadata_document_supported: true,
        authorization_response_iss_parameter_supported: true,
        code_challenge_methods_supported: ["S256"],
        response_types_supported: ["code"],
        token_endpoint_auth_methods_supported: ["none"],
        scopes_supported: ["openid", "offline_access"],
      });
    }
    if (req.url === "/mcp") {
      res.writeHead(401, {
        "WWW-Authenticate":
          'Bearer resource_metadata="' +
          origin +
          '/.well-known/oauth-protected-resource/mcp"',
      });
      return res.end();
    }
    if (
      req.url === "/auth/oauth2/token" &&
      req.method === "POST" &&
      auth &&
      !checks.exchange
    ) {
      let body = "";
      for await (const chunk of req) body += chunk;
      const form = new URLSearchParams(body);
      checks.exchange =
        form.get("grant_type") === "authorization_code" &&
        form.get("code") === code;
      checks.resource =
        form.getAll("resource").length === 1 &&
        form.get("resource") === resource;
      checks.pkce =
        createHash("sha256")
          .update(form.get("code_verifier") || "")
          .digest("base64url") === auth.get("code_challenge");
      checks.client =
        form.get("client_id") === codex && !form.has("client_secret");
      checks.redirect = form.get("redirect_uri") === auth.get("redirect_uri");
      if (Object.values(checks).every(Boolean))
        return reply({
          access_token: "synthetic-only",
          token_type: "Bearer",
          expires_in: 60,
          scope: auth.get("scope"),
        });
      res.statusCode = 400;
      return reply({ error: "invalid_request" });
    }
    res.statusCode = 404;
    res.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const issuer = origin + "/auth",
    resource = origin + "/mcp";
  return {
    issuer,
    resource,
    checks,
    close: () => server.close(),
    callback(url) {
      auth = url.searchParams;
      const params = new URLSearchParams({
        iss: scenario === "--wrong-issuer" ? issuer + "/other" : issuer,
        state: auth.get("state"),
        ...(scenario === "--deny" ? { error: "access_denied" } : { code }),
      });
      return auth.get("redirect_uri") + "?" + params + "\n";
    },
  };
}
