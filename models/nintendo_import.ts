import { storeImporters } from "models/external_import/registry";
import type { NintendoGateway } from "models/external_import/nintendo_strategy";

export type { NintendoGateway } from "models/external_import/nintendo_strategy";

export async function importGame({
  userId,
  eshopUrl,
  gateway,
}: {
  userId: string;
  eshopUrl: string;
  gateway?: NintendoGateway;
}) {
  return storeImporters.nintendo(gateway)({ userId, input: eshopUrl });
}

const nintendoImport = { importGame };
export default nintendoImport;
