import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import controller from "infra/controller";
import { loginOutlet } from "models/login_outlet";

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .get(controller.canRequest("read:public_store"), async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const after =
      typeof req.query.after === "string" ? req.query.after : undefined;
    return res.status(200).json({ outlet: await loginOutlet(req, after) });
  })
  .handler(controller.errorHandlers);
