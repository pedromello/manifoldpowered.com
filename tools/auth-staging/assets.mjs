import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const read = (name, encoding) =>
  readFile(new URL(name, import.meta.url), encoding);
export async function browserAssets({ issuer, clients }) {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL("browser.js", import.meta.url))],
    bundle: true,
    write: false,
    platform: "browser",
    minify: true,
    define: {
      ISSUER: JSON.stringify(issuer),
      CLIENTS: JSON.stringify(clients),
      "process.env": "{}",
    },
  });
  return {
    html: await read("index.html", "utf8"),
    js: bundle.outputFiles[0].text,
    css: await read("style.css", "utf8"),
    brand: await read("../../public/images/brand/icon-192x192.png"),
  };
}
