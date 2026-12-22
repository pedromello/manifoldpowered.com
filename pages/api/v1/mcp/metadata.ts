import type { NextApiRequest, NextApiResponse } from "next";
import { serverConfig, validOrigin } from "infra/mcp-auth";

export default function metadata(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).end();
  if (!validOrigin(req)) return res.status(403).end();
  const config = serverConfig();
  if (!config) return res.status(404).end();
  return res.status(200).json({
    resource: config.resource,
    authorization_servers: [config.issuer],
    bearer_methods_supported: ["header"],
  });
}
