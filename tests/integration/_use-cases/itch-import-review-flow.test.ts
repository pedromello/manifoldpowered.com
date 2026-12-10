import type { ItchReviewItem } from "contracts/itch-submissions";
import { prisma } from "infra/database";
import webserver from "infra/webserver";
import { createUnclaimedGame } from "tests/integration/_helpers/game_ownership_claim";
import orchestrator from "tests/orchestrator";

const submissionsPath = "/api/v1/items/games/itch-import";
const queuePath = "/api/v1/backoffice/itch-submissions";
const cecilia = "https://okendi.itch.io/cecilia";
const outcity = "https://devtitan.itch.io/outcity";

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabaseRows();
});

async function createParticipant(role: "activated" | "unactivated" | "admin") {
  const user =
    role === "admin"
      ? await orchestrator.createAdminUser()
      : await orchestrator.createUser();
  if (role === "activated") await orchestrator.activateUser(user.id);
  const session = await orchestrator.createSession(user.id);
  return { id: user.id, token: session.token };
}

function request(
  path: string,
  method: "POST" | "GET" | "PATCH",
  token?: string,
  body?: unknown,
) {
  return fetch(`${webserver.getOrigin()}${path}`, {
    method,
    headers: {
      ...(token ? { Cookie: `session_id=${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function submit(
  token: string,
  projectUrl: string,
  title: string,
  suggestedGameSlug?: string,
) {
  return request(submissionsPath, "POST", token, {
    project_url: projectUrl,
    title,
    suggested_game_slug: suggestedGameSlug,
  });
}

async function queueFor(token: string, url: string) {
  const response = await request(queuePath, "GET", token);
  expect(response.status).toBe(200);
  const { submissions }: { submissions: ItchReviewItem[] } =
    await response.json();
  return submissions.filter((item) => item.project_url === url);
}

function approve(title: string, edition: "demo" | "full" = "full") {
  return {
    decision: "approve",
    title,
    edition,
    classification: "game",
    visibility: "listed",
    listing_evidence_url: `https://itch.io/search?q=${encodeURIComponent(title)}`,
  };
}

describe("Private itch.io submission and catalog review", () => {
  test("anonymous and unactivated users cannot access submissions or moderation", async () => {
    const unactivated = await createParticipant("unactivated");
    for (const token of [undefined, unactivated.token]) {
      for (const [path, method, feature] of [
        [submissionsPath, "GET", "import:itch_game"],
        [submissionsPath, "POST", "import:itch_game"],
        [queuePath, "GET", "review:itch_submission:any"],
        [
          `${queuePath}/00000000-0000-4000-8000-000000000000`,
          "PATCH",
          "review:itch_submission:any",
        ],
      ] as const) {
        const response = await request(path, method, token);
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({
          name: "ForbiddenError",
          message: "You do not have permission to perform this action",
          action: `Verify your user has the following features: ${feature}`,
          status_code: 403,
        });
      }
    }
  });

  test("the submitter supplies a public project URL and title and cannot attest eligibility or publish", async () => {
    const user = await createParticipant("activated");
    for (const payload of [
      {},
      { project_url: "https://itch.io/games", title: "A catalog page" },
      { project_url: "https://example-studio.itch.io/game", title: "   " },
      {
        project_url: "https://example-studio.itch.io/game",
        ...approve("Title"),
      },
    ]) {
      const response = await request(
        submissionsPath,
        "POST",
        user.token,
        payload,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        name: "ValidationError",
        status_code: 400,
      });
    }
    const mine = await request(submissionsPath, "GET", user.token);
    expect(await mine.json()).toEqual({ submissions: [] });
  });

  test("equivalent concurrent submissions retain private receipts and queue only one review; approving a demo publishes once", async () => {
    const alice = await createParticipant("activated");
    const bob = await createParticipant("activated");
    const moderator = await createParticipant("admin");
    const responses = await Promise.all([
      submit(alice.token, cecilia, "My Cecilia suggestion"),
      submit(
        alice.token,
        "https://OKENDI.itch.io/cecilia/",
        "My Cecilia suggestion",
      ),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 201,
    ]);
    const [first, repeated] = await Promise.all(
      responses.map((response) => response.json()),
    );
    expect(first).toEqual({
      id: expect.any(String),
      project_url: cecilia,
      title: "My Cecilia suggestion",
      suggested_game_slug: null,
      status: "PENDING",
      game_slug: null,
    });
    expect(repeated).toEqual(first);
    const empty = await request(submissionsPath, "GET", bob.token);
    expect(empty.headers.get("Cache-Control")).toContain("no-store");
    expect(await empty.json()).toEqual({ submissions: [] });
    const second = await submit(bob.token, cecilia, "A second private title");
    expect(second.status).toBe(201);
    const bobReceipt = await second.json();
    expect(bobReceipt).toEqual({
      ...first,
      id: expect.any(String),
      title: "A second private title",
    });
    for (const [token, receipt] of [
      [alice.token, first],
      [bob.token, bobReceipt],
    ] as const) {
      const mine = await request(submissionsPath, "GET", token);
      expect(mine.status).toBe(200);
      expect(await mine.json()).toEqual({ submissions: [receipt] });
    }
    const pending = await queueFor(moderator.token, cecilia);
    expect(pending).toEqual([
      {
        id: expect.any(String),
        project_url: cecilia,
        title: first.title,
        suggested_game_slug: null,
      },
    ]);
    const decisionPath = `${queuePath}/${pending[0].id}`;
    for (const response of [
      await request(queuePath, "GET", alice.token),
      await request(
        decisionPath,
        "PATCH",
        alice.token,
        approve("Cecilia", "demo"),
      ),
    ]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        name: "ForbiddenError",
        status_code: 403,
      });
    }
    const publicCatalog =
      "/api/v1/games?q=Cecilia&order=title_asc&locale=pt-BR";
    const beforeApproval = await request(publicCatalog, "GET");
    expect(beforeApproval.status).toBe(200);
    expect(await beforeApproval.json()).toMatchObject({
      games: [],
      pagination: { total: 0 },
    });
    const published = await request(
      decisionPath,
      "PATCH",
      moderator.token,
      approve("Cecilia", "demo"),
    );
    expect(published.status).toBe(200);
    const decision = await published.json();
    expect(decision).toEqual({
      id: pending[0].id,
      status: "APPROVED",
      game_slug: expect.any(String),
    });
    expect(await queueFor(moderator.token, cecilia)).toEqual([]);
    const audit = await prisma.adminActionLog.findFirstOrThrow({
      where: { target_id: pending[0].id, action: "itch_submission:approve" },
    });
    expect(audit).toMatchObject({
      admin_user_id: moderator.id,
      metadata: {
        project_url: cecilia,
        listing_evidence_url: "https://itch.io/search?q=Cecilia",
        classification: "game",
        visibility: "listed",
        edition: "demo",
      },
    });
    const publicPage = await request(
      `/api/v1/items/games/${decision.game_slug}`,
      "GET",
    );
    expect(publicPage.status).toBe(200);
    expect(await publicPage.json()).toMatchObject({
      title: "Cecilia",
      itch_project_url: cecilia,
      itch_edition: "demo",
      status: "ONLY_DISPLAY",
      price: null,
      base_price: null,
      display_price: null,
      external_offer: null,
      claimable: false,
      studio_id: null,
      purchase_mode: "UNAVAILABLE",
    });
    const afterApproval = await request(publicCatalog, "GET");
    expect(afterApproval.status).toBe(200);
    expect(await afterApproval.json()).toMatchObject({
      games: [
        {
          slug: decision.game_slug,
          title: "Cecilia",
          itch_project_url: cecilia,
        },
      ],
      pagination: { total: 1 },
    });
    for (const [token, receipt] of [
      [alice.token, first],
      [bob.token, bobReceipt],
    ] as const) {
      const mine = await request(submissionsPath, "GET", token);
      expect(await mine.json()).toEqual({
        submissions: [
          { ...receipt, status: "APPROVED", game_slug: decision.game_slug },
        ],
      });
    }
    expect(await prisma.game.count({ where: { title: "Cecilia" } })).toBe(1);
  });

  test("Kenney Game Assets stays outside the game catalog after the reviewer identifies the asset bundle", async () => {
    const submitter = await createParticipant("activated");
    const moderator = await createParticipant("admin");
    const projectUrl = "https://kenney.itch.io/kenney-game-assets";
    const title = "Kenney Game Assets All-in-1";
    const response = await submit(submitter.token, projectUrl, title);
    expect(response.status).toBe(201);
    const [pending] = await queueFor(moderator.token, projectUrl);
    const path = `${queuePath}/${pending.id}`;
    const attempt = await request(path, "PATCH", moderator.token, {
      ...approve(title),
      classification: "assets",
    });
    expect(attempt.status).toBe(400);
    const reason = "The author lists the project under Assets.";
    const rejected = await request(path, "PATCH", moderator.token, {
      decision: "reject",
      reason,
    });
    expect(rejected.status).toBe(200);
    expect(await queueFor(moderator.token, projectUrl)).toEqual([]);
    expect(
      await prisma.game.count({ where: { itch_project_url: projectUrl } }),
    ).toBe(0);
    const audit = await prisma.adminActionLog.findFirstOrThrow({
      where: { target_id: pending.id, action: "itch_submission:reject" },
    });
    expect(audit).toMatchObject({ reason, admin_user_id: moderator.id });
  });

  test("review requires listing evidence, game classification and a known edition; rejection keeps records private", async () => {
    const submitter = await createParticipant("activated");
    const moderator = await createParticipant("admin");
    const url = "https://example-studio.itch.io/unlisted";
    const created = await submit(submitter.token, url, "Unlisted fixture");
    expect(created.status).toBe(201);
    const receipt = await created.json();
    const [pending] = await queueFor(moderator.token, url);
    const path = `${queuePath}/${pending.id}`;
    const review = approve("Unlisted fixture");
    for (const payload of [
      { ...review, visibility: "unlisted" },
      { ...review, visibility: "restricted" },
      { ...review, visibility: "unknown" },
      { ...review, classification: "assets" },
      { ...review, edition: "unknown" },
      { ...review, listing_evidence_url: undefined },
      { ...review, listing_evidence_url: url },
      {
        ...review,
        listing_evidence_url: "https://example.org/search?q=unlisted",
      },
      { decision: "reject", reason: " " },
    ]) {
      const response = await request(path, "PATCH", moderator.token, payload);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        name: "ValidationError",
        status_code: 400,
      });
    }
    expect(await queueFor(moderator.token, url)).toEqual([pending]);
    const rejected = await request(path, "PATCH", moderator.token, {
      decision: "reject",
      reason: "Listing could not be verified for this project.",
    });
    expect(rejected.status).toBe(200);
    expect(await rejected.json()).toEqual({
      id: pending.id,
      status: "REJECTED",
      game_slug: null,
    });
    expect(await queueFor(moderator.token, url)).toEqual([]);
    const mine = await request(submissionsPath, "GET", submitter.token);
    expect(await mine.json()).toEqual({
      submissions: [{ ...receipt, status: "REJECTED" }],
    });
    expect(
      await prisma.game.count({ where: { title: "Unlisted fixture" } }),
    ).toBe(0);
  });

  test("a moderator explicitly links the Outcity demo to the Steam game and preserves its editorial and store fields", async () => {
    const user = await createParticipant("activated");
    const moderator = await createParticipant("admin");
    const seed = await createUnclaimedGame("Outcity");
    const steam = "https://store.steampowered.com/app/3638080/Outcity";
    const portuguese = {
      title: "Outcity em português",
      description: "Descrição editorial",
      detailed_description: "Descrição editorial completa",
    };
    const game = await prisma.game.update({
      where: { id: seed.id },
      data: {
        steam_app_id: "3638080",
        media: { screenshots: ["editorial-image.png"] },
        social_links: { steam },
        localizations: {
          create: { locale: "pt-BR", source: "STEAM", ...portuguese },
        },
      },
    });
    const suggestion = await submit(
      user.token,
      outcity,
      "Outcity demo",
      game.slug,
    );
    expect(suggestion.status).toBe(201);
    expect(await suggestion.json()).toMatchObject({
      suggested_game_slug: game.slug,
      status: "PENDING",
      game_slug: null,
    });
    const before = await request(`/api/v1/items/games/${game.slug}`, "GET");
    expect(before.status).toBe(200);
    const original = await before.json();
    expect(original.itch_project_url ?? null).toBeNull();
    const [pending] = await queueFor(moderator.token, outcity);
    const path = `${queuePath}/${pending.id}`;
    const body = {
      ...approve("Outcity itch.io Demo", "demo"),
      target_game_slug: game.slug,
    };
    const hidden = await createUnclaimedGame("Private link target");
    await prisma.game.update({
      where: { id: hidden.id },
      data: { status: "PRIVATE" },
    });
    for (const target of [hidden.slug, "no-such-target"]) {
      const failed = await request(path, "PATCH", moderator.token, {
        ...body,
        target_game_slug: target,
      });
      expect(failed.status).toBe(404);
      expect(await failed.json()).toMatchObject({
        name: "NotFoundError",
        status_code: 404,
      });
    }
    expect(await queueFor(moderator.token, outcity)).toEqual([pending]);
    const result = await request(path, "PATCH", moderator.token, body);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({
      id: pending.id,
      status: "APPROVED",
      game_slug: game.slug,
    });
    const after = await request(
      `/api/v1/items/games/${game.slug}?locale=en`,
      "GET",
    );
    expect(after.status).toBe(200);
    expect(await after.json()).toMatchObject({
      id: game.id,
      title: game.title,
      slug: game.slug,
      description: game.description,
      steam_app_id: game.steam_app_id,
      social_links: { steam },
      media: game.media,
      price: original.price,
      base_price: original.base_price,
      display_price: original.display_price,
      purchase_mode: original.purchase_mode,
      external_offer: original.external_offer,
      claimable: original.claimable,
      ownership_status: original.ownership_status,
      itch_project_url: outcity,
      itch_edition: "demo",
    });
    const localized = await request(
      `/api/v1/items/games/${game.slug}?locale=pt-BR`,
      "GET",
    );
    expect(localized.status).toBe(200);
    expect(await localized.json()).toMatchObject({
      ...portuguese,
      id: game.id,
      itch_project_url: outcity,
      itch_edition: "demo",
    });
    expect(
      await prisma.game.count({ where: { title: "Outcity itch.io Demo" } }),
    ).toBe(0);
    const other = await createParticipant("activated");
    const repeat = await submit(other.token, outcity, "My private suggestion");
    expect(repeat.status).toBe(200);
    expect(await repeat.json()).toMatchObject({
      project_url: outcity,
      title: "My private suggestion",
      status: "APPROVED",
      game_slug: game.slug,
    });
    await prisma.game.update({
      where: { id: game.id },
      data: { status: "INACTIVE" },
    });
    const hiddenRepeat = await submit(
      other.token,
      outcity,
      "My private suggestion",
    );
    expect(hiddenRepeat.status).toBe(200);
    expect(await hiddenRepeat.json()).toMatchObject({
      title: "My private suggestion",
      project_url: outcity,
      status: "APPROVED",
      game_slug: null,
    });
    const history = await request(submissionsPath, "GET", other.token);
    expect((await history.json()).submissions).toEqual([
      {
        id: expect.any(String),
        title: "My private suggestion",
        project_url: outcity,
        suggested_game_slug: null,
        status: "APPROVED",
        game_slug: null,
      },
    ]);
    expect(await queueFor(moderator.token, outcity)).toEqual([]);
    const publicPage = await request(`/api/v1/items/games/${game.slug}`, "GET");
    expect(publicPage.status).toBe(404);
  });

  test("two simultaneous reviews cannot overwrite a game's existing itch.io edition or partly approve the losing review", async () => {
    const user = await createParticipant("activated");
    const moderator = await createParticipant("admin");
    const game = await createUnclaimedGame("Concurrent link target");
    const urls = [
      "https://example-studio.itch.io/first-edition",
      "https://example-studio.itch.io/second-edition",
    ];
    const items = await Promise.all(
      urls.map(async (url) => {
        const response = await submit(user.token, url, game.title, game.slug);
        expect(response.status).toBe(201);
        const [item] = await queueFor(moderator.token, url);
        return item;
      }),
    );
    const reviews = await Promise.all(
      items.map((item) =>
        request(`${queuePath}/${item.id}`, "PATCH", moderator.token, {
          ...approve(game.title),
          target_game_slug: game.slug,
        }),
      ),
    );
    expect(reviews.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const winner =
      items[reviews.findIndex((response) => response.status === 200)];
    const loser =
      items[reviews.findIndex((response) => response.status === 409)];
    const published = await request(`/api/v1/items/games/${game.slug}`, "GET");
    expect(await published.json()).toMatchObject({
      id: game.id,
      itch_project_url: winner.project_url,
    });
    expect(await queueFor(moderator.token, winner.project_url)).toEqual([]);
    expect(await queueFor(moderator.token, loser.project_url)).toEqual([loser]);
    expect(
      await prisma.game.count({
        where: { itch_project_url: loser.project_url },
      }),
    ).toBe(0);
  });

  test("the rolling itch.io quota counts repeated confirmations, isolates providers and serializes concurrent requests at the limit", async () => {
    const user = await createParticipant("activated");
    const url = "https://example-studio.itch.io/quota";
    await prisma.steamImportAttempt.createMany({
      data: Array.from({ length: 20 }, (_, index) => ({
        user_id: user.id,
        steam_app_id: String(10000 + index),
      })),
    });
    await prisma.itchImportAttempt.createMany({
      data: [
        ...Array.from({ length: 18 }, () => ({ user_id: user.id })),
        {
          user_id: user.id,
          created_at: new Date(Date.now() - 2 * 60 * 60 * 1000),
        },
      ],
    });
    expect((await submit(user.token, url, "Quota fixture")).status).toBe(201);
    const atLimit = await Promise.all([
      submit(user.token, url, "Quota fixture"),
      submit(user.token, url, "Quota fixture"),
    ]);
    expect(atLimit.map((response) => response.status).sort()).toEqual([
      200, 429,
    ]);
    const limited = atLimit.find((response) => response.status === 429);
    expect(await limited?.json()).toMatchObject({
      name: "TooManyRequestsError",
      status_code: 429,
    });
    expect(
      await prisma.itchImportAttempt.count({ where: { user_id: user.id } }),
    ).toBe(21);
    await prisma.user.update({
      where: { id: user.id },
      data: { import_rate_limit_enabled: false },
    });
    const exempt = await Promise.all([
      submit(user.token, url, "Quota fixture"),
      submit(user.token, url, "Quota fixture"),
    ]);
    expect(exempt.map((response) => response.status)).toEqual([200, 200]);
    expect(
      await prisma.itchImportAttempt.count({ where: { user_id: user.id } }),
    ).toBe(23);
    expect(
      await prisma.itchSubmissionReceipt.count({ where: { user_id: user.id } }),
    ).toBe(1);
  });
});
