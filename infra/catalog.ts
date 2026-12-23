import type { NextApiRequest } from "next";
import authorization from "models/authorization";
import { ForbiddenError, ValidationError } from "infra/errors";
import game, { gameQuerySchema } from "models/game";
import storefrontPricing from "models/storefront_pricing";
import { socialPreviewRequest } from "lib/social-preview-request";

// Both transports use the storefront's visibility, locale, pricing and output rules.
export async function publicCatalog(req: NextApiRequest) {
  if (!authorization.can(req.context?.user, "read:public_game"))
    throw new ForbiddenError({});
  const result = gameQuerySchema.safeParse(req.query);

  if (!result.success) {
    throw new ValidationError({
      message: "Invalid query parameters",
      action: "Check the fields and try again",
      context: result.error.issues,
    });
  }

  const { order, sort_by, ...rest } = result.data;

  const pricingRequest = socialPreviewRequest(req);
  const { currency, gameIds, locale } =
    await storefrontPricing.idConstraintForRequest(pricingRequest);

  const { games, pagination } = await game.findAllPaginated({
    ...rest,
    order: sort_by ?? order ?? "newest",
    priceableGameIds: gameIds,
    locale,
  });

  const context = await storefrontPricing.contextFor(
    currency,
    games,
    pricingRequest,
  );

  return {
    games: storefrontPricing.filterAndPrice(req.context.user, games, context),
    pagination,
    currency,
  };
}
