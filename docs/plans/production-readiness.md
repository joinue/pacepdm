# Production readiness — fixes from the 2026-12-14 audit

**Started:** 2026-12-14 · **Status:** in progress. Done: items 3, 4, 5, 6, 7, 9, 11, 12, 13 and 14, most of 1 and 10, and five of the nine splits in 8. Item 2 waits on a Supabase access token (see the end)

<!-- plan-metrics
client-pages: 4
preloading-pages: 20
router-replace-files: 0
not-found-wired: 1
instrumentation: 1
raw-console: 36
db-types-generated: 0
-->

> These numbers are verified by `npm run lint:plans`. If it fails, fix the
> prose below, then run `npm run lint:plans -- --update`.

## How to read this plan

This plan comes out of a whole-codebase audit, and has been through one review
that checked every claim against the code. Each item has a **Verify** line: a
command or file reference that reproduces the claim. Re-run it before you act.
Several agents work this tree, so counts and line numbers move.

The order assumes the current deployment: PACE internally, single tenant, and
**production is the only database** ([`codebase-hardening.md`](codebase-hardening.md),
"Read this before…"). That is why data integrity and seeing failures outrank
structure.

Each item also says what it does _not_ include. If an item grows past its
acceptance criteria while you work on it, split it.

### What the first review changed

Anyone who read the first draft should know these were wrong or unsafe in it:

- **Item 1** said a failed outcome was silent. It is not: the approver gets a
  warning and the audit row records it. The real gaps are different, and the
  draft's way of detecting and re-applying outcomes could have re-released a
  reopened file. The fix is redesigned.
- **Item 2** offered a type generator that cannot work for this codebase, and
  described typing the scoped client as a one-line change. It is a design task.
- **Item 4** would have enforced coverage thresholds at half the real figure.
- **Item 12** proposed `not-found.tsx` files beside pages that never call
  `notFound()`. They would have been dead code.
- Several acceptance criteria could be met without fixing anything. They and
  their metrics have been tightened.

### What is already in good shape (not in this plan)

The gates pass: typecheck, ESLint, `lint:tokens`, `lint:conventions` (308
violations frozen in the baseline), `lint:plans`, and 1,862 tests in 117 files.
The `withTenant` wrapper, the linters that freeze existing debt, and the
decision docs are well above the norm for a codebase this size. This plan does
not revisit them.

### Already tracked elsewhere: do not duplicate

These came up in the audit but already live in other plans:

| Audit finding                                                                   | Where it is tracked                                         |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Backups have never been restored to test them (**highest-stakes item overall**) | hardening, "Do these first" item 5. A Supabase console task |
| ~~55 of 129 routes not on `withTenant`~~                                        | Done 2026-12-17, hardening item 1                           |
| Raw `fetch` in client components                                                | hardening item 2                                            |
| ~~`src/features/` move not started~~                                            | Cancelled 2026-12-15; see item 7 below                      |
| Component test gaps                                                             | hardening item 4                                            |
| `file-detail-panel.tsx`, `search/page.tsx` oversized                            | hardening item 5 (item 8 below extends the list)            |
| CSP still report-only                                                           | [`functional-audit.md`](functional-audit.md), AUD-003 SEC-5 |

---

## Priority 1: data integrity and seeing failures

### 1. Approved requests whose outcome does not land (mostly done; the heavy half is deferred)

**The problem, as it stood.** In
[`approval-engine.ts`](../../src/lib/approval-engine.ts), `processDecision`
settles the request with a compare-and-set, then applies the outcome in a
separate call, `handleRequestCompletion`, which moves the file's lifecycle
state or the ECO's status. Supabase-js has no transactions. When the outcome
did not land, the approver got a warning toast and the completion audit row
recorded it as `details.effectNotApplied`, but:

1. One path was silent. A transition that could not be read, or had been
   deleted while the request was pending, skipped the move and reported
   success.
2. The requester was told "fully approved" _before_ the outcome was attempted,
   and never told otherwise.
3. Nobody else was told at all, and nothing reads `effectNotApplied`.
4. Nothing retries.
5. A function that dies between settlement and outcome leaves no record.

Only two kinds of outcome exist: a file transition (applied on approval only)
and an ECO status (applied on approval and rejection).

**Step 0, measured 2026-12-14.** `npm run probe:outcomes` asks production two
read-only questions: which completions recorded an unapplied outcome, and
which completed requests have no completion audit row. The answer:
**3 requests have ever completed. None is unapplied, and none is missing its
audit row.** All three predate 2026-09-14, when the engine began recording
unapplied outcomes, so for those a clean result proves little. What it does
prove is the volume: this is three approvals in four months.

**Done 2026-12-14 (gaps 1 to 3):**

- **The silent path is closed.** A failed or empty transition read now returns
  a reason like every other branch. A failed file read is reported as a
  failure; it used to be reported as "the file no longer exists".
