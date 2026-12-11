import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { z } from "zod";
import { itchReviewInputSchema } from "contracts/itch-submissions";
import controller from "infra/controller";
import { NotFoundError } from "infra/errors";
import {
  parseItchInput,
  privateItchResponse,
} from "infra/itch_submission_controller";
import authorization from "models/authorization";
import {
  findPendingItchSubmission,
  refreshItchReviewMetadata,
  reviewItchSubmission,
} from "models/itch_submissions";

const permission = "review:itch_submission:any";
export default createRouter<NextApiRequest, NextApiResponse>()
  .use(privateItchResponse)
  .use(controller.injectAnonymousOrUser)
  .get(controller.canRequest(permission), getHandler)
  .patch(controller.canRequest(permission), patchHandler)
  .handler(controller.errorHandlers);

async function getHandler(req: NextApiRequest, res: NextApiResponse) {
  const id = parseItchInput(z.uuid(), req.query.id);
  const item = await findPendingItchSubmission(id);
  if (!item)
    throw new NotFoundError({
      message: "The pending itch.io submission was not found.",
      action: "Reload the pending games queue.",
    });
  return res
    .status(200)
    .json(authorization.filterOutput(req.context.user, permission, item));
}

async function patchHandler(req: NextApiRequest, res: NextApiResponse) {
  const id = parseItchInput(z.uuid(), req.query.id);
  const input = parseItchInput(itchReviewInputSchema, req.body);
  const result =
    input.decision === "refresh"
      ? await refreshItchReviewMetadata(id, req.context.user.id)
      : await reviewItchSubmission(id, req.context.user.id, input);
  return res
    .status(200)
    .json(authorization.filterOutput(req.context.user, permission, result));
}
