import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import controller from "infra/controller";
import {
  itchSubmissionPage,
  presentItchPage,
  privateItchResponse,
} from "infra/itch_submission_controller";
import authorization from "models/authorization";
import { listPendingItchSubmissions } from "models/itch_submissions";

const permission = "review:itch_submission:any";
export default createRouter<NextApiRequest, NextApiResponse>()
  .use(privateItchResponse)
  .use(controller.injectAnonymousOrUser)
  .get(controller.canRequest(permission), getHandler)
  .handler(controller.errorHandlers);

async function getHandler(req: NextApiRequest, res: NextApiResponse) {
  const page = itchSubmissionPage(req.query);
  const submissions = await listPendingItchSubmissions(page);
  return res
    .status(200)
    .json(
      presentItchPage(submissions, page.page, (item) =>
        authorization.filterOutput(req.context.user, permission, item),
      ),
    );
}
