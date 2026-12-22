import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import controller from "infra/controller";
import wishlist from "models/wishlist";

export default createRouter<NextApiRequest, NextApiResponse>()
  .use((_req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    return next();
  })
  .use(controller.injectAnonymousOrUser)
  .use(controller.requireAuthentication)
  .get(controller.canRequest("read:wishlist"), async (req, res) =>
    res.status(200).json(await wishlist.listOwn(req.context.user, req.query)),
  )
  .handler(controller.errorHandlers);
