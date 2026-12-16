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

// ─── What the reminder job sends, and when ──────────────────────────────────
//
// Everything below answers one question for one workspace at one instant:
// which scheduled notices are due right now, to whom, about which cards.
//
// The owner's rules (docs/plans/project-board.md, 5.2):
//
//   - the first working morning after a missed deadline, each lead is
//     reminded once, about all of their cards that still have no update;
//   - a day later whoever chases gets one list of what is still missing;
//   - the people at the top hear about a card only when it misses two
//     deadlines in a row, and only once per run of misses;
//   - once a week the digest goes to its list.
//
// Whether a week was missed is worked out from the updates themselves, never
// from what was sent. `project_notices_sent` only stops a second send.

/** A workspace's whole reporting configuration, as the reminder job reads it. */
export interface ReportingSettings extends ReportingSchedule {
  /** Scheduled notices go out only on weekdays inside these, in minutes after local midnight. */
  workdayStartMinutes: number;
  workdayEndMinutes: number;
  leadReminderDow: number;
  leadReminderMinutes: number;
  chaseDow: number;
  chaseMinutes: number;
  digestDow: number;
  digestMinutes: number;
  /** A card is escalated when it has missed this many deadlines in a row. */
  missedWeeksToEscalate: number;
  chaseUserIds: string[];
  escalateUserIds: string[];
  digestUserIds: string[];
  /**
   * When reporting was last switched on (migration 067). The clock starts
   * there for every card: an earlier deadline is never a missed one, and an
   * earlier digest slot is not sent. Null means no floor.
   */
  reportingSince: Date | null;
}

const idList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

