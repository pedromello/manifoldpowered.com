import { createHash, randomUUID } from "node:crypto";

// The hosted profiles support only the two offline_access clients.
export function hostedStore(
  config,
  db,
  now = () => Math.floor(Date.now() / 1000),
) {
  const { issuer, resource, clients, fixtureNumber, realWishlist } = config;
  const purpose = realWishlist ? "wishlist:read:store:v1" : "wishlist:read";
  const origin = new URL(issuer).origin;
  const fixture = ({ issuer: webIssuer, subject }) =>
    webIssuer === origin && typeof subject === "string"
      ? fixtureNumber(subject)
      : 0;
  function owner(web) {
    if (!fixture(web)) throw new Error("Unknown web identity");
    return createHash("sha256")
      .update(JSON.stringify([issuer, resource, purpose, web.subject]))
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
  async function prepare(web) {
    if (!fixture(web)) return false;
    if (!realWishlist) return true;
    const { rows } = await db.query(
      "SELECT man29_mcp.read_wishlist($1,NULL,NULL,NULL) IS NOT NULL AS eligible",
      [owner(web)],
    );
    return rows[0]?.eligible === true;
  }
  function authorizedIdentity(token) {
    const web = { issuer: origin, subject: token.subject };
    const kind = kindOf(token.client);
    if (
      !kind ||
      !token.offline ||
      token.issuer !== issuer ||
      token.resource !== resource ||
      !fixture(web)
    )
      return null;
    return [owner(web), kind];
  }
  return {
    reader: realWishlist ? undefined : reader,
    prepare,
    async titles(token, grant) {
      if (!realWishlist || !grant || !Number.isSafeInteger(token.issuedAt))
        return null;
      const identity = authorizedIdentity(token);
      if (!identity) return null;
      const { rows } = await db.query(
        "SELECT man29_mcp.read_wishlist($1,$2,$3,$4) AS titles",
        [...identity, grant, token.issuedAt],
      );
      const titles = rows[0]?.titles;
      return Array.isArray(titles) &&
        titles.length <= 50 &&
        titles.every((title) => typeof title === "string")
        ? titles
        : null;
    },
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
      if (allow && !(await prepare(web))) return false;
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
      const identity = authorizedIdentity(token);
      if (!identity) return null;
      const { rows } = await db.query(
        "SELECT id FROM man29_mcp.grants WHERE owner=$1 AND kind=$2 AND revoked IS NULL AND since <= $3",
        [...identity, token.issuedAt],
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
