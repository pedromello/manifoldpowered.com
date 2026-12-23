import { afterAll, beforeEach, expect, test } from "@jest/globals";
import { randomUUID } from "node:crypto";
import { prisma, clearDatabaseRows } from "infra/database";
import { ConflictError, ForbiddenError } from "infra/errors";
import { OutletMarketing, renderAlert } from "infra/outlet_marketing";
import { reconcile } from "models/outlet_delivery";
import {
  alertPreference,
  setPilot,
  unsubscribe,
  suppress,
  subscribers,
} from "models/outlet_alert";
import { broadcast, claim, recipients } from "models/outlet_broadcast";
import type { AlertConfirmation } from "contracts/outlet-alerts";

beforeEach(async () => {
  await clearDatabaseRows();
});
afterAll(async () => {
  await prisma.$disconnect();
});
const owner = randomUUID();
async function account() {
  return prisma.user.create({
    data: {
      username: randomUUID().slice(0, 18),
      email: randomUUID() + "@example.test",
      features: ["read:store_follow"],
    },
  });
}
async function fixture(slug = "arcade") {
  const store = await prisma.store.create({
    data: {
      owner_id: owner,
      name: "Unpublished",
      slug,
      status: "PUBLISHED",
      catalog_mode: "ALL",
      published_at: new Date(),
      published_revision_id: randomUUID(),
    },
  });
  await prisma.storeRevision.create({
    data: {
      id: store.published_revision_id!,
      store_id: store.id,
      actor_user_id: owner,
      revision: 1,
      source_draft_revision: 1,
      name: "Arcade",
      catalog_mode: "LEGACY_ALL",
      tag_filters: [],
      game_overrides: [],
      featured_games: [],
      presentation: {},
    },
  });
  await setPilot(store.id, true, owner);
  return store.id;
}
async function subscribe(id: string, user: string) {
  await prisma.storeFollow.create({ data: { store_id: id, user_id: user } });
  await alertPreference(user, id, true);
}
async function selection(id: string, slug = "games") {
  const row = await prisma.storeSelection.create({
    data: {
      store_id: id,
      slug,
      title: "Private",
      published_revision_id: randomUUID(),
      published_revision: 1,
      published_at: new Date(),
      status: "PUBLISHED",
    },
  });
  await prisma.storeSelectionRevision.create({
    data: {
      id: row.published_revision_id!,
      selection_id: row.id,
      actor_user_id: owner,
      revision: 1,
      source_draft_revision: 1,
      snapshot: { title: "Games", game_ids: [] },
    },
  });
  return row;
}
async function review(id: string, slug = "games"): Promise<AlertConfirmation> {
  const preview = await broadcast(id, owner, slug);
  if (!preview.available) throw new Error();
  return {
    confirm: true,
    subject: preview.subject,
    revision: preview.revision,
    audience: preview.audience,
  };
}

test("only followers opt in, old links expire, a new follow starts muted and a mailbox change clears consent", async () => {
  const id = await fixture(),
    user = await account();
  await expect(alertPreference(user.id, id, true)).rejects.toThrow(
    ConflictError,
  );
  await subscribe(id, user.id);
  const [first] = await subscribers(prisma, id);
  await alertPreference(user.id, id, false);
  expect(await prisma.storeFollow.count()).toBe(1);
  expect(await subscribers(prisma, id)).toHaveLength(0);
  await alertPreference(user.id, id, true);
  await unsubscribe(first.token);
  expect(await subscribers(prisma, id)).toHaveLength(1);
  await prisma.storeFollow.deleteMany();
  await prisma.storeFollow.create({ data: { store_id: id, user_id: user.id } });
  expect(await alertPreference(user.id, id)).toEqual({
    available: true,
    enabled: false,
  });
  await alertPreference(user.id, id, true);
  for (const email of ["new@example.test", user.email]) {
    await prisma.user.update({ where: { id: user.id }, data: { email } });
  }
  expect(await subscribers(prisma, id)).toHaveLength(0);
});

