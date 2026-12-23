import { createRouter } from "next-connect";
import type { NextApiRequest, NextApiResponse } from "next";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import controller from "infra/controller";
import { prisma } from "infra/database";
import { loginEventContext } from "infra/product_event_context";
import authRateLimit from "infra/auth_rate_limit";
import session from "models/session";
import authorization from "models/authorization";
import otp from "models/otp";
import { desktopProof } from "contracts/desktop/google";
import { issueDesktopCode } from "models/desktop-login";

const base = process.env.NEXT_PUBLIC_NEON_AUTH_URL;
const keys =
  base && createRemoteJWKSet(new URL(base + "/.well-known/jwks.json"));
const claims = z.object({
  sub: z.string().min(1),
  email: z.email().max(234),
  emailVerified: z.literal(true),
  banned: z.literal(false).optional(),
  exp: z.number(),
});
const input = z
  .object({
    desktop: desktopProof.optional(),
    code: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
    username: z
      .string()
      .regex(/^[a-zA-Z0-9]{3,30}$/)
      .optional(),
  })
  .strict();

export default createRouter<NextApiRequest, NextApiResponse>()
  .use(controller.injectAnonymousOrUser)
  .post(controller.canRequest("create:session"), async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!base || !keys) return res.status(404).end();
    const body = input.safeParse(req.body);
    if (!body.success) return res.status(400).end();
    const issuer = new URL(base).origin;
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!token) return res.status(401).end();
    const verified = await jwtVerify(token, keys, {
      issuer,
      audience: issuer,
      requiredClaims: ["exp", "sub", "iat"],
    }).catch(() => null);
    const identity = claims.safeParse(verified?.payload);
    if (!identity.success) return res.status(401).end();
    const email = identity.data.email.toLowerCase();
    const limit = authRateLimit.consume(req, email);
    if (!limit.allowed) {
      res.setHeader("Retry-After", String(limit.retryAfterSeconds));
      return res.status(429).end();
    }
    const key = { issuer, subject: identity.data.sub };
    const linked = await prisma.neonIdentity.findUnique({
      where: { issuer_subject: key },
      include: { user: true },
    });
    let account = linked?.user;
    if (!account) {
      const existing = await prisma.user.findUnique({
        where: { email },
        include: { neon_identity: true },
      });
      if (existing) {
        if (
          existing.neon_identity ||
          !authorization.can(existing, "create:session")
        )
          return res.status(403).end();
        if (!body.data.code) {
          const { code, otp: challenge } = await otp.create(existing.id);
          await otp.sendEmailToUser(existing, code, challenge);
          return res.status(202).json({ step: "link", email });
        }
        const owner = await otp.validateAndConsume(email, body.data.code);
        if (owner.id !== existing.id) return res.status(403).end();
        try {
          await prisma.neonIdentity.create({
            data: { ...key, user_id: owner.id },
          });
        } catch (error) {
          // Another callback may have linked either side while the OTP was open.
          if ((error as { code?: string }).code === "P2002")
            return res.status(403).end();
          throw error;
        }
        account = owner;
      } else {
        if (!body.data.username)
          return res.status(202).json({ step: "username" });
        if (!authorization.can(req.context.user, "create:user"))
          return res.status(403).end();
        try {
          account = await prisma.user.create({
            data: {
              email,
              username: body.data.username.toLowerCase(),
              features: authorization.ACTIVATED_USER_FEATURES,
              neon_identity: { create: key },
            },
          });
        } catch (error) {
          if ((error as { code?: string }).code === "P2002")
            return res.status(409).end();
          throw error;
        }
      }
    }
    if (!authorization.can(account, "create:session"))
      return res.status(403).end();
    if (body.data.desktop) {
      const code = await issueDesktopCode(account.id, body.data.desktop);
      authRateLimit.reset(email);
      return res.status(201).json({ code });
    }
    const created = await session.create(account.id);
    authRateLimit.reset(email);
    controller.setSessionCookie(res, created.token);
    await loginEventContext(req, res, account.id);
    return res.status(201).json({ authenticated: true });
  })
  .handler(controller.errorHandlers);
