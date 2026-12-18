/**
 * The getting-started card's dismissal lives in a cookie, not localStorage.
 * The page could not read localStorage, so the card started hidden and
 * appeared after hydration, pushing everything below it down by its own
 * height. With a cookie the server decides, and the card is there, or not,
 * from the first paint.
 *
 * Its own module because the page (a server component) reads it, and a
 * constant exported from a "use client" file is not readable on the server.
 */
// Named in lib/person-browser-state.ts, which forgets it on sign-out.
export { GETTING_STARTED_COOKIE } from "@/lib/person-browser-state";
