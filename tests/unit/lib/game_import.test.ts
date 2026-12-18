import { detectImport, importHint, permittedSources } from "lib/game_import";

const ps =
  "https://store.playstation.com/pt-br/product/UP9000-PPSA21564_00-0000000000000000";
const nintendo = "https://www.nintendo.com/us/store/products/vale/";
const itch = "https://mare-alta.itch.io/farol";
const steam = "https://store.steampowered.com/app/400/";

test.each([
  [" 400 ", "steam", "400", steam],
  [steam + "Portal/?l=portuguese", "steam", "400", steam],
  [ps + "?ref=1", "playstation", ps, ps],
  [nintendo + "#details", "nintendo", nintendo, nintendo],
  [itch + "/?utm_source=demo", "itch", itch, itch],
])("recognizes and canonicalizes %s", (raw, source, value, url) => {
  expect(detectImport(raw)).toEqual({ source, value, url });
});

test.each<[string, string | null]>([
  ["", null],
  ["0", "steam"],
  ["-400", null],
  ["123456789012345678901", "steam"],
  ["https://store.steampowered.com.evil.test/app/400/", null],
  ["https://store.steampowered.com/sub/400/", "steam"],
  ["https://example.com/?next=" + steam, null],
  [ps.replace("product", "concept"), "playstation"],
  [ps.replace("pt-br", "es-es"), "playstation"],
  [nintendo.replace("/us/", "/uk/"), "nintendo"],
  [nintendo.replace("www.", "tester@www."), "nintendo"],
  [itch + "?key=example", "itch"],
  ["https://www.itch.io/farol", "itch"],
  ["https://constructor", null],
])("rejects %s even when the hostname suggests a store", (raw, hint) => {
  expect(detectImport(raw)).toBeNull();
  expect(importHint(raw)).toBe(hint);
});
test("lists only allowed providers once, in display order", () => {
  expect(permittedSources(["read:item"])).toEqual([]);
  expect(
    permittedSources([
      "import:itch_game",
      "import:steam_game",
      "import:itch_game",
      "import:nintendo_game",
    ]),
  ).toEqual(["steam", "nintendo", "itch"]);
});
