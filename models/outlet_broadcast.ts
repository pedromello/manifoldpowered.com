import type { Prisma, OutletBroadcast } from "generated/prisma/client";
import type { AlertConfirmation, AlertPreview } from "contracts/outlet-alerts";
import { selectionPath } from "contracts/outlet-selections";
import { prisma } from "infra/database";
import { ConflictError, ForbiddenError } from "infra/errors";
import storeSelection from "models/store_selection";
import { subscribers } from "models/outlet_alert";

type Db = Prisma.TransactionClient;
const stale = () =>
  new ConflictError({
    message: "Review the current selection and audience before confirming.",
  });

async function weekStart(tx: Db) {
  const [row] = await tx.$queryRaw<{ week: Date }[]>`
    SELECT date_trunc('week',clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date AS week`;
  return row.week;
}

async function published(tx: Db, storeId: string, owner: string, slug: string) {
  const outlet = await tx.store.findUnique({ where: { id: storeId } });
  if (!outlet || outlet.owner_id !== owner) throw new ForbiddenError({});
  if (outlet.status !== "PUBLISHED" || !outlet.published_revision_id) return;
  const revision = await tx.storeRevision.findFirst({
    where: { id: outlet.published_revision_id, store_id: storeId },
    select: { name: true },
  });
  const row = await storeSelection.findDraft(storeId, slug, tx);
  if (!revision || row.status !== "PUBLISHED" || !row.published_revision_id)
    return;
  const snapshot = await storeSelection.publicSnapshot(row, tx);
  const subject = `${revision.name} publicou uma seleção · ${snapshot.title}`
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return {
    selection_id: row.id,
    revision: row.published_revision_id,
    subject,
    path: selectionPath(outlet.slug, row.slug),
    title: snapshot.title,
    description: snapshot.description,
    outlet: revision.name,
  };
}

export async function broadcast(
  storeId: string,
  owner: string,
  slug: string,
  confirmation?: AlertConfirmation,
): Promise<AlertPreview> {
  return prisma.$transaction(async (tx) => {
    // Serialize confirmations for the same outlet, including different selections.
    const [pilot] = await tx.$queryRaw<
      { slot: number }[]
    >`SELECT slot FROM outlet_alert_pilots WHERE store_id=${storeId} FOR UPDATE`;
    const page = pilot && (await published(tx, storeId, owner, slug));
    if (!page) {
      if (confirmation) throw stale();
      return { available: false } as const;
    }
    const week = await weekStart(tx);
    const jobs = await tx.outletBroadcast.findMany({
      where: {
        store_id: storeId,
        OR: [{ selection_id: page.selection_id }, { week }],
      },
      select: { week: true, slot: true, selection_id: true, status: true },
    });
    const slots = [1, 2].filter(
      (slot) => !jobs.some((j) => j.slot === slot && +j.week === +week),
    );
    const prior = jobs.find((j) => j.selection_id === page.selection_id)
      ?.status as "queued" | "submitting" | "submitted" | undefined;
    const members = await subscribers(tx, storeId);
    const preview: AlertPreview = {
      available: true,
      revision: page.revision,
      subject: page.subject,
      path: page.path,
      title: page.title,
      description: page.description,
      outlet: page.outlet,
      audience: members.length,
      remaining: slots.length,
      status:
        prior ??
        (!slots.length ? "limit" : !members.length ? "empty" : "ready"),
    };
    if (!confirmation) return preview;
    if (
      preview.status !== "ready" ||
      confirmation.confirm !== true ||
      confirmation.revision !== page.revision ||
      confirmation.subject !== preview.subject ||
      confirmation.audience !== preview.audience
    )
      throw stale();
    await tx.outletBroadcast.create({
      data: {
        owner_id: owner,
        store_id: storeId,
        week,
        slot: slots[0],
        selection_id: page.selection_id,
        revision_id: page.revision,
        audience: members.map((m) => m.token),
        subject: page.subject,
        path: page.path,
      },
    });
    return {
      ...preview,
      status: "queued" as const,
      remaining: slots.length - 1,
    };
  });
}

// An opt-in after confirmation (including re-subscribing) cannot join this send.
export async function recipients(tx: Db, job: OutletBroadcast) {
  const tokens = new Set(job.audience);
  return (await subscribers(tx, job.store_id)).filter((m) =>
    tokens.has(m.token),
  );
}

// Recheck after preparing a remote draft. Only the final transaction can
// authorize a send, with the remote ID already durable before the HTTP call.
export function prepareDraft(
  job: OutletBroadcast,
  slot: number,
  tokens: string[],
) {
  return validateCampaign(job, slot, tokens, null);
}

export function claim(
  job: OutletBroadcast,
  slot: number,
  tokens: string[],
  providerId: string,
) {
  return validateCampaign(job, slot, tokens, providerId);
}

async function validateCampaign(
  job: OutletBroadcast,
  slot: number,
  syncedTokens: string[],
  providerId: string | null,
) {
  return prisma.$transaction(async (tx) => {
    const [pilot] = await tx.$queryRaw<
      { slot: number }[]
    >`SELECT slot FROM outlet_alert_pilots WHERE store_id=${job.store_id} FOR UPDATE`;
    if (
      pilot?.slot !== slot ||
      !(await tx.outletBroadcast.findFirst({
        where: { id: job.id, status: "queued" },
      }))
    )
      return false;
    const row = await tx.storeSelection.findUnique({
      where: { id: job.selection_id },
    });
    const outlet = await tx.store.findUnique({ where: { id: job.store_id } });
    const page =
      row &&
      outlet?.owner_id === job.owner_id &&
      (await published(tx, job.store_id, job.owner_id, row.slug));
    const current = await recipients(tx, job);
    if (
      !page ||
      page.selection_id !== job.selection_id ||
      page.revision !== job.revision_id ||
      page.subject !== job.subject ||
      page.path !== job.path ||
      !current.length ||
      +(await weekStart(tx)) !== +job.week
    ) {
      await tx.outletBroadcast.delete({ where: { id: job.id } });
      return false;
    }
    if (
      current.length !== syncedTokens.length ||
      current.some((m, i) => m.token !== syncedTokens[i])
    )
      return false;
    if (providerId !== null)
      await tx.outletBroadcast.update({
        where: { id: job.id },
        data: { status: "submitting", provider_id: providerId, audience: [] },
      });
    return page;
  });
}