test("one outlet unsubscribe preserves other subscriptions, global opt-out persists", async () => {
  const a = await fixture(),
    b = await fixture("other"),
    user = await account();
  await expect(setPilot("third", true, owner)).rejects.toThrow(ConflictError);
  await subscribe(a, user.id);
  await subscribe(b, user.id);
  await unsubscribe((await subscribers(prisma, a))[0].token);
  expect(await subscribers(prisma, a)).toHaveLength(0);
  expect(await subscribers(prisma, b)).toHaveLength(1);
  await suppress([user.email]);
  expect(await subscribers(prisma, b)).toHaveLength(0);
  await expect(alertPreference(user.id, a, true)).rejects.toThrow(
    ConflictError,
  );
});

test("only the owner can confirm a public snapshot with a current nonempty audience", async () => {
  const id = await fixture();
  const row = await selection(id);
  await expect(broadcast(id, "member", row.slug)).rejects.toThrow(
    ForbiddenError,
  );
  expect(await broadcast(id, owner, row.slug)).toMatchObject({
    status: "empty",
    remaining: 2,
    subject: "Arcade publicou uma seleção · Games",
  });
  const empty = await review(id);
  await expect(broadcast(id, owner, row.slug, empty)).rejects.toThrow(
    ConflictError,
  );
  await subscribe(id, (await account()).id);
  await expect(broadcast(id, owner, row.slug, empty)).rejects.toThrow(
    ConflictError,
  );
  const input = await review(id);
  await expect(
    broadcast(id, owner, row.slug, { ...input, revision: "stale" }),
  ).rejects.toThrow(ConflictError);
  expect(await prisma.outletBroadcast.count()).toBe(0);
});

test("concurrent confirmations reserve at most two slots and one per selection", async () => {
  const id = await fixture();
  await subscribe(id, (await account()).id);
  const slugs = ["one", "two", "three"];
  for (const slug of slugs) await selection(id, slug);
  const inputs: AlertConfirmation[] = [];
  for (const slug of slugs) inputs.push(await review(id, slug));

  // Hold each test connection until the whole pool is ready. On Windows
  // starting one backend can outlast another connection's idle timeout.
  const ready = Promise.withResolvers<void>();
  let connected = 0;
  try {
    await Promise.all(
      Array.from({ length: 4 }, () =>
        prisma.$transaction(
          async () => {
            if (++connected === 4) ready.resolve();
            await ready.promise;
          },
          { maxWait: 90000, timeout: 120000 },
        ),
      ),
    );
  } finally {
    ready.resolve();
  }
  const attempts = await Promise.allSettled(
    [0, 0, 1, 2].map((i) => broadcast(id, owner, slugs[i], inputs[i])),
  );
  expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(2);
  for (const result of attempts) {
    if (result.status === "rejected")
      expect(result.reason).toBeInstanceOf(ConflictError);
  }
  expect(await prisma.outletBroadcast.count()).toBe(2);
  expect(await broadcast(id, owner, "three")).toMatchObject({ remaining: 0 });
});

test("the worker drops stale recipients, excludes late signups, and never claims twice", async () => {
  const id = await fixture(),
    user = await account();
  await selection(id);
  await subscribe(id, user.id);
  await subscribe(id, (await account()).id);
  await broadcast(id, owner, "games", await review(id));
  const job = await prisma.outletBroadcast.findFirstOrThrow();
  await alertPreference(user.id, id, false);
  await subscribe(id, (await account()).id);
  expect(await claim(job, 1, job.audience, randomUUID())).toBe(false);
  const current = await recipients(prisma, job);
  expect(current).toHaveLength(1);
  expect(await claim(job, 1, [current[0].token], randomUUID())).toMatchObject({
    title: "Games",
  });
  expect(await claim(job, 1, [current[0].token], randomUUID())).toBe(false);
  await expect(broadcast(id, owner, "games", await review(id))).rejects.toThrow(
    ConflictError,
  );
});

test("withdrawal or disabling cancels an unsubmitted alert and releases the slot", async () => {
  const id = await fixture();
  await subscribe(id, (await account()).id);
  const row = await selection(id);
  await broadcast(id, owner, "games", await review(id));
  const job = await prisma.outletBroadcast.findFirstOrThrow();
  await prisma.storeSelection.update({
    where: { id: row.id },
    data: { status: "DRAFT", published_at: null, published_revision_id: null },
  });
  expect(await claim(job, 1, job.audience, randomUUID())).toBe(false);
  await selection(id, "new");
  await broadcast(id, owner, "new", await review(id, "new"));
  await setPilot(id, false, owner);
  expect(await prisma.outletBroadcast.count()).toBe(0);
  expect(await subscribers(prisma, id)).toHaveLength(0);
});

