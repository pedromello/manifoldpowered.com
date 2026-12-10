import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { z } from "zod";
import controller from "infra/controller";
import authorization from "models/authorization";
import operations from "models/gift_card_operations";
import { assertGiftCardSandbox } from "infra/gift_card_provider";
import { ValidationError } from "infra/errors";

const orderQuery = z.object({
  status: z.enum(["open", "all"]).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10000).optional(),
});

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .use(controller.requireAuthentication)
  .get(controller.canRequest("read:gift_card:any"), async (req, res) => {
    assertGiftCardSandbox();
    const query = orderQuery.safeParse(req.query);
    if (!query.success)
      throw new ValidationError({ message: "Please check the order filters." });
    res.setHeader("Cache-Control", "no-store");
    return res
      .status(200)
      .json(
        authorization.filterOutput(
          req.context.user,
          "read:gift_card:any",
          await operations.summary(query.data),
        ),
      );
  })
  .handler(controller.errorHandlers);
