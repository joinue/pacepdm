/**
 * Clocks: the reader's and the workspace's (docs/plans/timezones.md).
 *
 * Plain and client-safe: no server imports. The server side, which reads the
 * cookie and the workspace's settings, is `timezone-server.ts`.
 *
 * Two kinds of value, never mixed:
 *   - A **moment** (`createdAt`, a checkout): an ISO timestamp, shown on the
 *     reader's clock with `formatInstant`.
 *   - A **calendar date** (`targetDate`, an effectivity date): `YYYY-MM-DD`,
 *     never converted. Compared with `daysBetween`, moved with `addDays`.
 *
 * Never validate a zone against `Intl.supportedValuesOf("timeZone")`: that
 * list lacks Asia/Kolkata, Europe/Kyiv, UTC and others that `Intl` accepts
 * and browsers report. `isTimeZone` asks `Intl` itself.
 */

/** The cookie the browser keeps its own zone in, written by `TimeZoneCookie`. */
export const TIMEZONE_COOKIE = "pace-tz";

/** Whether the runtime knows this IANA zone. */
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.trim() === "") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** An instant as people in one timezone would read it off a wall clock. */
export interface LocalMoment {
  /** Calendar date there, `YYYY-MM-DD`. */
  date: string;
  /** 0 (Sunday) to 6 (Saturday). */
  dow: number;
  /** Minutes after local midnight. */
  minutes: number;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function localMoment(instant: Date, timeZone: string): LocalMoment {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(instant);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    dow: WEEKDAYS.indexOf(part("weekday")),
    minutes: Number(part("hour")) * 60 + Number(part("minute")),
  };
}

/** Today's calendar date on that zone's wall clock. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return localMoment(now, timeZone).date;
}

/** A calendar date some days later (or earlier). Dates only, so no timezone is involved. */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Whole days from one calendar date to another: positive when `to` is later. No zone. */
export function daysBetween(from: string, to: string): number {
  const utc = (date: string) => {
    const [year, month, day] = date.slice(0, 10).split("-").map(Number);
    return Date.UTC(year, month - 1, day);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/**
 * The instant a wall-clock time on a calendar date happens in a timezone.
 *
 * Start from the same reading in UTC and correct by however far that is from
 * the zone's own reading of it. Twice, because the first correction can cross
 * a clock change and land an hour out.
 */
export function zonedInstant(date: string, minutes: number, timeZone: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  const wanted = Date.UTC(year, month - 1, day, 0, minutes);
  let guess = wanted;
  for (let pass = 0; pass < 2; pass++) {
    const local = localMoment(new Date(guess), timeZone);
    const [y, m, d] = local.date.split("-").map(Number);
    guess += wanted - Date.UTC(y, m - 1, d, 0, local.minutes);
  }
  return new Date(guess);
}

export type TimeZoneSource = "preference" | "browser" | "workspace" | "utc";

/**
 * The reader's zone: their own choice, then this browser's, then the
 * workspace's, then UTC. A value that is not a real zone is skipped.
 */
export function resolveTimeZone(from: {
  preference?: unknown;
  cookie?: unknown;
  workspace?: unknown;
}): { zone: string; source: TimeZoneSource } {
  if (isTimeZone(from.preference)) return { zone: from.preference, source: "preference" };
  if (isTimeZone(from.cookie)) return { zone: from.cookie, source: "browser" };
  if (isTimeZone(from.workspace)) return { zone: from.workspace, source: "workspace" };
  return { zone: "UTC", source: "utc" };
}

/** A stored timestamp with no zone on it is UTC (Postgres `timestamp` columns). */
export function parseInstant(value: string | Date): Date {
  if (value instanceof Date) return value;
  return new Date(/Z|[+-]\d{2}:?\d{2}$/i.test(value) ? value : `${value}Z`);
}

export type InstantVariant = "date" | "datetime" | "month";

const VARIANT_OPTIONS: Record<InstantVariant, Intl.DateTimeFormatOptions> = {
  // The same shapes `toLocaleDateString()` and `toLocaleString()` gave, so
  // nothing changes on screen but the zone.
  date: { year: "numeric", month: "numeric", day: "numeric" },
  datetime: {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  },
  month: { year: "numeric", month: "long" },
};

/**
 * A moment on a reader's clock. The one moment formatter: never use it for a
 * calendar date, which would show the day before anywhere west of UTC.
 */
export function formatInstant(
  value: string | Date,
  timeZone: string,
  locale?: string,
  variant: InstantVariant = "datetime"
): string {
  const date = parseInstant(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, { ...VARIANT_OPTIONS[variant], timeZone }).format(date);
}

/** The workspace's own zone from `tenants.settings`, or null when it has none (yet). */
export function workspaceZoneFrom(tenantSettings: unknown): string | null {
  const settings =
    tenantSettings !== null && typeof tenantSettings === "object"
      ? (tenantSettings as Record<string, unknown>)
      : {};
  return isTimeZone(settings.timezone) ? settings.timezone : null;
}

/**
 * A project reporting settings row, on the workspace's clock: its `timezone`
 * is the workspace's, or null when the workspace has none.
 *
 * Reporting once kept its own zone (`project_settings.timezone`). That column
 * is never read: on 2026-12-18 no live workspace had set one, so there was
 * nothing to carry across (docs/plans/timezones.md).
 */
export function onWorkspaceClock(
  row: Record<string, unknown>,
  tenantSettings: unknown
): Record<string, unknown>;
export function onWorkspaceClock(
  row: Record<string, unknown> | null,
  tenantSettings: unknown
): Record<string, unknown> | null;
export function onWorkspaceClock(
  row: Record<string, unknown> | null,
  tenantSettings: unknown
): Record<string, unknown> | null {
  const zone = workspaceZoneFrom(tenantSettings);
  // A workspace with a zone and no reporting row yet still has a clock: its
  // first save must not be refused for want of one.
  if (!row && !zone) return null;
  return { ...(row ?? {}), timezone: zone };
}
