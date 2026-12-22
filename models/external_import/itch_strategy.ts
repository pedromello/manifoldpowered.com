import { ValidationError } from "infra/errors";
import { readItchMetadata, type ItchTransport } from "infra/itch";
import { parseItchProjectUrl } from "lib/itch";
import type { ItchMetadata } from "contracts/itch-submissions";
import type { StoreImportStrategy } from "./contracts";

/** Use the store strategy contract with a review-only snapshot (no offers or ownership). */
function createItchStrategy(request: ItchTransport) {
  return {
    parseReference(input: string) {
      const reference = parseItchProjectUrl(input);
      if (!reference)
        throw new ValidationError({
          message: "Invalid itch.io project link.",
          action: "Copy a public project URL from its creator's itch.io page.",
        });
      return reference;
    },
    fetchSnapshot(reference: string) {
      return readItchMetadata(reference, request);
    },
  } satisfies StoreImportStrategy<string, ItchMetadata>;
}

export async function fetchItchMetadata(
  input: string,
  request: ItchTransport = globalThis.fetch,
): Promise<ItchMetadata> {
  const strategy = createItchStrategy(request);
  return strategy.fetchSnapshot(strategy.parseReference(input));
}
