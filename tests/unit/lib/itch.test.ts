import { parseItchProjectUrl } from "lib/itch";

describe("parseItchProjectUrl", () => {
  test.each([
    ["https://okendi.itch.io/cecilia", "https://okendi.itch.io/cecilia"],
    [
      "  https://DEVTITAN.itch.io/outcity/?utm_source=curator&utm_medium=link  ",
      "https://devtitan.itch.io/outcity",
    ],
    [
      "https://kenney.itch.io/kenney-game-assets/",
      "https://kenney.itch.io/kenney-game-assets",
    ],
  ])("canonicalizes %s independently of project type", (input, expected) => {
    expect(parseItchProjectUrl(input)).toBe(expected);
  });

  test.each([
    "http://okendi.itch.io/cecilia",
    "https://itch.io/cecilia",
    "https://www.itch.io/games",
    "https://api.itch.io/games",
    "https://static.itch.io/image",
    "https://okendi.itch.io.example.org/cecilia",
    "https://sub.okendi.itch.io/cecilia",
    "https://-okendi.itch.io/cecilia",
    "https://user:password@okendi.itch.io/cecilia",
    "https://okendi.itch.io:8443/cecilia",
    "https://okendi.itch.io/",
    "https://okendi.itch.io/cecilia/download",
    "https://okendi.itch.io/devlog/../cecilia",
    "https://okendi.itch.io/cecilia%2Fdownload",
    "https://okendi.itch.io/cecilia?password=example",
    "https://okendi.itch.io/cecilia?utm_source=curator&secret=example",
    "https://okendi.itch.io/cecilia?future_access_option=example",
    "https://okendi.itch.io/cecilia#secret",
    "ftp://okendi.itch.io/cecilia",
    "okendi.itch.io/cecilia",
  ])("rejects unsupported project references (%s)", (input) => {
    expect(parseItchProjectUrl(input)).toBeNull();
  });
});
