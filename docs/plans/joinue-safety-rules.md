# Safety rules adopted from joinue

**Started:** 2026-12-16 · **Last updated:** 2026-12-16 · **Status:** item 1 in progress (every read paged and both lists honest; the decision doc and the lint rule next)

<!-- plan-metrics
paged-read-files: 42
raw-500-passthrough: 1
gate-tests: 0
agents-md-bytes: 16486
baselined-swallowed-error: 6
-->

Joinue (`~/Documents/projects/joinue-2.0`) runs on the same stack (Next 16,
Supabase, hand-applied migrations) and has about 2,200 commits of rules behind
it. Most of its rulebook is specific to a social app. Eight of its rules close
gaps that pacepdm also has, and we are adopting all eight. Each one names
joinue's source so you can read the original before porting it. **Port the
idea, not the file:** joinue uses Server Actions and `ActionResult`, and
pacepdm uses `withTenant` route handlers.

Ordered by risk. Item 1 is a cliff nobody has reached yet (see below), but it
is the one that would corrupt data rather than just look wrong.

When an item is done, move its rule into `AGENTS.md` (one line) and its
rationale into `docs/decisions/`, then strike it here. Delete this plan when
all eight are done.

---

## 1. PostgREST caps every response silently

**Joinue source:** the "Telling many people at once" section of `AGENTS.md`,
`src/lib/supabase/read.ts` (`fetchAllRows`), `docs/decisions/notification-fanout.md`.

**The bug.** PostgREST returns at most `max_rows` rows and gives no error or
flag when it stops. **Measured 2026-12-16: the live cap is 1,000** (a request
for 5,000 `audit_logs` rows returned 1,000). Any read whose row count grows
with customer data ends early once it passes that, and any count, rollup or
copy built from it is wrong.

**Where we stand.** No tenant has reached the cap: on 2026-12-16 the largest
tables held 286 files, 140 parts and 157 folders, and the largest BOM had 22
lines. `audit_logs` (1,015) is past it, but every read of it is bounded. The
item-master import in [`cad-erp-integration.md`](cad-erp-integration.md) is
what will push parts past 1,000, so the rest of this item has to land before
it does.

**The helper already exists.** `selectAll` and `selectAllIn` in
[`src/lib/paged-query.ts`](../../src/lib/paged-query.ts) page with `.range()`
until an empty page, and `selectAllIn` also chunks `.in()` lists that would
overflow the URL. Do not port joinue's `fetchAllRows`. Every paged query must
order by something unique (end with `.order("id")`). A route test whose
hand-written mock lacks `.range()` needs one that slices, or `selectAll` loops
forever: `src/app/api/boms/[bomId]/revise/route.test.ts` has a mock that also
caps at 1,000, like the real thing, and a 1,500-line test that fails on an
unpaged read.

**Done (2026-12-16): the reads whose result is written back or handed out
whole.** BOM revise (copies the lines), baselines (`bom-snapshot.ts`), the
release manifest (all six reads in `releases.ts`), the BOM import's part and
BOM lookups, relink's whole-tenant graph read, the BOM list's
used-in derivation, the BOM CSV export, and the parts CSV export (which asked
for `.limit(10000)` and quietly got 1,000).

**Done (2026-12-16): the graph walks.** Every read in `where-used.ts` (both
facets and the parent-assembly walk), the rollup, ECO BOM impact, BOM
compare, and both lock checks (`bom-lock.ts`, `eco-content-lock.ts`). Two
behavior changes came with it, both deliberate: where-used used to ignore
read errors and answer "used nowhere", and now throws; the lock checks keep
their "Could not check whether …" message on a failed page. New tests that
fail on an unpaged read: `where-used.test.ts`, `rollup/route.test.ts`, and the
1,200-BOM case in `bom-lock.test.ts`.

**Done (2026-12-16): per-record child lists.** The file purge (versions past
the 1,000th escaped the release-stamp check, so a released file could be
destroyed, and their blobs were never removed), part detail, file detail and
revisions, a file's parts and ECOs, ECO items (an ECO over 200 parts was
refused outright for its URL length), BOM revisions and baselines, part
packages, the share viewer's BOM, and the checked-out files a deactivated or
removed user releases (the release is by filter, but the audit rows came from
the cut-off read). New tests that fail on an unpaged read: the 1,200-version
purge and the 1,200-item ECO.

