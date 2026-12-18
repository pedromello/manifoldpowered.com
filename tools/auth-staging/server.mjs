import { serve } from "@hono/node-server";
import { stop } from "esbuild";
import { config } from "./config.mjs";
import { stagingDatabase } from "./fixtures.mjs";
import { createApp } from "./app.mjs";
import { browserAssets } from "./assets.mjs";

const app = createApp(
  config,
  stagingDatabase(config),
  await browserAssets(config),
);
await stop();
serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 47827 }, () =>
  console.log(config.origin),
).on("error", () => {
  console.error(
    "Não foi possível abrir a porta local. Verifique se já está ocupada.",
  );
  process.exitCode = 1;
});
