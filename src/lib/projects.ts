// The project board: engineering projects as cards, product families as
// columns, and a weekly update per card that replaces status emails.
//
// A project is a coordination record. It approves nothing, releases nothing
// and locks nothing — the ECO and release process still does that — which is
// what keeps it from becoming a second change record that disagrees with the
// first. The full design is docs/plans/project-board.md.
//
// Client-safe: plain data, no server imports. The card, the forms, the routes
// and the reminder schedule all have to agree on what a health or a stage is,
// so they read it from here. The CHECK constraints in migration 066 restate
// these lists, and projects.test.ts fails if the two drift.

/**
 * How a card is doing, as distinct from how far along it is. Set by the lead
 * from the card or with the weekly update. "On hold" is a health, not a
 * stage: a stage says where the work is, health says whether it is moving.
 */
export const PROJECT_HEALTH = [
  { value: "ON_TRACK", label: "On track", tone: "success" },
  { value: "AT_RISK", label: "At risk", tone: "warning" },
  { value: "BLOCKED", label: "Blocked", tone: "error" },
] as const;

export type ProjectHealth = (typeof PROJECT_HEALTH)[number]["value"];

export const DEFAULT_HEALTH: ProjectHealth = "ON_TRACK";

export function isProjectHealth(value: string): value is ProjectHealth {
  return PROJECT_HEALTH.some((h) => h.value === value);
}

export function healthLabel(value: string): string {
  return PROJECT_HEALTH.find((h) => h.value === value)?.label ?? value;
}

/**
 * Whether the work is on something the company builds or something it buys.
 * A tag on the card rather than a column: product families are mixed, and a
 * machine that moves from built to bought should flip a tag, not cross the
 * board looking like a status change. Optional — a test procedure is neither.
 */
export const PROJECT_SOURCING = [
  { value: "BUILT", label: "Built" },
  { value: "SOURCED", label: "Sourced" },
] as const;

export type ProjectSourcing = (typeof PROJECT_SOURCING)[number]["value"];

export function isProjectSourcing(value: string): value is ProjectSourcing {
  return PROJECT_SOURCING.some((s) => s.value === value);
}

/**
 * What a row of a card's history records. One table for all three, so the
 * history in the drawer and the weekly digest are one query each.
 */
export const PROJECT_CHANGE_KINDS = ["TARGET_DATE", "HEALTH", "STAGE"] as const;

export type ProjectChangeKind = (typeof PROJECT_CHANGE_KINDS)[number];

/**
 * The named colours a product line or a stage can be given: keys into the
 * shared tone map (src/components/ui/status-badge.tsx), which the theme
 * draws correctly in light and dark. A workspace that wants a colour of its
 * own stores that instead; see `customColourOf`.
 *
 * Free text in the database with the routes validating it, because a CHECK
 * constraint would surface a new tone as a 500 with nothing useful in it.
 */
export const PROJECT_TONES = [
  "default",
  "muted",
  "info",
  "purple",
  "orange",
  "warning",
  "success",
  "error",
] as const;

export type ProjectTone = (typeof PROJECT_TONES)[number];

export function isProjectTone(value: string): value is ProjectTone {
  return (PROJECT_TONES as readonly string[]).includes(value);
}

/** A colour a workspace chose itself: "#" and six hex digits. */
const CUSTOM_COLOUR = /^#[0-9a-f]{6}$/i;

/**
 * The custom colour a `tone` holds, in the lower case it is stored in, or
 * null when it holds a named tone or anything else.
 *
 * Whatever draws a custom colour asks this first, so a value that is not
 * exactly a six-digit hex never reaches a style attribute, even if it got
 * into the table some other way.
 */
export function customColourOf(value: string | null | undefined): string | null {
  return value && CUSTOM_COLOUR.test(value) ? value.toLowerCase() : null;
}

/** What a `tone` may hold: a named tone, or a custom colour. */
export function isBoardColour(value: string): boolean {
  return isProjectTone(value) || CUSTOM_COLOUR.test(value);
}

/**
 * Where the colour picker starts the first time someone chooses "Custom".
 * A starting value for the workspace's own data, not a theme colour.
 */
export const CUSTOM_COLOUR_START = "#2f6fdd";

/**
 * The stages every workspace starts with. A card cannot be created without a
 * stage, so a workspace with none has a board it cannot use: migration 066
 * gives these to every existing workspace, and tenant creation gives them to
 * every new one.
 *
 * Names are a starting point — a workspace renames, reorders and archives
 * them on the settings page. The last is "Launched" rather than "Released"
 * because PACE already has release records and a Released file state, and a
 * project reaching its last stage is not a PDM release.
 *
 * `isDone` marks a stage whose cards need no weekly update.
 */
