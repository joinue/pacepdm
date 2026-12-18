/**
 * The getting-started card's dismissal lives in a cookie, not localStorage.
 * The page could not read localStorage, so the card started hidden and
 * appeared after hydration, pushing everything below it down by its own
 * height. With a cookie the server decides, and the card is there, or not,
 * from the first paint.
 *
 * Its own module because the page (a server component) reads it, and a
 * constant exported from a "use client" file is not readable on the server.
 * The step count is here for the same reason.
 */
export const GETTING_STARTED_COOKIE = "pace-pdm-getting-started-dismissed";

/**
 * How many steps the card lists for this person: five for everyone, plus
 * choosing the sections and inviting a teammate for those who may. The page
 * sizes the card's placeholder with it; a test holds it to the card.
 */
export function gettingStartedStepCount(canInvite: boolean, canChooseSections: boolean): number {
  return 5 + (canInvite ? 1 : 0) + (canChooseSections ? 1 : 0);
}
