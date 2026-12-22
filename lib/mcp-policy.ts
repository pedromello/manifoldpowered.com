// Public metadata and redirect policy, shared by the browser and the API.
// This module must not depend on database connections or secrets.
export const mcpPath = "/api/v1/mcp";
export const metadataPath = "/.well-known/oauth-protected-resource" + mcpPath;
export const clients = [
  {
    kind: "chatgpt",
    name: "ChatGPT",
    id: "https://chatgpt.com/oauth/client.json",
  },
  {
    kind: "codex",
    name: "Codex",
    id: "https://chatgpt.com/oauth/codex/client.json",
  },
] as const;
export const purpose = "wishlist:read:store:v1";
export function parseRequest(q: URLSearchParams, resource: string) {
  function required(key: string) {
    if (
      q.getAll(key).length !== 1 ||
      !q.get(key) ||
      !q.getAll("ba_param").includes(key)
    )
      throw new Error("Invalid OAuth request");
    return q.get(key)!;
  }
  const client = clients.find((c) => c.id === required("client_id"));
  const state = required("state");
  const redirect = required("redirect_uri");
  const dest = new URL(redirect);
  const callback =
    client?.kind === "chatgpt"
      ? redirect === "https://chatgpt.com/connector_platform_oauth_redirect"
      : ["127.0.0.1", "localhost"].includes(dest.hostname) &&
        Number(dest.port) > 1023 &&
        redirect === "http://" + dest.hostname + ":" + dest.port + "/callback";
  if (
    !client ||
    !callback ||
    required("resource") !== resource ||
    required("response_type") !== "code" ||
    required("code_challenge_method") !== "S256" ||
    !/^[A-Za-z0-9_-]{43}$/.test(required("code_challenge")) ||
    (q.has("scope") && required("scope") !== "offline_access") ||
    q.has("claims") ||
    q.getAll("sig").length !== 1 ||
    !q.get("sig")
  )
    throw new Error("Unsupported OAuth request");
  return {
    client,
    redirect,
    state,
    offline: q.get("scope") === "offline_access",
  };
}
export function checkRedirect(
  url: string,
  issuer: string,
  flow: ReturnType<typeof parseRequest>,
  allow: boolean,
) {
  const target = new URL(url),
    params = target.searchParams;
  const same = (key: string, value: string) =>
    params.getAll(key).length === 1 && params.get(key) === value;
  if (
    target.origin + target.pathname !== flow.redirect ||
    target.username ||
    target.password ||
    target.hash ||
    !same("iss", issuer) ||
    !same("state", flow.state) ||
    (allow
      ? params.has("error") ||
        params.getAll("code").length !== 1 ||
        !params.get("code")
      : params.has("code") || !same("error", "access_denied"))
  )
    throw new Error("Invalid OAuth callback");
}
