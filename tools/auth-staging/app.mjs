import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { renewalOnly, renewalScope } from "./policy.mjs";
import { verifier, ownWishlist } from "./identity.mjs";
import { serveAssets } from "./serve-assets.mjs";

const decision = z.strictObject({
  client: z.string(),
  offline: z.boolean(),
  allow: z.boolean(),
});
const metadataPath = "/.well-known/oauth-protected-resource";

export function createApp(config, store, assets, keys) {
  const { issuer, origin, resource, clients, mount = "" } = config;
  const endpoint = new URL(resource).pathname;
  const auth = verifier(config, keys);
  const scopes = clients.every(renewalOnly)
    ? [renewalScope]
    : ["openid", renewalScope];
  const app = new Hono();
  app.onError((_, c) => c.body(null, 500));
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    c.header("X-Content-Type-Options", "nosniff");
    c.header(
      "Content-Security-Policy",
      "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; default-src 'self'; connect-src 'self' " +
        new URL(issuer).origin,
    );
    if (
      c.req.header("host") !== new URL(origin).host ||
      (c.req.header("origin") !== undefined &&
        c.req.header("origin") !== origin)
    )
      return c.body(null, 403);
    await next();
  });
  app.use(
    "*",
    bodyLimit({ maxSize: 32768, onError: (c) => c.body(null, 413) }),
  );
  for (const path of [
    mount ? "/account" : "/",
    "/login",
    "/consent",
    "/account/connections",
    ...(clients.some((c) => c.kind === "local") ? ["/callback"] : []),
  ])
    app.get(mount + path, (c) => c.html(assets.html));
  serveAssets(app, assets, mount);

  const consent = config.realWishlist
    ? decision.extend({ purpose: z.literal("store-wishlist-v1") })
    : decision;
  if (config.realWishlist) app.all(mount, (c) => c.body(null, 410));
  // Only a verified Neon web identity can manage its grants.
  app.post(mount + "/permissions", async (c) => {
    if (
      c.req.header("origin") !== origin ||
      c.req.header("content-type") !== "application/json"
    )
      return c.body(null, 403);
    const web = await auth.web(c.req.header("authorization"));
    if (!web) return c.body(null, 401);
    const body = await c.req.json().catch(() => null);
    if (z.strictObject({ list: z.literal(true) }).safeParse(body).success)
      return c.json({ connections: await store.list(web) });
    const revoke = z.strictObject({ revoke: z.uuid() }).safeParse(body);
    if (revoke.success)
      return c.body(
        null,
        (await store.revoke(web, revoke.data.revoke)) ? 204 : 404,
      );
    if (z.strictObject({ prepare: z.literal(true) }).safeParse(body).success)
      return c.body(null, (await store.prepare(web)) ? 204 : 403);
    const result = consent.safeParse(body);
    if (
      !result.success ||
      !clients.some((item) => item.id === result.data.client)
    )
      return c.body(null, 400);
    const { client, allow, offline } = result.data;
    return c.body(
      null,
      (await store.decide(web, client, allow, offline)) ? 204 : 403,
    );
  });
  for (const path of mount
    ? [metadataPath + endpoint]
    : [metadataPath, metadataPath + endpoint])
    app.get(path, (c) =>
      c.json({
        resource,
        authorization_servers: [issuer],
        scopes_supported: scopes,
      }),
    );

  app.all(endpoint, async (c) => {
    const header = c.req.header("authorization");
    const token = await auth.delegated(header);
    if (!token) {
      let challenge =
        'Bearer resource_metadata="' +
        origin +
        metadataPath +
        `${endpoint}", scope="${scopes.join(" ")}"`;
      if (header) challenge += ', error="invalid_token"';
      return c.body(null, 401, { "WWW-Authenticate": challenge });
    }
    if (c.req.method !== "POST") return c.body(null, 405, { Allow: "POST" });
    const grant = await store.permitted(token);
    if (!grant) return c.body(null, 403);
    const client = clients.find((c) => c.id === token.client);
    const server = new McpServer({
      name: config.serverName ?? "manifold-staging",
      version: "0.2.0",
    });
    server.registerTool(
      "read_wishlist",
      {
        description: config.realWishlist
          ? "Ler até 50 títulos públicos da sua lista de desejos real da Manifold, dos mais recentes para os mais antigos."
          : "Ler até 50 jogos fictícios da sua própria lista de desejos.",
        inputSchema: z.strictObject({}),
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          openWorldHint: false,
        },
        _meta: {
          securitySchemes: [
            {
              type: "oauth2",
              scopes: [renewalOnly(client) ? renewalScope : "openid"],
            },
          ],
        },
      },
      async () => {
        if ((await store.permitted(token)) !== grant)
          throw new Error("Permissão indisponível.");
        const titles = config.realWishlist
          ? await store.titles(token, grant).catch(() => null)
          : (await ownWishlist(store.reader, token))?.map(
              (game) => game.game_id,
            );
        if (!titles || !(await store.recordRead(grant)))
          throw new Error("Permissão indisponível.");
        return {
          content: [{ type: "text", text: JSON.stringify(titles) }],
        };
      },
    );
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    return transport.handleRequest(c.req.raw);
  });
  return app;
}