test("only the confirmed segment receives a Broadcast and ambiguous sends are not retried", async () => {
  const id = await fixture(),
    user = await account();
  await selection(id);
  await subscribe(id, user.id);
  await broadcast(id, owner, "games", await review(id));
  const segments: [string, string] = [randomUUID(), randomUUID()];
  const remote = { id: randomUUID(), email: user.email, unsubscribed: false };
  const list = (data: unknown[]) => ({ data, has_more: false });
  let present = false;
  const provider = randomUUID();
  let delivered = false;
  let sent = 0;
  let properties = {};
  const client = new OutletMarketing(
    async (path, method, body) => {
      if (path === "/contacts?limit=100") return list([remote]);
      if (path === "/segments/" + segments[0] + "/contacts?limit=100")
        return list(present ? [remote] : []);
      if (
        path === "/contacts/" + remote.id + "/segments/" + segments[0] &&
        method === "POST"
      ) {
        present = true;
        return {};
      }
      if (path === "/contacts/" + remote.id && method === "PATCH") {
        properties = body;
        return {};
      }
      if (path === "/broadcasts" && method === "POST") {
        expect(body).toMatchObject({
          segment_id: segments[0],
          send: false,
          subject: "Arcade publicou uma seleção · Games",
          html: expect.stringContaining(
            "unsubscribe#{{{contact.manifold_alert_1}}}",
          ),
        });
        return { id: provider };
      }
      if (path === "/broadcasts/" + provider + "/send" && method === "POST") {
        sent++;
        expect(await prisma.outletBroadcast.findFirst()).toMatchObject({
          provider_id: provider,
          status: "submitting",
        });
        throw new Error("timeout");
      }
      if (path === "/broadcasts/" + provider)
        return { status: delivered ? "sent" : "sending" };
      if (path === "/segments/" + segments[1] + "/contacts?limit=100")
        return list([]);
      throw new Error("Unexpected marketing request");
    },
    segments,
    "hello@example.test",
  );
  await expect(reconcile(client)).rejects.toThrow("timeout");
  expect(properties).toEqual({
    properties: { manifold_alert_1: (await subscribers(prisma, id))[0].token },
  });
  await reconcile(client);
  expect(
    (await prisma.outletBroadcast.findFirstOrThrow()).completed_at,
  ).toBeNull();
  delivered = true;
  await reconcile(client);
  expect(await prisma.outletBroadcast.findFirst()).toMatchObject({
    status: "submitted",
    provider_id: provider,
    completed_at: expect.any(Date),
  });
  expect(sent).toBe(1);
});

test("an opt-out while Resend creates the draft prevents submission and frees the slot", async () => {
  const id = await fixture();
  const user = await account();
  await selection(id);
  await subscribe(id, user.id);
  await broadcast(id, owner, "games", await review(id));
  const segments: [string, string] = [randomUUID(), randomUUID()];
  const remote = { id: randomUUID(), email: user.email, unsubscribed: false };
  const draft = randomUUID();
  let discarded = false;
  const client = new OutletMarketing(
    async (path, method) => {
      if (
        path === "/contacts?limit=100" ||
        path === "/segments/" + segments[0] + "/contacts?limit=100"
      )
        return { data: [remote], has_more: false };
      if (path === "/segments/" + segments[1] + "/contacts?limit=100")
        return { data: [], has_more: false };
      if (path === "/contacts/" + remote.id && method === "PATCH") return {};
      if (path === "/broadcasts" && method === "POST") {
        await alertPreference(user.id, id, false);
        return { id: draft };
      }
      if (path === "/broadcasts/" + draft && method === "DELETE") {
        discarded = true;
        return {};
      }
      throw new Error("Unexpected marketing request");
    },
    segments,
    "hello@example.test",
  );
  await reconcile(client);
  expect(discarded).toBe(true);
  expect(await prisma.outletBroadcast.count()).toBe(0);
  expect(await broadcast(id, owner, "games")).toMatchObject({
    remaining: 2,
    status: "empty",
  });
});

