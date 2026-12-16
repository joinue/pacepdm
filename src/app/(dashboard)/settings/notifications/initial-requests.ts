/**
 * The API requests the notification settings make on mount, built in one place.
 *
 * The server page preloads `initialNotificationSettingsRequests()` and the
 * cards fetch the same constants, so the two cannot drift. A preload whose
 * URL differs from the fetched one is not reused: the request is made twice.
 */

export const EMAIL_PREFS_URL = "/api/profile/email-prefs";
export const REMINDERS_URL = "/api/profile/reminders";

/**
 * What the section fetches the moment it mounts. The reminder pause is
 * fetched only by people who can see the project board, so it is preloaded
 * only for them.
 */
export function initialNotificationSettingsRequests(onBoard: boolean): string[] {
  return onBoard ? [EMAIL_PREFS_URL, REMINDERS_URL] : [EMAIL_PREFS_URL];
}
