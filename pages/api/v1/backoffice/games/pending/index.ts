import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import controller from "infra/controller";
import { ValidationError } from "infra/errors";
import { privateItchResponse } from "infra/itch_submission_controller";
import authorization from "models/authorization";
import { listPendingGames, pendingGamesQuery } from "models/pending_games";

const gamesPermission = "read:game:any";
const itchPermission = "review:itch_submission:any";

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(privateItchResponse)
  .use(controller.injectAnonymousOrUser)
  .get(controller.canRequest(gamesPermission, itchPermission), getHandler)
  .handler(controller.errorHandlers);

async function getHandler(req: NextApiRequest, res: NextApiResponse) {
  const query = pendingGamesQuery.safeParse(req.query);
  if (!query.success)
    throw new ValidationError({
      message: "Invalid query parameters",
      action: "Check the fields and try again",
      context: query.error.issues,
    });
  const actor = req.context.user;
  const { items, pagination } = await listPendingGames(query.data, {
    games: authorization.can(actor, gamesPermission),
    itch: authorization.can(actor, itchPermission),
  });
  return res.status(200).json({
    items: items.map((item) =>
      authorization.filterOutput(
        actor,
        item.kind === "game" ? gamesPermission : itchPermission,
        item,
      ),
    ),
    pagination,
  });
}
