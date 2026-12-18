/**
 * The shape Home last drew for this person, kept in a cookie so the route's
 * `loading.tsx` can draw the same placeholders (docs/plans/home-page.md).
 *
 * Which sections show, and in what order, is in the person's preferences,
 * and reading those means resolving the caller: the slow step the
 * placeholder is there to cover. So the page writes what it drew
 * (`HomeShapeCookie`), and the placeholder reads it. Without the cookie (a
 * first visit, another browser) it draws Home as it comes.
 *
 * Client-safe: the page writes it from the browser, `loading.tsx` reads it
 * on the server.
 */

// Named in lib/person-browser-state.ts, which forgets it on sign-out.
export { HOME_SHAPE_COOKIE } from "@/lib/person-browser-state";

export interface HomeShape {
  /** The getting-started card is showing. */
  gettingStarted: boolean;
  /** Buttons in the Start something row; 0 when it is not shown. */
  startActions: number;
  /** "Needs you" leads, with its own placeholder. */
  needsYou: boolean;
  /** Recent activity is shown, and stands in for everything below. */
  activity: boolean;
}

export const DEFAULT_HOME_SHAPE: HomeShape = {
  gettingStarted: false,
  startActions: 0,
  needsYou: true,
  activity: true,
};

/** "g.s3.n.a": short, and nothing in it but which placeholders to draw. */
export function encodeHomeShape(shape: HomeShape): string {
  return (
    [
      shape.gettingStarted && "g",
      shape.startActions > 0 && `s${shape.startActions}`,
      shape.needsYou && "n",
      shape.activity && "a",
    ]
      .filter(Boolean)
      .join(".") || "-"
  );
}

/** What the cookie says, or Home as it comes when it says nothing readable. */
export function decodeHomeShape(value: string | undefined): HomeShape {
  if (!value || !/^(-|[gna]|s[1-9])(\.([gna]|s[1-9]))*$/.test(value)) return DEFAULT_HOME_SHAPE;
  const parts = value.split(".");
  const start = parts.find((p) => p.startsWith("s"));
  return {
    gettingStarted: parts.includes("g"),
    startActions: start ? Number(start.slice(1)) : 0,
    needsYou: parts.includes("n"),
    activity: parts.includes("a"),
  };
}
