/**
 * What this browser remembers about the person signed in to it, and how to
 * forget it when someone else may be next.
 *
 * Two cookies are one person's choices, kept in the browser so the server can
 * read them before it knows who is asking: the getting-started card closed,
 * and the shape Home last had (for its loading placeholder). Left behind,
 * the next person to sign in on the same browser would get the first
 * person's: their own card closed, a placeholder shaped like someone else's
 * Home. The legacy localStorage copy of the dismissal is worse: the card
 * carries it to whoever is signed in next, onto their account.
 *
 * Client-safe: constants and a browser-only function, no server imports.
 */

export const GETTING_STARTED_COOKIE = "pace-pdm-getting-started-dismissed";
export const HOME_SHAPE_COOKIE = "pace-pdm-home-shape";

/**
 * Forget the signed-in person's browser-held choices. Called on sign-out, and
 * when the sign-in and sign-up forms open: a session that simply expired never
 * signed out, and the next person may sign in over it.
 */
export function forgetPersonInBrowser(): void {
  for (const name of [GETTING_STARTED_COOKIE, HOME_SHAPE_COOKIE]) {
    document.cookie = `${name}=; path=/; max-age=0; samesite=lax`;
  }
  localStorage.removeItem(GETTING_STARTED_COOKIE);
}
