/**
 * Scoring for the kinds search reads whole and ranks on the server (issues,
 * projects, vendors), on the database's 0–100 scale (migration 075), so a row
 * of one of these and a part that match equally well rank equally.
 * docs/decisions/search.md has the tiers and why these kinds are scored here.
 *
 * No server imports: the palette and the tests read it too.
 */

import { matchScore } from "@/lib/search/palette";

/** Score for each of matchScore's levels: none, anywhere, word start, prefix, exact. */
export type Tiers = readonly [number, number, number, number, number];

/** A code: an issue's number, a serial number. A whole one is the record itself. */
export const CODE_TIERS: Tiers = [0, 40, 60, 80, 97];
/** A name or title, as the database scores a part's name. */
export const NAME_TIERS: Tiers = [0, 40, 60, 75, 95];
/** Who it is for or from (a customer, a contact): worth less than a name. */
export const SECONDARY_TIERS: Tiers = [0, 25, 35, 45, 55];

/** Finished work (a closed issue, an archived project) scores this much less. */
export const FINISHED_PENALTY = 2;

/** `term` against one field, on its tiers. */
export const tier = (term: string, value: string | null | undefined, tiers: Tiers) =>
  tiers[matchScore(term, value)];

export interface FieldMatch<K> {
  score: number;
  /** Which field the best match was in, when the caller names one. */
  key: K | null;
}

/**
 * A record's score for `term`. `scoreOne` scores one phrase or word against
 * the record's fields, returning the best. Several words score as a phrase
 * first; failing that, every word has to be found somewhere and the record
 * scores their average less 5 (at least 12), as the database scores words
 * found apart. Finished work scores `FINISHED_PENALTY` less, so live work
 * leads a tie and finished work that matches better still leads.
 */
export function scoreRecord<K>(
  term: string,
  scoreOne: (phrase: string) => FieldMatch<K>,
  { finished = false }: { finished?: boolean } = {}
): FieldMatch<K> {
  const q = term.trim().replace(/\s+/g, " ");
  if (!q) return { score: 0, key: null };

  let match = scoreOne(q);
  const words = [...new Set(q.toLowerCase().split(" "))];
  if (match.score === 0 && words.length > 1) {
    const each = words.map(scoreOne);
    if (each.every((m) => m.score > 0)) {
      const average = each.reduce((sum, m) => sum + m.score, 0) / each.length;
      const top = each.reduce((a, b) => (b.score > a.score ? b : a));
      match = { score: Math.max(12, average - 5), key: top.key };
    }
  }
  if (match.score > 0 && finished) match = { ...match, score: match.score - FINISHED_PENALTY };
  return match;
}

/** The best of several candidate matches. */
export function bestOf<K>(...matches: FieldMatch<K>[]): FieldMatch<K> {
  return matches.reduce((a, b) => (b.score > a.score ? b : a), { score: 0, key: null });
}
