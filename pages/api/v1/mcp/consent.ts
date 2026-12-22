import type { NextApiRequest, NextApiResponse } from "next";
import { z } from "zod";
import { serverConfig, validOrigin, verifiedIdentity } from "infra/mcp-auth";
import { overLimit } from "infra/mcp-rate";
import { prepareConsent, consentStatus } from "models/mcp-grants";
import { parseRequest, purpose } from "lib/mcp-policy";

export const config = { api: { bodyParser: { sizeLimit: "24kb" } } };
const decision = z.strictObject({
  action: z.enum(["check", "approve"]),
  purpose: z.literal(purpose),
  session: z.string().min(1).max(256),
  request: z.string().min(1).max(16384),
});

export default async function consent(
  req: NextApiRequest,
  res: NextApiResponse,
) {
  res.setHeader("Cache-Control", "private, no-store");
  const cfg = serverConfig();
  if (!cfg) return res.status(404).end();
  if (req.method !== "POST") return res.status(405).end();
  if (
    !validOrigin(req, true) ||
    req.headers["content-type"] !== "application/json" ||
    Object.keys(req.query).length
  )
    return res.status(403).end();
  if (overLimit(req, "consent")) return res.status(429).end();
  const web = await verifiedIdentity(req.headers.authorization, cfg, "web");
  if (!web || web.kind !== "web") return res.status(401).end();
  const input = decision.safeParse(req.body);
  if (!input.success) return res.status(400).end();
  const { session, action, request } = input.data;
  const q = new URLSearchParams(request);
  let flow: ReturnType<typeof parseRequest>;
  try {
    flow = parseRequest(q, cfg.resource);
  } catch {
    return res.status(400).end();
  }
  try {
    const status =
      action === "check"
        ? await consentStatus(cfg, web.subject, session, flow.client.kind)
        : await prepareConsent(
            cfg,
            web.subject,
            session,
            flow,
            q.get("code_challenge")!,
          );
    return res.status(status === "ready" ? 200 : 403).json({ status });
  } catch {
    return res.status(503).end();
  }
}
