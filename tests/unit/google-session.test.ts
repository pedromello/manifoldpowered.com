import type { NextApiRequest, NextApiResponse } from "next";
import { createHash, randomBytes } from "node:crypto";
import { desktopCallback, desktopAttempt } from "contracts/desktop/google";
import redeem from "pages/api/v1/sessions/google/desktop";
import { jwtVerify } from "jose";
import { prisma } from "infra/database";
import session from "models/session";
import otp from "models/otp";
import authorization from "models/authorization";

jest.mock("jose", () => ({
  createRemoteJWKSet: () => jest.fn(),
  jwtVerify: jest.fn(),
}));
jest.mock("infra/database", () => ({
  prisma: {
    desktopLoginGrant: {
      create: jest.fn(),
      deleteMany: jest.fn(),
      delete: jest.fn(),
    },
    user: { findUnique: jest.fn(), create: jest.fn() },
    neonIdentity: { findUnique: jest.fn(), create: jest.fn() },
  },
}));
jest.mock("models/session", () => ({
  create: jest.fn(),
  EXPIRATION_IN_MILLISECONDS: 60000,
}));
jest.mock("models/otp", () => ({
  create: jest.fn(),
  sendEmailToUser: jest.fn(),
  validateAndConsume: jest.fn(),
}));
jest.mock("infra/product_event_context", () => ({
  loginEventContext: jest.fn(),
}));
jest.mock("infra/auth_rate_limit", () => ({
  consume: () => ({ allowed: true }),
  reset: jest.fn(),
}));

const issuer = "https://auth.example.test";
const identity = {
  sub: "subject",
  email: "person@example.test",
  emailVerified: true,
  exp: 2000000000,
};
const owner = {
  id: "original",
  email: identity.email,
  features: authorization.ACTIVATED_USER_FEATURES,
};
let handler: typeof import("pages/api/v1/sessions/google").default;
beforeAll(async () => {
  const previous = process.env.NEXT_PUBLIC_NEON_AUTH_URL;
  process.env.NEXT_PUBLIC_NEON_AUTH_URL = issuer + "/neondb/auth";
  try {
    handler = (await import("pages/api/v1/sessions/google")).default;
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_NEON_AUTH_URL;
    else process.env.NEXT_PUBLIC_NEON_AUTH_URL = previous;
  }
});
beforeEach(() => {
  jest.resetAllMocks();
  (jwtVerify as jest.Mock).mockResolvedValue({ payload: identity });
  (session.create as jest.Mock).mockResolvedValue({ token: "test" });
});
async function request(body = {}, endpoint = handler) {
  const req = {
    method: "POST",
    url: "/api/v1/sessions/google",
    headers: { authorization: "Bearer synthetic" },
    body,
  } as NextApiRequest;
  const res = {
    status: jest.fn().mockReturnThis(),
    setHeader: jest.fn(),
    getHeader: jest.fn(),
    end: jest.fn(),
    json: jest.fn(),
  };
  await endpoint(req, res as unknown as NextApiResponse);
  return res;
}
test.each([{ emailVerified: false }, { banned: true }, { sub: "" }])(
  "rejects invalid identity %j",
  async (fields) => {
    (jwtVerify as jest.Mock).mockResolvedValue({
      payload: { ...identity, ...fields },
    });
    expect((await request()).status).toHaveBeenCalledWith(401);
    expect(prisma.neonIdentity.findUnique).not.toHaveBeenCalled();
  },
);
test("pins the issuer and audience and fails closed on verification errors", async () => {
  (jwtVerify as jest.Mock).mockRejectedValue(new Error());
  expect((await request()).status).toHaveBeenCalledWith(401);
  expect(jwtVerify).toHaveBeenCalledWith(
    "synthetic",
    expect.anything(),
    expect.objectContaining({ issuer, audience: issuer }),
  );
  expect(session.create).not.toHaveBeenCalled();
});
test("email alone triggers an OTP and cannot link an existing account", async () => {
  (prisma.user.findUnique as jest.Mock).mockResolvedValue(owner);
  const challenge = { recipient_email: owner.email, email_version: 0 };
  (otp.create as jest.Mock).mockResolvedValue({
    code: "123456",
    otp: challenge,
  });
  expect((await request()).json).toHaveBeenCalledWith({
    step: "link",
    email: owner.email,
  });
  expect(otp.sendEmailToUser).toHaveBeenCalledWith(owner, "123456", challenge);
  expect(prisma.neonIdentity.create).not.toHaveBeenCalled();
  expect(session.create).not.toHaveBeenCalled();
});
test("links only the verified owner and reuses the original ID", async () => {
  (prisma.user.findUnique as jest.Mock).mockResolvedValue(owner);
  (otp.validateAndConsume as jest.Mock).mockResolvedValue(owner);
  expect((await request({ code: "123456" })).status).toHaveBeenCalledWith(201);
  expect(otp.validateAndConsume).toHaveBeenCalledWith(owner.email, "123456");
  expect(prisma.neonIdentity.create).toHaveBeenCalledWith({
    data: { issuer, subject: identity.sub, user_id: owner.id },
  });
  expect(session.create).toHaveBeenCalledWith(owner.id);
});
test("refuses a concurrent link collision", async () => {
  (prisma.user.findUnique as jest.Mock).mockResolvedValue(owner);
  (otp.validateAndConsume as jest.Mock).mockResolvedValue(owner);
  (prisma.neonIdentity.create as jest.Mock).mockRejectedValue({
    code: "P2002",
  });
  expect((await request({ code: "123456" })).status).toHaveBeenCalledWith(403);
  expect(session.create).not.toHaveBeenCalled();
});
test("repeat login uses the identity and checks current permissions", async () => {
  (prisma.neonIdentity.findUnique as jest.Mock)
    .mockResolvedValueOnce({ user: owner })
    .mockResolvedValueOnce({ user: { ...owner, features: [] } });
  expect((await request()).status).toHaveBeenCalledWith(201);
  expect((await request()).status).toHaveBeenCalledWith(403);
  expect(prisma.user.findUnique).not.toHaveBeenCalled();
  expect(session.create).toHaveBeenCalledTimes(1);
});
test("new users choose a username before creating the linked account", async () => {
  expect((await request()).json).toHaveBeenCalledWith({ step: "username" });
  expect(prisma.user.create).not.toHaveBeenCalled();
  (prisma.user.create as jest.Mock).mockResolvedValue(owner);
  expect((await request({ username: "Example" })).status).toHaveBeenCalledWith(
    201,
  );
  expect(prisma.user.create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      username: "example",
      neon_identity: { create: { issuer, subject: identity.sub } },
    }),
  });
});

