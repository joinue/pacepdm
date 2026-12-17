/**
 * How well a search term matches an issue, on the database's 0–100 scale
 * (migration 075's tiers), so an issue and a part that match equally well
 * rank equally in the palette and on the search page.
 *
 * Issues are scored here rather than in `search_ranked`: a workspace has
 * hundreds of them, not hundreds of thousands, and the rules are easier to
 * hold to in one readable function than in a sixth copy of the SQL. What an
 * issue is matched on, and how much each is worth:
 *
 * - Its number. "ISS-0042" or "#42" is the issue itself (97, as an exact part
 *   number is); a bare "42" might be anything, so it counts as a code prefix
 *   (78) and an exact part number "42" still wins.
 * - The issue fields the workspace has named (a serial number): a code, so a
 *   whole serial number is 97 and its start 80.
 * - Its title: a name, as a part's name is scored.
 * - Its customer, worth less than a name: "Acme" should find Acme's issues,
 *   but not above a part called Acme.
 *
 * Not what happened (`body`): long text matches weakly and often, and would
 * crowd stronger matches out of a five-row group. The Issues page's own list
 * is where to read through them.
 *
 * A closed issue scores 2 less, so an open one leads when they tie and a
 * closed one that matches better still leads.
 *
 * No imports from server code: the tests and the palette read it too.
 */

import { formatIssueNumber, issueNumberIn, type IssueCustomFieldKey } from "@/lib/issues";
import {
  CODE_TIERS,
  NAME_TIERS,
  SECONDARY_TIERS,
  bestOf,
  scoreRecord,
  tier,
  type FieldMatch,
} from "@/lib/search/field-score";

const CLOSED = new Set(["RESOLVED", "WONT_FIX"]);

export interface ScorableIssue {
  number: number;
  title: string;
  customer: string | null;
  status: string;
  customField1?: string | null;
  customField2?: string | null;
}

export interface IssueMatch {
  score: number;
  /** The issue field the best match was in, when it was one. */
  field: IssueCustomFieldKey | null;
}

/** One word or phrase against every searched part of the issue. */
function scoreTerm(
  term: string,
  issue: ScorableIssue,
  fields: readonly IssueCustomFieldKey[]
): FieldMatch<IssueCustomFieldKey> {
  const named = issueNumberIn(term);
  const explicit = /^\s*(iss|#)/i.test(term);
  return bestOf<IssueCustomFieldKey>(
    { score: named !== null && named === issue.number ? (explicit ? 97 : 78) : 0, key: null },
    { score: tier(term, formatIssueNumber(issue.number), CODE_TIERS), key: null },
    { score: tier(term, issue.title, NAME_TIERS), key: null },
    { score: tier(term, issue.customer, SECONDARY_TIERS), key: null },
    ...fields.map((key) => ({ score: tier(term, issue[key], CODE_TIERS), key }))
  );
}

/** The issue's score for `term`, or 0 when it does not match. */
export function issueSearchScore(
  term: string,
  issue: ScorableIssue,
  fields: readonly IssueCustomFieldKey[]
): IssueMatch {
  const match = scoreRecord(term, (phrase) => scoreTerm(phrase, issue, fields), {
    finished: CLOSED.has(issue.status),
  });
  return { score: match.score, field: match.key };
}
