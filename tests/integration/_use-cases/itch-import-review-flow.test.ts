import type { ItchMetadata, ItchReviewItem } from "contracts/itch-submissions";
import { prepareItchPreview } from "models/itch_submissions";
import { parseItchProjectUrl } from "lib/itch";
import { prisma } from "infra/database";
import webserver from "infra/webserver";
import { createUnclaimedGame } from "tests/integration/_helpers/game_ownership_claim";
import orchestrator from "tests/orchestrator";

const submissionsPath = "/api/v1/items/games/itch-import";
const queuePath = "/api/v1/backoffice/itch-submissions";
const cecilia = "https://okendi.itch.io/cecilia";
const outcity = "https://devtitan.itch.io/outcity";
const participants = new Map<string, string>();
const fixtureCover =
  "https://img.itch.zone/aW1nLzEyMzQucG5n/315x250%23c/TEST.png";
const fixtureSummary =
  "An original description for this synthetic catalog test.";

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
  participants.set(session.token, user.id);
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

function projectSnapshot(
  projectUrl: string,
  title: string,
  patch: Partial<ItchMetadata> = {},
): ItchMetadata {
  return {
    project_url: projectUrl,
    title,
    summary: fixtureSummary,
    studio: "Fixture studio",
    cover_url: fixtureCover,
    platforms: ["Windows"],
    classification: "game",
    edition: null,
    captured_at: new Date().toISOString(),
    ...patch,
  };
}

async function preview(
  token: string,
  url: string,
  title: string,
  patch: Partial<ItchMetadata> = {},
) {
  return prepareItchPreview(participants.get(token)!, url, async (canonical) =>
    projectSnapshot(canonical, title, patch),
  );
}

