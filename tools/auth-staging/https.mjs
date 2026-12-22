// TLS on loopback only. A dedicated host can supply its own origin and certificate.
import { execFileSync } from "node:child_process";
import { createServer, get } from "node:https";
import { serve } from "@hono/node-server";
import { once } from "node:events";
import assert from "node:assert/strict";
import { createApp } from "./app.mjs";
import { browserAssets } from "./assets.mjs";
import { stagingDatabase, testDatabase } from "./fixtures.mjs";
import { readFileSync } from "node:fs";
import { isolatedConfig } from "./isolated.mjs";
import { allowedClients } from "./policy.mjs";

const isolated = process.argv.includes("--isolated");
const localOrigin = "https://localhost:47828";
const config = isolated
  ? isolatedConfig(process.env)
  : {
      issuer: (await import("./config.mjs")).issuer,
      origin: localOrigin,
      resource: localOrigin + "/mcp",
      clients: allowedClients(null, true),
    };
if (config.realWishlist)
  throw new Error("Use the restricted hosted build for store data");
const openssl =
  process.env.OPENSSL ||
  (process.platform === "win32"
    ? "C:/Program Files/Git/usr/bin/openssl.exe"
    : "openssl");
function ephemeralCertificate() {
  try {
    const pem = execFileSync(
      openssl,
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
        "-addext",
        "subjectAltName=DNS:localhost",
        "-keyout",
        "-",
        "-out",
        "-",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    const cert = pem.match(
      /-----BEGIN CERTIFICATE-----[^]*?-----END CERTIFICATE-----/,
    )[0];
    return { cert, key: pem.replace(cert, ""), minVersion: "TLSv1.2" };
  } catch {
    throw new Error("OpenSSL is required. Set OPENSSL to the executable.");
  }
}
const tls = isolated
  ? {
      cert: readFileSync(process.env.MCP_TEST_CERT_PATH),
      key: readFileSync(process.env.MCP_TEST_KEY_PATH),
      minVersion: "TLSv1.2",
    }
  : ephemeralCertificate();
const db = process.argv.includes("--check")
  ? testDatabase(config)
  : stagingDatabase(config);
const app = createApp(config, db, await browserAssets(config));
const server = serve({
  createServer,
  serverOptions: tls,
  hostname: "127.0.0.1",
  port: 47828,
  fetch: app.fetch,
});
await once(server, "listening");
if (process.argv.includes("--check")) {
  try {
    for (const [path, status] of [
      ["/login", 200],
      ["/consent", 200],
      ["/browser.js", 200],
      ["/style.css", 200],
      ["/brand.png", 200],
      ["/callback", 404],
      ["/mcp", 401],
      ["/.well-known/oauth-protected-resource/mcp", 200],
    ]) {
      const result = await new Promise((resolve, reject) => {
        get(
          localOrigin + path,
          {
            ca: tls.cert,
            family: 4,
            servername: new URL(config.origin).hostname,
            headers: { host: new URL(config.origin).host },
          },
          (res) => {
            let data = "";
            res.on("data", (chunk) => {
              if (path.startsWith("/.")) data += chunk;
            });
            res.on("end", () =>
              resolve({ status: res.statusCode, headers: res.headers, data }),
            );
          },
        ).on("error", reject);
      });
      assert.equal(result.status, status);
      assert.equal(result.headers["cache-control"], "no-store");
      assert.match(
        result.headers["content-security-policy"],
        /frame-ancestors 'none'/,
      );
      if (result.data) {
        const meta = JSON.parse(result.data);
        assert.ok(
          meta.resource === config.resource &&
            meta.authorization_servers[0] === config.issuer,
        );
      }
      console.log("HTTPS", path, status);
    }
  } finally {
    server.close();
    db.close();
  }
} else console.log("TLS listening on loopback only (47828)");
