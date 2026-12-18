import {
  NOTIFICATION_TYPES,
  isNotificationType,
  type NotificationType,
} from "./notification-types";

import { isTimeZone } from "./timezone";
import { HOME_SECTION_IDS, isHomeSectionId, type HomeSectionId } from "./home-sections";
/**
 * The small choices a person makes about their own account, as stored in
 * `tenant_users.preferences` (migration 076).
 *
 * Client-safe: plain data, no server imports.
 *
 * The column is read through `readPreferences` everywhere, never as it comes:
 * a row written before a key existed has no such key, and a key written by a
 * newer build may hold something this one does not know. Adding a preference
 * is a field here, its default, and a line in `readPreferences`.
 *
 * Small scalar choices only. The session resolver selects the whole member
 * row on every request, so anything that grows (starred items, saved views)
 * belongs in a table of its own.
 */
export interface UserPreferences {
  /**
   * Notification types the person does not want raising a badge. A muted
   * notification is still written, already read: the email and the history
   * depend on the row being there.
   */
  mutedInApp: NotificationType[];
  /**
   * The person closed the dashboard's getting-started card. Kept here, not in
   * a cookie, so it stays closed on their other browser too.
   */
  gettingStartedDismissed: boolean;
  /**
   * Getting-started steps the person said are not for them ("we do not use
   * ECOs"). A skipped step counts as done on the card.
   */
  gettingStartedSkipped: GettingStartedStep[];
  /**
   * The person has looked at the workspace's optional sections (Admin →
   * Settings → Sections), which ticks that step of the getting-started card
   * for a team that wants none of them.
   */
  sectionsReviewed: boolean;
  /**
   * The zone the person chose (Settings → Profile), or null for "Automatic":
   * this browser's zone, then the workspace's (docs/plans/timezones.md).
   */
  timezone: string | null;
  /**
   * Home's sections in the order the person put them (Customize Home), or
   * empty for the default order. `arrangeHomeSections` reads it.
   */
  homeOrder: HomeSectionId[];
  /** Home sections the person hid. */
  homeHidden: HomeSectionId[];
}

/** The getting-started card's steps, in the card's order. */
export const GETTING_STARTED_STEPS = [
  "sections",
  "upload",
  "release",
  "part",
  "bom",
  "eco",
  "invite",
] as const;

export type GettingStartedStep = (typeof GETTING_STARTED_STEPS)[number];

export const DEFAULT_PREFERENCES: UserPreferences = {
  mutedInApp: [],
  gettingStartedDismissed: false,
  gettingStartedSkipped: [],
  sectionsReviewed: false,
  timezone: null,
  homeOrder: [],
  homeHidden: [],
};

/** Known section ids, each once, in the order given. */
function sectionIds(value: unknown): HomeSectionId[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id, i) => isHomeSectionId(id) && value.indexOf(id) === i);
}

/** The stored object as it is, or empty when it is anything else. */
export function storedPreferences(stored: unknown): Record<string, unknown> {
  return stored !== null && typeof stored === "object" && !Array.isArray(stored)
    ? (stored as Record<string, unknown>)
    : {};
}

/** What is stored, with defaults for what is missing and nothing unknown. */
export function readPreferences(stored: unknown): UserPreferences {
  const raw = storedPreferences(stored);
  const muted = Array.isArray(raw.mutedInApp) ? raw.mutedInApp.filter(isNotificationType) : [];
  // In the shared list's order, each type once, whatever order they were saved in.
  return {
    mutedInApp: NOTIFICATION_TYPES.filter((type) => muted.includes(type)),
    gettingStartedDismissed: raw.gettingStartedDismissed === true,
    gettingStartedSkipped: GETTING_STARTED_STEPS.filter(
      (step) => Array.isArray(raw.gettingStartedSkipped) && raw.gettingStartedSkipped.includes(step)
    ),
    sectionsReviewed: raw.sectionsReviewed === true,
    // A zone this runtime does not know reads as Automatic, not as UTC.
    timezone: isTimeZone(raw.timezone) ? raw.timezone : null,
    homeOrder: sectionIds(raw.homeOrder),
    // In the default order: it is a set, not a ranking.
    homeHidden: HOME_SECTION_IDS.filter((id) => sectionIds(raw.homeHidden).includes(id)),
  };
}
