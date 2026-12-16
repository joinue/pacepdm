/**
 * The one statement of how long a password must be.
 *
 * Client-safe: plain values, no server imports. Every page that sets a
 * password and both routes that accept one read it from here. The rule used
 * to be written out in five pages and two routes, so raising it meant finding
 * all seven.
 *
 * This is the app's floor. Supabase has its own minimum in the project's Auth
 * settings, and that one is what stops a password set by calling Supabase
 * directly; keep it at least this high.
 */
export const PASSWORD_MIN_LENGTH = 8;

export const PASSWORD_TOO_SHORT = `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;

/** Placeholder for a new-password field. */
export const PASSWORD_HINT = `Min. ${PASSWORD_MIN_LENGTH} characters`;
