import { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { z } from "zod";
import controller from "infra/controller";
import { gameStatusValues, moderateGameStatuses } from "models/game";
import authorization from "models/authorization";
import { NotFoundError, ValidationError } from "infra/errors";

const bulkStatusSchema = z
  .object({
    slugs: z.array(z.string()).min(1).max(100),
    status: z.enum(gameStatusValues),
    reason: z.string().min(1).max(1000).optional(),
  })
  .refine((data) => data.status === "ACTIVE" || !!data.reason, {
    message: "reason is required when moving games to PRIVATE or INACTIVE",
    path: ["reason"],
  });

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .patch(controller.canRequest("update:game:status:any"), patchHandler)
  .handler(controller.errorHandlers);

async function patchHandler(req: NextApiRequest, res: NextApiResponse) {
  const result = bulkStatusSchema.safeParse(req.body);

  if (!result.success) {
    throw new ValidationError({
      message: "Invalid bulk status update payload",
      action: "Check the fields and try again",
      context: result.error.issues,
    });
  }

  const { slugs, status, reason } = result.data;

  const { missing: missingSlugs, games: updatedGames } =
    await moderateGameStatuses(slugs, status, req.context.user.id, reason);
  if (missingSlugs.length > 0) {
    throw new NotFoundError({
      message: `The following games were not found: ${missingSlugs.join(", ")}.`,
      action: "Check the slugs and try again.",
    });
  }

  const secureOutputValues = updatedGames.map((updatedGame) =>
    authorization.filterOutput(
      req.context.user,
      "update:game:status:any",
      updatedGame,
    ),
  );

  return res.status(200).json({ games: secureOutputValues });
}
