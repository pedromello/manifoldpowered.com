// Build only the function and its public assets. Never enumerate workspace files.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
import { browserAssets } from "../assets.mjs";
import { dedicatedClients } from "../policy.mjs";

const placeholder =
  "https://ep-placeholder.neonauth.us-east-1.aws.neon.tech/neondb/auth";
const assets = await browserAssets({
  issuer: placeholder,
  clients: dedicatedClients(),
});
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
const dir = new URL("../.state/host-dist/", import.meta.url);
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
