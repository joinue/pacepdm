/**
 * A person's display name, as the settings page and its route agree on it.
 *
 * Client-safe: plain values, no server imports.
 */

export const NAME_MAX_LENGTH = 120;

/**
 * A name as it is shown everywhere: one line, single spaces, no padding.
 * Tidied before it is measured or compared, so "  " is empty rather than a
 * name nobody can see, and a stray trailing space is not a change.
 */
export function tidyName(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}
