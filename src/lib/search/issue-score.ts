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
import { matchScore } from "@/lib/search/palette";

// matchScore's levels (none, anywhere, word start, prefix, exact).
const CODE = [0, 40, 60, 80, 97];
const NAME = [0, 40, 60, 75, 95];
const CUSTOMER = [0, 25, 35, 45, 55];

const CLOSED = new Set(["RESOLVED", "WONT_FIX"]);
const CLOSED_PENALTY = 2;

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
): IssueMatch {
  const named = issueNumberIn(term);
  const explicit = /^\s*(iss|#)/i.test(term);
  let best: IssueMatch = { score: 0, field: null };
  const offer = (score: number, field: IssueCustomFieldKey | null = null) => {
    if (score > best.score) best = { score, field };
  };

  if (named !== null && named === issue.number) offer(explicit ? 97 : 78);
  offer(CODE[matchScore(term, formatIssueNumber(issue.number))]);
  offer(NAME[matchScore(term, issue.title)]);
  offer(CUSTOMER[matchScore(term, issue.customer)]);
  for (const key of fields) offer(CODE[matchScore(term, issue[key])], key);
  return best;
}

/**
 * The issue's score for `term`, or 0 when it does not match. Several words
 * score as a phrase first; failing that, every word has to be found
 * somewhere, and the issue scores their average less 5 (at least 12), as the
 * database scores words found apart.
 */
export function issueSearchScore(
  term: string,
  issue: ScorableIssue,
  fields: readonly IssueCustomFieldKey[]
): IssueMatch {
  const q = term.trim().replace(/\s+/g, " ");
  if (!q) return { score: 0, field: null };

  let match = scoreTerm(q, issue, fields);
  const words = [...new Set(q.toLowerCase().split(" "))];
  if (match.score === 0 && words.length > 1) {
    const each = words.map((word) => scoreTerm(word, issue, fields));
    if (each.every((m) => m.score > 0)) {
      const average = each.reduce((sum, m) => sum + m.score, 0) / each.length;
      const top = each.reduce((a, b) => (b.score > a.score ? b : a));
      match = { score: Math.max(12, average - 5), field: top.field };
    }
  }
  if (match.score > 0 && CLOSED.has(issue.status)) {
    match = { ...match, score: match.score - CLOSED_PENALTY };
  }
  return match;
}
