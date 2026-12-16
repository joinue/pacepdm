/**
 * Calendar dates in the person's own timezone.
 *
 * `new Date().toISOString().slice(0, 10)` gives the date in UTC, which in
 * Arizona (UTC-7) rolls over to tomorrow at 5pm. And `new Date("2026-12-15")`
 * parses a date-only string as UTC midnight, which in Arizona is 5pm on the
 * 14th. Use these instead wherever a date means a day on the wall calendar.
 *
 * Instants (createdAt, updatedAt) stay ISO timestamps; this is only for days.
 */

/** `YYYY-MM-DD` for the given moment, in local time. Defaults to today. */
export function localDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Local midnight at the start of a `YYYY-MM-DD` day, or null if the string is
 * not a real date. `endOfDay` gives the last millisecond of that day instead.
 */
export function parseLocalDate(value: string, endOfDay = false): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = endOfDay ? new Date(y, m, d, 23, 59, 59, 999) : new Date(y, m, d);
  // JavaScript rolls 30 February over into March; the round trip catches it.
  if (date.getFullYear() !== y || date.getMonth() !== m || date.getDate() !== d) return null;
  return date;
}
