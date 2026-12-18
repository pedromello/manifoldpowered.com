import { allowedClients } from "./policy.mjs";
import { createHash } from "node:crypto";

export function isNeonIssuer(value) {
  return (
    URL.canParse(value) &&
    /^https:\/\/[a-z0-9.-]+\.neonauth\.[a-z0-9.-]+\.neon\.tech\/[\w-]+\/auth$/.test(
      value,
    )
  );
}

// Separate HTTPS host only. No local client, test callback or default subjects.
export function isolatedConfig(env) {
  const { MCP_TEST_ORIGIN: origin, MCP_TEST_ISSUER: issuer } = env;
  const hashes = new Set((env.MCP_TEST_SUBJECTS_SHA256 || "").split(","));
  if (
    !isNeonIssuer(issuer) ||
    !URL.canParse(origin) ||
    new URL(origin).origin !== origin ||
    !origin.startsWith("https://") ||
    origin === new URL(issuer).origin ||
    (env.STAGING_ISSUER &&
      new URL(issuer).origin === new URL(env.STAGING_ISSUER).origin) ||
    hashes.size !== 2 ||
    ![...hashes].every((hash) => /^[a-f0-9]{64}$/.test(hash))
  )
    throw new Error(
      "Supply an isolated HTTPS origin, branch issuer and two distinct test subject hashes",
    );
  return {
    origin,
    issuer,
    resource: origin + "/mcp",
    clients: allowedClients(null, true),
    acceptsSubject: (sub) =>
      hashes.has(createHash("sha256").update(sub).digest("hex")),
  };
}
