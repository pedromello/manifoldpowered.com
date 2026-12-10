import { storeImporters } from "models/external_import/registry";
import {
  isAdultOnlySteamGame,
  type SteamDetailsGateway,
} from "models/external_import/steam_strategy";

export type { SteamDetailsGateway } from "models/external_import/steam_strategy";
export { isAdultOnlySteamGame } from "models/external_import/steam_strategy";

async function importGame({
  userId,
  steamAppId,
  gateway,
}: {
  userId: string;
  steamAppId: string;
  gateway?: SteamDetailsGateway;
}) {
  return storeImporters.steam(gateway)({ userId, input: steamAppId });
}

const steamImport = { importGame, isAdultOnlySteamGame };
export default steamImport;
