import { createRouter } from "next-connect";
import type { NextApiRequest, NextApiResponse } from "next";
import { desktopExchange } from "contracts/desktop/google";
import controller from "infra/controller";
import { prisma } from "infra/database";
import { loginEventContext } from "infra/product_event_context";
import authorization from "models/authorization";
import { redeemDesktopCode } from "models/desktop-login";
import session from "models/session";

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .post(controller.canRequest("create:session"), async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const input = desktopExchange.safeParse(req.body);
    if (!input.success) return res.status(400).end();
    const id = await redeemDesktopCode(input.data);
    if (!id) return res.status(401).end();
    const account = await prisma.user.findUnique({ where: { id } });
    if (
      !account ||
      !authorization.can(account, "create:session") ||
      !authorization.can(account, "read:session")
    )
      return res.status(403).end();
    const created = await session.create(account.id);
    controller.setSessionCookie(res, created.token);
    await loginEventContext(req, res, account.id);
    return res
      .status(201)
      .json(authorization.filterOutput(account, "read:session", created));
  })
  .handler(controller.errorHandlers);
