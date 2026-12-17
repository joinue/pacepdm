# Search

**Status:** active (December 2026)
**Applies to:** `GET /api/search`, the `search_ranked` database function, issue scoring (`src/lib/search/issue-score.ts`), the ⌘K palette and the search page

## Context

Search used to filter each table with `ILIKE '%term%'`, order by recency and cut at the limit. The palette asks for a handful of rows per kind, so the record people meant was often cut before anything ranked it. Engineers search by part number far more than by name, and they type numbers loosely ("brk100" for BRK-100) and names as loose words ("bracket 3mm"). A review on 2026-12-16 found the ranked search (migration 072) still missed both, and that the palette threw away the database's ranking and guessed again from the text it could see.

## The choice

**The database ranks, once.** `search_ranked` (migrations 072 and 075) scores every match and returns the best rows per kind, each with a `searchScore` from 0 to 100. The route passes it through on every row. The palette orders rows, and orders the groups (Files, Parts, ECOs…), by that score. It does not re-score.

**One scale for everything.** The tiers, highest first:

| Score | Match                                                                       |
| ----- | --------------------------------------------------------------------------- |
| 100   | the code (part number, ECO number) is the term                              |
| 97    | the code is the term, ignoring punctuation and spaces ("brk100", "brk 100") |
| 95    | the name is the term                                                        |
| 80    | the code starts with the term                                               |
| 78    | the code starts with the term, ignoring punctuation                         |
| 75    | the name starts with the term                                               |
| 60    | a word of the code or name starts with the term                             |
| 40    | the code or name contains the term                                          |
| 12–95 | every word of the term found, not together: their average tier less 5       |
| 15    | only the description (a folder's path) contains it                          |
| 0–10  | a near miss (a typo), only when the text matches came up short              |

When the palette has no `searchScore` (the per-table fallback the route uses while the function is missing), it maps its own match onto the same scale (`browserScore` in `src/lib/search/palette.ts`). The app's pages are on it too: exact name 95, prefix 75, word start 60, found only by a synonym 30.

**Words, not phrases.** A row matches when every word of the term appears somewhere in its code, name or description, in any order. A contiguous phrase still scores its own tier, which is usually higher.

**Codes compare stripped.** Only letters and digits, lowercased, on both sides (`search_compact`, with expression indexes). Only for terms holding a digit and at least three characters: a word stripped is itself, and "00" stripped is a prefix of half the codes.

**Show why a row matched.** Every typed word is highlighted in the row's name and second line. A row matched only by its description shows the matching part of it in place of its usual context.

**Issues, projects and vendors are scored outside the database** (2026-12-17). A workspace has dozens or hundreds of each, not hundreds of thousands, so each is read whole for the term (`everyMatch` in `src/lib/search/every-match.ts`: every row holding each typed word) and scored on this same scale (`src/lib/search/field-score.ts`), and the best are kept. Reading every match first is what keeps it clear of the bug below: nothing is cut before it is ranked. No typo matching for these. What an issue matches on, and is worth:

| Score | Match                                                                                     |
| ----- | ----------------------------------------------------------------------------------------- |
| 97    | the issue's number, written as one ("ISS-0042", "#42"); a named issue field, whole        |
| 95    | the title is the term                                                                     |
| 80    | a named issue field starts with the term                                                  |
| 78    | a bare number that is the issue's ("42"): it may be anything, so a part number leads      |
| 75–40 | the title's start, a word's start, anywhere, as for any name                              |
| 55–25 | the customer, the same steps lower: "Acme" finds Acme's issues, under a part of that name |
| 12–95 | every word found, not together: their average less 5                                      |
| −2    | for a closed issue, so an open one leads when they tie                                    |

Not matched: what the reporter wrote (long text matches weakly and often, and would crowd five-row groups), and an issue field with no name (its value is not shown).

A **project** matches on its name (as a part's name: 95 exact, 75 prefix…) and its customer (55 down to 25), and scores 2 less archived. Only for someone with `project.view`, and only while the Projects section is on. A **vendor** matches on its name (as a name) and its contact's name (55 down to 25). Vendors have no code. A vendor opens at `/vendors?vendor=<id>`.

**Four groups on All.** The palette shows the four record groups whose best rows match best (`keepBestGroups`); pages and help are kept besides. "See all results" opens the search page with every kind. **Five tabs:** All, Files, Parts, ECOs and Issues. The other kinds have no tab; a full group's "More …" opens the search page on that kind instead of narrowing the palette.

**Golden searches** (`src/lib/search/golden.test.ts`) pin what comes first for a set of terms across kinds: an exact identifier, a serial number, a bare number, open against closed, a weak customer match. A change to a tier or a new kind runs against them.

## Rules for new work

- A new searchable kind goes into `search_ranked` with the same three steps (text, typo, picked) and the same tiers. Not a second ranking in the route or the client. The exception is a kind small enough per workspace to read every match before ranking, as issues are; it states its tiers here.
- A new kind adds golden searches for what it must and must not put first.
- A new kind does not get a palette tab unless it is searched as often as the five that have one. Nine tabs did not fit.
- Change a tier in the migration and in `browserScore` together, and in the table above.
- `search_compact` is built into indexes. Changing it means `REINDEX` of those indexes in the same migration.
- The palette asks for one row more than it shows, so a group knows whether it has more. Do not ask for exactly what is shown.
- The client must work with whichever version of `search_ranked` is live. Rows without `searchScore` are normal, not an error.

## Alternatives rejected

- **Ranking in the route or the browser.** They see only the rows already cut at the limit, so the best match may never reach them. That was the original bug.
- **Full-text search (`tsvector`).** It stems words and drops punctuation, which is right for prose and wrong for part numbers, where "BRK-100" and "BRK-1000" must stay different and a prefix matters.
- **The weakest word's tier for words found apart.** It put BRK-1000 "Bracket, long" over BRK-100 "Mounting bracket" for "BRK-100 bracket", because it ignored that BRK-100 matched its code exactly. The average does not.
- **An index condition for every word.** Two common words got faster, but the per-call planning it needs made one-word terms, the usual case, slower.
