import type { NextApiRequest } from "next";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { clients, mcpPath, metadataPath } from "lib/mcp-policy";

export function apiOrigin() {
  if (process.env.VERCEL_ENV === "production")
    return "https://www.manifoldpowered.com";
  if (process.env.VERCEL_ENV === "preview")
    return (
      "https://" + (process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL)
    );
  return process.env.MANIFOLD_PREVIEW_ORIGIN || "http://localhost:3000";
}

export function serverConfig() {
  const origin = apiOrigin();
  const issuer = process.env.NEXT_PUBLIC_NEON_AUTH_URL?.replace(/\/$/, "");
  const production = process.env.VERCEL_ENV === "production";
  const allowedIssuer =
    issuer &&
    URL.canParse(issuer) &&
    (/^https:\/\/[a-z0-9.-]+\.neonauth\.[a-z0-9.-]+\.neon\.tech\/[\w-]+\/auth$/.test(
      issuer,
    ) ||
      (!process.env.VERCEL_ENV &&
        /^http:\/\/127\.0\.0\.1:\d+\/test\/auth$/.test(issuer)));
  if (
    !allowedIssuer ||
    process.env.MCP_DISABLE_PRIVATE === "1" ||
    (production && !issuer.endsWith("/production/auth")) ||
    (!production && issuer.endsWith("/production/auth"))
  )
    return null;
  return {
    issuer,
    webIssuer: new URL(issuer).origin,
    origin,
    resource: origin + mcpPath,
    metadata: origin + metadataPath,
  };
}

export function validOrigin(req: NextApiRequest, requireBrowser = false) {
  const origin = apiOrigin();
  return (
    req.headers.host === new URL(origin).host &&
    (req.headers.origin === origin ||
      (!requireBrowser && req.headers.origin === undefined))
  );
}

export type Config = NonNullable<ReturnType<typeof serverConfig>>;
let cached: { issuer: string; keys: JWTVerifyGetKey } | undefined;
function jwks(issuer: string) {
  if (cached?.issuer !== issuer)
    cached = {
      issuer,
      keys: createRemoteJWKSet(new URL(issuer + "/.well-known/jwks.json"), {
        timeoutDuration: 5000,
      }),
    };
  return cached.keys;
}

export async function verifiedIdentity(
  header: string | undefined,
  config: Config,
  mode: "web" | "delegated",
  keys: JWTVerifyGetKey = jwks(config.issuer),
) {
  const token = /^Bearer ([^\s,]+)$/i.exec(header || "")?.[1];
  if (!token || token.length > 16384) return null;
  const web = mode === "web";
  const issuer = web ? config.webIssuer : config.issuer;
  const audience = web ? config.webIssuer : config.resource;
  const claims = await jwtVerify(token, keys, {
    issuer,
    audience,
    algorithms: ["EdDSA"],
    requiredClaims: ["iat", "exp", "sub"],
  }).catch(() => null);
  const p = claims?.payload;
  if (
    !p ||
    typeof p.sub !== "string" ||
    !p.sub.trim() ||
    !Number.isSafeInteger(p.iat) ||
    !Number.isSafeInteger(p.exp) ||
    p.iat > Math.floor(Date.now() / 1000) ||
    p.exp <= p.iat ||
    (p.aud !== audience &&
      !(Array.isArray(p.aud) && p.aud.length === 1 && p.aud[0] === audience))
  )
    return null;
  if (web)
    return p.emailVerified === true &&
      (p.banned === undefined || p.banned === false) &&
      p.client_id === undefined
      ? { subject: p.sub, kind: "web" as const }
      : null;
  const client = clients.find((c) => c.id === p.client_id);
  if (
    !client ||
    typeof p.sid !== "string" ||
    !p.sid.trim() ||
    p.cnf !== undefined ||
    (p.azp !== undefined && p.azp !== client.id) ||
    (p.scope !== undefined && p.scope !== "" && p.scope !== "offline_access")
  )
    return null;
  return {
    subject: p.sub,
    kind: client.kind,
    sid: p.sid,
    automatic: p.scope === "offline_access",
    issuedAt: p.iat,
    expiresAt: p.exp,
  };
}
export type DelegatedIdentity = Extract<
  NonNullable<Awaited<ReturnType<typeof verifiedIdentity>>>,
  { sid: string }
>;
