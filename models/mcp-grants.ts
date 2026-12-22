import { createHash } from "node:crypto";
import { prisma } from "infra/database";
import type { Config, DelegatedIdentity } from "infra/mcp-auth";
import { clients, purpose, type parseRequest } from "lib/mcp-policy";
import { canList } from "models/wishlist";

type Client = (typeof clients)[number]["kind"];
const hash = (...fields: string[]) =>
  createHash("sha256").update(JSON.stringify(fields)).digest("hex");
const pendingMs = 5 * 60_000;

async function account(config: Config, subject: string) {
  const link = await prisma.neonIdentity.findUnique({
    where: { issuer_subject: { issuer: config.webIssuer, subject } },
    select: {
      created_at: true,
      user: { select: { id: true, features: true } },
    },
  });
  if (!link || !canList(link.user)) return null;
  return {
    user: link.user,
    binding: (client: Client, sid: string) =>
      hash(
        config.issuer,
        config.resource,
        purpose,
        subject,
        link.user.id,
        link.created_at.toISOString(),
        client,
        sid,
      ),
  };
}

export async function consentStatus(
  config: Config,
  subject: string,
  sid: string,
  client: Client,
) {
  const linked = await account(config, subject);
  if (!linked) return "unavailable";
  const previous = await prisma.mcpGrant.findUnique({
    where: { binding: linked.binding(client, sid) },
    select: { revoked_at: true },
  });
  return previous?.revoked_at ? "new_session" : "ready";
}

// The web decision only creates a pending request. Activation requires a
// separately signed OAuth token for this exact account, app and Neon session.
export async function prepareConsent(
  config: Config,
  subject: string,
  sid: string,
  flow: ReturnType<typeof parseRequest>,
  challenge: string,
) {
  const linked = await account(config, subject);
  if (!linked) return "unavailable";
  const binding = linked.binding(flow.client.kind, sid);
  const transaction = hash(
    config.issuer,
    flow.client.id,
    flow.state,
    challenge,
  );
  const current = await prisma.mcpGrant.findUnique({ where: { binding } });
  if (current?.revoked_at) return "new_session";
  if (current?.activated_at) return "ready";
  if (current && current.created_at.getTime() > Date.now() - pendingMs)
    return "ready";
  if (current) {
    const result = await prisma.mcpGrant.updateMany({
      where: {
        id: current.id,
        revoked_at: null,
        activated_at: null,
        transaction: { not: transaction },
      },
      data: { created_at: new Date(), transaction, automatic: flow.offline },
    });
    return result.count === 1 ? "ready" : "unavailable";
  }
  await prisma.mcpGrant.create({
    data: {
      binding,
      transaction,
      user_id: linked.user.id,
      client: flow.client.kind,
      automatic: flow.offline,
    },
  });
  return "ready";
}

async function currentGrant(config: Config, token: DelegatedIdentity) {
  if (token.expiresAt * 1000 <= Date.now()) return null;
  const linked = await account(config, token.subject);
  if (!linked) return null;
  const grant = await prisma.mcpGrant.findUnique({
    where: { binding: linked.binding(token.kind, token.sid) },
  });
  if (
    !grant ||
    grant.revoked_at ||
    grant.client !== token.kind ||
    grant.automatic !== token.automatic ||
    grant.user_id !== linked.user.id ||
    token.issuedAt < Math.floor(grant.created_at.getTime() / 1000) ||
    (!grant.activated_at &&
      grant.created_at.getTime() <= Date.now() - pendingMs)
  )
    return null;
  return { grant, user: linked.user };
}

export async function withPermission<T>(
  config: Config,
  token: DelegatedIdentity,
  read: (user: { id: string; features: string[] }) => Promise<T>,
) {
  const start = await currentGrant(config, token);
  if (!start) return null;
  const data = await read(start.user);
  const current = await currentGrant(config, token);
  if (!current || current.grant.id !== start.grant.id) return null;
  const now = new Date();
  const result = await prisma.mcpGrant.updateMany({
    where: {
      id: start.grant.id,
      revoked_at: null,
      binding: start.grant.binding,
      transaction: start.grant.transaction,
    },
    data: {
      activated_at: current.grant.activated_at ?? now,
      last_used_at: now,
    },
  });
  return result.count === 1 ? data : null;
}

export async function listConnections(user_id: string) {
  const rows = await prisma.mcpGrant.findMany({
    where: {
      user_id,
      revoked_at: null,
      OR: [
        { activated_at: { not: null } },
        { created_at: { gt: new Date(Date.now() - pendingMs) } },
      ],
    },
    orderBy: { created_at: "desc" },
    distinct: ["client"],
    select: {
      id: true,
      client: true,
      automatic: true,
      created_at: true,
      last_used_at: true,
    },
  });
  return rows.map((r) => ({
    id: r.id,
    kind: r.client,
    automatic: r.automatic,
    connectedAt: r.created_at.getTime(),
    lastUsedAt: r.last_used_at?.getTime() ?? null,
  }));
}

export async function disconnect(user_id: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const grant = await tx.mcpGrant.findFirst({
      where: { id, user_id, revoked_at: null },
    });
    if (!grant) return false;
    // One app may have several sessions. Never retire a later reconnection.
    const updated = await tx.mcpGrant.updateMany({
      where: {
        user_id,
        client: grant.client,
        revoked_at: null,
        created_at: { lte: grant.created_at },
      },
      data: { revoked_at: new Date() },
    });
    return updated.count > 0;
  });
}
