import type { NextApiRequest } from "next";
import { createHash } from "node:crypto";

// Bounded per-instance burst protection. Use the Vercel-supplied address
// rather than a caller-controlled forwarded chain.
const windows = new Map<string, { expires: number; count: number }>();
export function overLimit(req: NextApiRequest, area: "mcp" | "consent") {
  const ip = process.env.VERCEL
    ? req.headers["x-vercel-forwarded-for"]
    : req.socket.remoteAddress;
  const key = createHash("sha256")
    .update(area + "|" + String(ip ?? "unknown"))
    .digest("hex");
  const now = Date.now();
  const entry = windows.get(key);
  if (!entry || entry.expires <= now) {
    if (windows.size >= 10000) {
      for (const [k, v] of windows) if (v.expires <= now) windows.delete(k);
      if (windows.size >= 10000) return true;
    }
    windows.set(key, { expires: now + 60000, count: 1 });
    return false;
  }
  return ++entry.count > (area === "mcp" ? 240 : 20);
}
