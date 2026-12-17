import { z } from "zod";

// What a help reader can tell us: an article helped, it did not (with an
// optional note), or a search found nothing. Stored in `help_signals`
// (migration 087) with no tenant, no person and no IP: the question is which
// article failed, not who read it. Written by POST /api/help/signals, read by
// the operator page. docs/decisions/help-center.md.

/** Longest search text kept. Longer is a paste, not a question. */
export const HELP_SEARCH_MAX = 200;
/** Longest note a reader can send with "No". */
export const HELP_NOTE_MAX = 2000;
/** A search shorter than this is still being typed. */
export const HELP_SEARCH_MIN = 3;

const articleRef = z.string().trim().min(3).max(200);

export const HelpSignalSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("helpful"), articleRef }),
  z.object({
    kind: z.literal("not_helpful"),
    articleRef,
    note: z.string().trim().max(HELP_NOTE_MAX).optional(),
  }),
  z.object({
    kind: z.literal("no_results"),
    searchText: z.string().trim().min(HELP_SEARCH_MIN).max(HELP_SEARCH_MAX),
  }),
]);

export type HelpSignal = z.infer<typeof HelpSignalSchema>;

export const HELP_SIGNALS_URL = "/api/help/signals";