describe("Manifold Desktop", () => {
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const desktop = { state, challenge };
  const attempt = { ...desktop, port: "51900" };

  test("only returns a code to a fixed loopback path, never a supplied origin", () => {
    const code = randomBytes(32).toString("base64url");
    expect(desktopCallback(attempt, code)).toEqual(
      `http://127.0.0.1:51900/callback?state=${state}&code=${code}`,
    );
    expect(desktopCallback(attempt)).toContain("&error=access_denied");
    for (const port of [
      "443",
      "65536",
      "51900@example.test",
      "51900/other",
      ["51900"],
    ]) {
      expect(desktopAttempt.safeParse({ ...attempt, port }).success).toBe(
        false,
      );
    }
    expect(
      desktopAttempt.safeParse({
        ...attempt,
        redirect_uri: "https://example.test",
      }).success,
    ).toBe(false);
  });

  test("still requires the account owner's OTP before issuing a grant", async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue(owner);
    (otp.create as jest.Mock).mockResolvedValue({ code: "123456" });
    expect((await request({ desktop })).status).toHaveBeenCalledWith(202);
    expect(prisma.desktopLoginGrant.create).not.toHaveBeenCalled();
  });

  test("binds a single-use code to the original verifier and state, not the browser cookie", async () => {
    (prisma.neonIdentity.findUnique as jest.Mock).mockResolvedValue({
      user: owner,
    });
    const before = Date.now();
    const response = await request({ desktop });
    expect(response.status).toHaveBeenCalledWith(201);
    expect(session.create).not.toHaveBeenCalled();
    const { code } = response.json.mock.calls[0][0];
    const grant = (prisma.desktopLoginGrant.create as jest.Mock).mock
      .calls[0][0].data;
    expect(grant).toEqual({
      user_id: owner.id,
      digest: createHash("sha256")
        .update([code, state, challenge].join("."))
        .digest("hex"),
      expires_at: expect.any(Date),
    });
    expect(grant.expires_at.getTime()).toBeGreaterThanOrEqual(before + 60_000);
    expect(grant.expires_at.getTime()).toBeLessThanOrEqual(Date.now() + 60_000);
    let used = false;
    (prisma.desktopLoginGrant.delete as jest.Mock).mockImplementation(
      async ({ where }) => {
        if (
          used ||
          where.digest !== grant.digest ||
          !(where.expires_at.gt < grant.expires_at)
        )
          throw { code: "P2025" };
        used = true;
        return grant;
      },
    );
    (prisma.user.findUnique as jest.Mock).mockResolvedValue(owner);
    (session.create as jest.Mock).mockResolvedValue({
      user_id: owner.id,
      token: "synthetic",
    });
    const exchange = { code, state, verifier };
    for (const invalid of [
      { ...exchange, verifier: state },
      { ...exchange, state: verifier },
    ]) {
      expect((await request(invalid, redeem)).status).toHaveBeenCalledWith(401);
    }
    const ok = await request(exchange, redeem);
    expect(ok.status).toHaveBeenCalledWith(201);
    expect(ok.json).toHaveBeenCalledWith(
      expect.objectContaining({ token: "synthetic" }),
    );
    expect((await request(exchange, redeem)).status).toHaveBeenCalledWith(401);
    expect(session.create).toHaveBeenCalledTimes(1);
    expect(session.create).toHaveBeenCalledWith(owner.id);
  });

  test("rejects malformed, expired and disabled-account grants", async () => {
    const exchange = { code: state, state, verifier };
    expect(
      (await request({ ...exchange, verifier: "" }, redeem)).status,
    ).toHaveBeenCalledWith(400);
    (prisma.desktopLoginGrant.delete as jest.Mock)
      .mockRejectedValueOnce({ code: "P2025" })
      .mockResolvedValueOnce({ user_id: owner.id });
    expect((await request(exchange, redeem)).status).toHaveBeenCalledWith(401);
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      ...owner,
      features: [],
    });
    expect((await request(exchange, redeem)).status).toHaveBeenCalledWith(403);
    expect(session.create).not.toHaveBeenCalled();
  });
});
