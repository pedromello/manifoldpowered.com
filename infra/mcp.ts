import type { NextApiRequest } from "next";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import controller from "infra/controller";
import { publicCatalog } from "infra/catalog";
import { ValidationError } from "infra/errors";
import { apiOrigin, serverConfig, verifiedIdentity } from "infra/mcp-auth";
import { withPermission } from "models/mcp-grants";
import wishlist from "models/wishlist";
import { mcpPath } from "lib/mcp-policy";

const search = z.strictObject({
  q: z.string().trim().max(120).optional(),
  page: z.number().int().min(1).max(10000).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  locale: z.enum(["en", "pt-BR"]).optional(),
});
const page = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
function tool(
  name: string,
  description: string,
  schema: typeof search | typeof page,
  auth: boolean,
) {
  const securitySchemes = auth
    ? [{ type: "oauth2", scopes: [] }]
    : [{ type: "noauth" }];
  const { properties } = z.toJSONSchema(schema);
  return {
    name,
    description,
    inputSchema: {
      type: "object" as const,
      properties,
      additionalProperties: false,
    },
    annotations,
    securitySchemes,
    _meta: { securitySchemes },
  };
}
const catalogTool = tool(
  "search_games",
  "List public Manifold games, or search by title using q. No account or login required.",
  search,
  false,
);
const privateTool = tool(
  "read_wishlist",
  "Read the signed-in user's own Manifold wishlist. Only public titles, up to 50 per page. Use next_cursor for more.",
  page,
  true,
);
const failure = (text: string) => ({
  isError: true,
  content: [{ type: "text" as const, text }],
});
const result = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
});
const challenge = (metadata: string) =>
  'Bearer resource_metadata="' +
  metadata +
  '", error="invalid_token", error_description="Connect your Manifold account to read your wishlist"';

async function run(req: NextApiRequest, name: string, args: unknown) {
  if (name === "search_games") {
    const parsed = search.safeParse(args);
    if (!parsed.success) return failure("Invalid catalog filters.");
    // Never copy the bearer or a store cookie into the public operation.
    const request = {
      query: Object.fromEntries(
        Object.entries(parsed.data).map(([k, v]) => [k, String(v)]),
      ),
      headers: { ...req.headers },
      cookies: {},
    } as NextApiRequest;
    delete request.headers.authorization;
    delete request.headers.cookie;
    controller.injectAnonymousUser(request);
    const { games, pagination, currency } = await publicCatalog(request);
    return result({
      games: games.map((game) => ({
        title: game.title,
        slug: game.slug,
        display_price: game.display_price,
        catalog_offer: game.catalog_offer,
      })),
      pagination,
      currency,
    });
  }
  const config = serverConfig();
  if (name !== "read_wishlist" || !config) return failure("Tool unavailable.");
  const input = page.safeParse(args);
  if (!input.success) return failure("Invalid wishlist arguments.");
  const token = await verifiedIdentity(
    req.headers.authorization,
    config,
    "delegated",
  );
  if (!token || token.kind === "web")
    return {
      ...failure("Connect your Manifold account to view your wishlist."),
      _meta: { "mcp/www_authenticate": [challenge(config.metadata)] },
    };
  const data = await withPermission(config, token, (user) =>
    wishlist.listOwn(user, input.data),
  );
  return data
    ? result(data)
    : failure(
        "Wishlist access unavailable. Check your Manifold account and connected apps.",
      );
}

// A new stateless server for every HTTP request. Never share a caller's identity.
export async function dispatchMcp(req: NextApiRequest) {
  const server = new Server(
    { name: "manifold", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: serverConfig() ? [catalogTool, privateTool] : [catalogTool],
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    try {
      return await run(req, params.name, params.arguments ?? {});
    } catch (error) {
      return failure(
        error instanceof ValidationError
          ? "Invalid request."
          : "Manifold could not complete that request.",
      );
    }
  });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  try {
    await server.connect(transport);
    const headers = new Headers({
      "content-type": "application/json",
      accept: req.headers.accept ?? "",
    });
    const protocol = req.headers["mcp-protocol-version"];
    if (typeof protocol === "string")
      headers.set("mcp-protocol-version", protocol);
    const response = await transport.handleRequest(
      new Request(apiOrigin() + mcpPath, { method: "POST", headers }),
      { parsedBody: req.body },
    );
    return { status: response.status, body: await response.text() };
  } finally {
    await server.close();
  }
}
