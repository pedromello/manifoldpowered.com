import { z } from "zod";

const dnsLabel = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const topLevelLabel = "[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?";
const dnsHostname = new RegExp(
  "^(?:" + dnsLabel + "\\.)+" + topLevelLabel + "$",
  "i",
);
const hostnameError = "Enter a hostname such as example.org.";

function isCanonicalHostname(hostname: string): boolean {
  try {
    return new URL("https://" + hostname).hostname === hostname;
  } catch {
    return false;
  }
}

export const selectionLinkHostnameSchema = z
  .string()
  .trim()
  .max(253, hostnameError)
  .regex(dnsHostname, hostnameError)
  .toLowerCase()
  .refine(isCanonicalHostname, hostnameError);

export const selectionLinkDomainInputSchema = z.strictObject({
  hostname: selectionLinkHostnameSchema,
});

export type SelectionLinkDomainsResponse = {
  domains: string[];
};
