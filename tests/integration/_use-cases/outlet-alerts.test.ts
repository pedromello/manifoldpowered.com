import { afterAll, expect, test } from "@jest/globals";
import { prisma, clearDatabaseRows } from "infra/database";
import webserver from "infra/webserver";
import orchestrator from "tests/orchestrator";
import {
  authenticatedJsonHeaders,
  createLifecycleActor,
  createReadyDraft,
  publicationRequest,
} from "tests/integration/api/v1/_support/outlet-lifecycle";

afterAll(async () => {
  await prisma.$disconnect();
});

test("activating the bell, publishing, confirming and unsubscribing use separate permissions and endpoints", async () => {
  await clearDatabaseRows();
  const creator = await createReadyDraft("Arcade");
  const reader = await createLifecycleActor();
  const admin = await orchestrator.createAdminUser();
  const adminSession = await orchestrator.createSession(admin.id);
  const slug = creator.store.slug;
  const root = "/stores/" + slug;
  const alerts = root + "/alerts";
  const path = root + "/selections/weekend";
  const url = webserver.getOrigin() + "/api/v1";
  const owner = creator.sessionToken;
  const follower = reader.sessionToken;
  const request = (
    route: string,
    session: string,
    method = "GET",
    data?: unknown,
  ) =>
    fetch(url + route, {
      headers: session
        ? authenticatedJsonHeaders(session)
        : { "Content-Type": "application/json" },
      method,
      body: JSON.stringify(data),
    });
  expect(
    (
      await publicationRequest(
        slug,
        owner,
        "publish",
        creator.store.draft_revision,
      )
    ).status,
  ).toBe(200);
  expect(
    (await request("/backoffice" + alerts, owner, "PUT", { enabled: true }))
      .status,
  ).toBe(403);
  expect(
    (await request("/store-follows", follower, "POST", { store_slug: slug }))
      .status,
  ).toBe(201);
  expect(await (await request(alerts, follower)).json()).toEqual({
    available: false,
    enabled: false,
  });
  expect(
    (
      await request("/backoffice" + alerts, adminSession.token, "PUT", {
        enabled: true,
      })
    ).status,
  ).toBe(200);
  expect(await (await request(alerts, follower)).json()).toEqual({
    available: true,
    enabled: false,
  });
  expect((await request(alerts, "", "PUT", { enabled: true })).status).toBe(
    401,
  );
  expect(
    await (await request(alerts, follower, "PUT", { enabled: true })).json(),
  ).toEqual({ available: true, enabled: true });
  const created = await request(root + "/selections", owner, "POST", {
    slug: "weekend",
    title: "Fim de semana",
    description: "Dois jogos para descobrir neste fim de semana.",
    cover_url: "https://example.com/cover.png",
    game_slugs: creator.games.slice(0, 2).map((g) => g.slug),
  });
  expect(created.status).toBe(201);
  const { selection } = await created.json();
  expect(
    (
      await request(path + "/publication", owner, "POST", {
        action: "publish",
        expected_draft_revision: selection.draft_revision,
      })
    ).status,
  ).toBe(200);
  expect(await prisma.outletBroadcast.count()).toBe(0);
  const route = path + "/broadcast";
  expect((await request(route, follower, "POST", {})).status).toBe(403);
  const preview = await (await request(route, owner)).json();
  expect(preview).toMatchObject({ audience: 1, status: "ready", remaining: 2 });
  expect(JSON.stringify(preview)).not.toContain(reader.user.email);
  const { revision, subject, audience } = preview;
  const body = { revision, subject, audience };
  expect((await request(route, owner, "POST", body)).status).toBe(400);
  expect(
    (await request(route, owner, "POST", { ...body, confirm: true })).status,
  ).toBe(202);
  expect(
    (await request(route, owner, "POST", { ...body, confirm: true })).status,
  ).toBe(409);
  const { alert_token } = await prisma.storeFollow.findFirstOrThrow({
    where: { user_id: reader.user.id },
  });
  expect(
    (
      await request("/outlet-alerts/unsubscribe", "", "POST", {
        token: alert_token,
      })
    ).status,
  ).toBe(204);
  expect(await (await request(alerts, follower)).json()).toEqual({
    available: true,
    enabled: false,
  });
  expect(
    await prisma.storeFollow.count({ where: { user_id: reader.user.id } }),
  ).toBe(1);
});
