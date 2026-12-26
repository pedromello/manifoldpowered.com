import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { z } from "zod";
import controller from "infra/controller";
import {
  privateSelectionResponse,
  selectionInput,
  selectionParams,
  authorizeSelection,
} from "infra/selection-controller";

import { ForbiddenError } from "infra/errors";
import { broadcast } from "models/outlet_broadcast";

const confirmSchema = z
  .object({
    confirm: z.literal(true),
    revision: z.string().min(1),
    subject: z.string().max(512),
    audience: z.number().int().positive(),
  })
  .strict();

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .get(controller.canRequest("publish:store"), handle)
  .post(controller.canRequest("publish:store"), handle)
  .handler(controller.errorHandlers);

async function handle(req: NextApiRequest, res: NextApiResponse) {
  privateSelectionResponse(res);
  const outlet = await authorizeSelection(req, "publish");
  const owner = req.context.user.id!;
  if (outlet.owner_id !== owner) {
    if (req.method === "GET") return res.status(200).json({ available: false });
    throw new ForbiddenError({});
  }
  const confirmation =
    req.method === "POST" ? selectionInput(confirmSchema, req.body) : undefined;
  const preview = await broadcast(
    outlet.id,
    owner,
    selectionParams(req).selectionSlug!,
    confirmation,
  );
  return res.status(confirmation ? 202 : 200).json(preview);
}
