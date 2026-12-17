export async function startRequest(
  { issuer, origin, client, offline },
  storage,
) {
  const b64 = (bytes) =>
    btoa(String.fromCharCode(...new Uint8Array(bytes)))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replaceAll("=", "");
  const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
  const state = random(),
    verifier = random();
  const code_challenge = b64(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
  );
  storage.setItem("pkce", JSON.stringify({ state, verifier, offline }));
  return (
    issuer +
    "/oauth2/authorize?" +
    new URLSearchParams({
      client_id: client,
      redirect_uri: origin + "/callback",
      response_type: "code",
      scope: offline ? "openid offline_access" : "openid",
      prompt: "consent",
      resource: origin + "/mcp",
      state,
      code_challenge,
      code_challenge_method: "S256",
    })
  );
}

export function oauthClient({ issuer, origin, client }, request = fetch) {
  function post(path, body) {
    return request(issuer + "/oauth2/" + path, {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      body: new URLSearchParams({ client_id: client, ...body }),
    });
  }
  return {
    code: (code, verifier) =>
      post("token", {
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        redirect_uri: origin + "/callback",
        resource: origin + "/mcp",
      }),
    renew: (refresh_token) =>
      post("token", {
        grant_type: "refresh_token",
        refresh_token,
        resource: origin + "/mcp",
      }),
    revoke: (token) =>
      post("revoke", { token, token_type_hint: "refresh_token" }),
    async wishlist(access) {
      const response = await request(origin + "/mcp", {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        headers: {
          Authorization: "Bearer " + access,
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
      if (!response.ok) return { status: response.status };
      const result = (await response.json()).result;
      if (!result || result.isError) throw new Error("Read failed");
      const games = JSON.parse(result.content[0].text);
      if (!Array.isArray(games) || !games.every((g) => typeof g === "string"))
        throw new Error("Invalid list");
      return { status: response.status, games };
    },
  };
}
