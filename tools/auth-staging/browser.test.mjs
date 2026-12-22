// Isolated Chrome contexts. Fulfill every request locally, including a synthetic AS.
// The Neon browser SDK, page scripts, signature verification, MCP and DB are real.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { createLocalJWKSet, generateKeyPair, exportJWK, SignJWT } from "jose";
import { chromium } from "playwright-core";
import { createApp } from "./app.mjs";
import { browserAssets } from "./assets.mjs";
import { testDatabase } from "./fixtures.mjs";
import { allowedClients } from "./policy.mjs";

const origin = "https://localhost:47828";
const web = "https://auth.example.test";
const issuer = web + "/test/auth";
const client = "local";
const resource = origin + "/mcp";
const config = { origin, issuer, resource, clients: allowedClients(client) };
const pair = await generateKeyPair("EdDSA");
const keys = createLocalJWKSet({ keys: [await exportJWK(pair.publicKey)] });

test("Chrome with simulated Neon • deny, allow, independent lists, refresh, revoke and recheck", async (t) => {
  const db = testDatabase(config);
  t.after(() => db.close());
  const assets = await browserAssets(config);
  assets.html = assets.html.replace("Staging</small>", "Simulação</small>");
  const app = createApp(config, db, assets, keys);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  t.after(() => browser.close());

  async function run(sub, mode, width = 390, height = 844) {
    const offline = mode === "renew";
    const allow = mode !== "deny";
    let signedIn = allow;
    const context = await browser.newContext({
      viewport: { width, height },
      reducedMotion: mode === "deny" ? "reduce" : "no-preference",
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const issue = (claims) =>
      new SignJWT({ sub, ...claims })
        .setProtectedHeader({ alg: "EdDSA" })
        .setIssuedAt()
        .setExpirationTime("15m")
        .sign(pair.privateKey);
    let q,
      revoked = false,
      exchanges = 0,
      consent = false;
    const statuses = [];
    const paths = [];
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      const path = url.pathname;
      paths.push(req.method() + " " + path);
      if (url.origin === origin) {
        const headers = { ...req.headers(), host: url.host };
        const response = await app.request(url.href, {
          method: req.method(),
          headers,
          body: req.postDataBuffer() ?? undefined,
        });
        if (path === "/mcp") statuses.push(response.status);
        return route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()),
        });
      }
      if (url.origin !== web) return route.abort();
      const headers = {
        "access-control-allow-origin": origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers":
          req.headers()["access-control-request-headers"] || "content-type",
      };
      const json = (json, status = 200) =>
        route.fulfill({ status, headers, json });
      const redirect = (url) =>
        route.fulfill({ status: 302, headers: { location: url } });
      if (req.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers });
      switch (path.slice("/test/auth".length)) {
        case "/get-session":
          if (!signedIn) return json(null);
          return json({
            user: { id: sub },
            session: {
              id: "synthetic",
              expiresAt: new Date(Date.now() + 600000).toISOString(),
            },
          });
        case "/token":
          return json({
            token: await issue({ iss: web, aud: web, emailVerified: true }),
          });
        case "/sign-in/social": {
          const body = req.postDataJSON();
          if (
            body.provider !== "google" ||
            body.callbackURL !== origin + "/login?" + q ||
            new URLSearchParams(body.oauth_query).get("sig") !== "synthetic"
          )
            return json({}, 400);
          signedIn = true;
          return json({ redirect: true, url: body.callbackURL });
        }
        case "/oauth2/continue":
          if (
            !signedIn ||
            new URLSearchParams(req.postDataJSON().oauth_query).get("sig") !==
              "synthetic"
          )
            return json({}, 400);
          return json({ redirect: true, url: origin + "/consent?" + q });
        case "/oauth2/authorize": {
          q = url.searchParams;
          if (
            q.get("resource") !== resource ||
            q.get("code_challenge_method") !== "S256"
          )
            return json({}, 400);
          for (const field of [...q.keys()]) q.append("ba_param", field);
          q.append("ba_param", "ba_param");
          q.set("sig", "synthetic");
          return redirect(origin + (signedIn ? "/consent?" : "/login?") + q);
        }
        case "/oauth2/public-client":
          return json({
            client_id: client,
            redirect_uris: [origin + "/callback"],
          });
        case "/oauth2/consent": {
          const body = req.postDataJSON();
          if (
            body.accept !== allow ||
            new URLSearchParams(body.oauth_query).get("sig") !== "synthetic"
          )
            return json({}, 400);
          consent = true;
          const params = new URLSearchParams({
            iss: issuer,
            state: q.get("state"),
            ...(allow ? { code: "synthetic" } : { error: "access_denied" }),
          });
          return json({ redirect: true, url: origin + "/callback?" + params });
        }
        case "/oauth2/token": {
          const form = new URLSearchParams(req.postData());
          if (form.get("resource") !== resource || !consent || !allow)
            return json({}, 400);
          if (
            !exchanges &&
            createHash("sha256")
              .update(form.get("code_verifier"))
              .digest("base64url") !== q.get("code_challenge")
          )
            return json({}, 400);
          exchanges++;
          if (revoked) return json({ error: "invalid_grant" }, 400);
          return json({
            access_token: await issue({
              iss: issuer,
              aud: q.get("scope").split(" ").includes("openid")
                ? [resource, issuer + "/oauth2/userinfo"]
                : resource,
              scope: q.get("scope"),
              client_id: client,
            }),
            refresh_token: "test-" + exchanges,
            expires_in: offline ? 3600 : 1,
          });
        }
        case "/oauth2/revoke": {
          revoked =
            new URLSearchParams(req.postData()).get("token") === "test-2";
          return json({});
        }
        default:
          return json({}, 404);
      }
    });
    try {
      await page.goto(origin);
      await page
        .getByRole("button", {
          name: offline
            ? "Testar renovação e revogação"
            : "Testar OAuth do MCP",
        })
        .click();
      if (!allow) {
        await page.waitForURL(origin + "/login?*");
        await page.getByRole("button", { name: "Entrar com Google" }).click();
      }
      await page.getByRole("button", { name: "Autorizar leitura" }).waitFor();
      assert.doesNotMatch(await page.locator("main").innerText(), /15 minutos/);
      assert.match(await page.locator("main").innerText(), /automaticamente/);
      await page.locator("summary").click();
      const details = await page.locator("dl").innerText();
      assert.ok(details.includes(resource));
      assert.match(details, /offline_access/);
      assert.doesNotMatch(details, /openid/);
      assert.equal(q.get("scope"), "offline_access");
      await page.locator("summary").click();
      if (mode === "deny") {
        assert.equal(
          await page.getByRole("button", { name: "Pausar movimento" }).count(),
          0,
        );
        assert.equal(
          await page.evaluate(() => document.getAnimations().length),
          0,
        );
      }
      if (offline && process.env.STAGING_EVIDENCE) {
        await page.screenshot({
          animations: "disabled",
          path: join(
            process.env.STAGING_EVIDENCE,
            "consentimento-simulado.png",
          ),
          fullPage: true,
        });
      }
      await page
        .getByRole("button", {
          name: allow ? "Autorizar leitura" : "Recusar",
        })
        .click();
      await page.getByRole("link", { name: "Voltar ao início" }).waitFor();
      const result = await page.locator("main").innerText();
      assert.ok(consent);
      assert.equal(exchanges, offline ? 3 : allow ? 2 : 0);
      assert.deepEqual(
        statuses,
        offline ? [200, 200, 200, 403] : allow ? [200] : [],
      );
      assert.equal(
        await page.evaluate(() => sessionStorage.getItem("pkce")),
        null,
      );
      assert.equal(new URL(page.url()).search, "");
      if (offline) assert.match(result, /invalid_grant/);
      if (allow && !offline) {
        await page.getByRole("link", { name: "Voltar ao início" }).click();
        await page
          .getByRole("button", { name: "Aplicativos conectados" })
          .click();
        const remove = page.getByRole("button", {
          name: "Desconectar Manifold staging PKCE",
        });
        await remove.click();
        await page.getByRole("button", { name: "Cancelar" }).click();
        await remove.click();
        await page
          .getByRole("button", { name: "Desconectar", exact: true })
          .click();
        await page.getByText("Nenhum aplicativo conectado").waitFor();
        await page.reload();
        await page.getByText("Nenhum aplicativo conectado").waitFor();
      }
      if (offline && process.env.STAGING_EVIDENCE)
        await page.screenshot({
          animations: "disabled",
          path: join(process.env.STAGING_EVIDENCE, "revogacao-simulada.png"),
          fullPage: true,
        });
      if (!allow) assert.match(result, /Acesso recusado/);
      return result;
    } catch (error) {
      console.log(mode, paths);
      throw error;
    } finally {
      await context.close();
    }
  }
  await run("alpha", "deny", 320, 640);
  assert.match(await run("alpha", "allow", 1440, 900), /Órbita 1/);
  assert.match(await run("beta", "allow", 820, 1180), /Órbita 2/);
  assert.match(await run("alpha", "renew"), /Órbita 1/);
});