**Done (2026-12-16): the last BOM reads.** The items GET (the BOM table
itself) and `usedItemNumbers` (a line past the cap let its number be reused,
and the next number collide) are paged. The DRAFT → IN_REVIEW gate counts
unresolved lines in the database and reads only the five it names. New tests
that fail on the old code: a 1,200-line BOM in `items/route.test.ts`, and a
gate reporting 1,400 lines in `[bomId]/route.test.ts`.

**Done (2026-12-16): the notification counts count in the database.**
Migration 073 adds `notification_unread_counts` and
`notification_unread_counts_by_ref` (service role only), and the two count
routes call them. It is live: both totals match a direct row count for every
user with unread notifications, and anon is refused. PostgREST's own
aggregates are off on this project (PGRST123) and should stay off, since the
anon key is public. A set-returning function is capped by `max_rows` like a
table, so both routes still page the function through `selectAll`, which now
keeps the error code so `isMissingFunctionError` can tell "not pasted yet"
from a real failure. The fallback (paged rows) can go once nothing deploys
without 073.

**Hand-written route mocks need a `.range()` that slices.** Changing a shared
helper (a lock check, say) breaks every route test whose `makeChain` mock
lacks one, and a `.range()` that returns everything makes `selectAll` loop
forever. Seven route tests now carry the same slicing `.range()`; copy it from
`files/[fileId]/rename/route.test.ts`. A new test should use
`createFakeSupabase` instead, which already pages and caps at 1,000.

**Next, in order.** The list comes from a rough scan for `.from(...).select(`
with no `.single`, `.limit`, `.range` or `head: true`. It over-reports (a
query built in a variable and limited later looks unbounded), so check each
one before changing it.

1. **Bounded by construction, to confirm and leave:** approvals
   (`start.ts`, `decide.ts`, `recall-rework.ts`, `queries.ts`), vendors,
   folders by parent, change-log comments. Also two existence checks that
   only ask whether any row matches: the rival-BOM check in
   `boms/[bomId]/route.ts` (BOMs for one part) and the open-revision check in
   `revise/route.ts` (revisions started from one BOM).
