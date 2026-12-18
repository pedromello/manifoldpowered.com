import orchestrator from "tests/orchestrator";
import { version as uuidVersion } from "uuid";
import session from "models/session";
import setCookieParser from "set-cookie-parser";
import webserver from "infra/webserver";

const DO_NOT_FAKE_TIMERS_FOR_PRISMA: FakeableAPI[] = [
  "hrtime",
  "nextTick",
  "performance",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "setImmediate",
  "clearImmediate",
  "setInterval",
  "clearInterval",
  "setTimeout",
  "clearTimeout",
];

beforeAll(async () => {
  await orchestrator.waitForAllServices();
  await orchestrator.clearDatabaseRows();
});

describe("GET /api/v1/user", () => {
  describe("Default user", () => {
    test("With valid session should return 200 OK", async () => {
      const createdUser = await orchestrator.createUser({
        username: "UserWithValidSession",
      });

      await orchestrator.activateUser(createdUser.id);

      const createdSession = await orchestrator.createSession(createdUser.id);

      const response = await fetch(`${webserver.getOrigin()}/api/v1/user`, {
        method: "GET",
        headers: {
          Cookie: `session_id=${createdSession.token}`,
        },
      });
      // Return assertions
      expect(response.status).toBe(200);

      const cacheControl = response.headers.get("Cache-Control");
      expect(cacheControl).toBe(
        "no-store, no-cache, must-revalidate, max-age=0",
      );

      const responseBody = await response.json();
      expect(responseBody).toEqual({
        id: createdUser.id,
        username: createdUser.username,
        avatar_style: "default",
        email: createdUser.email,
        features: [
          "create:session",
          "read:session",
          "update:user",
          "read:public_game",
          "import:steam_game",
          "import:nintendo_game",
          "import:playstation_game",
          "import:itch_game",
          "create:wishlist",
          "read:wishlist",
          "delete:wishlist",
          "create:store_follow",
          "read:store_follow",
          "delete:store_follow",
          "read:store_follow_status",
          "create:review",
          "read:review",
          "delete:review",
          "read:game_file",
          "read:library",
          "create:library",
          "create:store",
          "read:public_store",
          "update:store",
          "publish:store",
          "manage:store_members",
          "read:store_statement",
          "read:payout_account",
          "read:store_analytics",
          "manage:payout_account",
          "read:own_sale",
          "create:studio",
          "read:public_studio",
          "update:studio",
          "manage:studio_members",
        ],
        created_at: responseBody.created_at,
        updated_at: responseBody.updated_at,
      });

      expect(uuidVersion(responseBody.id)).toBe(4);
      expect(Date.parse(responseBody.created_at)).not.toBeNaN();
      expect(Date.parse(responseBody.updated_at)).not.toBeNaN();

      // Session assertions
      const renewedSession = await session.findOneValidByToken(
        createdSession.token,
      );
      expect(renewedSession.id).toBe(createdSession.id);
      expect(renewedSession.user_id).toBe(createdUser.id);

      expect(renewedSession.expires_at > createdSession.expires_at).toBe(true);
      expect(renewedSession.updated_at > createdSession.updated_at).toBe(true);

      // Set-Cookie assertions
      const parsedSetCookie = setCookieParser(response, {
        map: true,
      });
      expect(parsedSetCookie.session_id).toEqual({
        name: "session_id",
        value: createdSession.token,
        path: "/",
        maxAge: session.EXPIRATION_IN_MILLISECONDS / 1000,
        httpOnly: true,
        sameSite: "Lax",
      });
    });

    test("With a valid session that is about to expire should return 200 OK", async () => {
      jest.useFakeTimers({
        now: new Date(
          Date.now() - session.EXPIRATION_IN_MILLISECONDS + 30000,
        ).getTime(), // Advancing 30 seconds so the session is not expired yet (30 seconds before the expiration)
        doNotFake: DO_NOT_FAKE_TIMERS_FOR_PRISMA,
      });

      const createdUser = await orchestrator.createUser({
        username: "UserWithSessionAboutToExpire",
      });

      await orchestrator.activateUser(createdUser.id);

      const createdSession = await orchestrator.createSession(createdUser.id);

      jest.useRealTimers();

      expect(createdSession.expires_at > new Date()).toBe(true);

      const response = await fetch(`${webserver.getOrigin()}/api/v1/user`, {
        method: "GET",
        headers: {
          Cookie: `session_id=${createdSession.token}`,
        },
      });
      expect(response.status).toBe(200);
    });

    test("With unexistent session should return 401 Unauthorized", async () => {
      const response = await fetch(`${webserver.getOrigin()}/api/v1/user`, {
        method: "GET",
        headers: {
          Cookie: `session_id=${crypto.randomUUID()}`,
        },
      });
      expect(response.status).toBe(401);

      const responseBody = await response.json();
      expect(responseBody).toEqual({
        name: "UnauthorizedError",
        message: "User does not have a valid session",
        action: "Check if user is logged in and try again",
        status_code: 401,
      });
    });

    test("Without session should return 403 Forbidden", async () => {
      const response = await fetch(`${webserver.getOrigin()}/api/v1/user`, {
        method: "GET",
      });
      expect(response.status).toBe(403);

      const responseBody = await response.json();
      expect(responseBody).toEqual({
        name: "ForbiddenError",
        message: "You do not have permission to perform this action",
        action: "Verify your user has the following features: read:session",
        status_code: 403,
      });
    });

    test("With a disabled user's session should return 403 Forbidden (degraded to anonymous-level access, not logged out)", async () => {
      const createdUser = await orchestrator.createUser({
        username: "UserWithDisabledFeatures",
      });
      await orchestrator.activateUser(createdUser.id);
      const createdSession = await orchestrator.createSession(createdUser.id);
      await orchestrator.disableUser(createdUser.id);

      const response = await fetch(`${webserver.getOrigin()}/api/v1/user`, {
        method: "GET",
        headers: {
          Cookie: `session_id=${createdSession.token}`,
        },
      });
      // The session itself is still valid (not 401) — the user is simply
      // left without the `read:session` feature this route requires, same
      // as any anonymous visitor would be.
      expect(response.status).toBe(403);

      const responseBody = await response.json();
      expect(responseBody).toEqual({
        name: "ForbiddenError",
        message: "You do not have permission to perform this action",
        action: "Verify your user has the following features: read:session",
        status_code: 403,
      });
    });

    test("With expired session should return 401 Unauthorized", async () => {
      jest.useFakeTimers({
        now: new Date(
          Date.now() - session.EXPIRATION_IN_MILLISECONDS,
        ).getTime(),
        doNotFake: DO_NOT_FAKE_TIMERS_FOR_PRISMA,
      });

      const createdUser = await orchestrator.createUser({
        username: "UserWithExpiredSession",
      });
      const createdSession = await orchestrator.createSession(createdUser.id);

      jest.useRealTimers();

      const response = await fetch(`${webserver.getOrigin()}/api/v1/user`, {
        method: "GET",
        headers: {
          Cookie: `session_id=${createdSession.token}`,
        },
      });
      expect(response.status).toBe(401);

      const responseBody = await response.json();
      expect(responseBody).toEqual({
        name: "UnauthorizedError",
        message: "User does not have a valid session",
        action: "Check if user is logged in and try again",
        status_code: 401,
      });
    });
  });
});
