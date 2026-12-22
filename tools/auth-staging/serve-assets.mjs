export function serveAssets(app, assets, mount = "") {
  for (const [path, [type, body]] of Object.entries(assets.files ?? {}))
    app.get(mount + path, (c) => c.body(body, 200, { "Content-Type": type }));
}
