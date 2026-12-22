// Build only the function and its public assets. Never enumerate workspace files.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
import { browserAssets } from "../assets.mjs";
import { dedicatedClients } from "../policy.mjs";

const placeholder =
  "https://ep-placeholder.neonauth.us-east-1.aws.neon.tech/neondb/auth";
const realWishlist = process.argv.includes("--wishlist");
const mount =
  realWishlist || process.argv.includes("--route") ? "/api/mcp" : "";
const route = realWishlist ? mount + "/wishlist" : mount;
const assets = await browserAssets({
  mount,
  realWishlist,
  issuer: placeholder,
  clients: dedicatedClients(),
});
if (mount) {
  // Minimize the deployed artifact using the same offline Chrome as the UI tests.
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({
      offline: true,
      serviceWorkers: "block",
    });
    for (const [name, width] of [
      ["/brand.png", 84],
      ["/orbita.webp", 610],
      ["/farol.webp", 610],
      ["/images/connections/link.webp", 168],
    ]) {
      const [type, bytes] = assets.files[name];
      const encoded = await page.evaluate(
        async ({ type, width, data }) => {
          const image = new Image();
          image.src = "data:" + type + ";base64," + data;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = Math.min(image.width, width);
          canvas.height = Math.round(
            (canvas.width * image.height) / image.width,
          );
          canvas
            .getContext("2d")
            .drawImage(image, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL(type, 0.72).split(",")[1];
        },
        { type, width, data: bytes.toString("base64") },
      );
      assets.files[name] = [type, Buffer.from(encoded, "base64")];
    }
  } finally {
    await browser.close();
  }
  assets.html = assets.html
    .replaceAll('href="/', 'href="' + mount + "/")
    .replaceAll('src="/', 'src="' + mount + "/");
  assets.files["/style.css"][1] = assets.files["/style.css"][1].replace(
    /url\((["']?)\//g,
    (_, quote) => "url(" + quote + mount + "/",
  );
}
const files = Object.entries(assets.files).map(([path, [type, body]]) => [
  path,
  type,
  typeof body === "string" ? body : body.toString("base64"),
  typeof body !== "string",
]);
if (!assets.files["/browser.js"][1].includes(placeholder))
  throw new Error("Missing issuer placeholder");
const source = `
import {createHandler} from "./entry.mjs";
function assets(issuer){
  const files={};
  for (const [path,type,data,binary] of ${JSON.stringify(files)}) {
    files[path]=[type,binary?Buffer.from(data,"base64"):path==="/browser.js"?data.replaceAll("${placeholder}",issuer):data];
  }
  return {html:${JSON.stringify(assets.html.replace("<small>Staging</small>", "<small>Teste restrito</small>"))},files};
}
let handler;
export default {
  async fetch(request) {
    try{
      if ((process.env.MCP_TEST_ROUTE??"")!==${JSON.stringify(route)}) throw new Error("Wrong build");
      handler??=createHandler(process.env,assets);
      return await handler(request);
    }catch{
      return new Response(null,{status:503,headers:{"Cache-Control":"no-store"}});
    }
  }
};
`;
const result = await build({
  stdin: {
    contents: source,
    resolveDir: fileURLToPath(new URL(".", import.meta.url)),
    sourcefile: "handler.mjs",
  },
  format: "esm",
  platform: "node",
  target: "node24",
  bundle: true,
  minify: true,
  banner: {
    js: 'import {createRequire as nodeRequire} from "node:module";const require=nodeRequire(import.meta.url);',
  },
  external: ["pg-native"],
  write: false,
});
const dir = new URL(
  realWishlist
    ? "../.state/wishlist-dist/"
    : mount
      ? "../.state/route-dist/"
      : "../.state/host-dist/",
  import.meta.url,
);
if (mount) {
  await mkdir(dir, { recursive: true });
  await writeFile(new URL("index.mjs", dir), result.outputFiles[0].text);
  console.log("index.mjs", result.outputFiles[0].contents.length);
} else {
  await mkdir(new URL("api/", dir), { recursive: true });
  await mkdir(new URL("public/", dir), { recursive: true });
  const manifest = {
    "api/index.mjs": result.outputFiles[0].text,
    "vercel.json": JSON.stringify({
      rewrites: [{ source: "/:path*", destination: "/api/index" }],
    }),
    "package.json": JSON.stringify({
      name: "manifold-mcp-host",
      private: true,
      type: "module",
      engines: { node: "24.x" },
    }),
    "public/robots.txt": "User-agent: *\nDisallow: /\n",
  };
  for (const [file, output] of Object.entries(manifest)) {
    await writeFile(new URL(file, dir), output);
    console.log(file, Buffer.byteLength(output));
  }
}
