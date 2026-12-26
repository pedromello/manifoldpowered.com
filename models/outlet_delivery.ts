import { prisma } from "infra/database";
import type { OutletMarketing } from "infra/outlet_marketing";
import { subscribers, suppress } from "models/outlet_alert";
import { claim, prepareDraft, recipients } from "models/outlet_broadcast";

// Only run with the pilot worker lock. Freeze both dedicated segments until
// Resend finishes resolving a broadcast (including during pilot rotation).
export async function reconcile(marketing: OutletMarketing) {
  const contacts = new Map((await marketing.list()).map((c) => [c.email, c]));
  await suppress(
    [...contacts.values()].filter((c) => c.unsubscribed).map((c) => c.email),
  );
  const pending = await prisma.outletBroadcast.findMany({
    where: { status: { in: ["submitting", "submitted"] }, completed_at: null },
  });
  for (const job of pending) {
    if (!job.provider_id)
      throw new Error("Manually reconcile pending submission");
    if (!(await marketing.sent(job.provider_id))) return;
    await prisma.outletBroadcast.update({
      where: { id: job.id },
      data: {
        status: "submitted",
        submitted_at: job.submitted_at ?? new Date(),
        completed_at: new Date(),
      },
    });
  }
  const pilots = await prisma.outletAlertPilot.findMany();
  const active = new Set<string>();
  const groups = [];
  for (const slot of [1, 2]) {
    const pilot = pilots.find((p) => p.slot === slot);
    const members = pilot ? await subscribers(prisma, pilot.store_id) : [];
    const job = pilot
      ? await prisma.outletBroadcast.findFirst({
          where: { store_id: pilot.store_id, status: "queued" },
          orderBy: { created_at: "asc" },
        })
      : null;
    const audience = job ? await recipients(prisma, job) : members;
    for (const member of members) active.add(member.email);
    groups.push({ slot, job, audience });
  }
  // Even at capacity, process removals before admitting more contacts.
  const full = new Set([...contacts.keys(), ...active]).size > 1000;
  for (const email of active) {
    if (full) break;
    if (contacts.has(email)) continue;
    const id = await marketing.create(email);
    await prisma.outletMarketingContact.create({ data: { provider_id: id } });
    contacts.set(email, { email, id, unsubscribed: false });
  }
  for (const { slot, job, audience } of groups) {
    if (full) {
      await marketing.sync(
        slot,
        audience.filter((m) => contacts.has(m.email)),
        contacts,
        false,
      );
      continue;
    }
    await marketing.sync(slot, audience, contacts, !!job);
    if (!job) continue;
    const tokens = audience.map((m) => m.token);
    const page = await prepareDraft(job, slot, tokens);
    if (!page) continue;
    const provider_id = await marketing.draft(slot, page, job.id);
    if (!(await claim(job, slot, tokens, provider_id))) {
      await marketing.discard(provider_id);
      continue;
    }
    await marketing.send(provider_id);
    await prisma.outletBroadcast.update({
      where: { id: job.id },
      data: { status: "submitted", provider_id, submitted_at: new Date() },
    });
    return;
  }
  const owned = await prisma.outletMarketingContact.findMany();
  const remote = new Map([...contacts.values()].map((c) => [c.id, c.email]));
  for (const { provider_id } of owned) {
    const email = remote.get(provider_id);
    if (email && active.has(email)) continue;
    if (!email || (await marketing.release(provider_id))) {
      await prisma.outletMarketingContact.delete({ where: { provider_id } });
    }
  }
  if (full) throw new Error("Pilot contact limit reached");
}
