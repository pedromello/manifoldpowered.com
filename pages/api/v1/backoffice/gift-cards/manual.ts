import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { manualGiftOrderRequest } from "contracts/gift-card-manual";
import controller from "infra/controller";
import { ValidationError } from "infra/errors";
import { requireSameOriginJson } from "infra/gift_card_operations_http";
import { manageManualGiftOrder } from "models/gift_card_manual";

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .use(controller.requireAuthentication)
  .post(controller.canRequest("update:gift_card:any"), async (req, res) => {
    requireSameOriginJson(req);
    res.setHeader("Cache-Control", "no-store");
    const input = manualGiftOrderRequest.safeParse(req.body);
    if (!input.success)
      throw new ValidationError({
        message: "Please check the operation details.",
      });
    return res
      .status(200)
      .json(await manageManualGiftOrder(input.data, req.context.user.id!));
  })
  .handler(controller.errorHandlers);