2. **~~Silent UI caps.~~ Done (2026-12-16).** The BOM list reads every
   current BOM, paged: `usedIn` is derived from the whole set, so the old
   `.limit(500)` showed a sub-assembly whose parent was cut off as a product.
   The parts library has "Load more" (the user's choice): `GET /api/parts`
   takes `limit` and returns `{ parts, total }`, and the view shows "Showing X
   of N parts" with a button that grows the limit a page at a time
   (`useLoadedPages`, which starts again at one page whenever the search or
   filters change). Growing the limit on the one URL the view fetches, rather
   than appending pages, is what keeps every loaded page through a refetch
   after an edit or a realtime refresh.
3. Then write `docs/decisions/postgrest-row-cap.md` and a conventions rule.
   The rule is a correctness rule (item 8), so it gets no baseline: land it
   once the queue above is empty.

Raising `max_rows` is not the fix. It moves the cliff instead of removing it.

## 2. No database or raw error text reaches a user

**Joinue source:** the "Data and errors" section of `AGENTS.md`,
`src/lib/db-error.ts` (`dbErr`, `dbMessage`), `scripts/lint-raw-db-errors.mjs`.

**The bug.** `withTenant` returns `err.message` on any unexpected 500
([`api-route.ts`](../../src/lib/api-route.ts), the final catch), and about 88
routes do `throw new Error(error.message)` with a Supabase error. A Postgres
message names tables, columns and constraints, and it reaches every customer's
toast.

**This reverses a standing decision.** `docs/decisions/api-route-contract.md`
says the wrapper "returns 500 with the real message". The reason for that
choice (a generic "Something went wrong" hides the cause) still holds, but
the right home for the real message is the log, not the client.

**Steps.**

1. `ApiFailure` messages pass through unchanged. They are written for a
   person.
2. Anything else: `log.error` with the full error and route context (already
   done), then return a fixed sentence plus a short reference id that also
   appears in the log line, so a support request can be matched to it.
3. Map the Postgres codes users can actually cause to `ApiFailure`s before
   the generic fallback: `23505` → `conflict`, `23503` → `conflict` ("still
   in use"), `23514` / `22P02` → `badRequest`. Cover each in the wrapper's
   tests.
4. Sweep the 3 call sites that return `error.message` directly.
5. Grep for routes that throw a plain `Error` because they mean its message
   for the user. Those become `ApiFailure`s first, or their message is lost.
6. Update `api-route-contract.md` and the error-handling line in `AGENTS.md`.

## 3. Every gate proves it fails

**Joinue source:** "A gate's passing result is worthless until its failing
result is shown" (the "Data and errors" section of `AGENTS.md`),
`scripts/fixtures/`, `src/lib/gates/`.

`lint-conventions`, `lint-tokens` and `lint-plans` have no tests. If a regex
breaks, the check passes everything, and the green build looks the same.

**Steps.** For each gate, add fixtures with one passing and one failing file
per rule, and a test that runs the gate on them and asserts the failures by
rule id. Decide where the tests live and make sure `npm test` runs them:
`run-vitest.mjs` covers `src/` today. New gates from this plan ship with their
fixtures in the same commit.

## 4. Every foreign key declares its delete behavior

**Joinue source:** the "Account deletion" section of `AGENTS.md`,
`src/lib/supabase/schema-profile-fks.test.ts`,
`docs/decisions/account-deletion-policy.md`.

Many foreign keys to `tenant_users` declare no `on delete` (`boms`, `parts`,
`approval_requests`, `approval_decisions` and others), so they default to
`no action` and block the delete. For a PDM with an audit trail, blocking may
be right: users are deactivated, not deleted. But that is unwritten, and a
customer will eventually ask us to remove a user or offboard a tenant.

**Steps.**

1. Write `docs/decisions/user-and-tenant-deletion.md`. Decide what removing a
   user means (deactivate only?), what a tenant offboarding deletes, and
   which rows survive for audit.
2. Classify every foreign key against it: `cascade` for rows the parent owns,
   `set null` for shared records (and the column must be nullable, or the
   delete fails forever), `restrict` written out deliberately where history
   must survive.
3. Write one migration that makes every declaration explicit.
4. Add a schema test that fails on any foreign key without an explicit
   `on delete`, reading the schema dump the way joinue's test does.

## 5. AGENTS.md has a budget that only goes down

**Joinue source:** the "How this file works" section of `AGENTS.md`,
`scripts/lint-agents-docs.mjs`.

`AGENTS.md` is about 16 KB and loads on every AI session. Joinue caps its
rulebook with a token budget that only ratchets down. A new lesson goes in the
header comment of the code it guards or in a decision doc, and the rulebook
gets one line at most. The same gate checks that every `path` + heading
reference still lands.

**Steps.** Add the gate (budget = today's size), wire it into `npm run lint`,
and add the "how this file works" rules to the top of `AGENTS.md`. A first
trim is optional: the ratchet alone stops the growth.

## 6. Migrations record themselves; verify by artifact, nightly

**Joinue source:** the "Migrations" section of `AGENTS.md`,
`scripts/lint-migration-versions.mjs`, `scripts/check-migrations-applied.mjs`,
`.github/workflows/probes.yml`.

`hand-applied-migrations.md` already says to verify by introspection. What is
missing:

1. A `migration_ledger` table (with RLS, deny-all), and a lint rule that every
   new migration ends with its own idempotent insert into it. This is a
   record of what was pasted, not proof that it worked: a half-applied
   migration still records itself.
2. Each migration declares one cheap check that it took effect (a column,
   function or policy that exists). A nightly job runs those checks and
   `probe:rls` against production. Today the RLS probe runs only in CI on
   push, so drift between deploys goes unseen.

## 7. Storage buckets carry their own limits

**Joinue source:** the "Storage buckets" section of `AGENTS.md`,
`docs/decisions/storage-buckets.md`.

The `vault` bucket predates the migrations. Migration 024 notes "this
migration does NOT create the vault bucket", so its configuration is in no
migration.

**Steps.** Introspect `storage.buckets` and its policies, then write a
migration that records the bucket's configuration idempotently and sets
`file_size_limit`. `allowed_mime_types` is probably impractical for CAD
formats, so write that down as a decision instead of leaving it as an
omission. Writes go through the service role today, so confirm there are no
bucket-wide policies and that a client upload with `x-upsert` is refused.
Verify both ways, as a real session.

## 8. A correctness gate never inherits a scope decision

**Joinue source:** the "Calling a Server Action from the client" section of
`AGENTS.md`.

The conventions baseline freezes older code so a rule can be adopted without
fixing everything at once. That is right for scope rules (`unwrapped-route`,
`raw-console`, `raw-fetch`). It is wrong for a correctness rule, which flags
a bug wherever it sits. 6 `swallowed-error` violations are frozen today.

**Steps.** Fix the 6. Then mark rules in `lint-conventions.mjs` as `scope` or
`correctness`, and have the baseline refuse entries for a correctness rule.
Every new rule from this plan (items 1, 2 and 4) is a correctness rule and
ships with no baseline.
