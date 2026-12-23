// Visual review only. No OAuth callbacks, secrets, remote connections or MCP routes.
import { serve } from "@hono/node-server";
import { stop } from "esbuild";
import { Hono } from "hono";
import { previewAssets, serveAssets } from "./assets.mjs";

const host = "127.0.0.1:47829";
export const app = new Hono();
const assets = await previewAssets();
// The preview serves the completed bundle. Release esbuild's Windows file lock.
if (import.meta.main) await stop();
app.use("*", async (c, next) => {
  c.header(
    "Content-Security-Policy",
    "default-src 'self'; connect-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  );
  c.header("Referrer-Policy", "no-referrer");
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  if (c.req.header("host") !== host) return c.body(null, 403);
  await next();
});
serveAssets(app, assets);
app.get("/", (c) =>
  c.html(assets.html.replace("Staging</small>", "Simulação</small>")),
);
if (import.meta.main)
  serve({ hostname: "127.0.0.1", port: 47829, fetch: app.fetch }, () =>
    console.log("http://" + host),
  );