/**
 * The project type every workspace starts with, holding the stages above
 * (docs/plans/project-board.md, 1.11). Migration 068 gives it to every
 * workspace that existed before it, and tenant creation to every new one. A
 * workspace renames it and adds its own types on the settings page.
 *
 * `stageApproval` is on because these are a product's stage gates, which is
 * what "who approved this move" was asked for. A type a workspace adds later
 * starts without it.
 */
export const DEFAULT_PROJECT_TYPE = {
  name: "Product development",
  tone: "muted",
  stageApproval: true,
} as const;

export const DEFAULT_PROJECT_STAGES: ReadonlyArray<{
  name: string;
  tone: ProjectTone;
  sortOrder: number;
  isDone: boolean;
}> = [
  { name: "Concept", tone: "muted", sortOrder: 0, isDone: false },
  { name: "Design", tone: "info", sortOrder: 1, isDone: false },
  { name: "Prototype", tone: "purple", sortOrder: 2, isDone: false },
  { name: "Testing", tone: "orange", sortOrder: 3, isDone: false },
  { name: "Launched", tone: "success", sortOrder: 4, isDone: true },
];

/** A card's name. Long enough to say what the work is, short enough for a card. */
export const PROJECT_NAME_MAX = 120;

/**
 * Where a project's card opens: the board, with its drawer open. What a
 * notification about a card links to, and what a link from anywhere else in
 * the app (an update that names the project) follows.
 */
export const projectHref = (projectId: string) => `/projects?project=${projectId}`;

/**
 * The live projects by name: what anything outside the board fetches to let a
 * person pick one. Needs `project.view`, as the board does.
 */
export const PROJECT_OPTIONS_URL = "/api/projects/options";

/**
 * The one line a target-date change must carry. A line, not a paragraph: it
 * is read on the card and in the weekly digest.
 */
export const DATE_REASON_MAX = 200;

/** A product line's or a stage's name. It is a column heading or a badge. */
export const LIST_NAME_MAX = 60;

/** What a card must meet to leave a stage, and who signs it off. */
export const EXIT_CRITERIA_MAX = 500;

/**
 * Each of a weekly update's three fields. The update has to take under five
 * minutes a week, so these are a few sentences, not a report.
 */
export const UPDATE_FIELD_MAX = 1000;

/** Contributors on one card. */
export const MEMBERS_MAX = 50;

/**
 * A calendar date as the board stores it: `2027-03-15`, and a real day.
 * JavaScript happily rolls 30 February over into March, so the round trip is
 * the check.
 */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** What each tone is called where a workspace picks one. The badge beside it is the real answer. */
export const PROJECT_TONE_LABELS: Record<ProjectTone, string> = {
  default: "Solid",
  muted: "Grey",
  info: "Blue",
  purple: "Purple",
  orange: "Orange",
  warning: "Amber",
  success: "Green",
  error: "Red",
};

/**
 * A stored named tone, or grey for anything else. A custom colour is not a
 * named tone: ask `customColourOf` first.
 */
export function toneOf(value: string | null | undefined): ProjectTone {
  return value && isProjectTone(value) ? value : "muted";
}

/** Day names, indexed as the schedule stores a day: 0 is Sunday. */
export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/** The most days a new card can be given before its first deadline counts. */
export const GRACE_DAYS_MAX = 14;

/**
 * How far ahead a person may pause their own lead reminders (section 5.5 of
 * the project board plan). Someone away for longer should hand their cards
 * to a new lead.
 */
export const REMINDER_PAUSE_DAYS_MAX = 60;

/** The most missed deadlines in a row a workspace can wait for before escalating. */
export const ESCALATE_WEEKS_MAX = 8;

/**
 * The board's reporting settings, as the settings form reads and writes them.
 * Times are 24-hour "HH:MM" on the workspace's own clock; days are 0 (Sunday)
 * to 6. An empty timezone means none has been chosen, and reporting cannot be
 * switched on without one.
 */
export interface ReportingFormValues {
  reportingEnabled: boolean;
  timezone: string;
  /** When the weekly update is due. */
  updateDueDow: number;
  updateDueTime: string;
  /** Scheduled notices go out only on weekdays between these. */
  workdayStart: string;
  workdayEnd: string;
  /** When a lead with a late card is reminded. */
  leadReminderDow: number;
  leadReminderTime: string;
  /** When the chase list hears what is still missing. */
  chaseDow: number;
  chaseTime: string;
  /** When the weekly digest goes out. */
  digestDow: number;
  digestTime: string;
  newCardGraceDays: number;
  missedWeeksToEscalate: number;
  chaseUserIds: string[];
  escalateUserIds: string[];
  /** Told the same day about a slipped date or a blocked card. */
  alertUserIds: string[];
  digestUserIds: string[];
}

/** The settings as stored, plus when reporting was last switched on. */
export interface ReportingFormState extends ReportingFormValues {
  reportingSince: string | null;
}
