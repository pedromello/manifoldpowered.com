export async function startRequest(
  { issuer, origin, client, offline = true, diagnostic = false },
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
  storage.setItem(
    "pkce",
    JSON.stringify({ state, verifier, offline, diagnostic }),
  );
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

// Local public client only. Resource servers never receive a refresh token.
// Renew on demand and share one rotation when multiple reads race.
export function rotatingClient(oauth, initial, clock = Date.now) {
  let current,
    expiresAt,
    flight,
    blocked = false;
  function accept(tokens) {
    if (!tokens?.access_token || !tokens.refresh_token)
      throw new Error("Reconnect");
    current = tokens;
    expiresAt =
      tokens.expires_in > 0 ? clock() + tokens.expires_in * 1000 : Infinity;
  }
  accept(initial);
  async function renew(previous) {
    if (previous !== current || blocked) return;
    if (!flight)
      flight = (async () => {
        const response = await oauth.renew(previous.refresh_token);
        if (!response.ok) {
          if (
            response.status === 400 &&
            (await response.json()).error === "invalid_grant"
          )
            blocked = true;
          throw new Error("Renewal failed");
        }
        accept(await response.json());
        // A parallel read may have lost permission during rotation.
        if (blocked) await oauth.revoke(current.refresh_token).catch(() => {});
      })().finally(() => {
        flight = undefined;
      });
    return flight;
  }
  return async function read() {
    if (blocked) return { status: 403 };
    if (clock() >= expiresAt - 30000) await renew(current);
    if (blocked) return { status: 403 };
    const used = current;
    let result = await oauth.wishlist(used.access_token);
    if (result.status === 401) {
      await renew(used);
      if (!blocked) result = await oauth.wishlist(current.access_token);
    }
    if (blocked) return { status: 403 };
    if (result.status === 403) {
      blocked = true;
      await oauth.revoke(current.refresh_token).catch(() => {});
    }
    return result;
  };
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
