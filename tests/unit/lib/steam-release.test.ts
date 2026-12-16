import { mergeSteamRelease, parseSteamReleaseDate } from "lib/steam-release";

describe("Steam release dates", () => {
  beforeAll(() => {
    jest.useFakeTimers().setSystemTime(new Date("2026-10-24T16:00:00Z"));
  });

  afterAll(() => jest.useRealTimers());

  test.each([
    undefined,
    "",
    "Coming soon",
    "A ser anunciada",
    "Q4 2026",
    "2026",
    "Oct 2026",
    "31/abr./2026",
    "Octopus 29, 2026",
  ])("keeps %s unknown without falling back to the current date", (value) =>
    expect(parseSteamReleaseDate(value)).toBeNull(),
  );

  test.each([
    "29/out./2026",
    "Oct 29, 2026",
    "29 Oct, 2026",
    "29 de outubro de 2026",
    "2026-10-29",
  ])("normalizes %s to the same UTC calendar day", (value) =>
    expect(parseSteamReleaseDate(value)).toBe("2026-10-29T00:00:00.000Z"),
  );

  test("retains the last schedule through a missing response and clears a withdrawn schedule", () => {
    const scheduled = {
      launch_date: new Date("2026-10-29"),
      steam_coming_soon: true,
    };
    const missing = { launch_date: null, steam_coming_soon: null };
    const tba = { launch_date: null, steam_coming_soon: true };
    expect(mergeSteamRelease(missing, scheduled)).toEqual(scheduled);
    expect(mergeSteamRelease(tba, scheduled)).toEqual(tba);
  });

  test("only retains a prior date on a released response if it was already a release date", () => {
    const date = new Date("2026-10-29");
    const missing = { launch_date: null, steam_coming_soon: false };
    const released = { launch_date: date, steam_coming_soon: false };
    expect(
      mergeSteamRelease(missing, {
        launch_date: date,
        steam_coming_soon: true,
      }),
    ).toEqual(missing);
    expect(mergeSteamRelease(missing, released)).toEqual(released);
  });
});
