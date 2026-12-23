import type { NextApiRequest, NextApiResponse } from "next";
import { dispatchMcp } from "infra/mcp";
import { validOrigin } from "infra/mcp-auth";
import { overLimit } from "infra/mcp-rate";

export const config = { api: { bodyParser: { sizeLimit: "32kb" } } };
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!validOrigin(req)) return res.status(403).end();
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).end();
  }
  if (
    req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    return res.status(415).end();
  if (
    !req.body ||
    typeof req.body !== "object" ||
    Array.isArray(req.body) ||
    Object.keys(req.query).length
  )
    return res.status(400).end();
  if (overLimit(req, "mcp")) {
    res.setHeader("Retry-After", "60");
    return res.status(429).end();
  }
  try {
    const { status, body } = await dispatchMcp(req);
    if (body) res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.status(status).end(body);
  } catch {
    return res.status(500).end();
  }
}
