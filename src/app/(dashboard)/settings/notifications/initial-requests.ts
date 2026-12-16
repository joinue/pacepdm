/**
 * The API requests the notification settings make on mount, built in one place.
 *
 * The server page preloads `initialNotificationSettingsRequests()` and the
 * cards fetch the same constants, so the two cannot drift. A preload whose
 * URL differs from the fetched one is not reused: the request is made twice.
 */

export const EMAIL_PREFS_URL = "/api/profile/email-prefs";
export const PREFERENCES_URL = "/api/profile/preferences";
/** The workspace's own settings: whether it has turned email off for everyone. */
export const WORKSPACE_SETTINGS_URL = "/api/settings";
export const REMINDERS_URL = "/api/profile/reminders";

/**
 * What the section fetches the moment it mounts. The reminder pause is
 * fetched only by people who can see the project board, so it is preloaded
 * only for them.
 */
export function initialNotificationSettingsRequests(onBoard: boolean): string[] {
  const everyone = [EMAIL_PREFS_URL, PREFERENCES_URL, WORKSPACE_SETTINGS_URL];
  return onBoard ? [...everyone, REMINDERS_URL] : everyone;
}
