import { prisma } from "infra/database";
import {
  authenticatedJsonHeaders,
  createReadyDraft,
  publicationRequest,
} from "tests/integration/api/v1/_support/outlet-lifecycle";
import webserver from "infra/webserver";
import orchestrator from "tests/orchestrator";

beforeAll(() => orchestrator.waitForAllServices());
beforeEach(() => orchestrator.clearDatabaseRows());
afterAll(() => prisma.$disconnect());

function request(
  method: "GET" | "POST" | "DELETE",
  token?: string,
  body?: unknown,
) {
  return fetch(
    `${webserver.getOrigin()}/api/v1/backoffice/selection-link-domains`,
    {
      method,
      headers: {
        ...(token ? { Cookie: `session_id=${token}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: JSON.stringify(body),
    },
  );
}

async function expectDomains(response: Response, domains: string[]) {
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ domains });
}

test("requires presentation permissions to read and change the list", async () => {
  const reader = await orchestrator.createUser({ password: null });
  await orchestrator.activateUser(reader.id);
  await orchestrator.addFeaturesToUser(reader.id, ["read:home:any"]);
  const { token } = await orchestrator.createSession(reader.id);
  const body = { hostname: "news.example.org" };

  expect((await request("GET")).status).toBe(403);
  await expectDomains(await request("GET", token), []);

  for (const method of ["POST", "DELETE"] as const) {
    expect((await request(method, undefined, body)).status).toBe(403);
    expect((await request(method, token, body)).status).toBe(403);
  }

  await expectDomains(await request("GET", token), []);
});

test("persists canonical hostnames and removes them idempotently", async () => {
  const admin = await orchestrator.createAdminUser({ password: null });
  const { token } = await orchestrator.createSession(admin.id);
  const main = "news.example.org";
  const other = "events.example.org";
  const both = [other, main];

  await expectDomains(
    await request("POST", token, { hostname: "  NEWS.Example.ORG  " }),
    [main],
  );
  await expectDomains(await request("POST", token, { hostname: other }), both);
  await expectDomains(await request("POST", token, { hostname: main }), both);
  await expectDomains(await request("GET", token), both);

  const removal = { hostname: " NEWS.EXAMPLE.ORG " };
  await expectDomains(await request("DELETE", token, removal), [other]);
  await expectDomains(await request("DELETE", token, removal), [other]);
  await expectDomains(await request("GET", token), [other]);
});

test("rejects URLs, wildcard domains, IPs and extra fields without changing the list", async () => {
  const admin = await orchestrator.createAdminUser({ password: null });
  const { token } = await orchestrator.createSession(admin.id);
  const hostname = "events.example.org";
  await expectDomains(await request("POST", token, { hostname }), [hostname]);

  const invalidBodies = [
    { hostname: "https://events.example.org/agenda" },
    { hostname: "*.example.org" },
    { hostname: "127.0.0.1" },
    { hostname, extra: true },
  ];

  for (const method of ["POST", "DELETE"] as const) {
    for (const body of invalidBodies) {
      const response = await request(method, token, body);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ name: "ValidationError" });
    }
  }

  await expectDomains(await request("GET", token), [hostname]);
});

test("an admin change immediately updates links in an already published selection", async () => {
  const { store, games, sessionToken } =
    await createReadyDraft("Selection links");
  const { token } = await orchestrator.createSession(
    (await orchestrator.createAdminUser({ password: null })).id,
  );
  const origin = webserver.getOrigin();
  const description =
    "Visit https://coelhoawards.com/ or https://www.coelhoawards.com/.";
  const collection = origin + "/api/v1/stores/" + store.slug + "/selections";
  const created = await fetch(collection, {
    method: "POST",
    headers: authenticatedJsonHeaders(sessionToken),
    body: JSON.stringify({
      slug: "links",
      title: "Selection links",
      description,
      cover_url: "https://example.org/selection-cover.png",
      game_slugs: [games[0].slug],
    }),
  });
  expect(created.status).toBe(201);
  const { selection } = await created.json();
  expect(
    (
      await publicationRequest(
        store.slug,
        sessionToken,
        "publish",
        store.draft_revision,
      )
    ).status,
  ).toBe(200);
  const published = await fetch(collection + "/links/publication", {
    method: "POST",
    headers: authenticatedJsonHeaders(sessionToken),
    body: JSON.stringify({
      action: "publish",
      expected_draft_revision: selection.draft_revision,
    }),
  });
  expect(published.status).toBe(200);

  async function publicMarkup() {
    const response = await fetch(origin + selection.public_path);
    expect(response.status).toBe(200);
    return response.text();
  }

  const allowedLink = 'href="https://coelhoawards.com/"';
  const initialMarkup = await publicMarkup();
  expect(initialMarkup).toContain("Visit https://coelhoawards.com/");
  expect(initialMarkup).not.toContain(allowedLink);
  await expectDomains(
    await request("POST", token, {
      hostname: "coelhoawards.com",
    }),
    ["coelhoawards.com"],
  );
  const allowedMarkup = await publicMarkup();
  expect(allowedMarkup).toContain(allowedLink);
  expect(allowedMarkup).not.toContain('href="https://www.coelhoawards.com/"');

  await expectDomains(
    await request("DELETE", token, {
      hostname: "coelhoawards.com",
    }),
    [],
  );
  expect(await publicMarkup()).not.toContain(allowedLink);
  const revision = await prisma.storeSelection.findUniqueOrThrow({
    where: { id: selection.id },
    select: { published_revision_id: true, draft_revision: true },
  });
  expect(revision.published_revision_id).toBeTruthy();
  expect(revision.draft_revision).toBe(selection.draft_revision + 1);
});
