import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { z } from "zod";
import controller from "infra/controller";
import { validOrigin } from "infra/mcp-auth";
import { disconnect, listConnections } from "models/mcp-grants";

export default createRouter<NextApiRequest, NextApiResponse>()
  .use((req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (
      req.method === "DELETE" &&
      (!validOrigin(req, true) ||
        req.headers["content-type"] !== "application/json")
    )
      return res.status(403).end();
    if (Object.keys(req.query).length) return res.status(400).end();
    return next();
  })
  .use(controller.injectAnonymousOrUser)
  .use(controller.requireAuthentication)
  .use(controller.canRequest("read:session"))
  .get(async (req, res) =>
    res.json({ connections: await listConnections(req.context.user.id) }),
  )
  .delete(async (req, res) => {
    const body = z.strictObject({ id: z.uuid() }).safeParse(req.body);
    if (!body.success) return res.status(400).end();
    return res
      .status((await disconnect(req.context.user.id, body.data.id)) ? 204 : 404)
      .end();
  })
  .handler(controller.errorHandlers);
