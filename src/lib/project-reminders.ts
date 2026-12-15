// The project board's reporting schedule: when a weekly update is due, and
// which deadline an update counts toward.
//
// Pure — no database and no clock of its own. Every function takes the
// instant it is asked about, so the rules can be tested without waiting for a
// Friday, and so the reminder job and the routes cannot disagree about what
// "this week's deadline" is.
//
// Deadlines are wall-clock times in the workspace's own timezone ("Friday
// 12:00 in Phoenix"), and a deadline is named by its calendar date there.
// Everything is therefore worked out from the local date, weekday and time of
// an instant, never by adding hours to a timestamp — a zone that changes its
// clocks would otherwise move the deadline by an hour twice a year.
//
// See docs/plans/project-board.md, section 5.

export interface ReportingSchedule {
  /** IANA zone the deadline is a wall-clock time in. */
  timezone: string;
  /** Day the update is due: 0 (Sunday) to 6 (Saturday), as Date#getDay counts. */
  updateDueDow: number;
  /** Time it is due, in minutes after local midnight. */
  updateDueMinutes: number;
  /** A new card's first deadline is at least this many days after it is created. */
  newCardGraceDays: number;
}

/**
 * What a workspace gets until it says otherwise: Friday at noon, with two
 * days' grace for a new card. UTC only because something has to be assumed
 * when no timezone is set; reporting cannot be switched on without one.
 */
export const DEFAULT_SCHEDULE: ReportingSchedule = {
  timezone: "UTC",
  updateDueDow: 5,
  updateDueMinutes: 12 * 60,
  newCardGraceDays: 2,
};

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

/** "12:00", or "12:00:00" as Postgres returns a `time`, as minutes after midnight. */
export function minutesOf(time: unknown): number | null {
  if (typeof time !== "string") return null;
  const match = time.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

const wholeNumber = (value: unknown, min: number, max: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : null;

/**
 * The schedule from a `project_settings` row, with the default for anything
 * missing or malformed. A workspace with no row at all gets the defaults, so
 * an update can always be given a deadline even where reporting is off.
 */
export function scheduleFrom(row: Record<string, unknown> | null | undefined): ReportingSchedule {
  if (!row) return DEFAULT_SCHEDULE;
  return {
    timezone: isTimeZone(row.timezone) ? row.timezone : DEFAULT_SCHEDULE.timezone,
    updateDueDow: wholeNumber(row.updateDueDow, 0, 6) ?? DEFAULT_SCHEDULE.updateDueDow,
    updateDueMinutes: minutesOf(row.updateDueTime) ?? DEFAULT_SCHEDULE.updateDueMinutes,
    newCardGraceDays:
      wholeNumber(row.newCardGraceDays, 0, 365) ?? DEFAULT_SCHEDULE.newCardGraceDays,
  };
}

/** An instant as people in one timezone would read it off a wall clock. */
interface LocalMoment {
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

/** A calendar date some days later (or earlier). Dates only, so no timezone is involved. */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function deadlineFrom(local: LocalMoment, schedule: ReportingSchedule): string {
  let ahead = (schedule.updateDueDow - local.dow + 7) % 7;
  // On the day itself, the deadline minute still counts: an update posted at
  // 12:00:30 against a 12:00 deadline is on time.
  if (ahead === 0 && local.minutes > schedule.updateDueMinutes) ahead = 7;
  return addDays(local.date, ahead);
}

/**
 * The deadline an update posted at `instant` counts toward: the next one at
 * or after that moment, named by its date in the workspace's timezone.
 *
 * So an update posted on Monday after a missed Friday counts toward the
 * coming Friday. The missed Friday stays missed; the card is current again.
 */
export function deadlineAtOrAfter(instant: Date, schedule: ReportingSchedule): string {
  return deadlineFrom(localMoment(instant, schedule.timezone), schedule);
}

/**
 * The first deadline a card created (or brought back to life) at `createdAt`
 * has to meet: the first one at least `newCardGraceDays` later. With two
 * days' grace and a Friday-noon deadline, a card created by Wednesday noon is
 * due that Friday and one created later is due the Friday after. Without the
 * grace, a card created at 11:55 on Friday would be overdue five minutes on.
 */
export function firstDueFor(createdAt: Date, schedule: ReportingSchedule): string {
  const local = localMoment(createdAt, schedule.timezone);
  const grace = schedule.newCardGraceDays;
  return deadlineFrom(
    { date: addDays(local.date, grace), dow: (local.dow + grace) % 7, minutes: local.minutes },
    schedule
  );
}

/** Whether the deadline named by `dueFor` is over as of `now`. */
export function deadlinePassed(dueFor: string, now: Date, schedule: ReportingSchedule): boolean {
  const local = localMoment(now, schedule.timezone);
  if (local.date !== dueFor) return local.date > dueFor;
  return local.minutes > schedule.updateDueMinutes;
}
