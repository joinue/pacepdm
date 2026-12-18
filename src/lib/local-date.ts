import { addDays, todayIn, zonedInstant } from "@/lib/timezone";

/**
 * Calendar dates on a person's own clock.
 *
 * `new Date().toISOString().slice(0, 10)` gives the date in UTC, which in
 * Arizona (UTC-7) rolls over to tomorrow at 5pm. And `new Date("2026-12-15")`
 * parses a date-only string as UTC midnight, which in Arizona is 5pm on the
 * 14th. Use these instead wherever a date means a day on the wall calendar.
 *
 * Pass the reader's zone (`useClock()`, docs/plans/timezones.md) wherever it
 * is known: it is the zone they chose, which may not be this machine's.
 * Without one, this machine's zone is used.
 *
 * Instants (createdAt, updatedAt) stay ISO timestamps; this is only for days.
 */

function machineZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** `YYYY-MM-DD` for the given moment, on the given zone's calendar. Defaults to today. */
export function localDateString(date: Date = new Date(), timeZone: string = machineZone()): string {
  return todayIn(timeZone, date);
}

/**
 * The moment a `YYYY-MM-DD` day starts in a zone, or null if the string is
 * not a real date. `endOfDay` gives the last millisecond of that day instead.
 */
export function parseLocalDate(
  value: string,
  endOfDay = false,
  timeZone: string = machineZone()
): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  // JavaScript rolls 30 February over into March; the round trip catches it.
  const check = new Date(Date.UTC(y, m, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m || check.getUTCDate() !== d) {
    return null;
  }
  if (!endOfDay) return zonedInstant(value, 0, timeZone);
  // The next day's start, less a millisecond: a day is not always 24 hours.
  return new Date(zonedInstant(addDays(value, 1), 0, timeZone).getTime() - 1);
}
