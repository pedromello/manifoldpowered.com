import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { z } from "zod";
import controller from "infra/controller";
import {
  privateSelectionResponse,
  selectionInput,
  selectionParams,
} from "infra/selection-controller";

import { alertPreference } from "models/outlet_alert";
import store from "models/store";

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .use(controller.requireAuthentication)
  .get(controller.canRequest("read:store_follow"), handle)
  .put(controller.canRequest("create:store_follow"), handle)
  .handler(controller.errorHandlers);

async function handle(req: NextApiRequest, res: NextApiResponse) {
  privateSelectionResponse(res);
  const outlet = await store.findOnePublishedBySlug(selectionParams(req).slug);
  const enabled =
    req.method === "PUT"
      ? selectionInput(z.object({ enabled: z.boolean() }).strict(), req.body)
          .enabled
      : undefined;
  return res
    .status(200)
    .json(await alertPreference(req.context.user.id!, outlet.id, enabled));
}
