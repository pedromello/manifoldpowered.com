import type { Prisma } from "generated/prisma/client";
import { prisma } from "infra/database";

type DomainReader = Pick<Prisma.TransactionClient, "selectionLinkDomain">;

async function readDomains(db: DomainReader): Promise<string[]> {
  const rows = await db.selectionLinkDomain.findMany({
    orderBy: { hostname: "asc" },
    select: { hostname: true },
  });
  return rows.map(({ hostname }) => hostname);
}

export function listSelectionLinkDomains(): Promise<string[]> {
  return readDomains(prisma);
}

export function changeSelectionLinkDomain(
  hostname: string,
  action: "add" | "remove",
  actorId: string,
): Promise<string[]> {
  return prisma.$transaction(async (tx) => {
    const { count } =
      action === "add"
        ? await tx.selectionLinkDomain.createMany({
            data: { hostname },
            skipDuplicates: true,
          })
        : await tx.selectionLinkDomain.deleteMany({ where: { hostname } });

    if (count > 0)
      await tx.adminActionLog.create({
        data: {
          admin_user_id: actorId,
          action:
            action === "add"
              ? "selection_link_domain:add"
              : "selection_link_domain:remove",
          target_type: "selection_link_domain",
          target_id: hostname,
        },
      });

    return readDomains(tx);
  });
}
