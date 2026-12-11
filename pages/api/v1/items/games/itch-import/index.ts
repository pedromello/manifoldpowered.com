import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { z } from "zod";
import { itchSubmissionInputSchema } from "contracts/itch-submissions";
import controller from "infra/controller";
import {
  itchSubmissionPage,
  parseItchInput,
  presentItchPage,
  privateItchResponse,
} from "infra/itch_submission_controller";
import authorization from "models/authorization";
import {
  findOwnItchReceipt,
  listOwnItchSubmissions,
  submitItchProject,
} from "models/itch_submissions";

const permission = "import:itch_game";
export default createRouter<NextApiRequest, NextApiResponse>()
  .use(privateItchResponse)
  .use(controller.injectAnonymousOrUser)
  .get(controller.canRequest(permission), getHandler)
  .post(controller.canRequest(permission), postHandler)
  .handler(controller.errorHandlers);

async function getHandler(req: NextApiRequest, res: NextApiResponse) {
  const actor = req.context.user;
  if (req.query.receipt_id !== undefined) {
    const id = parseItchInput(z.uuid(), req.query.receipt_id);
    const receipt = await findOwnItchReceipt(actor.id, id);
    return res.status(200).json({
      submissions: receipt
        ? [authorization.filterOutput(actor, permission, receipt)]
        : [],
    });
  }
  const page = itchSubmissionPage(req.query);
  const receipts = await listOwnItchSubmissions(actor.id, page);
  return res
    .status(200)
    .json(
      presentItchPage(receipts, page.page, (receipt) =>
        authorization.filterOutput(actor, permission, receipt),
      ),
    );
}

async function postHandler(req: NextApiRequest, res: NextApiResponse) {
  const actor = req.context.user;
  const input = parseItchInput(itchSubmissionInputSchema, req.body);
  const { created, receipt } = await submitItchProject(actor.id, input);
  return res
    .status(created ? 201 : 200)
    .json(authorization.filterOutput(actor, permission, receipt));
}
