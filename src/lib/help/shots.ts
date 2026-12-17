import shots from "./shots.json";

// The pictures in help articles: PNGs in `public/images/help/`, taken by
// `npm run help:shots` (scripts/help-shots.mjs), which also writes each one's
// pixel size to `shots.json` so the page can reserve its space before it
// loads. `shots.test.ts` holds the files, the sizes and the articles to each
// other.

export interface HelpShotSize {
  width: number;
  height: number;
}

const SIZES: Record<string, HelpShotSize> = shots;

/** Where a picture is served: `/images/help/<shot>.png`. */
export function helpShotSrc(shot: string): string {
  return `/images/help/${shot}.png`;
}

/** A picture's pixel size as the capture script recorded it, or undefined. */
export function helpShotSize(shot: string): HelpShotSize | undefined {
  return SIZES[shot];
}
