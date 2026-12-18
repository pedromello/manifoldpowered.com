import type { NextApiRequest, NextApiResponse } from "next";
import { createRouter } from "next-connect";
import { z } from "zod";
import { AvatarStyle } from "generated/prisma/enums";
import controller from "infra/controller";
import { ConflictError, ForbiddenError, ValidationError } from "infra/errors";
import user from "models/user";

const input = z.strictObject({ avatar_style: z.enum(AvatarStyle) });

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .use(controller.requireAuthentication)
  .patch(controller.canRequest("update:user"), updateAvatar)
  .handler(controller.errorHandlers);

async function updateAvatar(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "private, no-store");
  const { origin, host } = req.headers;
  if (
    req.headers["sec-fetch-site"] === "cross-site" ||
    (origin && (!URL.canParse(origin) || new URL(origin).host !== host))
  ) {
    throw new ForbiddenError({ message: "Invalid origin" });
  }

  const parsed = input.safeParse(req.body);
  if (
    !parsed.success ||
    Object.keys(req.query).length ||
    req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !==
      "application/json"
  ) {
    throw new ValidationError({ message: "Invalid avatar style" });
  }

  // A different account may have signed in in another tab since the editor opened.
  const expected = req.headers["x-expected-account"];
  const accountId = req.context.user.id;
  if (expected !== undefined && expected !== accountId) {
    throw new ConflictError({ message: "The signed-in account changed" });
  }
  const saved = await user.setAvatarStyle(accountId, parsed.data.avatar_style);
  return res.status(200).json(saved);
}
