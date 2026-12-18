import { externalStores, type ExternalStoreProvider } from "./external_stores";
import { parseItchProjectUrl } from "./itch";

export const importSources = [
  "steam",
  "playstation",
  "nintendo",
  "itch",
] as const;
export type ImportSource = (typeof importSources)[number];
export const importNames: Record<ImportSource, string> = {
  steam: "Steam",
  playstation: "PlayStation Store",
  nintendo: "Nintendo eShop",
  itch: "itch.io",
};

export const itchEndpoint = "/api/v1/items/games/itch-import";

export function permittedSources(features: readonly string[]) {
  return importSources.filter((source) =>
    features.includes(
      source === "itch"
        ? "import:itch_game"
        : externalStores[source].permission,
    ),
  );
}

export interface ImportReference {
  source: ImportSource;
  value: string;
  url: string;
}

// Detection only. Never send a raw link to a server to discover the provider.
export function detectImport(input: string): ImportReference | null {
  if (!input.trim()) return null;
  for (const source of importSources) {
    const value =
      source === "itch"
        ? parseItchProjectUrl(input)
        : externalStores[source].normalizeReference(input);
    if (value)
      return {
        source,
        value,
        url:
          source === "steam"
            ? `https://store.steampowered.com/app/${value}/`
            : value,
      };
  }
  return null;
}

// An unsupported URL may still have a useful store-specific correction.
export function importHint(input: string): ImportSource | null {
  if (/^\d+$/.test(input.trim())) return "steam";
  let host: string;
  try {
    host = new URL(input).hostname;
  } catch {
    return null;
  }
  const hosts: Record<string, ExternalStoreProvider> = {
    "store.steampowered.com": "steam",
    "store.playstation.com": "playstation",
    "www.nintendo.com": "nintendo",
  };
  return host.endsWith(".itch.io")
    ? "itch"
    : Object.hasOwn(hosts, host)
      ? hosts[host]
      : null;
}
