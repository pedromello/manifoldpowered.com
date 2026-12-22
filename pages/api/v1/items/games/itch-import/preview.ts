import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { itchPreviewInputSchema } from "contracts/itch-submissions";
import controller from "infra/controller";
import {
  parseItchInput,
  privateItchResponse,
} from "infra/itch_submission_controller";
import authorization from "models/authorization";
import { prepareItchPreview } from "models/itch_submissions";

const permission = "import:itch_game";
export default createRouter<NextApiRequest, NextApiResponse>()
  .use(privateItchResponse)
  .use(controller.injectAnonymousOrUser)
  .post(controller.canRequest(permission), postHandler)
  .handler(controller.errorHandlers);

async function postHandler(req: NextApiRequest, res: NextApiResponse) {
  const actor = req.context.user;
  const { project_url } = parseItchInput(itchPreviewInputSchema, req.body);
  const result = await prepareItchPreview(actor.id, project_url);
  return res
    .status(200)
    .json(authorization.filterOutput(actor, permission, result));
}
