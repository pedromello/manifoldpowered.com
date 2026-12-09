import { storeImporters } from "models/external_import/registry";
import type { PlayStationGateway } from "models/external_import/playstation_strategy";
export async function importGame({
  userId,
  storeUrl,
  gateway,
}: {
  userId: string;
  storeUrl: string;
  gateway?: PlayStationGateway;
}) {
  return storeImporters.playstation(gateway)({
    userId,
    input: storeUrl,
  });
}
const playstationImport = { importGame };
export default playstationImport;
