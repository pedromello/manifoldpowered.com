import { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import controller from "infra/controller";
import { gameStatusUpdateSchema, moderateGameStatuses } from "models/game";
import authorization from "models/authorization";
import { NotFoundError, ValidationError } from "infra/errors";

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .patch(controller.canRequest("update:game:status:any"), patchHandler)
  .handler(controller.errorHandlers);

async function patchHandler(req: NextApiRequest, res: NextApiResponse) {
  const result = gameStatusUpdateSchema.safeParse(req.body);

  if (!result.success) {
    throw new ValidationError({
      message: "Invalid status update payload",
      action: "Check the fields and try again",
      context: result.error.issues,
    });
  }

  const { slug } = req.query;
  const { missing, games } = await moderateGameStatuses(
    [slug as string],
    result.data.status,
    req.context.user.id,
    result.data.reason,
  );
  if (missing.length) {
    throw new NotFoundError({
      message: `The game with slug "${slug}" was not found.`,
      action: "Check if the slug is correct or if the game is still available.",
    });
  }

  const secureOutputValues = authorization.filterOutput(
    req.context.user,
    "update:game:status:any",
    games[0],
  );

  return res.status(200).json(secureOutputValues);
}
