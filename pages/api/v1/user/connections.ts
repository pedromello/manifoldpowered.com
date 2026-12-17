import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { DatabaseSync } from "node:sqlite";
import { isAbsolute } from "node:path";
import { existsSync } from "node:fs";
import { z } from "zod";
import controller from "infra/controller";
import { prisma } from "infra/database";
import { connectionStore } from "models/mcp_connections.mjs";

const removal = z.strictObject({ id: z.uuid() });
export default createRouter<NextApiRequest, NextApiResponse>()
  .use((req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (
      process.env.NEXT_PUBLIC_MCP_STAGING !== "1" ||
      process.env.VERCEL_ENV === "production"
    )
      return res.status(404).end();
    if (
      req.method === "DELETE" &&
      (!process.env.MCP_ACCOUNT_ORIGIN ||
        req.headers.origin !== process.env.MCP_ACCOUNT_ORIGIN ||
        req.headers["content-type"] !== "application/json")
    )
      return res.status(403).end();
    return next();
  })
  .use(controller.injectAnonymousOrUser)
  .use(controller.requireAuthentication)
  .use(controller.canRequest("read:session"))
  .get(handle)
  .delete(handle)
  .handler(controller.errorHandlers);

async function handle(req: NextApiRequest, res: NextApiResponse) {
  const issuer = process.env.MCP_TEST_ISSUER || process.env.STAGING_ISSUER;
  const resource =
    (process.env.MCP_TEST_ORIGIN || "http://localhost:47827") + "/mcp";
  const file = process.env.MCP_GRANTS_DB;
  if (!issuer || !file || !isAbsolute(file) || !existsSync(file))
    return res.status(503).end();
  const remove = req.method === "DELETE";
  const input = remove ? removal.safeParse(req.body) : null;
  if (Object.keys(req.query).length || (input && !input.success))
    return res.status(400).end();

  // Read the MAN-28 mapping, including in a checkout whose Prisma client predates it.
  // Never infer a relationship from an email address or from a supplied account ID.
  const origin = new URL(issuer).origin;
  const [web] = await prisma.$queryRaw<
    Array<{ issuer: string; subject: string }>
  >`
    SELECT issuer, subject FROM neon_identities
    WHERE user_id=${req.context.user.id} AND issuer=${origin} LIMIT 1`;
  if (!web)
    return remove ? res.status(404).end() : res.json({ connections: [] });

  const db = new DatabaseSync(file, { readOnly: !remove });
  try {
    const connections = connectionStore(db, { issuer, resource });
    if (!remove) return res.json({ connections: connections.list(web) });
    return res.status(connections.revoke(web, input.data.id) ? 204 : 404).end();
  } finally {
    db.close();
  }
}
