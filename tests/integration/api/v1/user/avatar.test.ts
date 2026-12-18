import { prisma } from "infra/database";
import webserver from "infra/webserver";
import orchestrator from "tests/orchestrator";

const origin = webserver.getOrigin();
const account = origin + "/api/v1/user";
const avatar = account + "/avatar";
const cookie = (token: string) => ({ Cookie: "session_id=" + token });
function change(
  token: string | null,
  body: unknown,
  headers: Record<string, string> = {},
  url = avatar,
) {
  return fetch(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      ...(token ? cookie(token) : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
}
async function current(token: string) {
  const response = await fetch(account, { headers: cookie(token) });
  expect(response.status).toBe(200);
  return (await response.json()).avatar_style;
}

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabaseRows();
});

describe("PATCH /api/v1/user/avatar", () => {
  test("the latest style follows the author across sessions and existing reviews", async () => {
    const owner = await orchestrator.createUser({ username: "Caio" });
    const viewer = await orchestrator.createUser({ username: "Cris" });
    await orchestrator.activateUser(owner.id);
    await orchestrator.activateUser(viewer.id);
    const desktop = await orchestrator.createSession(owner.id);
    const mobile = await orchestrator.createSession(owner.id);
    const other = await orchestrator.createSession(viewer.id);
    const game = await orchestrator.createGame(owner.id);
    await prisma.game.update({
      where: { id: game.id },
      data: { status: "ONLY_DISPLAY" },
    });
    const reviews = origin + "/api/v1/reviews";
    const reviewUrl = reviews + "?slug=" + game.slug;
    const posted = await fetch(reviews, {
      method: "POST",
      headers: { ...cookie(desktop.token), "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: game.slug,
        message: "Gostei do jogo e dos desafios.",
        recommended: true,
      }),
    });
    expect(posted.status).toBe(201);
    expect(await current(mobile.token)).toBe("default");
    const original = (await (await fetch(reviewUrl)).json()).reviews[0];
    expect(original.user).toEqual({
      username: owner.username,
      avatar_style: "default",
    });
    const response = await change(
      desktop.token,
      { avatar_style: "characters" },
      { "X-Expected-Account": owner.id },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ avatar_style: "characters" });
    expect(await current(mobile.token)).toBe("characters");
    expect(await current(other.token)).toBe("default");
    const shown = {
      ...original,
      user: { username: owner.username, avatar_style: "characters" },
    };
    for (const headers of [{}, cookie(other.token), cookie(mobile.token)]) {
      const read = await fetch(reviewUrl, { headers });
      expect(read.headers.get("cache-control")).toContain("no-store");
      const data = await read.json();
      expect(data.reviews).toEqual([shown]);
    }
    const offPage = await fetch(reviewUrl + "&page=2&limit=1", {
      headers: cookie(mobile.token),
    });
    expect((await offPage.json()).user_review).toEqual(shown);
    expect(
      (await change(mobile.token, { avatar_style: "arcade" })).status,
    ).toBe(200);
    expect(await current(desktop.token)).toBe("arcade");
    expect(
      (await change(desktop.token, { avatar_style: "default" })).status,
    ).toBe(200);
    expect((await (await fetch(reviewUrl)).json()).reviews[0]).toEqual(
      original,
    );
  });
  test("accepts only built-in styles and never accepts a target account", async () => {
    const a = await orchestrator.createUser();
    const b = await orchestrator.createUser();
    await orchestrator.activateUser(a.id);
    await orchestrator.activateUser(b.id);
    const { token } = await orchestrator.createSession(a.id);
    const other = await orchestrator.createSession(b.id);
    const valid = { avatar_style: "arcade" };
    expect((await change(null, valid)).status).toBe(401);
    expect(
      (await change(token, valid, { Origin: "https://example.invalid" }))
        .status,
    ).toBe(403);
    expect(
      (await change(token, valid, { "X-Expected-Account": b.id })).status,
    ).toBe(409);
    expect(
      (await change(token, valid, {}, avatar + "?user_id=" + b.id)).status,
    ).toBe(400);
    for (const body of [
      {},
      { avatar_style: null },
      { avatar_style: "worlds" },
      { avatar_style: "https://example.invalid/photo" },
      { ...valid, user_id: b.id },
      { ...valid, username: b.username },
      { ...valid, avatar_url: "data:image/png;base64,AA==" },
      { ...valid, features: ["update:user:others"] },
    ]) {
      expect((await change(token, body)).status).toBe(400);
    }
    expect(await current(token)).toBe("default");
    expect(await current(other.token)).toBe("default");
    await orchestrator.disableUser(a.id);
    expect((await change(token, valid)).status).toBe(403);
  });
});
