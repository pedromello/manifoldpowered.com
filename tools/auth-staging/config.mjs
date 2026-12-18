import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";
import { allowedClients } from "./policy.mjs";
import { isNeonIssuer } from "./isolated.mjs";

loadEnvFile(fileURLToPath(new URL(".env.local", import.meta.url)));
export const issuer = process.env.STAGING_ISSUER;
export const clientId = process.env.STAGING_CLIENT_ID;
export const origin = "http://localhost:47827";
export const resource = origin + "/mcp";
if (!clientId || !isNeonIssuer(issuer)) {
  throw new Error("Configure a staging Neon Auth issuer and public client ID");
}
export const config = {
  issuer,
  origin,
  resource,
  clients: allowedClients(clientId, process.env.STAGING_CIMD === "1"),
};
