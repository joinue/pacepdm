/**
 * Projects and vendors, scored for search on the database's scale. See
 * `field-score.ts` and docs/decisions/search.md.
 *
 * - A project matches on its name (as a part's name) and its customer (less:
 *   "Acme" finds Acme's projects, under a part called Acme). An archived
 *   project scores 2 less, so a live one leads a tie.
 * - A vendor matches on its name, and on its contact's name for less.
 */

import { NAME_TIERS, SECONDARY_TIERS, bestOf, scoreRecord, tier } from "@/lib/search/field-score";

export function projectSearchScore(
  term: string,
  project: { name: string; customerName: string | null; archivedAt: string | null }
): number {
  return scoreRecord(
    term,
    (phrase) =>
      bestOf(
        { score: tier(phrase, project.name, NAME_TIERS), key: null },
        { score: tier(phrase, project.customerName, SECONDARY_TIERS), key: null }
      ),
    { finished: !!project.archivedAt }
  ).score;
}

export function vendorSearchScore(
  term: string,
  vendor: { name: string; contactName: string | null }
): number {
  return scoreRecord(term, (phrase) =>
    bestOf(
      { score: tier(phrase, vendor.name, NAME_TIERS), key: null },
      { score: tier(phrase, vendor.contactName, SECONDARY_TIERS), key: null }
    )
  ).score;
}
