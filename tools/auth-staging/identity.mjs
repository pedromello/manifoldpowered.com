import { createRemoteJWKSet, jwtVerify } from "jose";
import { validScopes } from "./policy.mjs";

export function verifier(
  { issuer, resource, clients, acceptsSubject },
  keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks.json")),
) {
  const webIssuer = new URL(issuer).origin;

  async function verify(header, expectedIssuer, audience) {
    const token = /^Bearer ([^\s,]+)$/i.exec(header)?.[1];
    if (!token) return null;
    const verified = await jwtVerify(token, keys, {
      algorithms: ["EdDSA"],
      issuer: expectedIssuer,
      audience,
      requiredClaims: ["iat", "exp", "sub"],
    }).catch(() => null);
    const p = verified?.payload;
    if (
      !p ||
      typeof p.sub !== "string" ||
      !p.sub.trim() ||
      (acceptsSubject && !acceptsSubject(p.sub)) ||
      !Number.isSafeInteger(p.iat) ||
      p.iat > Math.floor(Date.now() / 1000) ||
      !Number.isSafeInteger(p.exp) ||
      p.exp <= p.iat ||
      (p.aud !== audience &&
        !(Array.isArray(p.aud) && p.aud.length === 1 && p.aud[0] === audience))
    )
      return null;
    return p;
  }

  return {
    async web(header) {
      const p = await verify(header, webIssuer, webIssuer);
      if (
        !p ||
        p.emailVerified !== true ||
        (p.banned !== undefined && p.banned !== false) ||
        p.client_id !== undefined
      )
        return null;
      return { issuer: webIssuer, subject: p.sub };
    },
    async delegated(header) {
      const p = await verify(header, issuer, resource);
      if (!p) return null;
      const client = clients.find((c) => c.id === p.client_id);
      if (
        !validScopes(p.scope, client) ||
        (p.azp !== undefined && p.azp !== p.client_id) ||
        p.cnf !== undefined
      )
        return null;
      return {
        issuer: p.iss,
        subject: p.sub,
        client: p.client_id,
        resource,
        offline: p.scope.includes("offline_access"),
        issuedAt: p.iat,
      };
    },
  };
}

// Only after verification and an explicit matching grant. The web key matches
// MAN-28's NeonIdentity. No lookup by email and no automatic account linking.
export async function ownWishlist(reader, delegated) {
  const key = {
    issuer: new URL(delegated.issuer).origin,
    subject: delegated.subject,
  };
  const identity = await reader.neonIdentity.findUnique({
    where: { issuer_subject: key },
    select: { user_id: true },
  });
  if (!identity?.user_id) return null;
  return reader.wishlistItem.findMany({
    where: { user_id: identity.user_id },
    select: { game_id: true },
    orderBy: { added_at: "desc" },
    take: 50,
  });
}
