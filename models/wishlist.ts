import { prisma } from "infra/database";
import { recordDomainEvent } from "models/product_event";
import type { ProductEventContext } from "infra/product_event_context";
import gameModel, { PUBLIC_GAME_STATUSES } from "models/game";
import authorization from "models/authorization";
import { Prisma, type User } from "generated/prisma/client";
import { ForbiddenError, NotFoundError, ValidationError } from "infra/errors";
import { z } from "zod";

async function add(
  userId: string,
  slug: string,
  context?: ProductEventContext,
) {
  const game = await gameModel.findOnePublicBySlug(slug);

  if (!game) {
    throw new NotFoundError({
      message: `The game with slug "${slug}" was not found.`,
      action: "Check if the slug is correct.",
    });
  }

  await prisma.$transaction(async (tx) => {
    const created = await tx.wishlistItem.createManyAndReturn({
      data: [{ user_id: userId, game_id: game.id }],
      skipDuplicates: true,
      select: { id: true },
    });
    if (created[0])
      await recordDomainEvent(tx, {
        name: "game_wishlisted",
        relation_id: created[0].id,
        user_id: userId,
        game_id: game.id,
        context,
      });
  });
}

async function remove(
  userId: string,
  slug: string,
  context?: ProductEventContext,
) {
  const game = await gameModel.findOnePublicBySlug(slug);

  if (!game) {
    throw new NotFoundError({
      message: `The game with slug "${slug}" was not found.`,
      action: "Check if the slug is correct.",
    });
  }

  await prisma.$transaction(async (tx) => {
    const removed = await tx.$queryRaw<Array<{ id: string }>>`
      DELETE FROM wishlist_items WHERE user_id = ${userId} AND game_id = ${game.id} RETURNING id
    `;
    if (removed[0])
      await recordDomainEvent(tx, {
        name: "game_unwishlisted",
        relation_id: removed[0].id,
        user_id: userId,
        game_id: game.id,
        context,
      });
  });
}

async function getCountsAndStatus(userId: string | undefined, slug: string) {
  const game = await gameModel.findOnePublicBySlug(slug);

  if (!game) {
    throw new NotFoundError({
      message: `The game with slug "${slug}" was not found.`,
      action: "Check if the slug is correct.",
    });
  }

  const count = await prisma.wishlistItem.count({
    where: {
      game_id: game.id,
    },
  });

  let isWishlisted = false;
  if (userId) {
    const userWishlist = await prisma.wishlistItem.findUnique({
      where: {
        user_id_game_id: {
          user_id: userId,
          game_id: game.id,
        },
      },
    });
    isWishlisted = !!userWishlist;
  }

  return {
    count,
    is_wishlisted: isWishlisted,
  };
}

export const wishlistPage = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(50),
});
export function canList(account: Partial<User> | undefined) {
  return (
    !!account?.id &&
    authorization.can(account, "create:session") &&
    authorization.can(account, "read:wishlist")
  );
}

// The per-game counter is public. Reading a list always requires its active owner.
async function listOwn(account: Partial<User>, input: unknown) {
  if (!canList(account)) throw new ForbiddenError({});
  const parsed = wishlistPage.safeParse(input);
  if (!parsed.success)
    throw new ValidationError({ message: "Invalid wishlist page." });
  const { cursor, limit } = parsed.data;
  const userId = account.id!;
  const anchor = cursor
    ? await prisma.wishlistItem.findFirst({
        where: { user_id: userId, id: cursor },
        select: { id: true, added_at: true },
      })
    : null;
  if (cursor && !anchor)
    throw new ValidationError({ message: "Invalid wishlist cursor." });
  const boundary = anchor
    ? Prisma.sql`AND (w.added_at,w.id)<(${anchor.added_at},${anchor.id})`
    : Prisma.empty;
  const rows = await prisma.$queryRaw<Array<{ id: string; title: string }>>`
    SELECT w.id, g.title
    FROM wishlist_items AS w JOIN games AS g ON g.id=w.game_id
    WHERE w.user_id=${userId} AND g.status::text IN (${Prisma.join(PUBLIC_GAME_STATUSES)})
    ${boundary}
    ORDER BY w.added_at DESC,w.id DESC LIMIT ${limit + 1}
  `;
  return {
    titles: rows.slice(0, limit).map((row) => row.title),
    next_cursor: rows.length > limit ? rows[limit - 1].id : null,
  };
}

const wishlist = {
  listOwn,
  add,
  remove,
  getCountsAndStatus,
};

export default wishlist;
