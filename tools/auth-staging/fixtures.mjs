import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import {
  digest,
  grantService,
  openGrantDatabase,
} from "../../models/mcp_connections.mjs";

// The staging process and account API share one private file. Unit tests use memory.
export function stagingDatabase(config) {
  const path =
    process.env.MCP_GRANTS_DB ||
    fileURLToPath(new URL(".state/grants.sqlite", import.meta.url));
  if (!isAbsolute(path))
    throw new Error("MCP_GRANTS_DB must be an absolute path");
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  return testDatabase(config, undefined, path);
}

export function testDatabase(config, now, path = ":memory:") {
  const db = openGrantDatabase(path);
  const grants = grantService(db, config, now);
  db.exec(`
    CREATE TABLE IF NOT EXISTS fixtures (identity TEXT PRIMARY KEY, account TEXT UNIQUE);
    CREATE TABLE IF NOT EXISTS games (account TEXT REFERENCES fixtures(account), game TEXT, added INTEGER);`);
  const key = (web) => digest(JSON.stringify([web.issuer, web.subject]));
  const lookup = (web) =>
    db
      .prepare("SELECT account AS user_id FROM fixtures WHERE identity=?")
      .get(key(web));
  const reader = {
    neonIdentity: { findUnique: ({ where }) => lookup(where.issuer_subject) },
    wishlistItem: {
      findMany: ({ where, take }) =>
        db
          .prepare(
            "SELECT game AS game_id FROM games WHERE account=? ORDER BY added DESC LIMIT ?",
          )
          .all(where.user_id, take),
    },
  };
  function prepare(web) {
    if (web.issuer !== new URL(config.issuer).origin) return false;
    if (!lookup(web)) {
      const account = randomUUID();
      const n = db.prepare("SELECT count(*) AS n FROM fixtures").get().n + 1;
      db.prepare("INSERT INTO fixtures VALUES(?,?)").run(key(web), account);
      db.prepare("INSERT INTO games VALUES(?,?,1),(?,?,2)").run(
        account,
        "Farol " + n,
        account,
        "Órbita " + n,
      );
    }
    return true;
  }
  return {
    ...grants,
    reader,
    prepare,
    decide(web, client, allow, offline) {
      if (
        web.issuer !== new URL(config.issuer).origin ||
        (allow && !lookup(web))
      )
        return false;
      return grants.decide(web, client, allow, offline);
    },
    close: () => db.close(),
  };
}
