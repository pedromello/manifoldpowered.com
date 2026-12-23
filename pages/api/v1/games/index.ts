import { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import controller from "infra/controller";
import { publicCatalog } from "infra/catalog";

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .get(controller.canRequest("read:public_game"), async (req, res) => {
    return res.status(200).json(await publicCatalog(req));
  })
  .handler(controller.errorHandlers);
