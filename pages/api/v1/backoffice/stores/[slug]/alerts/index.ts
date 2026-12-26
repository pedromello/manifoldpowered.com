import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { z } from "zod";
import controller from "infra/controller";
import {
  privateSelectionResponse,
  selectionInput,
  selectionParams,
} from "infra/selection-controller";

import { prisma } from "infra/database";
import { setPilot } from "models/outlet_alert";
import store from "models/store";

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .get(controller.canRequest("read:store:any"), handle)
  .put(controller.canRequest("manage:outlet_alert_pilot"), handle)
  .handler(controller.errorHandlers);

async function handle(req: NextApiRequest, res: NextApiResponse) {
  privateSelectionResponse(res);
  const outlet = await store.findOneBySlug(selectionParams(req).slug);
  if (req.method === "GET") {
    const pilot = await prisma.outletAlertPilot.findUnique({
      where: { store_id: outlet.id },
    });
    return res.status(200).json({ enabled: !!pilot });
  }
  const { enabled } = selectionInput(
    z.object({ enabled: z.boolean() }).strict(),
    req.body,
  );
  return res
    .status(200)
    .json(await setPilot(outlet.id, enabled, req.context.user.id!));
}
