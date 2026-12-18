/**
 * What the timezone picker lists and searches: each zone with a readable
 * place name, its offset now, and the names people search by ("Pacific",
 * "MST", "GMT-7"), sorted west to east so scrolling moves across the map.
 */
export interface ZoneOption {
  id: string;
  /** "Phoenix", "Buenos Aires". */
  city: string;
  /** "America", "America / Argentina"; empty for a bare zone like UTC. */
  region: string;
  /** "GMT-7", "GMT+5:30", "GMT". */
  offset: string;
  /** Minutes east of UTC now, for sorting. */
  offsetMinutes: number;
  /** "Mountain Standard Time". */
  longName: string;
  /** Extra words cmdk matches on besides the id. */
  keywords: string[];
}

function part(zone: string, now: Date, timeZoneName: Intl.DateTimeFormatOptions["timeZoneName"]) {
  try {
    return (
      new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName })
        .formatToParts(now)
        .find((p) => p.type === "timeZoneName")?.value ?? ""
    );
  } catch {
    return "";
  }
}

function minutesEast(offset: string): number {
  const m = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(offset);
  if (!m) return 0;
  const sign = m[1] === "-" ? -1 : 1;
  return sign * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

export function zoneOption(id: string, now: Date): ZoneOption {
  const segments = id.split("/");
  const city = segments[segments.length - 1].replace(/_/g, " ");
  const region = segments.slice(0, -1).join(" / ").replace(/_/g, " ");
  const offset = part(id, now, "shortOffset") || "GMT";
  const longName = part(id, now, "long");
  const generic = part(id, now, "longGeneric");
  const short = part(id, now, "short");
  const keywords = [city, region, offset, longName, generic, short].filter(
    (word) => word && word !== id
  );
  return { id, city, region, offset, offsetMinutes: minutesEast(offset), longName, keywords };
}

export function zoneOptions(ids: readonly string[], now: Date): ZoneOption[] {
  return ids
    .map((id) => zoneOption(id, now))
    .sort((a, b) => a.offsetMinutes - b.offsetMinutes || a.city.localeCompare(b.city));
}

/**
 * cmdk's filter for the picker: every typed word must appear in the zone's
 * id or keywords, and a word that starts a name ranks above one found inside
 * it. cmdk's default is fuzzy, so "UTC" would match "Calcutta".
 */
export function zoneFilter(value: string, search: string, keywords: string[] = []): number {
  const haystack = [value, ...keywords].join(" ").toLowerCase().replace(/[_/]/g, " ");
  const words = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 1;
  let score = 1;
  for (const word of words) {
    const at = haystack.indexOf(word);
    if (at === -1) return 0;
    if (at > 0 && haystack[at - 1] !== " ") score *= 0.5;
  }
  return score;
}
