// Start the real CLI in an empty profile. Never print the login URL or pass it to a browser.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dedicatedServer } from "./isolated.mjs";
import { simulatedIssuer } from "./codex-test-provider.mjs";
import {
  authorization as checkLogin,
  allowedClients,
  renewalScope,
} from "./policy.mjs";
const dedicated = process.argv.includes("--dedicated");
const scenario = process.argv.slice(3).find((arg) => arg !== "--dedicated");
if (scenario && !["--simulate", "--deny", "--wrong-issuer"].includes(scenario))
  throw new Error("Use a CLI path followed by an optional test scenario");
const scope = dedicated ? renewalScope : "openid";
const simulated = scenario ? await simulatedIssuer(scenario, scope) : null;
const targetServer =
  simulated ||
  (dedicated
    ? dedicatedServer(process.env)
    : (await import("./config.mjs")).config);
const { issuer, resource, origin } = targetServer;

const profile = await mkdtemp(join(tmpdir(), "man29-"));
const cli = spawn(
  process.argv[2] || "codex",
  [
    "-c",
    "analytics.enabled=false",
    "-c",
    'mcp_oauth_credentials_store="file"',
    "-c",
    "mcp_servers.man29.url=" + JSON.stringify(resource),
    "mcp",
    "login",
    "man29",
    "--scopes",
    scope,
    "--no-browser",
    "--oauth-client-registration",
    "cimd",
  ],
  {
    env: { ...process.env, CODEX_HOME: profile },
    windowsHide: true,
    timeout: 30000,
  },
);
let buffer = "";
let authorization;
function receive(chunk) {
  buffer += chunk.toString();
  const url = buffer.match(
    /https?:\/\/[^\s]+\/oauth2\/authorize\?[^\s]+(?=\s)/,
  )?.[0];
  if (!url || authorization) return;
  authorization = new URL(url);
  cli.stdin.end(
    simulated &&
      authorization.origin + authorization.pathname ===
        issuer + "/oauth2/authorize"
      ? simulated.callback(authorization)
      : undefined,
  );
}
cli.stdout.on("data", receive);
cli.stderr.on("data", receive);
cli.on("error", () => {
  process.exitCode = 1;
});
const status = await new Promise((resolve) => cli.once("close", resolve));
simulated?.close();
await rm(profile, { recursive: true, force: true });
async function check() {
  if (
    !authorization ||
    authorization.origin + authorization.pathname !==
      issuer + "/oauth2/authorize"
  ) {
    console.log("No matching authorization URL", {
      discovery: /discovery|metadata/i.test(buffer),
      cimd: /CIMD/i.test(buffer),
      registration: /registration/i.test(buffer),
      callback: /callback/i.test(buffer),
      invalidOption: /unexpected argument/.test(buffer),
    });
    process.exitCode = 1;
    return;
  }
  const q = authorization.searchParams;
  const cb = new URL(q.get("redirect_uri"));
  const checks = {
    cimd: q.get("client_id") === "https://chatgpt.com/oauth/codex/client.json",
    loopback:
      ["127.0.0.1", "localhost"].includes(cb.hostname) &&
      cb.protocol === "http:" &&
      cb.pathname === "/callback" &&
      !!cb.port,
    resource:
      q.getAll("resource").length === 1 && q.get("resource") === resource,
    pkce:
      q.get("code_challenge_method") === "S256" &&
      q.get("code_challenge")?.length === 43,
    state: !!q.get("state"),
    allowedScopes:
      q.getAll("scope").length === 1 &&
      (dedicated
        ? q.get("scope") === renewalScope
        : ["openid", "openid offline_access", "offline_access openid"].includes(
            q.get("scope"),
          )),
  };
  console.log(checks, {
    offline: q.get("scope")?.includes("offline_access"),
    scopeCount: q.getAll("scope").length,
  });
  if (!Object.values(checks).every(Boolean)) {
    process.exitCode = 1;
    return;
  }
  if (simulated) {
    if (scenario !== "--simulate") {
      const rejected =
        status === 1 &&
        !Object.hasOwn(simulated.checks, "exchange") &&
        (scenario === "--deny" || /issuer|iss parameter/i.test(buffer));
      console.log({
        scenario,
        status,
        rejected,
        tokenPost: Object.hasOwn(simulated.checks, "exchange"),
      });
      if (!rejected) process.exitCode = 1;
      return;
    }
    console.log({
      simulatedTokenPost: simulated.checks,
      success: status === 0,
    });
    if (
      status !== 0 ||
      !simulated.checks.exchange ||
      !Object.values(simulated.checks).every(Boolean)
    )
      process.exitCode = 1;
    return;
  }
  const r = await fetch(authorization, {
    redirect: "manual",
    headers: { Accept: "text/html", "Sec-Fetch-Mode": "navigate" },
  });
  const data = await r.json().catch(() => ({}));
  const target = r.headers.get("location") || data.url;
  const url = target && new URL(target, issuer);
  const login =
    !!url &&
    url.origin + url.pathname ===
      origin + (targetServer.mount ?? "") + "/login" &&
    url.searchParams.get("state") === q.get("state") &&
    url.searchParams.get("resource") === resource;
  console.log({
    http: r.status,
    login,
    invalidClient: data.error === "invalid_client",
    invalidRequest: data.error === "invalid_request",
  });
  if (!login) process.exitCode = 1;
  else {
    checkLogin(
      url.searchParams,
      origin,
      dedicated ? targetServer.clients : allowedClients(null, true),
      resource,
    );
  }
}
check().catch(() => {
  console.error("Could not check Codex authorization.");
  process.exitCode = 1;
});
