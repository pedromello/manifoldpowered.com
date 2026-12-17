import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const read = (name, encoding) =>
  readFile(new URL(name, import.meta.url), encoding);
const logos = "node_modules/@lobehub/icons-static-svg/icons/";

export async function browserAssets(config) {
  return bundle("browser.js", {
    ISSUER: JSON.stringify(config.issuer),
    CLIENTS: JSON.stringify(config.clients),
  });
}

// The visual preview has its own entry point. It never receives auth settings.
export function previewAssets() {
  return bundle("preview.js", {});
}

async function bundle(entry, define) {
  const [
    script,
    html,
    css,
    brand,
    font,
    orbita,
    farol,
    google,
    openai,
    codex,
    cable,
  ] = await Promise.all([
    build({
      entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
      bundle: true,
      outdir: "bundle",
      jsx: "automatic",
      alias: Object.fromEntries(
        ["react", "react-dom", "lucide-react"].map((pkg) => [
          pkg,
          fileURLToPath(new URL("node_modules/" + pkg, import.meta.url)),
        ]),
      ),
      external: ["/images/connections/*", "/fonts/manrope/*"],
      write: false,
      platform: "browser",
      minify: true,
      define: { ...define, "process.env": "{}" },
    }),
    read("index.html", "utf8"),
    read("style.css", "utf8"),
    read("../../public/images/brand/manifold-logo.png"),
    read("../../public/fonts/manrope/latin.woff2"),
    read("art/orbita.webp"),
    read("art/farol.webp"),
    read(logos + "google-color.svg"),
    read("../../public/images/connections/chatgpt.svg"),
    read("../../public/images/connections/codex.svg"),
    read("../../public/images/connections/link.webp"),
  ]);
  return {
    html,
    files: {
      "/browser.js": [
        "text/javascript; charset=utf-8",
        script.outputFiles.find((file) => file.path.endsWith(".js")).text,
      ],
      "/style.css": [
        "text/css; charset=utf-8",
        css +
          "\n" +
          script.outputFiles.find((file) => file.path.endsWith(".css")).text,
      ],
      "/brand.png": ["image/png", brand],
      "/fonts/manrope/latin.woff2": ["font/woff2", font],
      "/orbita.webp": ["image/webp", orbita],
      "/farol.webp": ["image/webp", farol],
      "/google.svg": ["image/svg+xml", google],
      "/openai.svg": ["image/svg+xml", openai],
      "/codex.svg": ["image/svg+xml", codex],
      "/images/connections/chatgpt.svg": ["image/svg+xml", openai],
      "/images/connections/codex.svg": ["image/svg+xml", codex],
      "/images/connections/link.webp": ["image/webp", cable],
    },
  };
}

export function serveAssets(app, assets) {
  for (const [path, [type, body]] of Object.entries(assets.files ?? {}))
    app.get(path, (c) => c.body(body, 200, { "Content-Type": type }));
}