function instantOf(value: unknown): Date | null {
  if (typeof value !== "string" || value === "") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** The full configuration from a `project_settings` row, defaulting field by field. */
export function reportingSettingsFrom(
  row: Record<string, unknown> | null | undefined
): ReportingSettings {
  const safe = row ?? {};
  return {
    ...scheduleFrom(row),
    workdayStartMinutes: minutesOf(safe.workdayStart) ?? 8 * 60,
    workdayEndMinutes: minutesOf(safe.workdayEnd) ?? 17 * 60,
    leadReminderDow: wholeNumber(safe.leadReminderDow, 0, 6) ?? 1,
    leadReminderMinutes: minutesOf(safe.leadReminderTime) ?? 9 * 60,
    chaseDow: wholeNumber(safe.chaseDow, 0, 6) ?? 2,
    chaseMinutes: minutesOf(safe.chaseTime) ?? 9 * 60,
    digestDow: wholeNumber(safe.digestDow, 0, 6) ?? 1,
    digestMinutes: minutesOf(safe.digestTime) ?? 9 * 60,
    missedWeeksToEscalate: wholeNumber(safe.missedWeeksToEscalate, 1, 52) ?? 2,
    chaseUserIds: idList(safe.chaseUserIds),
    escalateUserIds: idList(safe.escalateUserIds),
    digestUserIds: idList(safe.digestUserIds),
    reportingSince: instantOf(safe.reportingSince),
  };
}

/** A live card that still owes weekly updates: not archived, not in a done stage. */
export interface ReportingCard {
  id: string;
  leadId: string | null;
  /** The first deadline the card has to meet. */
  firstDueFor: string;
  /**
   * The deadline each of the card's updates counted toward. Only recent ones
   * are needed: back to `missedWeeksToEscalate + 1` deadlines before now.
   */
  updateDeadlines: readonly string[];
}

export interface ReportingPerson {
  id: string;
  active: boolean;
  /** Holds `project.view`. Nobody is sent the name of a card they cannot open. */
  canView: boolean;
  /** Holds `project.edit`, so they could post an update as someone's cover. */
  canEdit: boolean;
  /** The person's own pause on their lead reminders: a date, inclusive. */
  remindersPausedUntil: string | null;
  remindersCoverId: string | null;
}

export type NoticeKind = "REMINDER" | "CHASE" | "ESCALATION" | "DIGEST";

export interface PlannedNotice {
  kind: NoticeKind;
  /** The deadline the notice is about, or for a digest the day of its slot. */
  forDate: string;
  recipientId: string;
  /**
   * REMINDER and CHASE: cards with no update since the deadline.
   * ESCALATION: cards that have just missed `missedWeeksToEscalate` in a row.
   * DIGEST: cards that have missed at least that many.
   */
  projectIds: string[];
  /** CHASE only: live cards nobody can be reminded about. */
  noLeadProjectIds: string[];
  /** DIGEST only: the week it covers. */
  window: { from: Date; to: Date } | null;
}

export interface SkippedNotice {
  kind: NoticeKind;
  recipientId: string | null;
  projectIds: string[];
  reason: string;
}

export interface ReportingPlan {
  /** False outside the workspace's working hours: nothing scheduled is sent then. */
  insideWorkHours: boolean;
  /** The most recent deadline that has passed. */
  deadline: string;
  notices: PlannedNotice[];
  skipped: SkippedNotice[];
}

/** How far back the planner looks for a card's updates, as a date they must be after. */
export function updatesNeededAfter(now: Date, settings: ReportingSettings): string {
  const latest = addDays(deadlineFrom(localMoment(now, settings.timezone), settings), -7);
  return addDays(latest, -7 * (settings.missedWeeksToEscalate + 1));
}

/**
 * Whether scheduled notices may go out at this instant: a weekday, inside the
 * workspace's working hours. Cheap, so the job can ask before it loads
 * anything.
 */
export function withinWorkHours(now: Date, settings: ReportingSettings): boolean {
  const local = localMoment(now, settings.timezone);
  return (
    local.dow >= 1 &&
    local.dow <= 5 &&
    local.minutes >= settings.workdayStartMinutes &&
    local.minutes < settings.workdayEndMinutes
  );
}

/** Whether a person has paused their own lead reminders as of a local date. */
export function remindersPaused(
  person: Pick<ReportingPerson, "remindersPausedUntil">,
  today: string
): boolean {
  return person.remindersPausedUntil !== null && person.remindersPausedUntil >= today;
}

/**
 * The most recent deadline that has passed. The deadline at or after now is
 * still open, so it is the one before that.
 */
export function latestPassedDeadline(now: Date, schedule: ReportingSchedule): string {
  return addDays(deadlineAtOrAfter(now, schedule), -7);
}

/**
 * Whether a card owed an update by the deadline `due` and has none.
 *
 * A deadline is owed once the card has started reporting (`firstDueFor`) and,
 * where reporting was switched on later, once that has had a new card's grace
 * too: switching it on starts the clock for every card.
 *
 * "Met" is any update counted toward the week ending at the deadline, so a
 * workspace that moves its deadline to another weekday does not turn every
 * earlier update into a miss.
 */
export function missedDeadline(
  card: ReportingCard,
  due: string,
  settings: ReportingSettings
): boolean {
  const floor = settings.reportingSince ? firstDueFor(settings.reportingSince, settings) : null;
  if (card.firstDueFor > due || (floor !== null && due < floor)) return false;
  const weekBefore = addDays(due, -7);
  return !card.updateDeadlines.some((d) => d > weekBefore && d <= due);
}

/**
 * Whether a card's weekly update is overdue right now: the last deadline was
 * missed and nothing has been posted since.
 *
 * A late update counts toward the next deadline, so it makes the card current
 * again while the missed deadline stays missed. This is the one rule behind
 * both the lead's reminder and the "Update overdue" mark on the card, so the
 * board never shows a card as late that the reminder job thinks is fine.
 */
export function updateOverdue(
  card: ReportingCard,
  now: Date,
  settings: ReportingSettings
): boolean {
  const deadline = latestPassedDeadline(now, settings);
  return (
    missedDeadline(card, deadline, settings) && !card.updateDeadlines.some((d) => d > deadline)
  );
}

export function planNotices(input: {
  now: Date;
  settings: ReportingSettings;
  /** Live cards not in a done stage. Archived and finished cards owe nothing. */
  cards: readonly ReportingCard[];
  people: ReadonlyMap<string, ReportingPerson>;
}): ReportingPlan {
  const { now, settings, cards, people } = input;
  const local = localMoment(now, settings.timezone);
  const escalateAt = settings.missedWeeksToEscalate;

  const deadline = latestPassedDeadline(now, settings);

  const insideWorkHours = withinWorkHours(now, settings);

  const plan: ReportingPlan = { insideWorkHours, deadline, notices: [], skipped: [] };
  if (!insideWorkHours) return plan;

  const missed = (card: ReportingCard, due: string) => missedDeadline(card, due, settings);
  const missedInARow = (card: ReportingCard, weeks: number) => {
    for (let k = 0; k < weeks; k++) {
      if (!missed(card, addDays(deadline, -7 * k))) return false;
    }
    return true;
  };
  const stillMissing = (card: ReportingCard) => updateOverdue(card, now, settings);

  /** The first time a weekly slot comes round after the deadline has passed. */
  const reachedSlotAfterDeadline = (slotDow: number, slotMinutes: number) => {
    let ahead = (slotDow - settings.updateDueDow + 7) % 7;
    if (ahead === 0 && slotMinutes <= settings.updateDueMinutes) ahead = 7;
    const slotDate = addDays(deadline, ahead);
    return local.date > slotDate || (local.date === slotDate && local.minutes >= slotMinutes);
  };

  const usable = (id: string | null) => {
    const person = id ? people.get(id) : undefined;
    return person && person.active && person.canView ? person : null;
  };

  const missing = cards.filter(stillMissing);

  // ── Reminder: one per lead, or per cover ──────────────────────────────────
  if (
    missing.length > 0 &&
    reachedSlotAfterDeadline(settings.leadReminderDow, settings.leadReminderMinutes)
  ) {
    const byRecipient = new Map<string, string[]>();
    for (const card of missing) {
      const lead = usable(card.leadId);
      // No lead to remind: the chase digest lists the card instead.
      if (!lead) continue;

      let recipient: ReportingPerson | null = lead;
      if (remindersPaused(lead, local.date)) {
        const cover = usable(lead.remindersCoverId);
        recipient = cover && cover.canEdit && !remindersPaused(cover, local.date) ? cover : null;
      }
      if (!recipient) {
        plan.skipped.push({
          kind: "REMINDER",
          recipientId: lead.id,
          projectIds: [card.id],
          reason: "The lead's reminders are paused and nobody is covering.",
        });
        continue;
      }
      byRecipient.set(recipient.id, [...(byRecipient.get(recipient.id) ?? []), card.id]);
    }
    for (const [recipientId, projectIds] of byRecipient) {
      plan.notices.push({
        kind: "REMINDER",
        forDate: deadline,
        recipientId,
        projectIds,
        noLeadProjectIds: [],
        window: null,
      });
    }
  }

  /** One notice per person on a configured list, skipping anyone who cannot open the board. */
  const toList = (
    kind: NoticeKind,
    forDate: string,
    recipientIds: readonly string[],
    rest: Pick<PlannedNotice, "projectIds" | "noLeadProjectIds" | "window">
  ) => {
    for (const recipientId of new Set(recipientIds)) {
      if (usable(recipientId)) {
        plan.notices.push({ kind, forDate, recipientId, ...rest });
      } else {
        plan.skipped.push({
          kind,
          recipientId,
          projectIds: rest.projectIds,
          reason: "Not an active member who can see the project board.",
        });
      }
    }
  };

  // ── Chase: what is still missing, and what has no lead ────────────────────
  if (reachedSlotAfterDeadline(settings.chaseDow, settings.chaseMinutes)) {
    const noLead = cards.filter((card) => !usable(card.leadId));
    if (missing.length > 0 || noLead.length > 0) {
      toList("CHASE", deadline, settings.chaseUserIds, {
        projectIds: missing.map((card) => card.id),
        noLeadProjectIds: noLead.map((card) => card.id),
        window: null,
      });
    }
  }

  // ── Escalation: exactly when a run of misses reaches the threshold ────────
  // "Exactly" is what makes it once per run: a card that has now missed one
  // more than the threshold was escalated last week.
  const escalated = cards.filter(
    (card) => missedInARow(card, escalateAt) && !missed(card, addDays(deadline, -7 * escalateAt))
  );
  if (escalated.length > 0) {
    toList("ESCALATION", deadline, settings.escalateUserIds, {
      projectIds: escalated.map((card) => card.id),
      noLeadProjectIds: [],
      window: null,
    });
  }

  // ── Weekly digest ─────────────────────────────────────────────────────────
  let back = (local.dow - settings.digestDow + 7) % 7;
  if (back === 0 && local.minutes < settings.digestMinutes) back = 7;
  const slotDate = addDays(local.date, -back);
  const to = zonedInstant(slotDate, settings.digestMinutes, settings.timezone);
  const from = zonedInstant(addDays(slotDate, -7), settings.digestMinutes, settings.timezone);
  // A slot from before reporting was switched on belongs to no one.
  if (!settings.reportingSince || to.getTime() >= settings.reportingSince.getTime()) {
    toList("DIGEST", slotDate, settings.digestUserIds, {
      projectIds: cards.filter((card) => missedInARow(card, escalateAt)).map((card) => card.id),
      noLeadProjectIds: [],
      window: { from, to },
    });
  }

  return plan;
}
