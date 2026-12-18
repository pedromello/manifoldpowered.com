// Shared by the staging MCP and the signed-in account API on the same host.
// Only the OAuth service can grant access. The account API can list or revoke.
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");

export function connectionStore(
  db,
  { issuer, resource },
  now = () => Math.floor(Date.now() / 1000),
) {
  const webIssuer = new URL(issuer).origin;
  const scope = "wishlist:read";
  const namespace = digest(JSON.stringify([issuer, resource, scope]));
  const owner = (web) => {
    if (web.issuer !== webIssuer || !web.subject)
      throw new Error("Unknown web identity");
    return digest(JSON.stringify([namespace, web.subject]));
  };
  db.exec("PRAGMA busy_timeout=3000");
  const list = db.prepare(`SELECT id, kind, offline, since, last_used
    FROM mcp_grants WHERE owner=? AND revoked IS NULL ORDER BY since DESC, kind`);
  const remove = db.prepare(`UPDATE mcp_grants SET revoked=?
    WHERE owner=? AND id=? AND revoked IS NULL`);
  return {
    list(web) {
      return list
        .all(owner(web))
        .map((row) => ({
          id: row.id,
          kind: row.kind,
          automatic: !!row.offline,
          connectedAt: row.since * 1000,
          lastUsedAt: row.last_used === null ? null : row.last_used * 1000,
        }));
    },
    revoke(web, id) {
      return remove.run(now(), owner(web), id).changes === 1;
    },
    owner,
  };
}

export function openGrantDatabase(path) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS mcp_grants (
      id TEXT NOT NULL UNIQUE, owner TEXT NOT NULL, client TEXT NOT NULL,
      kind TEXT NOT NULL, offline INTEGER NOT NULL, since INTEGER NOT NULL,
      last_used INTEGER, revoked INTEGER, PRIMARY KEY (owner,client)
    ) STRICT;`);
  return db;
}

export function grantService(
  db,
  config,
  now = () => Math.floor(Date.now() / 1000),
) {
  const { issuer, resource, clients } = config;
  const { list, revoke, owner } = connectionStore(db, config, now);
  const save =
    db.prepare(`INSERT INTO mcp_grants(id,owner,client,kind,offline,since)
    VALUES(?,?,?,?,?,?) ON CONFLICT(owner,client) DO UPDATE SET
    id=excluded.id, kind=excluded.kind, offline=excluded.offline,
    since=MAX(excluded.since,COALESCE(mcp_grants.revoked+1,0)), last_used=NULL, revoked=NULL`);
  const cancel = db.prepare(
    "UPDATE mcp_grants SET revoked=? WHERE owner=? AND client=? AND revoked IS NULL",
  );
  const matched =
    db.prepare(`SELECT id FROM mcp_grants WHERE owner=? AND client=?
    AND revoked IS NULL AND offline=? AND since<=?`);
  const touch = db.prepare(
    "UPDATE mcp_grants SET last_used=? WHERE id=? AND revoked IS NULL",
  );
  return {
    list,
    revoke,
    decide(web, clientId, allow, offline) {
      const kind = clients.find((c) => c.id === clientId)?.kind;
      if (!kind) return false;
      const key = owner(web),
        client = digest(clientId);
      if (allow)
        save.run(randomUUID(), key, client, kind, Number(offline), now());
      else cancel.run(now(), key, client);
      return true;
    },
    permitted(token) {
      if (token.issuer !== issuer || token.resource !== resource) return null;
      const key = owner({
        issuer: new URL(issuer).origin,
        subject: token.subject,
      });
      return (
        matched.get(
          key,
          digest(token.client),
          Number(token.offline),
          token.issuedAt,
        )?.id ?? null
      );
    },
    recordRead(id) {
      return touch.run(now(), id).changes === 1;
    },
  };
}
