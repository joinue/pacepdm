/**
 * How the feed says when and how big: the day a post belongs to, the time on
 * it, and an attachment's size. Plain functions, so the rules can be tested
 * without drawing anything.
 */

import { isPicture } from "@/lib/file-preview";
import { addDays, localMoment, parseInstant, todayIn } from "@/lib/timezone";

/**
 * Whose clock the feed reads: the reader's zone and locale from
 * `TimeZoneProvider`. Absent, the machine's (tests, and pages outside the
 * dashboard).
 */
export interface FeedClock {
  timeZone?: string;
  locale?: string;
}

function zoneOf(clock: FeedClock): string {
  return clock.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * The day a post belongs to, as a person would say it, on the reader's clock.
 *
 * The feed is read by someone catching up, and "what landed today" is the
 * question they are asking — so the days are the structure, and the time on
 * each post is the detail.
 */
export function dayLabel(iso: string, now: Date = new Date(), clock: FeedClock = {}): string {
  const timeZone = zoneOf(clock);
  const day = localMoment(parseInstant(iso), timeZone).date;
  const today = todayIn(timeZone, now);
  if (day === today) return "Today";
  if (day === addDays(today, -1)) return "Yesterday";
  return new Intl.DateTimeFormat(clock.locale, {
    weekday: "long",
    month: "short",
    day: "numeric",
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
    timeZone,
  }).format(parseInstant(iso));
}

/** Items in the order given, grouped into the day each was written. */
export function byDay<T extends { createdAt: string }>(
  items: readonly T[],
  now: Date = new Date(),
  clock: FeedClock = {}
): { day: string; items: T[] }[] {
  const days: { day: string; items: T[] }[] = [];
  for (const item of items) {
    const day = dayLabel(item.createdAt, now, clock);
    const last = days[days.length - 1];
    if (last && last.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return days;
}

/**
 * The time on a post or a reply, short enough to sit beside a name.
 *
 * Within the last day it is how long ago, which is what a feed is read for.
 * Older than that it is the clock time, with the date in front when `dated`:
 * a post sits under a heading that already says the day, a reply does not.
 */
export function timeLabel(
  iso: string,
  now: Date = new Date(),
  dated = true,
  clock: FeedClock = {}
): string {
  const date = parseInstant(iso);
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  const timeZone = zoneOf(clock);
  const clockTime = new Intl.DateTimeFormat(clock.locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(date);
  if (!dated) return clockTime;
  const sameYear = todayIn(timeZone, now).slice(0, 4) === todayIn(timeZone, date).slice(0, 4);
  const day = new Intl.DateTimeFormat(clock.locale, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone,
  }).format(date);
  return `${day}, ${clockTime}`;
}

/** The whole date and time, for the tooltip behind a short one. */
export function fullTime(iso: string, clock: FeedClock = {}): string {
  return new Intl.DateTimeFormat(clock.locale, {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: zoneOf(clock),
  }).format(parseInstant(iso));
}

export function fileSize(bytes: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const SHEET = new Set(["csv", "xlsx", "xlsm", "xls"]);

/** What kind of file an attachment is, for the icon beside its name. */
export function fileKind(fileName: string): "image" | "sheet" | "document" {
  const extension = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : "";
  if (isPicture(extension)) return "image";
  if (SHEET.has(extension)) return "sheet";
  return "document";
}
