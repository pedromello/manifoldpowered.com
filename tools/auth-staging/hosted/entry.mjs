import pg from "pg";
import { createApp } from "../app.mjs";
import { isolatedConfig } from "../isolated.mjs";
import { hostedStore } from "./store.mjs";

export function makePool(connection) {
  const url = new URL(connection);
  if (
    url.protocol !== "postgresql:" ||
    !url.hostname.endsWith(".neon.tech") ||
    url.username !== "man29_mcp_runtime" ||
    !url.password ||
    url.pathname !== "/neondb" ||
    (url.port && url.port !== "5432")
  )
    throw new Error("Invalid restricted database configuration");
  const pool = new pg.Pool({
    host: url.hostname,
    port: 5432,
    database: "neondb",
    user: url.username,
    password: decodeURIComponent(url.password),
    ssl: { rejectUnauthorized: true },
    max: 2,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 10000,
    statement_timeout: 5000,
    application_name: "manifold-mcp",
  });
  pool.on("error", () => console.error("Connection unavailable"));
  return pool;
}

export function createHandler(env, assets) {
  const config = isolatedConfig(env);
  const pool = makePool(env.MCP_GRANTS_URL);
  config.serverName = "manifold-wishlist";
  const store = hostedStore(config, pool);
  const app = createApp(config, store, assets(config.issuer));
  return app.fetch;
}
