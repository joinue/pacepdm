# A read either has a bound or pages past PostgREST's row cap

**Status:** active
**Decided:** 2026-12-16
**Applies to:** every `.from(...).select(...)` in server code (`src/app/**`, `src/lib/**`), `src/lib/paged-query.ts`, the `unpaged-read` rule in `scripts/lint-conventions.mjs`

## The rule

PostgREST returns at most `max_rows` rows per response and **says nothing when
it stops**: no error, no flag, just a shorter list. On this project `max_rows`
is **1,000** (measured 2026-12-16: a request for 5,000 `audit_logs` rows
returned 1,000). So every read in server code does one of these:

1. **Bounded on purpose.** `.single()`, `.maybeSingle()`, or `.limit(n)` where
   `n` is what the caller means to show.
2. **A count, not rows.** `select(..., { count: "exact", head: true })`. If the
   UI renders a count, the endpoint returns a count (AGENTS.md); fetching rows
   to call `.length` is both slow and, past the cap, wrong.
3. **Paged.** `selectAll` or `selectAllIn` from `src/lib/paged-query.ts`, which
   `.range()` through every page, chunk `.in()` lists that would overflow the
   URL, and throw on a failed page rather than return what they had. The query
   must order by something unique: end with `.order("id")`.
4. **Bounded by construction, and saying why.** Either its table is in
   `BOUNDED_TABLES` (`scripts/lib/unpaged-read.mjs`), or a
   `// lint-conventions-allow: unpaged-read — <why>` comment above the
   statement says what bounds it.

`lint:conventions` enforces this (`unpaged-read`). It is a correctness rule: it
has **no baseline**, and `--update` refuses to record a violation.

## What a cut-off read does here

It is rarely a list that looks short. It is a wrong answer built from the
list, which is why the rule exists:

- **Copies that drop data.** A BOM revision copied the first 1,000 lines. A
  baseline or a release manifest froze a partial record, permanently.
- **Checks that fail open.** A lock check that missed the ECO carrying a BOM
  left it editable. A purge that missed a released version destroyed a
  released file.
- **Derived facts that flip.** The BOM list derives "used in" from every BOM;
  cut it at 500 and a sub-assembly whose parent was cut off shows as a
  top-level product.
- **Duplicates.** An import that missed an existing vendor or part by name
  created it again. A reminder or notice job that missed a claim sent twice.
- **Totals that understate.** A rollup missing lines, a badge that stops
  at 1,000.

No tenant had reached the cap when this was decided (the largest table held
286 files). The item-master import was about to put parts into the thousands.

## Why not raise `max_rows`

It moves the cliff without removing it, for every table at once, including
the ones a stranger can reach. And it removes the one property that makes a
cap safe: that no single request can ask the database for everything.

## Why not turn on PostgREST aggregates

`select=type,count()` would make counting cheap, but aggregates are off on
this project (`PGRST123`) and stay off: the anon key ships in the bundle, so
it would let anyone run `GROUP BY` over the API. A count that needs grouping
is a SQL function callable only by the service role (migration 073 is the
example), paged like a table, because a set-returning function is capped the
same way.

## Bounded by construction

`BOUNDED_TABLES` holds tenant configuration: tables sized by the people who
set them up, not by product data that grows with use.

| Table                                                                                                                         | Why it stays small                                                |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `roles`, `tenant_users`, `tenant_sso_domains`                                                                                 | One workspace's people and their access. A seat count, not usage. |
| `lifecycles`, `lifecycle_states`, `lifecycle_transitions`                                                                     | Configured state machines.                                        |
| `metadata_fields`                                                                                                             | Configured custom properties.                                     |
| `approval_workflows`, `approval_workflow_steps`, `approval_workflow_assignments`, `approval_groups`, `approval_group_members` | Configured approval routing.                                      |
| `project_stages`, `project_settings`                                                                                          | Configured project board.                                         |
| `saved_searches`                                                                                                              | One person's saved searches.                                      |

A table that grows with use (files, parts, BOM lines, ECO items, audit,
notifications, vendors, part-vendor links) never goes on this list, however
small it is today. A read that is bounded only by its filter (one request's
decisions, one post's comments) takes an allow comment at the read, because
the bound is a fact about that query, not about the table.

## What the rule can and cannot see

It reads source text, so it is a heuristic. It recognises a bound on the
statement, on a variable the query was assigned to
(`let q = ...; await q.limit(200)`), and on a function that builds the query
(`const build = () => ...; build().range(...)`). It does not follow a query
passed to another function; that needs an allow comment or, better, the read
moved into `selectAll`. Its tests (`src/lib/gates/unpaged-read.test.ts`) show
each shape it must flag and each it must let through, and fail if the matcher
stops matching.

## Testing a paged read

`createFakeSupabase` (`src/lib/__mocks__/fake-supabase.ts`) pages ranges, caps
every response at 1,000 rows, and refuses an `.in()` list too long for a URL,
as PostgREST and the gateway do; prefer it. A hand-written `makeChain` mock
needs a `.range()` that slices its rows, or `selectAll` never sees an empty
page and loops forever. A test that proves a read is paged seeds more than
1,000 rows and fails when the read is not.
