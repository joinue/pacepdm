/**
 * What the browser and the server both need about the platform admin portal
 * and the feedback sent to it. No server imports here: the account menu reads
 * this. The access check itself is in `platform-admin.ts`.
 */

/** Feedback sent from the app's account menu (`platform_feedback`). */
export const FEEDBACK_KINDS = ["bug", "feature"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

/** Mirrors the `platform_feedback_status_check` constraint. */
export const FEEDBACK_STATUSES = ["open", "triaged", "resolved", "dismissed"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  open: "Open",
  triaged: "Triaged",
  resolved: "Resolved",
  dismissed: "Dismissed",
};

export const FEEDBACK_TITLE_MAX = 200;
export const FEEDBACK_BODY_MAX = 5000;

/** Screenshots a bug report can carry. Three covers before, broken and the error. */
export const FEEDBACK_SCREENSHOTS_MAX = 3;
/** Per screenshot. A full-screen PNG of a 5K display is well under this. */
export const FEEDBACK_SCREENSHOT_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Where the portal lives, seen from a page on `host`. On app.<domain> it is
 * admin.<domain>; anywhere else (localhost, a preview deployment) the same
 * origin's /platform serves it.
 */
export function platformAdminHref(host: string): string {
  return host.startsWith("app.") ? `https://admin.${host.slice(4)}` : "/platform";
}

/**
 * The way back to the app from the portal on `host`: app.<domain> from
 * admin.<domain>, the same origin's home anywhere else.
 */
export function appHomeHref(host: string): string {
  return host.startsWith("admin.") ? `https://app.${host.slice(6)}` : "/";
}
