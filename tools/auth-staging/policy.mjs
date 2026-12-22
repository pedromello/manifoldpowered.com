// Only the RFC 9207 / shared callback variants verified in staging.
export const chatGPT = "https://chatgpt.com/oauth/client.json";
export const codex = "https://chatgpt.com/oauth/codex/client.json";

export function allowedClients(localId, cimd = false) {
  const clients = [];
  if (localId)
    clients.push({ id: localId, name: "Manifold staging PKCE", kind: "local" });
  if (cimd)
    clients.push(
      { id: chatGPT, name: "ChatGPT", kind: "chatgpt" },
      { id: codex, name: "Codex", kind: "codex" },
    );
  return clients;
}

// In staging, openid also targets UserInfo. Keep the local MCP token single-audience.
export const renewalScope = "offline_access";

export function dedicatedClients() {
  return allowedClients(null, true).map((client) => ({
    ...client,
    renewalOnly: true,
  }));
}

export function renewalOnly(client) {
  return client.kind === "local" || client.renewalOnly === true;
}

export function validScopes(scope, client) {
  if (!client) return false;
  if (renewalOnly(client)) return scope === renewalScope;
  return ["openid", "openid offline_access", "offline_access openid"].includes(
    scope,
  );
}

function validCallback(client, redirect, origin) {
  if (client.kind === "local") return redirect === origin + "/callback";
  if (client.kind === "chatgpt")
    return redirect === "https://chatgpt.com/connector_platform_oauth_redirect";
  if (client.kind !== "codex" || !URL.canParse(redirect)) return false;
  const { port, hostname } = new URL(redirect);
  return (
    ["localhost", "127.0.0.1"].includes(hostname) &&
    Number(port) > 1023 &&
    redirect === "http://" + hostname + ":" + port + "/callback"
  );
}

function one(q, name) {
  if (q.getAll(name).length !== 1 || !q.get(name))
    throw new Error("Missing or duplicate parameter");
  return q.get(name);
}

// UI guard. Neon verifies the signature on the query before returning the code.
export function authorization(q, origin, clients, resource = origin + "/mcp") {
  const id = one(q, "client_id");
  const client = clients.find((c) => c.id === id);
  const redirect = one(q, "redirect_uri");
  const scope = one(q, "scope");
  const state = one(q, "state");
  if (
    !client ||
    !validCallback(client, redirect, origin) ||
    !validScopes(scope, client) ||
    one(q, "resource") !== resource ||
    one(q, "response_type") !== "code" ||
    one(q, "code_challenge_method") !== "S256" ||
    !/^[a-zA-Z0-9_-]{43}$/.test(one(q, "code_challenge")) ||
    !one(q, "sig") ||
    q.has("claims") ||
    ![
      "client_id",
      "resource",
      "scope",
      "redirect_uri",
      "state",
      "response_type",
      "code_challenge",
      "code_challenge_method",
    ].every((k) => q.getAll("ba_param").includes(k))
  )
    throw new Error("Authorization request refused");
  return {
    client,
    redirect,
    state,
    scope,
    offline: scope.includes("offline_access"),
  };
}

export function callbackResult(query, issuer, state) {
  if (!state || one(query, "state") !== state || one(query, "iss") !== issuer)
    throw new Error("Invalid callback");
  if (query.has("error")) {
    if (query.has("code") || one(query, "error") !== "access_denied")
      throw new Error("Invalid response");
    return null;
  }
  return one(query, "code");
}