test("a global unsubscribe is imported before resolving the queued list and never reversed", async () => {
  const id = await fixture(),
    user = await account();
  await selection(id);
  await subscribe(id, user.id);
  await broadcast(id, owner, "games", await review(id));
  const remote = { id: randomUUID(), email: user.email, unsubscribed: true };
  const segments: [string, string] = [randomUUID(), randomUUID()];
  const client = new OutletMarketing(
    async (path, method) => {
      expect(method).toBeUndefined();
      return {
        data: path.startsWith("/contacts?") ? [remote] : [],
        has_more: false,
      };
    },
    segments,
    "hello@example.test",
  );
  await reconcile(client);
  expect(await subscribers(prisma, id)).toHaveLength(0);
  expect(await prisma.outletBroadcast.count()).toBe(0);
});

test("template escapes creator HTML and placeholders, includes both unsubscribe scopes", () => {
  const html = renderAlert(
    {
      title: "<b>Games</b>",
      subject: "Games",
      outlet: "A & B",
      description: "{{{contact.email}}}",
      path: "/store/arcade/selections/games",
    },
    2,
  );
  expect(html).toContain("&lt;b&gt;Games&lt;/b&gt;");
  expect(html).not.toContain("{{{contact.email}}}");
  expect(html).toContain("{{{RESEND_UNSUBSCRIBE_URL}}}");
  expect(html).toContain("{{{contact.manifold_alert_2}}}");
  expect(html).toContain("/pt-BR/outlet-alerts/unsubscribe#");
  expect(html).toContain(
    "https://manifoldpowered.com/store/arcade/selections/games",
  );
});

test("a successful submission is recorded once, then the last opt-out releases only a pilot-owned contact", async () => {
  const id = await fixture(),
    user = await account();
  await selection(id);
  await subscribe(id, user.id);
  await broadcast(id, owner, "games", await review(id));
  const segments: [string, string] = [randomUUID(), randomUUID()];
  const contact = { id: randomUUID(), email: user.email, unsubscribed: false };
  const external = {
    id: randomUUID(),
    email: "other@example.test",
    unsubscribed: false,
  };
  const provider = randomUUID();
  let sends = 0;
  let present = false,
    created = false,
    removed = false;
  const list = (data: unknown[]) => ({ data, has_more: false });
  const client = new OutletMarketing(
    async (path, method) => {
      if (path === "/contacts?limit=100")
        return list(created ? [contact, external] : [external]);
      if (path === "/contacts" && method === "POST") {
        created = true;
        return { id: contact.id };
      }
      if (path === "/segments/" + segments[0] + "/contacts?limit=100")
        return list(present ? [contact] : []);
      if (path === "/segments/" + segments[1] + "/contacts?limit=100")
        return list([]);
      if (path === "/contacts/" + contact.id + "/segments/" + segments[0]) {
        present = method === "POST";
        return {};
      }
      if (path === "/contacts/" + contact.id && method === "PATCH") return {};
      if (path === "/contacts/" + contact.id + "/segments") return list([]);
      if (path === "/contacts/" + contact.id && method === "DELETE") {
        removed = true;
        return {};
      }
      if (path === "/broadcasts" && method === "POST") return { id: provider };
      if (path === "/broadcasts/" + provider + "/send" && method === "POST") {
        sends++;
        return { id: provider };
      }
      if (path === "/broadcasts/" + provider) return { status: "sent" };
      throw new Error("Unexpected marketing request");
    },
    segments,
    "hello@example.test",
  );
  await reconcile(client);
  expect(await prisma.outletBroadcast.findFirst()).toMatchObject({
    provider_id: provider,
    status: "submitted",
  });
  await alertPreference(user.id, id, false);
  await reconcile(client);
  expect(sends).toBe(1);
  expect(removed).toBe(true);
  expect(present).toBe(false);
});

test("an expired reservation does not consume the new week or send a stale message", async () => {
  const id = await fixture();
  await selection(id);
  await subscribe(id, (await account()).id);
  await broadcast(id, owner, "games", await review(id));
  await prisma.outletBroadcast.updateMany({
    data: { week: new Date("2020-03-02") },
  });
  const job = await prisma.outletBroadcast.findFirstOrThrow();
  expect(await claim(job, 1, job.audience, randomUUID())).toBe(false);
  expect(await broadcast(id, owner, "games")).toMatchObject({
    remaining: 2,
    status: "ready",
  });
});
