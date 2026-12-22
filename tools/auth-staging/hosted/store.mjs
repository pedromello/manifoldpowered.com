import { createHash, randomUUID } from "node:crypto";

// The dedicated host only supports the two offline_access clients. Never read store data.
export function hostedStore(
  config,
  db,
  now = () => Math.floor(Date.now() / 1000),
) {
  const { issuer, resource, clients, fixtureNumber } = config;
  const origin = new URL(issuer).origin;
  const fixture = ({ issuer: webIssuer, subject }) =>
    webIssuer === origin && typeof subject === "string"
      ? fixtureNumber(subject)
      : 0;
  function owner(web) {
    if (!fixture(web)) throw new Error("Unknown web identity");
    return createHash("sha256")
      .update(JSON.stringify([issuer, resource, "wishlist:read", web.subject]))
      .digest("hex");
  }
  const kindOf = (id) =>
    clients.find((c) => c.id === id && c.renewalOnly)?.kind;
  const reader = {
    neonIdentity: {
      findUnique({ where }) {
        const account = fixture(where.issuer_subject);
        return account ? { user_id: account } : null;
      },
    },
    wishlistItem: {
      findMany({ where, take }) {
        if (![1, 2].includes(where.user_id)) return [];
        return ["\u00d3rbita", "Farol"]
          .slice(0, take)
          .map((name) => ({ game_id: name + " " + where.user_id }));
      },
    },
  };
  return {
    reader,
    prepare: (web) => !!fixture(web),
    async list(web) {
      const { rows } = await db.query(
        "SELECT id,kind,since,last_used FROM man29_mcp.grants WHERE owner=$1 AND revoked IS NULL ORDER BY since DESC,kind",
        [owner(web)],
      );
      return rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        automatic: true,
        connectedAt: Number(row.since) * 1000,
        lastUsedAt:
          row.last_used === null ? null : Number(row.last_used) * 1000,
      }));
    },
    async revoke(web, id) {
      return (
        (
          await db.query(
            "UPDATE man29_mcp.grants SET revoked=$1 WHERE owner=$2 AND id=$3 AND revoked IS NULL",
            [now(), owner(web), id],
          )
        ).rowCount === 1
      );
    },
    async decide(web, client, allow, offline) {
      const kind = kindOf(client);
      if (!kind || !offline || !fixture(web)) return false;
      const values = [now(), owner(web), kind];
      if (allow) {
        await db.query(
          `INSERT INTO man29_mcp.grants AS g (since,owner,kind,id) VALUES ($1,$2,$3,$4)
          ON CONFLICT (owner,kind) DO UPDATE SET since=GREATEST(excluded.since,g.revoked+1,g.since),
          id=excluded.id,last_used=NULL,revoked=NULL`,
          [...values, randomUUID()],
        );
      } else {
        await db.query(
          "UPDATE man29_mcp.grants SET revoked=$1 WHERE owner=$2 AND kind=$3 AND revoked IS NULL",
          values,
        );
      }
      return true;
    },
    async permitted(token) {
      const kind = kindOf(token.client);
      const web = { issuer: origin, subject: token.subject };
      if (
        !kind ||
        !token.offline ||
        token.issuer !== issuer ||
        token.resource !== resource ||
        !fixture(web)
      )
        return null;
      const { rows } = await db.query(
        "SELECT id FROM man29_mcp.grants WHERE owner=$1 AND kind=$2 AND revoked IS NULL AND since <= $3",
        [owner(web), kind, token.issuedAt],
      );
      return rows[0]?.id ?? null;
    },
    async recordRead(id) {
      return (
        (
          await db.query(
            "UPDATE man29_mcp.grants SET last_used=GREATEST(last_used,$1) WHERE id=$2 AND revoked IS NULL",
            [now(), id],
          )
        ).rowCount === 1
      );
    },
  };
}
