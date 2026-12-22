import { dedicatedClients } from "./policy.mjs";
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
export function dedicatedServer(env) {
  const { MCP_TEST_ORIGIN: origin, MCP_TEST_ISSUER: issuer } = env;
  if (
    !isNeonIssuer(issuer) ||
    !URL.canParse(origin) ||
    new URL(origin).origin !== origin ||
    !origin.startsWith("https://") ||
    origin === new URL(issuer).origin ||
    (env.STAGING_ISSUER &&
      new URL(issuer).origin === new URL(env.STAGING_ISSUER).origin)
  )
    throw new Error(
      "Supply a dedicated HTTPS origin and an isolated Auth issuer",
    );
  const route = env.MCP_TEST_ROUTE ?? "";
  const realWishlist = route === "/api/mcp/wishlist";
  const mount = realWishlist ? "/api/mcp" : route;
  if (mount !== "" && mount !== "/api/mcp")
    throw new Error("Unexpected MCP route");
  return {
    origin,
    issuer,
    mount,
    realWishlist,
    resource: origin + (route || "/mcp"),
    clients: dedicatedClients(),
  };
}

export function isolatedConfig(env) {
  const server = dedicatedServer(env);
  const subjects = (env.MCP_TEST_SUBJECTS_SHA256 || "").split(",");
  const hashes = new Set(subjects);
  if (
    (subjects.length !== 2 && !(server.mount && subjects.length === 1)) ||
    hashes.size !== subjects.length ||
    ![...hashes].every((hash) => /^[a-f0-9]{64}$/.test(hash))
  )
    throw new Error(
      "Supply an isolated HTTPS origin, branch issuer and distinct test subject hashes",
    );
  const fixtureNumber = (sub) =>
    subjects.indexOf(createHash("sha256").update(sub).digest("hex")) + 1;
  return {
    ...server,
    fixtureNumber,
    acceptsSubject: (sub) => fixtureNumber(sub) > 0,
  };
}
