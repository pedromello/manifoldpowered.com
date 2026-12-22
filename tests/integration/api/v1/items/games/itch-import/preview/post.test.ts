import { prisma } from "infra/database";
import webserver from "infra/webserver";
import orchestrator from "tests/orchestrator";

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabaseRows();
});

test("rejects non-project URLs and client-provided metadata before reserving a preview", async () => {
  const actor = await orchestrator.createUser();
  await orchestrator.activateUser(actor.id);
  const session = await orchestrator.createSession(actor.id);
  for (const payload of [
    { project_url: "https://itch.io/games" },
    { project_url: "https://unrelated.example/game" },
    { project_url: "https://studio.itch.io/game/private-token" },
    { project_url: "https://studio.itch.io/game", discovery: "verified" },
  ]) {
    const response = await fetch(
      `${webserver.getOrigin()}/api/v1/items/games/itch-import/preview`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `session_id=${session.token}`,
        },
        body: JSON.stringify(payload),
      },
    );
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(await response.json()).toMatchObject({
      name: "ValidationError",
      status_code: 400,
    });
  }
  expect(
    await prisma.itchImportAttempt.count({ where: { user_id: actor.id } }),
  ).toBe(0);
});
