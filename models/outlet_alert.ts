import { randomUUID } from "node:crypto";
import type { Prisma } from "generated/prisma/client";
import { prisma } from "infra/database";
import { ConflictError } from "infra/errors";
import auditLog from "models/audit_log";

type Db = Prisma.TransactionClient;

export async function setPilot(
  storeId: string,
  enabled: boolean,
  admin: string,
) {
  return prisma.$transaction(async (tx) => {
    // Two slots, shared across the whole pilot. Serialize even the first insert.
    await tx.$executeRaw`LOCK TABLE outlet_alert_pilots IN SHARE ROW EXCLUSIVE MODE`;
    const pilots = await tx.outletAlertPilot.findMany();
    if (enabled === pilots.some((p) => p.store_id === storeId))
      return { enabled };
    if (enabled) {
      const slot = [1, 2].find((n) => !pilots.some((p) => p.slot === n));
      if (!slot)
        throw new ConflictError({ message: "Both pilot slots are occupied." });
      await tx.outletAlertPilot.create({ data: { store_id: storeId, slot } });
    } else {
      await tx.outletAlertPilot.delete({ where: { store_id: storeId } });
      await tx.outletBroadcast.deleteMany({
        where: { store_id: storeId, status: "queued" },
      });
    }
    await auditLog.record(
      {
        admin_user_id: admin,
        action: "store:alert_pilot",
        target_type: "store",
        target_id: storeId,
        metadata: { enabled },
      },
      tx,
    );
    return { enabled };
  });
}

export async function alertPreference(
  userId: string,
  storeId: string,
  enabled?: boolean,
) {
  return prisma.$transaction(async (tx) => {
    const [pilot] = await tx.$queryRaw<
      { slot: number }[]
    >`SELECT slot FROM outlet_alert_pilots WHERE store_id=${storeId} FOR SHARE`;
    if (!pilot && enabled !== false) {
      if (enabled)
        throw new ConflictError({ message: "Alerts are unavailable." });
      return { available: false, enabled: false };
    }
    // Lock in the same order as the users.email trigger.
    const [account] = await tx.$queryRaw<{ suppressed: boolean }[]>`
      SELECT EXISTS(SELECT 1 FROM outlet_alert_suppressions WHERE email=lower(u.email)) AS suppressed
      FROM users u WHERE u.id=${userId} FOR SHARE OF u`;
    const [follow] = await tx.$queryRaw<
      { id: string; alert_token: string | null }[]
    >`
      SELECT id,alert_token FROM store_follows WHERE user_id=${userId} AND store_id=${storeId} FOR UPDATE`;
    if (!account || !follow || account.suppressed) {
      if (enabled)
        throw new ConflictError({ message: "Alerts are unavailable." });
      return { available: false, enabled: false };
    }
    const active = !!follow.alert_token;
    if (enabled !== undefined && active !== enabled) {
      await tx.storeFollow.update({
        where: { id: follow.id },
        data: {
          alert_token: enabled ? randomUUID() : null,
          alert_at: enabled ? new Date() : null,
        },
      });
    }
    return { available: true, enabled: enabled ?? active };
  });
}

// A capability for this one subscription only. Re-subscribing rotates the token.
export async function unsubscribe(token: string) {
  await prisma.storeFollow.updateMany({
    where: { alert_token: token },
    data: { alert_token: null, alert_at: null },
  });
}

export async function suppress(addresses: string[]) {
  if (!addresses.length) return;
  await prisma.$transaction(async (tx) => {
    await tx.outletAlertSuppression.createMany({
      data: addresses.map((email) => ({ email: email.toLowerCase() })),
      skipDuplicates: true,
    });
    await tx.$executeRaw`UPDATE store_follows f SET alert_token=NULL,alert_at=NULL
      FROM users u JOIN outlet_alert_suppressions s ON lower(u.email)=s.email
      WHERE f.user_id=u.id AND f.alert_token IS NOT NULL`;
  });
}

export type Subscriber = { email: string; token: string };
export async function subscribers(tx: Db, storeId: string) {
  return tx.$queryRaw<Subscriber[]>`
    SELECT DISTINCT ON (lower(u.email)) lower(u.email) AS email, f.alert_token AS token
    FROM store_follows f
    JOIN users u ON u.id=f.user_id
    JOIN outlet_alert_pilots p ON p.store_id=f.store_id
    JOIN stores s ON s.id=p.store_id
    LEFT JOIN outlet_alert_suppressions x ON x.email=lower(u.email)
    WHERE s.id=${storeId} AND s.status='PUBLISHED' AND s.published_revision_id IS NOT NULL
      AND f.alert_token IS NOT NULL AND x.email IS NULL AND 'read:store_follow'=ANY(u.features)
    ORDER BY lower(u.email), f.alert_at, f.id`;
}
