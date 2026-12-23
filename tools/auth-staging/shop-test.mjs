// From the repository root, with a fresh dedicated PostgreSQL 16 service.
// No other database or issuer can be selected by this runner.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as pause } from "node:timers/promises";

const password = process.env.MAN29_DISPOSABLE_PG_PASSWORD;
assert.ok(password && /^[a-zA-Z0-9-]+$/.test(password));
assert.ok(!process.env.VERCEL_ENV);
const origin = "http://127.0.0.1:47831";
const env = {
  ...process.env,
  POSTGRES_HOST: "127.0.0.1",
  POSTGRES_MIGRATION_HOST: "127.0.0.1",
  POSTGRES_PORT: "47833",
  POSTGRES_DB: "man29_disposable",
  POSTGRES_USER: "postgres",
  POSTGRES_PASSWORD: password,
  NEXT_PUBLIC_NEON_AUTH_URL: "http://127.0.0.1:47835/test/auth",
  MANIFOLD_PREVIEW_ORIGIN: origin,
  RUN_MAN29_ACCOUNT_TEST: "1",
  NEXT_TELEMETRY_DISABLED: "1",
  CHECKPOINT_DISABLE: "1",
};
async function node(...args) {
  const task = spawn(process.execPath, args, {
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  const [code] = await once(task, "exit");
  assert.equal(code, 0, args[0]);
}
await node("node_modules/prisma/build/index.js", "migrate", "deploy");
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "dev",
    "--webpack",
    "--hostname",
    "127.0.0.1",
    "--port",
    "47831",
  ],
  { env, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
);
server.stderr.on("data", (chunk) => {
  // Never copy URLs, authorization data or response bodies to CI logs.
  const text = chunk.toString();
  if (
    /Module not found|TypeError|ReferenceError|SyntaxError|PrismaClient/.test(
      text,
    )
  )
    console.error(text.split("\n")[0].split("?")[0].slice(0, 140));
});
try {
  let ready = false;
  for (let i = 0; i < 120; i++) {
    assert.equal(server.exitCode, null, "Next exited before it was ready");
    try {
      const response = await fetch(origin + "/api/v1/status", {
        signal: AbortSignal.timeout(30000),
      });
      if (response.ok) {
        ready = true;
        break;
      }
    } catch {
      /* compiler may still be starting */
    }
    await pause(1000);
  }
  assert.ok(ready, "Next did not start");
  await node("--test", "tools/auth-staging/account.test.mjs");
} finally {
  if (server.exitCode === null) {
    server.kill("SIGTERM");
    await Promise.race([once(server, "exit"), pause(4000)]);
  }
}
