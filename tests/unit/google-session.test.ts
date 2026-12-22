import type { NextApiRequest, NextApiResponse } from "next";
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
async function request(body = {}) {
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
  await handler(req, res as unknown as NextApiResponse);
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
