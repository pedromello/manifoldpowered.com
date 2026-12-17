import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

// Disposable test data only. No DATABASE_URL, Prisma migration or shared state.
export function testDatabase(
  { issuer, resource },
  now = () => Math.floor(Date.now() / 1000),
) {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE fixtures (web_issuer TEXT, subject TEXT, account TEXT UNIQUE,
      PRIMARY KEY (web_issuer,subject));
    CREATE TABLE games (account TEXT REFERENCES fixtures(account), game TEXT, added INTEGER);
    CREATE TABLE grants (issuer TEXT, subject TEXT, client TEXT, resource TEXT,
      permission TEXT, offline INTEGER, since INTEGER, until INTEGER,
      PRIMARY KEY(issuer,subject,client,resource,permission));
  `);
  const lookup = ({ issuer, subject }) =>
    db
      .prepare(
        "SELECT account AS user_id FROM fixtures WHERE web_issuer=? AND subject=?",
      )
      .get(issuer, subject);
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
  const permission = "wishlist:read";
  function prepare(web) {
    if (web.issuer !== new URL(issuer).origin) return false;
    if (!lookup(web)) {
      const account = randomUUID();
      const n = db.prepare("SELECT count(*) AS n FROM fixtures").get().n + 1;
      db.prepare("INSERT INTO fixtures VALUES(?,?,?)").run(
        web.issuer,
        web.subject,
        account,
      );
      db.prepare("INSERT INTO games VALUES(?,?,1),(?,?,2)").run(
        account,
        "Farol " + n,
        account,
        "Órbita " + n,
      );
    }
    return true;
  }
  function decide(web, client, allow, offline) {
    if (web.issuer !== new URL(issuer).origin || (allow && !lookup(web)))
      return false;
    const params = [issuer, web.subject, client, resource, permission];
    if (allow) {
      const since = now();
      db.prepare("INSERT OR REPLACE INTO grants VALUES(?,?,?,?,?,?,?,?)").run(
        ...params,
        Number(offline),
        since,
        since + 900,
      );
    } else {
      db.prepare(
        "DELETE FROM grants WHERE issuer=? AND subject=? AND client=? AND resource=? AND permission=?",
      ).run(...params);
    }
    return true;
  }
  function permitted(token) {
    return !!db
      .prepare(
        `SELECT 1 FROM grants WHERE issuer=? AND subject=? AND client=?
      AND resource=? AND permission=? AND offline=? AND since<=? AND until>?`,
      )
      .get(
        token.issuer,
        token.subject,
        token.client,
        token.resource,
        permission,
        Number(token.offline),
        token.issuedAt,
        now(),
      );
  }
  return { reader, prepare, decide, permitted, close: () => db.close() };
}