- **The outcome is applied first, and the news follows it.** The requester is
  told "Approval Complete" only once the file or ECO has moved. Otherwise the
  notification is "Approved, but not applied", with the reason.
- **An outcome is now `applied`, `skipped` or `failed`.** `skipped` means a
  precondition refused it on purpose (the file is checked out, the ECO has
  moved on), and the requester can put it right. `failed` means an error, and
  nobody involved can fix that, so everyone whose role holds `ADMIN_SETTINGS`
  is notified through the new `notifyPermissionHolders`.

No migration, no new permission, and nothing to apply by hand.

**Deferred, on the evidence (gaps 4 and 5): recording the outcome on the
request, and a gated reapply route.** The first design added an
`outcomeStatus` column to `approval_requests`, a cron sweep for unapplied
requests, and an admin-only reapply route with its own permission. At three
completed approvals that is a migration, a permission and a route guarding
against something that has had three chances to happen. A failed outcome now
reaches the requester and the admins with its reason, and the manual remedy
(request the transition again, or set the ECO's status directly) is enough at
this volume.

Build it when either of these is true:

- `npm run probe:outcomes` reports an unapplied outcome or a missing audit
  row. Run it now and then; it takes two seconds.
- Approvals reach a volume where an admin can no longer follow each alert by
  hand.

If it is built, keep these two constraints from the review. **Do not detect
"unapplied" from the entity's current state:** a released file gets reopened,
and a rejected ECO can be resubmitted
([`status-flows.ts`](../../src/lib/status-flows.ts)), so an old, correctly
applied request looks unapplied. **And gate reapply** on the recorded outcome
being missing or failed, on the request being the most recent for its entity,
and on a compare-and-set, or it will release a reopened file with no new
approval behind it.

**Also still open: atomic completion for ECOs.** Moving "settle the request and
apply the ECO status" into one Postgres function, as `implement_eco` did in
migration 011, would remove the half-state for ECOs entirely. An owner
decision (open questions); the same volume argument applies.

**Before item 8 splits this file:** nothing further is queued here, so the
split can go ahead.

### 2. No generated database types (waiting on an access token; the tenant-list check is done)

**Problem.** The Supabase client is built without schema types
([`db.ts`](../../src/lib/db.ts)). The scoped client that every wrapped route
receives goes further and returns `any` from every query: `AnyBuilder = any` in
[`tenant-db.ts`](../../src/lib/tenant-db.ts), with a comment explaining that
nothing better is possible without generated types. Rows get their shape from
casts at the call site; there are 45 `as unknown as` casts outside tests. A
renamed column, a dropped column or a new NOT NULL column is invisible to
`tsc`.

This has already cost a day. The header of
[`schema-probe.mjs`](../../scripts/schema-probe.mjs) records that
`POST /api/boms/[bomId]/revise` failed on every call for a day, in three
different ways. `npm run probe:schema` was written in response. It compares
column names against the live database, and by its own account it cannot catch
a NOT NULL column with no value supplied. Generated `Insert` types would.

**Tenant classification was hand-kept and unchecked. Done 2026-12-14.**
`TENANT_SCOPED_TABLES` and `TENANT_CHILD_TABLES` decide what the scoped
client filters, and a table in _neither_ list passes through unfiltered. Nothing
compared them with the schema. `tenant-db.test.ts` now reads every migration
and fails `npm test` when:

- a table has a `tenantId` column and is not in the scoped list;
- a table is in neither list (`tenants`, scoped by its own id, is the one
  exception);
- a table listed as a child has a `tenantId` of its own.

Proved by removing `notifications` from the list: two checks failed and named
it. Today the lists match the migrations exactly, across 57 tables. This does
not need generated types, so it did not wait for them. Its limit is the usual
one: migration files are not a ledger of what is live. `npm run probe:schema`
is still the check against the real database.

**Verify:** `ls src/types` shows two ambient shims and nothing else. Read
`tenant-db.ts` lines 109–148 and the `if (!column) return builder` branch in
`createScopedDb`.

**Fix, in order. Each step is a stopping point.**

1. **Prove the generator runs.** Use `supabase gen types typescript
--project-id <ref>`. It goes through Supabase's management API, not a direct
   database connection, which matters because direct `psql` connections have
   not worked from the dev machine (the owner's note; record it in
   [`hand-applied-migrations.md`](../decisions/hand-applied-migrations.md) once
   confirmed). It needs the Supabase CLI, which is not installed, and a
   personal access token, which the owner has to create. Add `npm run
gen:types` writing `src/types/database.ts`, and commit the output. After any
   migration is applied, regenerate in the same commit.

   Do **not** generate from PostgREST's OpenAPI document. It carries no
   foreign-key constraint names, and 107 lines of query code embed a relation
   through a named key (`…!files_checkedOutById_fkey(…)`). Those selects would
   not type.

2. **Measure.** On a branch, type the raw client as `SupabaseClient<Database>`
   and count the `tsc` errors. Report the number before going further; it
   decides whether step 5 is a day or a month.
3. **Type the scoped client.** This is a design task. `from()` becomes generic
   over the table name and returns builders typed from `Database`. `tenantId`
   becomes optional on insert for scoped tables, since the client stamps it.
   `select` stays generic over its column string so results still infer. Keep
   one accessor: do not add a second, typed getter beside the untyped one.
4. ~~Check the classification.~~ Done from the migrations; see above. Once
   generated types exist, point the same test at them instead.
5. **Remove casts one domain at a time.**

**Not included:** removing every cast in one pass. Never silence an error with
`any`.

**Acceptance:**

- `db-types-generated: 1`, and the scoped client no longer returns `any`.
- `npm run typecheck` is green with no new `any` or `@ts-expect-error` (4 and
  1 today; neither number rises).

### ~~3. Error reporting~~ Done 2026-12-15: Vercel's logs are the record, no tracker

**The problem, as it stood.** There was no `src/instrumentation.ts` and no
error tracker. A production failure was a `console.*` line in Vercel's function
logs, seen only if someone went looking, with no tenant, user or route on it.
The wrapper's `handleError`, `sideEffect`, the audit writer and the approval
engine's logged-not-returned paths all ended that way.

**Done 2026-12-14:**

- **[`src/lib/log.ts`](../../src/lib/log.ts)** is the one place code reports a
  failure. `log.error(message, error, context)` writes one line (a single JSON
  object in production, so log search can filter on `tenantId` or `route`) and
  hands the error to a reporter if one is registered. It never throws.
- **The route wrapper reports through it**, with the route and the caller's
  tenant and user. This is the main mechanism for API routes: `withTenant`,
  `withPublicRoute` and `withCron` catch every error and return a response, so
  Next never sees those errors and `onRequestError` does not fire for them.
- **`sideEffect`, the notification helpers, `logAudit` and the approval engine**
  report through it too.
- **[`src/instrumentation.ts`](../../src/instrumentation.ts)** exports
  `onRequestError`, which covers what Next itself catches: server component and
  layout render errors, and any route that lets an error escape.
- **A `raw-console` conventions rule** stops new bare `console.*` calls in
  `src/lib/` and `src/app/api/`. The 132 existing ones are in the baseline and
  burn down from here (the `raw-console` metric above). The share-link
  routes and `share-tokens.ts` are clear as of 2026-12-16. `AGENTS.md` has the
  rule.

**Decided 2026-12-15: Vercel only, for now.** No tracker is registered, so an
error reaches Vercel's function log and nowhere else, as one structured line
with tenant, user and route. [`ENGINEERING.md`](../ENGINEERING.md) has a
section on reading them ("When something fails in production").

What that decision costs, from Vercel's own documentation:

- **Retention.** Runtime logs are kept for one hour on Hobby, one day on Pro,
  and 30 days with Observability Plus.
- **No alerting.** Vercel's error-anomaly alerts need Observability Plus. As
  things stand nobody is told when production starts failing; a failure that
  no user reports within the retention window is gone.
- **No grouping.** There is no list of distinct errors, only log lines per
  request and an error-rate chart.

Turning on Observability Plus is the step that stays inside "Vercel only" and
closes the first two. A tracker closes all three, and is still one call:
initialise it in `register()` in `src/instrumentation.ts` and pass its capture
function to `setErrorReporter`.

Vercel assigns a log line's level from the stream it was written to, not from
its contents: `console.error` is an error, `console.warn` a warning. `log.ts`
already writes errors with `console.error`, so the dashboard's Level filter
works without any change.

**Not included:** performance tracing or dashboards.

### ~~4. CI builds the app, enforces coverage, and Node is pinned~~ Done 2026-12-15

**Done 2026-12-14:**

- **CI has a `build` job.** It runs `npm run build` with three placeholder
  `NEXT_PUBLIC_*` values. A local build with those placeholders and every
  secret empty passes: the pages that prerender are all static, and nothing
  reads the database at build time.
- **Coverage is enforced.** CI runs `npm run test:coverage`, and the
  thresholds in `vitest.config.mts` went from 19 / 15 / 16 / 19 to
  39 / 32 / 33 / 39, just under the measured 40.2 / 33.8 / 34.4 / 40.6.
- **`npm run check` now includes `format:check`**, so it matches CI.

Two things turned up on the way, both fixed:

- **14 committed files did not pass Prettier**, all from the invitation work of
  2026-09-23. CI's Formatting step runs before the token, convention and plan
  linters and the tests, so **none of those ran in CI from 2026-09-23 to
  2026-12-14**. Confirmed on 2026-12-15 from the public Actions API: every run
  in that span failed at Formatting with the later steps skipped, and CI has
  been green since the files were formatted.
- **`format:check` could not pass on Windows at all.** The checkout has CRLF
  line endings and Prettier's default insists on LF, so it flagged about 1,500
  files, including other agents' worktree copies under `.claude/`. `.prettierrc`
  now sets `endOfLine: "auto"`, and `.prettierignore` lists `.claude`. The
  repository itself still stores LF.
- **"Plans current" could fail at random in CI (found 2026-12-15).** It failed
  once, on plan content that passed one commit later with no plan or count
  changed. `lint:plans` counts the lines that `lint:conventions --list` prints,
  and that script called `process.exit()` straight after printing. Node writes
  to a piped stdout asynchronously on Linux and macOS and drops what is
  unflushed at exit (its "A note on process I/O" says so), so a list cut short
  read as debt paid off. Both linters now set the exit code and end by
  themselves. It could not be reproduced on Windows, where pipe writes are
  synchronous, so this is the documented mechanism and a fix for it, not a
  reproduction. If "Plans current" fails again on unchanged content, look
  elsewhere.
- **`lint:plans -- --update` broke `format:check` on Windows (found
  2026-12-15).** It rewrote one line of a CRLF file with an LF ending. It now
  keeps the file's line endings.

**Node is pinned to 24. Done 2026-12-15.** CI used 20, the dev machine runs
22.23.2, and nothing recorded what production ran. Now:

- `package.json` has `"engines": { "node": "24.x" }`. Vercel builds with the
  version `engines` names, overriding the dashboard setting (its "Supported
  Node.js versions" page says so), so the repository now decides what
  production runs. `24.x` cannot move to a new major by itself.
- `.nvmrc` says `24`, and all three CI jobs read it instead of naming a
  version. `@types/node` is `^24`.

The owner did not know what the Vercel project was set to. It is very likely
24 already: the project was created in April 2026, when 24 was Vercel's
default, so this probably changes nothing in production. Vercel no longer
offers 20 at all (26, 24 and 22 are the choices), which is what CI was testing
on.

Checked under Node 24.24.0 before pinning: the full suite (134 files, 2,185
tests), `tsc`, `next build`, and `sharp` and `@napi-rs/canvas` exercised
directly.

Two things to know:

- **The dev machine still runs 22.23.2.** `npm install` prints an
  `EBADENGINE` warning there until Node 24 is installed. Nothing is blocked,
  but local runs are one major behind CI and production until then.
- **24 is supported until April 2028.** Moving to 26 is the same three edits
  (`engines`, `.nvmrc`, `@types/node`) with the suite run under 26 first.

**Not included:** Playwright. It is item 14.

### ~~5. `sharp` is used but not declared~~ Done 2026-12-14

`sharp` is now a direct dependency at `^0.35.4`. The lockfile still resolves
0.35.4, the version production was already running as an optional dependency
of `next`.

One thing to know: a plain `npm install sharp@^0.35.4` moves the lock to the
newest 0.35.x. Adding the line to `package.json` by hand and then running
`npm install` keeps the resolved version.

### ~~6. Environment variables are not validated~~ Done 2026-12-14

**What was wrong.** Variables were read where they were needed, 38 times
across 19 files, mostly as `process.env.X!`. A missing secret surfaced as
"supabaseKey is required" from inside a client library, on whichever request
happened to need it first.

**What changed:**

- **[`src/lib/env.ts`](../../src/lib/env.ts) is the only place that reads
  `process.env`** (`publicEnv`, `serverEnv`). A required variable throws _by
  name_ when it is read and missing. Optional ones stay optional: email
  (`RESEND_API_KEY`, `EMAIL_FROM`), the two app URLs, the marketing URL and
  `CRON_SECRET`, whose routes already refuse every call without it.
- **A bad deploy says so at startup.** `register()` in `src/instrumentation.ts`
  logs the missing names when a server instance starts. It logs and does not
  throw: a throw there would fail the login and marketing pages, which need
  none of it. `/api/health` reports the same list.
- **A `raw-env` conventions rule** bans `process.env` outside `env.ts`. It
  starts at zero violations, so there is no baseline to burn down.
  `process.env.NODE_ENV` is exempt, because the bundler replaces it in place.
- **Tests get placeholder values** for the three required variables from
  `vitest.config.mts`. A test about a missing variable clears it with
  `vi.stubEnv(name, "")`.

Things the next person should know:

- **Values are read when asked for, not when the module loads.** Do not
  "optimise" `env.ts` into constants: tests set variables per case, and
  `next build` runs without the secrets.
- **The `NEXT_PUBLIC_*` reads must stay written out as literal
  `process.env.NEXT_PUBLIC_X`.** Next inlines them into the browser bundle by
  matching that text. Checked after the change: the placeholder URL and anon
  key from a test build appear in the client chunks.
- **Zod was not needed.** The plan proposed a schema; every variable is a
  plain string that is either required or not, so two small functions do it.

**Also fixed here: `getServiceClient()` built a new client on every call.**
There are about 140 call sites. Outside a browser, supabase-js starts a
30-second token-refresh timer for every client it creates and never stops it.
Measured: 50 calls left 50 timers running; now it is one shared client with
the timer off, and 50 calls leave none. A query through the new client against
the live database works.

---

## Priority 2: codebase organization

### ~~7. Is `src/features/` still the plan?~~ Decided 2026-12-15: no

The owner left the call to engineering ("do what is best"). The decision of
2026-08-04 is revised: **a feature's UI lives beside its route, and nothing
imports from another route's folder.**
[`feature-folders.md`](../decisions/feature-folders.md) has the rule and the
reasoning. In short: `src/features/` never existed, every feature built since
went beside its route, exactly one import crossed between route folders, and
the move was a repository-wide rename in a tree several agents commit to.

What changed:

- **The lint rule.** `deep-feature-import` guarded a directory that did not
  exist. It is now `cross-route-import`, which checks the boundary the old
  decision wanted: code in one route folder may not import from another's, and
  code outside `src/app/` may not import from inside it. Tested against 22
  import shapes before it went in.
- **The one violation.** The search results imported `priorityVariants` from
  `ecos/constants`. They now read `STATUS_TONES.priority` from the shared
  status badge, which is where that constant came from in the first place.
- **The docs.** `AGENTS.md`, `docs/ENGINEERING.md`, the README and the two
  index tables describe the layout as it is. Hardening item 3 is cancelled.
- **The project board.** Its plan put the UI in `src/features/projects/`. The
  session building it agreed to build beside the route instead and is updating
  that plan itself.

The vault stays where it is. Its components are in `src/components/vault/`
because the public share viewer renders them too, which makes them shared code
under the new rule, not an exception to it.

### 8. Split the oversized files (five done; four remain)

Files that do several jobs. Counts are from 2026-12-14:

| File                                                 | Lines     | Suggested seam                                                                              |
| ---------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------- |
| ~~`src/lib/approval-engine.ts`~~                     | ~~1,757~~ | **Done**, see below                                                                         |
| `src/components/vault/file-detail-panel.tsx`         | 1,350     | one module per tab of the panel (hardening item 5)                                          |
| `src/app/(dashboard)/boms/boms-view.tsx`             | 1,180     | list vs detail vs dialogs                                                                   |
| ~~`src/app/(dashboard)/search/search-view.tsx`~~     | ~~1,143~~ | **Done**, see below                                                                         |
| ~~`src/lib/thumbnail.ts`~~                           | ~~1,028~~ | **Done**, see below                                                                         |
| ~~`src/app/share/[token]/share-viewer-client.tsx`~~  | ~~871~~   | **Done**, see below                                                                         |
| `src/app/(dashboard)/lead-times/lead-times-view.tsx` | 856       | table vs edit flows                                                                         |
| ~~`src/app/api/parts/import/route.ts`~~              | ~~836~~   | **Done**, see below                                                                         |
| `src/app/api/boms/[bomId]/items/route.ts`            | 831       | do it with the `boms` route conversion (hardening item 1), which rewrites the same handlers |

**Done 2026-12-14: the approval engine.** The code now lives in
`src/lib/approvals/`, one file per operation, none over 450 lines:
`start.ts`, `decide.ts`, `recall-rework.ts`, `completion.ts`, `queries.ts`, and
`shared.ts` for the helpers they share. `src/lib/approval-engine.ts` is still
the public surface and re-exports the same 8 functions, so no import and no
test changed. It was a pure move: the code is character-identical ignoring
line wrapping, apart from `export` on the twelve helpers that are now used
across files.

**Done 2026-12-14: thumbnail extraction.** `src/lib/thumbnail.ts` keeps the
dispatcher and the public exports. The extractors moved to
`src/lib/thumbnail-extract/`: `pdf.ts`, `image.ts`, `solidworks.ts` (the
compound-file walk), `decode.ts` (turning candidate bytes into a thumbnail),
`raw-scan.ts` (the fallback byte and zlib scan) and `shared.ts`. Also a pure
move, checked the same way. The obvious two-way cut, SolidWorks against the
raw scan, would have made the two files import each other; the decoding
helpers both use went into `decode.ts` to avoid that.

**Done 2026-12-14: the share viewer.** The file, BOM, release and part views
each have their own file beside `share-viewer-client.tsx`, with the response
types in `share-types.ts`. A pure move, cut at the section dividers so each
section's comment stayed with it. Nothing tests these components, so a
production build was run as well as the typecheck.

**Done 2026-12-14: the search view.** The five result lists, with the match
highlighter and the empty state, moved to `search-results.tsx`, and the
response types to `search-types.ts`. `search-view.tsx` keeps the query, the
filters and the fetching, at about 700 lines. A pure move.

**Done 2026-12-14: the parts import route.** Its CSV reading (the accepted
column names, turning a row into a part, the warnings, the file limits) moved
to `src/lib/parts-csv-import.ts`, beside `quickbooks-import.ts` and
`bom-import.ts`. None of it touches the database. The route keeps the writes,
at about 590 lines. A pure move.

**What is left is a different kind of work.** `file-detail-panel.tsx`,
`boms-view.tsx` and `lead-times-view.tsx` are each one large component whose
parts share its state. None of them can be cut along lines that already
exist. Each needs sub-components designed, with props and tests, and that is
a refactor to review on its own, not a move to verify by diff. The BOM items
route is still hand-rolled (no `withTenant`), so splitting it now would be
redone when its domain is converted.

How it was done, for the next split:

- **Cut at the first line of each declaration's doc comment**, so comments
  travel with their code.
- **Check the move mechanically.** Concatenate the new files' bodies, strip
  whitespace, and compare with the original. Tests passing is not proof that
  nothing was dropped or duplicated.
- **The lint baselines are keyed by file.** Moved code takes its baselined
  violations with it, and the linter reports them as new in the new file. Run
  the linter `--update` in the same commit and check that the total did not
  change.
- **Leave a re-export at the old path** when anything imports the file, so the
  split and any import-path change are separate commits.

**Rules for the rest:**

- Move code; do not change behaviour. Each split is its own commit.
- Existing tests pass without edits.

**Acceptance:** no non-test file in `src/` over about 800 lines without a
written reason, and every split is a pure move.

### ~~9. Repository hygiene~~ Done 2026-12-14

- The stray `MEMORY.md` at the repo root is removed, and the package is named
  `pace-pdm`.
- **Tests no longer fail from a lowercase drive-letter path on Windows.** From
  `c:\Users\…` every test file used to fail with "Vitest failed to find the
  runner"; from `C:\Users\…` they passed. `npm test`, `test:watch` and
  `test:coverage` now go through [`run-vitest.mjs`](../../scripts/run-vitest.mjs),
  which fixes the drive letter before starting Vitest.

  One thing to remember: **`npx vitest` directly still has the problem.** Use
  the npm scripts, or `node scripts/run-vitest.mjs run <file>` for one file.

---

## Priority 3: perceived performance

These follow rules already in `AGENTS.md`; the code has not caught up.

### 10. Pages that fetch only after hydration (the five busy ones are done)

**The problem.** Ten dashboard pages were `"use client"` end to end. Each
waited for its JavaScript, hydrated, and only then asked for its data.

**Done 2026-12-14: parts, approvals, search, vendors and notifications.** Each
is now a server `page.tsx` that starts the first requests from the document,
plus a client `*-view.tsx` holding the component as it was:

- [`preloadFetches`](../../src/lib/preload-fetches.ts) emits the hints, with
  the `crossOrigin` setting the browser needs to reuse them.
- Each page keeps its URLs in an `initial-requests.ts` beside it. **The server
  page and the client view both build their URLs from it**, so a preload cannot
  drift from the fetch it is meant to feed. A drifted preload fails silently:
  the request is just made twice.
- The search page preloads the search itself when the link carries `?q=`.
- Tests pin the URL strings, and for approvals and search they check that the
  view fetches on mount exactly what the page preloads.

Checked: React emits `<link rel="preload" as="fetch" crossorigin>` for these
URLs with the query string intact. Not checked in a browser: that each fetch
is actually served from its preload. The vault uses the same mechanism. To
confirm, open a page with the Network panel and look for one request per URL,
not two, and no "preloaded but not used" warning in the console.

While here, the parts page's CSV import moved from a raw `fetch` to
`uploadFile`, which takes `raw-fetch` down by one.

**Done 2026-12-16: lead times, change log, releases and ECOs.** These were
already server pages but preloaded nothing. Each now has an
`initial-requests.ts` that the page and the view share. ECOs since moved to
the BOM shape below: `EcosView` lives in `ecos/layout.tsx`, which preloads the
list, and selecting an ECO writes the URL with `history.pushState`. Before,
each click remounted the view and refetched the list behind the route
skeleton. Not converted: ECOs still load the list with a hand-rolled
`useState` + `fetchJson` rather than `useFetch`.

**Done 2026-12-16: BOMs.** A different shape from the five above, because
BOMs are a master-detail view. `BomsView` moved from the two pages into
`boms/layout.tsx`, so it stays mounted between `/boms` and `/boms/<id>`.
Before, every BOM opened remounted it: the list on screen was refetched, the
expanded tree collapsed, and the detail panels waited for the list before
they began. Selecting a BOM now writes the URL with `history.pushState` and
reads it back through `usePathname`, so there is no server render per click.
The layout preloads the list, `[bomId]/page.tsx` preloads the opened BOM's
lines, baselines and revisions, and both build those URLs from
`boms/initial-requests.ts`. `boms/loading.tsx` is deliberately empty: it is
the prefetch boundary, and the view draws its own skeletons in place.
Measured on dev with one BOM: opening a BOM went from about 1.5s, in three
waves of requests, to one wave of about 0.9s. The same dev check found the
view's fetches going to the network a second time after the preloads, most
likely because Strict Mode mounts twice in dev; confirm on a production build.

**Done 2026-12-18: an opened ECO, and hover prefetch on BOMs, ECOs and parts.**
`ecos/[ecoId]/page.tsx` now preloads the opened ECO's items, approval and
release the way `[bomId]/page.tsx` does. Resting the pointer on a BOM, ECO or
part row starts the requests opening it makes, through `prefetchJson` and the
cache in `src/lib/prefetch-store.ts` (perceived-performance.md, section 8).
Not checked in a browser yet: look for one request per URL in the Network panel
after hovering, then clicking.

**Still open: the four admin pages** (lifecycle, workflows, roles, sso). They
are low-traffic. Convert each when it is next touched, copying
`parts/page.tsx`. Profile was converted on 2026-12-16, with the password
change in [`user-settings.md`](user-settings.md).

**Acceptance for those:** `client-pages` falls by one and `preloading-pages`
rises by one per page, and the view builds its URLs from the same
`initial-requests.ts` the page preloads.

### ~~11. `router.replace` for query-string state~~ Done 2026-12-14 (and it was hiding two bugs)

The search page and the parts page kept their state in the address bar with
`router.replace`. Each call made the server re-render a dynamic page for props
that had not changed; on the search page that was every pause in typing. Both
now write with `window.history.replaceState`, as the vault does.

Moving them turned up a bug on each page, both fixed and pinned by tests:

- **Every search ran twice, and the second run dropped the filters.** The page
  re-runs the search when `?q=` changes, so that a search from the header
  lands. Its own URL write looked the same as an arrival from outside. The
  second run carried only the query, started later and usually landed last, so
  a saved search with a category showed unfiltered results while the filter
  controls showed the filter set. The page now remembers the query it wrote
  itself. → `search/page.test.tsx`
- **Closing a deep-linked part could open it again.** `/parts?partId=…` opens
  a part. The URL is cleared on close, but that lands one render after the
  selection is dropped, and in that render the old link is still there with
  nothing selected. The logic moved into
  [`use-part-deep-link.ts`](<../../src/app/(dashboard)/parts/use-part-deep-link.ts>),
  which acts on a link once. → `use-part-deep-link.test.tsx`

One thing to copy if another page does this: **a page that both writes `?x=`
and reacts to `?x=` changing must tell its own writes apart.** `replaceState`
does not remove the need; `useSearchParams` follows it just as it follows the
router.

### ~~12. Unknown BOM and ECO ids~~ Closed 2026-12-14: already handled, and the proposed fix was wrong

**The plan was wrong here, twice.** The first draft proposed `not-found.tsx`
files beside pages that never call `notFound()`. The review replaced that with
a server-side existence check in `boms/[bomId]/page.tsx` and
`ecos/[ecoId]/page.tsx`. Neither should be built:

- **The case is already handled, inside the dashboard shell.** `BomsView` and
  `EcosView` both compute `selectionMissing` and show "This BOM no longer
  exists" (or ECO) with a button back to the list. An unknown id, a deleted
  record and another tenant's id all land there, because the API routes they
  ask are tenant-scoped. The BOM view also resolves superseded revisions that
  the list omits before deciding.
- **A server check would cost more than it gives.** Selecting a BOM or ECO is
  a `router.push`, which renders only the page segment; the dashboard layout
  is not re-rendered, so its cached session is not there to reuse. A page that
  asked for the caller would pay `auth.getUser()` (a network call) and the
  tenant lookup on **every click in the list**, to change the wording of a
  rare case. That is the cost
  [`perceived-performance.md`](../decisions/perceived-performance.md) exists to
  avoid.

`releases/[releaseId]` is different and stays as it is: that page already
fetches the release on the server to render it, so `notFound()` there is free.
The `not-found-wired` metric stays at 1 as a record of that, not as a target.

**The one real gap, fixed:** the public `share/[token]` page sits outside the
dashboard, so a crash in the viewer fell through to `global-error.tsx` and told
an outside recipient "PACE PDM could not start". It now has its own
`error.tsx`, composed from `route-error.tsx`.

### ~~13. Two pages read by hand~~ Done 2026-12-14

`approvals/page.tsx` and `admin/sso/page.tsx` loaded their data with
`useEffect` plus `fetchJson` and their own state. Both are on `useFetch` now.

On the approvals page this was more than convention. The hand-written loader
only aborted on unmount, and the queue is refreshed by realtime events that
arrive in bursts. **A slow earlier refresh could land on top of a newer one and
put a request that had just been decided back in the queue.** `useFetch`
aborts the superseded request. `approvals/page.test.tsx` pins it, and fails
against the old page.

Two things to copy when converting a page that refreshes in the background:

- **`useFetch` reports every refetch as `loading`.** Show the spinner only for
  the first load (`data === null && loading`), or each background refresh
  blanks what the user is reading.
- **`useFetch` puts a failure in `error` and does not toast.** A page that used
  to toast needs an effect on `error`.

`notifications/page.tsx` has the same hand-written shape and stays as it is:
it is cursor-paged with append-on-scroll, which `useFetch` does not model.

---

## Priority 4: added after the audit

### 14. End-to-end tests against production (done 2026-12-15; runs nightly)

This was an open question, not an audit finding. The owner answered it on
2026-12-15: run them against production.

**The suite had never been able to run.** `e2e/auth.setup.ts` clicked
`getByRole("button", { name: "Sign In" })`. A role name matches as a
case-insensitive substring, and the login page has had a "Sign in with SSO"
button since 2026-04-14, three days before the suite was scaffolded. Checked in
a browser against the local login page: the selector matches two buttons and
Playwright refuses to click either. Every other test depends on that login.

Reading the specs against the screens turned up more, all fixed from the
source:

- **`golden-path` used fixed names.** File names and BOM names are unique in a
  workspace, so a second run could not pass. It also looked for "Welcome back",
  which the dashboard stopped showing on 2026-08-04, and for a heading matching
  `/bom/i` on a page titled "Bill of Materials". It is rewritten: names carry
  the run's timestamp and locators are scoped to the open dialog.
- **Three specs waited for `data-testid="vault-toolbar"`**, which the toolbar
  no longer has. The upload steps are now one helper, `e2e/helpers.ts`.
- **`eco-release` clicked a button named exactly "Create".** It is "Create
  ECO".
- **The BOM and ECO creation dialogs had labels that were not attached to
  their inputs.** `getByLabel` could not find Name, Title or Description, and
  a screen reader announced unnamed text boxes. Fixed in the components, with a
  test file for each dialog. All six new tests failed before the fix.

**What was built:**

- **`.github/workflows/e2e.yml`**: nightly and on demand, against the deployed
  app. It needs four repository secrets. Until they exist the nightly run says
  "not configured" and passes, and a run started by hand fails.
- **`playwright.config.ts`** reads `E2E_*` from `.env.e2e.local` for local
  runs, so the test password is never typed into a shell.
- **[`testing-strategy.md`](../decisions/testing-strategy.md)** has the rules:
  the test account, the settings, what a run leaves behind, and how to write a
  journey that does not rot the same way.

**First run, 2026-12-15, against the live app in a test-only workspace: 11
pass, 1 skipped.** Eight passed as repaired from the source. The other three
failed on how they found things, not on the app:

- **The vault renders its list twice**, cards for a narrow screen and a table
  for a wide one, with one hidden by CSS. `getByText(name).first()` found the
  hidden copy. `vaultFile()` in `e2e/helpers.ts` takes the visible one.
- **The file's actions button had no name.** The tests fell back to "the first
  button that opens a menu", which is the account menu. The button, and the
  two like it on the list's rows, now carry `aria-label="Actions for <name>"`,
  so this one was a gap in the app too: a screen reader announced "button".
- **`share-link` read the view count from a dialog that loads once**, when it
  opens. It now closes and reopens the dialog, and checks the visit is listed.

`invite-user` skips until `E2E_INVITE_EMAIL_BASE` names a mailbox someone
controls, because the invitation is a real email.

A `next dev` left running for hours answered every `/api/files/[id]` request
with a 500 ("Jest worker encountered 2 child process exceptions"). If a local
run hangs on the file panel's "Loading...", restart the dev server before
reading anything into it.

**On GitHub, the same day: 11 pass, 1 skipped.** The four repository secrets
are set, so the nightly run is on. Its first run failed before any test, at
"Install the browser": `ubuntu-latest` is now Ubuntu 26.04, and Playwright
1.59 predates it and has no browser build or package list for it. Upgraded to
1.66, which passed here first and then in the job. The workflow now also runs
when it is itself changed, and a failed install repeats its last lines as an
annotation, because reading a job's log needs a GitHub login.

**Things to know:**

- The repository is public, so the job uploads no screenshots or traces.
- Nothing cleans up. Each run leaves one part, one BOM, two ECOs, three small
  files and a share link in the test workspace.
- There is an alternative that writes nothing to production and could gate
  every push: start a local Supabase stack inside the CI job and replay the
  migrations onto it. Not built. Replaying every hand-applied migration onto an
  empty database has never been tried, and a second database was declined on
  2026-08-06.

---

## What is left

Several agents share this working tree. Stage explicit paths and never
`git add -A`.

1. **Item 2**, once the owner has created an access token: prove the
   generator, measure, then go domain by domain. Rebasing over in-flight work
   is the main risk, so coordinate.
2. **Item 8**, the four files left. Three need sub-components designed, and
   the BOM items route goes with its conversion to the wrapper.
3. **Item 10**, the four admin pages, when one is next touched.
4. **Item 1's deferred half**, only if `npm run probe:outcomes` starts
   reporting approvals that did not apply.

## Open questions for the owner

- **Supabase access token (item 2):** type generation needs a personal access
  token. Will you create one, kept in local env only?
- **Item 1B:** is an atomic ECO completion function worth a migration now, or
  is the recorded outcome plus reapply (A2–A4) enough at current volume?
- **Observability Plus (item 3):** without it, Vercel keeps a day of logs on Pro and
  alerts nobody. Worth turning on?
