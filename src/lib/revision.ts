// Revision sequencing.
//
// Replaces `String.fromCharCode(revision.charCodeAt(0) + 1)`, which was the
// only revision logic in the app and was wrong in three ways: `Z` became
// `[`, a two-character revision lost everything after the first character
// (`R2` became `S`), and it used letters the standard reserves. All three
// failed silently, writing a corrupt revision rather than refusing.
//
// ── The alphabetic scheme ────────────────────────────────────────────────
//
// ASME Y14.35 excludes I, O, Q, S, X and Z from revision letters: I and O
// read as 1 and 0, Q as O, S as 5, Z as 2, and X is reserved for
// experimental. So the sequence is
//
//   A B C D E F G H J K L M N P R T U V W Y  AA AB … AY  BA …
//
// twenty letters per position, then two letters, and so on without bound.
//
// ── Other schemes ────────────────────────────────────────────────────────
//
// PACE's own part numbers carry revisions like `R2` and `R4`, so a
// letters-only sequencer would be useless on their data. Two more schemes
// are recognised: a plain integer (`1` → `2`), and an alphabetic prefix with
// a trailing integer (`R2` → `R3`, `Rev09` → `Rev10`, preserving the zero
// padding).
//
// Anything else returns null. A caller that cannot sequence a revision must
// say so — inventing one is how `R2` became `S`.

/** ASME Y14.35: I, O, Q, S, X and Z are not revision letters. */
const LETTERS = "ABCDEFGHJKLMNPRTUVWY";

export type RevisionScheme = "alpha" | "numeric" | "prefixed";

export interface RevisionInfo {
  scheme: RevisionScheme;
  next: string;
}

const ALPHA = /^[A-Z]+$/;
const NUMERIC = /^\d+$/;
const PREFIXED = /^([A-Za-z][A-Za-z-]*?)(\d+)$/;

/**
 * Increment an alphabetic revision within the reserved-letter alphabet,
 * carrying like an odometer: Y → AA, AY → BA, YY → AAA.
 */
function nextAlpha(revision: string): string | null {
  const digits: number[] = [];
  for (const char of revision) {
    const index = LETTERS.indexOf(char);
    // A revision containing a letter the standard reserves cannot be
    // sequenced — we do not know what the author's alphabet was.
    if (index === -1) return null;
    digits.push(index);
  }

  for (let i = digits.length - 1; i >= 0; i--) {
    if (digits[i] < LETTERS.length - 1) {
      digits[i]++;
      return digits.map((d) => LETTERS[d]).join("");
    }
    digits[i] = 0; // carry
  }
  // Overflowed every position: YY → AAA.
  return LETTERS[0].repeat(digits.length + 1);
}

/**
 * The revision that follows `current`, or null when the format is not one we
 * can sequence.
 *
 * Returning null rather than guessing is deliberate. The caller turns it
 * into a refusal the user can act on ("set the next revision by hand"),
 * which is strictly better than writing a plausible-looking wrong value into
 * the field a release is identified by.
 */
export function nextRevision(current: string | null | undefined): RevisionInfo | null {
  const value = (current ?? "").trim();
  if (!value) return null;

  if (ALPHA.test(value)) {
    const next = nextAlpha(value);
    return next ? { scheme: "alpha", next } : null;
  }

  if (NUMERIC.test(value)) {
    // Preserve zero padding: 09 → 10, 009 → 010.
    const next = String(Number(value) + 1);
    return { scheme: "numeric", next: next.padStart(value.length, "0") };
  }

  const prefixed = value.match(PREFIXED);
  if (prefixed) {
    const [, prefix, digits] = prefixed;
    const next = String(Number(digits) + 1);
    return { scheme: "prefixed", next: `${prefix}${next.padStart(digits.length, "0")}` };
  }

  return null;
}

/**
 * Order two revisions written in the same scheme: negative when `a` comes
 * first. Null when they are not comparable — different schemes, or prefixes
 * that differ — because guessing an order is how a wrong answer gets in.
 */
function compareRevisions(a: string, b: string): number | null {
  if (ALPHA.test(a) && ALPHA.test(b)) {
    // Length first, so Y < AA; within a length, alphabetical.
    return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
  }
  if (NUMERIC.test(a) && NUMERIC.test(b)) return Number(a) - Number(b);
  const pa = a.match(PREFIXED);
  const pb = b.match(PREFIXED);
  if (pa && pb && pa[1].toLowerCase() === pb[1].toLowerCase()) {
    return Number(pa[2]) - Number(pb[2]);
  }
  return null;
}

/**
 * Why a part at revision `current` cannot become `target`, or null if it can.
 *
 *   "same"    — `target` is the revision the part is already at, so releasing
 *               it would publish a change under the revision it replaces.
 *   "earlier" — `target` comes before `current` in the same scheme.
 *
 * A target in a different scheme is allowed: moving from `R4` to `A` at a
 * production release is a real practice, not an error this can see.
 */
export function revisionTargetProblem(
  current: string | null | undefined,
  target: string
): "same" | "earlier" | null {
  const from = (current ?? "").trim();
  const to = target.trim();
  if (!from) return null;
  if (from.toLowerCase() === to.toLowerCase()) return "same";
  const order = compareRevisions(to, from);
  return order !== null && order < 0 ? "earlier" : null;
}

/**
 * True when `revision` uses only letters the standard permits. Used to warn
 * on data coming in from elsewhere rather than to reject it — an imported
 * part at revision `S` is a fact about the source system, not an error we
 * get to refuse.
 */
export function usesReservedLetter(revision: string): boolean {
  return ALPHA.test(revision) && [...revision].some((c) => !LETTERS.includes(c));
}

/**
 * Why `revision` cannot be the revision a file or part starts at, as a
 * sentence for the person who typed it, or null when it can.
 *
 * A team bringing in drawings that are already at Rev D elsewhere gives the
 * starting revision on upload. It has to be one the sequence can continue
 * from, or the first reopen of that file fails months later with no obvious
 * link to the typo.
 */
export function startingRevisionProblem(
  revision: string,
  options: {
    /**
     * Let a reserved letter (I, O, Q, S, X, Z) through, to be warned about
     * instead. Right for a part, whose next revision an ECO can name by hand.
     * Wrong for a file: nothing can name a file's next revision, so one that
     * starts at S could never be reopened.
     */
    allowReserved?: boolean;
  } = {}
): string | null {
  const value = revision.trim();
  if (!value) return "Revision cannot be empty.";
  if (value.length > 12) return "A revision is at most 12 characters.";
  if (usesReservedLetter(value)) {
    return options.allowReserved
      ? null
      : `Revision "${value}" uses a letter drawing standards reserve (I, O, Q, S, X and Z ` +
          `read as 1, 0, O, 5, experimental and 2), and the revision after it could not be ` +
          `worked out. Use the nearest permitted letter instead.`;
  }
  if (!nextRevision(value)) {
    return (
      `Revision "${value}" is not in a format that can be sequenced, so the revision ` +
      `after it could not be worked out. Use letters (A, B, C…), a number (1, 2, 3…), ` +
      `or a prefixed number (R1, R2…).`
    );
  }
  return null;
}

/**
 * A warning, not a refusal: a drawing that is at Rev S somewhere else is a
 * fact about where it came from. Null when the letters are all permitted.
 */
export function reservedLetterWarning(revision: string): string | null {
  return usesReservedLetter(revision.trim())
    ? `Rev ${revision.trim()} uses a letter drawing standards reserve (I, O, Q, S, X and Z are easy to misread). It is kept as typed.`
    : null;
}