async function submit(
  token: string,
  url: string,
  title: string,
  patch: Partial<ItchMetadata> = {},
) {
  const draft = await preview(token, url, title, patch);
  const canonical = parseItchProjectUrl(url);
  return request(submissionsPath, "POST", token, {
    preview_id: draft.preview_id,
    edition: canonical === cecilia || canonical === outcity ? "demo" : "full",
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
    description: fixtureSummary,
    cover_url: fixtureCover,
    description_origin: "source",
    reuse_basis: "license",
    rights_note:
      "Synthetic test-only artwork and text, provided for automated testing.",
  };
}

describe("Private itch.io submission and catalog review", () => {
  test("anonymous and unactivated users cannot access submissions or moderation", async () => {
    const unactivated = await createParticipant("unactivated");
    for (const token of [undefined, unactivated.token]) {
      for (const [path, method, feature] of [
        [submissionsPath, "GET", "import:itch_game"],
        [submissionsPath + "/preview", "POST", "import:itch_game"],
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

  test("confirmation requires a server preview and cannot attest eligibility or publish", async () => {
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

  test("a preview belongs to its account, expires, and cannot be replaced with client-supplied metadata", async () => {
    const owner = await createParticipant("activated");
    const other = await createParticipant("activated");
    const url = "https://fixture.itch.io/account-bound";
    const draft = await preview(owner.token, url, "Account bound");
    const confirmation = { preview_id: draft.preview_id, edition: "demo" };
    expect(
      (await request(submissionsPath, "POST", other.token, confirmation))
        .status,
    ).toBe(404);
    expect(
      (
        await request(submissionsPath, "POST", owner.token, {
          ...confirmation,
          title: "Injected title",
        })
      ).status,
    ).toBe(400);
    await prisma.itchProjectPreview.update({
      where: { id: draft.preview_id },
      data: { expires_at: new Date(0) },
    });
    const expired = await request(
      submissionsPath,
      "POST",
      owner.token,
      confirmation,
    );
    expect(expired.ok).toBe(false);
    expect(
      await prisma.itchSubmission.count({ where: { project_url: url } }),
    ).toBe(0);
  });

  test("title, cover and summary are already on the private review, and publication requires a rights decision", async () => {
    const actor = await createParticipant("activated");
    const reviewer = await createParticipant("admin");
    const url = "https://fixture.itch.io/handmade-airplanes";
    const title = "Handmade Airplanes";
    expect((await submit(actor.token, url, title)).status).toBe(201);
    const [item] = await queueFor(reviewer.token, url);
    expect(item).toMatchObject({
      title,
      metadata: {
        summary: fixtureSummary,
        cover_url: fixtureCover,
        studio: "Fixture studio",
        platforms: ["Windows"],
      },
      edition: "full",
    });
    const path = `${queuePath}/${item.id}`;
    for (const decision of [
      { ...approve(title), reuse_basis: undefined },
      { ...approve(title), reuse_basis: "public_page" },
      { ...approve(title), cover_url: "https://example.test/cover.png" },
      { ...approve(title), description: "" },
      { ...approve(title), edition: "unknown" },
      { ...approve(title), edition: undefined },
      { ...approve(title), description_origin: "editorial" },
    ]) {
      expect(
        (await request(path, "PATCH", reviewer.token, decision)).status,
      ).toBe(400);
    }
    expect(await prisma.game.count({ where: { itch_project_url: url } })).toBe(
      0,
    );
    expect(await queueFor(reviewer.token, url)).toEqual([item]);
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
    expect(first).toMatchObject({
      id: expect.any(String),
      project_url: cecilia,
      title: "My Cecilia suggestion",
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
    expect(pending).toMatchObject([
      {
        id: expect.any(String),
        project_url: cecilia,
        title: first.title,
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
    // A queued capture can age while awaiting a human decision.
    const capturedAt = "2020-05-01T00:00:00.000Z";
    await prisma.itchSubmission.update({
      where: { id: pending[0].id },
      data: {
        metadata: { ...pending[0].metadata, captured_at: capturedAt },
      },
    });
    const decisions = await Promise.all(
      [0, 1].map(() =>
        request(
          decisionPath,
          "PATCH",
          moderator.token,
          approve("Cecilia", "demo"),
        ),
      ),
    );
    expect(decisions.map(({ status }) => status).sort()).toEqual([200, 409]);
    const published = decisions.find(({ status }) => status === 200)!;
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
        captured_at: capturedAt,
        reuse_basis: "license",
        classification: "game",
        edition: "demo",
      },
    });
    expect(audit.metadata).not.toHaveProperty("listing_evidence_url");
    expect(audit.metadata).not.toHaveProperty("visibility");
    expect(
      await prisma.adminActionLog.count({
        where: { target_id: pending[0].id, action: "itch_submission:approve" },
      }),
    ).toBe(1);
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
    const saved = await prisma.game.findUniqueOrThrow({
      where: { itch_project_url: cecilia },
      include: { localizations: true },
    });
    expect(saved.localizations).toEqual([
      expect.objectContaining({
        locale: "pt-BR",
        source: "FALLBACK",
        title: "Cecilia",
        description: fixtureSummary,
      }),
    ]);
    expect(await prisma.game.count({ where: { title: "Cecilia" } })).toBe(1);
  });

  test("a positive non-game classification blocks Kenney Game Assets before it enters the queue", async () => {
    const submitter = await createParticipant("activated");
    const moderator = await createParticipant("admin");
    const projectUrl = "https://kenney.itch.io/kenney-game-assets";
    const title = "Kenney Game Assets All-in-1";
    const response = await submit(submitter.token, projectUrl, title, {
      classification: "other",
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      name: "ValidationError",
      status_code: 400,
      message: "This itch.io project is not a game.",
    });
    expect(await queueFor(moderator.token, projectUrl)).toEqual([]);
    expect(
      await prisma.game.count({ where: { itch_project_url: projectUrl } }),
    ).toBe(0);
  });

  test("unknown classification cannot be published, and a rejection keeps the case private", async () => {
    const actor = await createParticipant("activated");
    const reviewer = await createParticipant("admin");
    const url = "https://fixture.itch.io/unknown-project";
    const title = "Unknown project";
    const response = await submit(actor.token, url, title, {
      classification: "unknown",
    });
    expect(response.status).toBe(201);
    const receipt = await response.json();
    const [pending] = await queueFor(reviewer.token, url);
    const path = `${queuePath}/${pending.id}`;
    for (const payload of [
      approve(title),
      { ...approve(title), classification: "game" },
      { decision: "reject", reason: " " },
    ]) {
      const failed = await request(path, "PATCH", reviewer.token, payload);
      expect(failed.status).toBe(400);
      expect(await failed.json()).toMatchObject({
        name: "ValidationError",
        status_code: 400,
      });
    }
    expect(await queueFor(reviewer.token, url)).toEqual([pending]);
    const rejected = await request(path, "PATCH", reviewer.token, {
      decision: "reject",
      reason: "The source does not identify this as a game.",
    });
    expect(rejected.status).toBe(200);
    expect(await rejected.json()).toEqual({
      id: pending.id,
      status: "REJECTED",
      game_slug: null,
    });
    expect(await queueFor(reviewer.token, url)).toEqual([]);
    const history = await request(submissionsPath, "GET", actor.token);
    expect(await history.json()).toEqual({
      submissions: [{ ...receipt, status: "REJECTED" }],
    });
    expect(await prisma.game.count({ where: { itch_project_url: url } })).toBe(
      0,
    );
  });

  test("Outcity creates a separate itch.io demo even when the catalog has a Steam title match", async () => {
    const actor = await createParticipant("activated");
    const reviewer = await createParticipant("admin");
    const steamGame = await createUnclaimedGame("Outcity");
    const original = await prisma.game.update({
      where: { id: steamGame.id },
      data: {
        steam_app_id: "3638080",
        social_links: {
          steam: "https://store.steampowered.com/app/3638080/Outcity",
        },
      },
    });
    const draft = await preview(actor.token, outcity, original.title);
    const confirmation = { preview_id: draft.preview_id, edition: "demo" };
    const rejected = await request(submissionsPath, "POST", actor.token, {
      ...confirmation,
      suggested_game_slug: original.slug,
    });
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({
      name: "ValidationError",
      status_code: 400,
    });
    expect(await queueFor(reviewer.token, outcity)).toEqual([]);
    expect(
      (await request(submissionsPath, "POST", actor.token, confirmation))
        .status,
    ).toBe(201);
    const [pending] = await queueFor(reviewer.token, outcity);
    const path = `${queuePath}/${pending.id}`;
    const review = approve(original.title, "demo");
    const invalid = await request(path, "PATCH", reviewer.token, {
      ...review,
      target_game_slug: original.slug,
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      name: "ValidationError",
      status_code: 400,
    });
    expect(await queueFor(reviewer.token, outcity)).toEqual([pending]);
    expect((await request(path, "PATCH", reviewer.token, review)).status).toBe(
      200,
    );
    const imported = await prisma.game.findUniqueOrThrow({
      where: { itch_project_url: outcity },
    });
    expect(imported.id).not.toBe(original.id);
    expect(imported).toMatchObject({
      title: "Outcity",
      itch_edition: "demo",
      itch_catalog_only: true,
      steam_app_id: null,
      status: "ONLY_DISPLAY",
    });
    expect(
      await prisma.game.findUniqueOrThrow({ where: { id: original.id } }),
    ).toEqual(original);
  });

  test("a repeat of an already published URL gives a private receipt without filling gaps, including after the game becomes hidden", async () => {
    const actor = await createParticipant("activated");
    const reviewer = await createParticipant("admin");
    const url = "https://fixture.itch.io/already-imported";
    const seed = await createUnclaimedGame("Existing editorial title");
    const original = await prisma.game.update({
      where: { id: seed.id },
      data: {
        itch_project_url: url,
        itch_edition: "demo",
        description: "",
        developer_name: "",
        media: { screenshots: ["retained.png"] },
        localizations: {
          create: {
            locale: "pt-BR",
            source: "STEAM",
            title: "Título existente",
            description: "Resumo editorial",
            detailed_description: "Texto editorial",
          },
        },
      },
      include: { localizations: true },
    });
    const visible = await submit(
      actor.token,
      url + "/?utm_source=fixture",
      "My private suggestion",
    );
    expect(visible.status).toBe(200);
    const receipt = await visible.json();
    expect(receipt).toMatchObject({
      project_url: url,
      title: "My private suggestion",
      status: "APPROVED",
      game_slug: original.slug,
    });
    expect(receipt).not.toHaveProperty("kind", "enrichment");
    expect(await queueFor(reviewer.token, url)).toEqual([]);
    expect(
      await prisma.game.findUniqueOrThrow({
        where: { id: seed.id },
        include: { localizations: true },
      }),
    ).toEqual(original);
    const hidden = await prisma.game.update({
      where: { id: seed.id },
      data: { status: "PRIVATE" },
      include: { localizations: true },
    });
    const other = await createParticipant("activated");
    const repeat = await submit(
      other.token,
      url,
      "Other person's private title",
    );
    expect(repeat.status).toBe(200);
    const own = await repeat.json();
    expect(own).toMatchObject({
      project_url: url,
      title: "Other person's private title",
      status: "APPROVED",
      game_slug: null,
    });
    expect(JSON.stringify(own)).not.toContain(original.slug);
    expect(JSON.stringify(own)).not.toContain(original.title);
    const history = await request(submissionsPath, "GET", actor.token);
    expect(await history.json()).toEqual({
      submissions: [{ ...receipt, game_slug: null }],
    });
    expect(await queueFor(reviewer.token, url)).toEqual([]);
    expect(await prisma.game.count({ where: { itch_project_url: url } })).toBe(
      1,
    );
    expect(
      await prisma.game.findUniqueOrThrow({
        where: { id: seed.id },
        include: { localizations: true },
      }),
    ).toEqual(hidden);
  });

  test.each(["link suggestion", "enrichment"] as const)(
    "a legacy %s remains identifiable for rejection and cannot create or change a game",
    async (kind) => {
      const actor = await createParticipant("activated");
      const reviewer = await createParticipant("admin");
      const enrichment = kind === "enrichment";
      const url = `https://fixture.itch.io/legacy-${enrichment ? "enrichment" : "link"}`;
      const target = await createUnclaimedGame(
        enrichment ? "Historical catalog game" : "Suggested destination",
      );
      const original = enrichment
        ? await prisma.game.update({
            where: { id: target.id },
            data: { itch_project_url: url, itch_edition: "full" },
          })
        : target;
      const s = await prisma.itchSubmission.create({
        data: {
          project_url: url,
          status: enrichment ? "APPROVED" : "PENDING",
          game_id: enrichment ? target.id : null,
          enrichment_status: enrichment ? "PENDING" : null,
          metadata: {
            ...projectSnapshot(url, "Historical suggestion"),
            discovery: "verified",
            listing_evidence_url: "https://itch.io/games/tag-adventure",
          },
          proposed_edition: "full",
        },
      });
      if (enrichment) {
        await prisma.itchSubmissionReceipt.create({
          data: {
            submission_id: s.id,
            user_id: actor.id,
            suggested_title: "Original published suggestion",
          },
        });
      }
      const legacy = await prisma.itchSubmissionReceipt.create({
        data: {
          submission_id: s.id,
          user_id: actor.id,
          suggested_title: "Historical suggestion",
          suggested_game_slug: target.slug,
          enrichment,
        },
      });
      const pending = await queueFor(reviewer.token, url);
      expect(pending).toEqual([
        expect.objectContaining({ id: s.id, legacy_target: true }),
      ]);
      const path = `${queuePath}/${s.id}`;
      const approval = await request(
        path,
        "PATCH",
        reviewer.token,
        approve("New title"),
      );
      expect(approval.status).toBe(409);
      expect(await approval.json()).toMatchObject({
        name: "ConflictError",
        status_code: 409,
      });
      const rejected = await request(path, "PATCH", reviewer.token, {
        decision: "reject",
        reason: "Historical request to change an existing game.",
      });
      expect(rejected.status).toBe(200);
      expect(await queueFor(reviewer.token, url)).toEqual([]);
      const history = await request(submissionsPath, "GET", actor.token);
      const { submissions } = await history.json();
      expect(submissions).toHaveLength(enrichment ? 2 : 1);
      expect(submissions).toContainEqual(
        expect.objectContaining({
          id: legacy.id,
          status: "REJECTED",
          game_slug: null,
        }),
      );
      if (enrichment)
        expect(submissions).toContainEqual(
          expect.objectContaining({
            title: "Original published suggestion",
            status: "APPROVED",
            game_slug: original.slug,
          }),
        );
      expect(
        await prisma.game.findUniqueOrThrow({ where: { id: original.id } }),
      ).toEqual(original);
      expect(
        await prisma.game.count({ where: { itch_project_url: url } }),
      ).toBe(enrichment ? 1 : 0);
      expect(
        await prisma.adminActionLog.count({
          where: { target_id: s.id, action: "itch_submission:approve" },
        }),
      ).toBe(0);
    },
  );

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
    const draft = await preview(user.token, url, "Quota fixture");
    const confirm = () =>
      request(submissionsPath, "POST", user.token, {
        preview_id: draft.preview_id,
        edition: "full",
      });
    expect((await confirm()).status).toBe(201);
    const atLimit = await Promise.all([confirm(), confirm()]);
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
    const exempt = await Promise.all([confirm(), confirm()]);
    expect(exempt.map((response) => response.status)).toEqual([200, 200]);
    expect(
      await prisma.itchImportAttempt.count({ where: { user_id: user.id } }),
    ).toBe(23);
    expect(
      await prisma.itchSubmissionReceipt.count({ where: { user_id: user.id } }),
    ).toBe(1);
  });
});

test("reviewed refresh keeps the original public game and each private decision", async () => {
  const actor = await createParticipant("activated");
  const moderator = await createParticipant("admin");
  const url = "https://fixture.itch.io/refresh";
  const initial = await submit(actor.token, url, "First edition");
  const originalReceipt = await initial.json();
  const [original] = await queueFor(moderator.token, url);
  const decide = (id: string, body: unknown, token = moderator.token) =>
    request(queuePath + "/" + id, "PATCH", token, body);
  expect((await decide(original.id, approve("First edition"))).status).toBe(
    200,
  );
  const game = () =>
    prisma.game.findUniqueOrThrow({
      where: { itch_project_url: url },
      include: { localizations: true },
    });
  const before = await game();
  const gallery = {
    screenshots: [fixtureCover],
    videos: ["https://www.youtube.com/watch?v=abcdefghijk"],
  };
  const rich_description = [
    { type: "paragraph" as const, text: "Updated text" },
    { type: "image" as const, url: fixtureCover },
  ];
  const update = async (id = before.id) => {
    const draft = await preview(actor.token, url, "New edition", {
      gallery,
      rich_description,
      studio: "New studio",
      platforms: ["Linux"],
    });
    return request(submissionsPath, "POST", actor.token, {
      preview_id: draft.preview_id,
      edition: "demo",
      refresh_game_id: id,
    });
  };
  expect((await update(actor.id)).status).toBe(409);
  const attempts = await Promise.all([update(), update()]);
  expect(attempts.map((r) => r.status).sort()).toEqual([200, 201]);
  const receipt = await attempts[0].json();
  expect(receipt).toMatchObject({
    kind: "enrichment",
    status: "PENDING",
    game_slug: before.slug,
  });
  expect(await attempts[1].json()).toEqual(receipt);
  const pending = await queueFor(moderator.token, url);
  expect(pending).toHaveLength(1);
  expect(pending[0]).toMatchObject({
    is_refresh: true,
    legacy_target: false,
    linked_game_slug: before.slug,
  });
  expect(
    (await decide(pending[0].id, approve("Unauthorized"), actor.token)).status,
  ).toBe(403);
  expect(await game()).toEqual(before);
  expect(
    (
      await decide(pending[0].id, {
        decision: "reject",
        reason: "Test revision",
      })
    ).status,
  ).toBe(200);
  expect(await game()).toEqual(before);
  expect((await update()).status).toBe(201);
  const [revision] = await queueFor(moderator.token, url);
  expect(revision.id).not.toBe(pending[0].id);
  const approval = {
    ...approve("New edition", "demo"),
    include_gallery: true,
    include_source_body: true,
  };
  expect((await decide(revision.id, approval)).status).toBe(200);
  expect((await decide(revision.id, approval)).status).toBe(409);
  expect(await game()).toMatchObject({
    id: before.id,
    slug: before.slug,
    status: before.status,
    title: "New edition",
    developer_name: "New studio",
    itch_edition: "demo",
    media: gallery,
    meta_tags: { platforms: ["Linux"], itch_description: rich_description },
    localizations: [{ locale: "pt-BR", title: "New edition" }],
  });
  const repeated = await submit(actor.token, url, "Same project");
  expect(repeated.status).toBe(200);
  expect(await repeated.json()).toMatchObject({
    id: originalReceipt.id,
    status: "APPROVED",
  });
  expect((await update()).status).toBe(201);
  const [stale] = await queueFor(moderator.token, url);
  await prisma.game.update({
    where: { id: before.id },
    data: { status: "PRIVATE" },
  });
  expect((await decide(stale.id, approval)).status).toBe(409);
  expect((await game()).status).toBe("PRIVATE");
  expect(
    (await decide(stale.id, { decision: "reject", reason: "No longer public" }))
      .status,
  ).toBe(200);
  const history = await (
    await request(submissionsPath, "GET", actor.token)
  ).json();
  expect(history.submissions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: originalReceipt.id, status: "APPROVED" }),
      expect.objectContaining({ id: receipt.id, status: "REJECTED" }),
      expect.objectContaining({ kind: "enrichment", status: "APPROVED" }),
    ]),
  );
});
