const monthNumbers: Record<string, number> = {
  jan: 1,
  january: 1,
  janeiro: 1,
  feb: 2,
  february: 2,
  fev: 2,
  fevereiro: 2,
  mar: 3,
  march: 3,
  marco: 3,
  apr: 4,
  april: 4,
  abr: 4,
  abril: 4,
  may: 5,
  mai: 5,
  maio: 5,
  jun: 6,
  june: 6,
  junho: 6,
  jul: 7,
  july: 7,
  julho: 7,
  aug: 8,
  august: 8,
  ago: 8,
  agosto: 8,
  sep: 9,
  sept: 9,
  september: 9,
  set: 9,
  setembro: 9,
  oct: 10,
  october: 10,
  out: 10,
  outubro: 10,
  nov: 11,
  november: 11,
  novembro: 11,
  dec: 12,
  december: 12,
  dez: 12,
  dezembro: 12,
};

// Steam emits calendar dates in the requested locale. Month, quarter, year
// and TBA values lack day precision and must stay unknown.
export function parseSteamReleaseDate(value?: string): string | null {
  if (typeof value !== "string") return null;
  const date = value.trim().toLowerCase();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const monthFirst = /^([a-z]{3,9})\.? (\d{1,2}),? (\d{4})$/.exec(date);
  const dayFirst =
    /^(\d{1,2})(?:\/| (?:de )?)([a-z]{3,9})\.?,?(?:\/| (?:de )?)(\d{4})$/.exec(
      date.replace("ç", "c"),
    );

  let year: number;
  let month: number;
  let day: number;
  if (iso) {
    [, year, month, day] = iso.map(Number);
  } else if (monthFirst) {
    year = Number(monthFirst[3]);
    month = monthNumbers[monthFirst[1]];
    day = Number(monthFirst[2]);
  } else if (dayFirst) {
    year = Number(dayFirst[3]);
    month = monthNumbers[dayFirst[2]];
    day = Number(dayFirst[1]);
  } else {
    return null;
  }

  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
    ? parsed.toISOString()
    : null;
}

type SteamReleaseFields = {
  launch_date: Date | null;
  steam_coming_soon: boolean | null;
};

export function mergeSteamRelease(
  incoming: SteamReleaseFields,
  previous?: SteamReleaseFields | null,
): SteamReleaseFields {
  const { launch_date, steam_coming_soon } = incoming;
  if (steam_coming_soon === null) {
    return {
      launch_date: previous?.launch_date ?? null,
      steam_coming_soon: previous?.steam_coming_soon ?? null,
    };
  }

  // A schedule can move back to TBA. A scheduled date also cannot become an
  // actual release date until Steam confirms it as such.
  const retainReleasedDate =
    !steam_coming_soon && previous?.steam_coming_soon !== true;
  return {
    launch_date:
      launch_date ??
      (retainReleasedDate ? (previous?.launch_date ?? null) : null),
    steam_coming_soon,
  };
}
