/**
 * The colour the browser paints around the app: Android's status bar and
 * toolbar, and the tab strip in Safari. It is the frame colour, the grey the
 * header and sidebar sit on, so the system bar reads as part of the frame.
 *
 * A `theme-color` meta tag takes a literal colour, not a CSS variable, so
 * these repeat `--frame` from src/app/globals.css. Keep the two in step.
 */
export const THEME_COLOR = {
  light: "#e8e8ed",
  dark: "#08080a",
} as const;
