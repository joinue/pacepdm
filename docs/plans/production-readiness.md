# Production readiness — fixes from the 2026-12-14 audit

**Started:** 2026-12-14 · **Status:** proposed; reviewed once (2026-12-14); waiting on owner decisions

<!-- plan-metrics
client-pages: 10
preloading-pages: 1
router-replace-files: 2
not-found-wired: 1
instrumentation: 0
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
| 55 of 129 routes not on `withTenant`                                            | hardening item 1                                            |
| Raw `fetch` in client components                                                | hardening item 2                                            |
| `src/features/` move not started                                                | hardening item 3 (see item 7 below for the docs half)       |
| Component test gaps                                                             | hardening item 4                                            |
| `file-detail-panel.tsx`, `search/page.tsx` oversized                            | hardening item 5 (item 8 below extends the list)            |
| CSP still report-only                                                           | [`functional-audit.md`](functional-audit.md), AUD-003 SEC-5 |

---

## Priority 1: data integrity and seeing failures

### 1. An approved request can fail to apply its outcome, and nothing follows up

**What happens today.** In
[`approval-engine.ts`](../../src/lib/approval-engine.ts), `processDecision`
settles the request to `APPROVED` with a compare-and-set (around line 723). It
then closes the open seats, writes history, notifies the requester that the
request is "fully approved" (around line 744), and only after that calls
`handleRequestCompletion` (around line 756), which moves the file's lifecycle
state or the ECO's status. Supabase-js has no transactions.

Much of this is deliberate and must be kept:

- Claims and step advances are compare-and-set on `status`, so two approvers
  cannot double-count.
- Settling the request _before_ applying the outcome is intended (comment near
  line 729). The inverse half-state, a released file under a still-pending
  request, is worse.
- When the outcome cannot be applied, whether a precondition failed (the file
  is checked out or has changed state) or the database returned an error,
  `handleRequestCompletion` returns a message. The approver sees it as a
  warning toast, and the completion audit row stores it as
  `details.effectNotApplied`. `approvals/page.test.tsx` pins the warning.

**The gaps.**

1. **One path is silent.** The transition lookup (around line 1103) discards
   its error. If that read fails, or the transition has been deleted, the whole
   block is skipped and the function returns `null`, which the caller reads as
   "everything landed". No warning, nothing in the audit row, and the file
   never moved.
2. **Nothing reads `effectNotApplied`.** The approver sees a toast once. No
   screen or job lists approved requests whose outcome did not land.
3. **The requester is told the wrong thing.** "Fully approved" is sent before
   the outcome is attempted and is never corrected.
4. **Nothing retries.** A file left unmoved by a transient database error stays
   that way until someone notices and requests the transition again.
5. **A function that dies between settlement and outcome leaves no record.**
   The request is `APPROVED` and there is no completion audit row at all.

Only two kinds of outcome exist: a file transition (applied on approval only)
and an ECO status (applied on approval and rejection). `startWorkflow` has two
callers, the file transition route and the ECO route.

**Verify:** read `processDecision` (from around line 371) and
`handleRequestCompletion` (from around line 1087). `grep -rn effectNotApplied
src` shows two writes and no reads. The only cron is `approval-reminders`
(`vercel.json`).

**Step 0: measure before building.** Run two read-only queries against
production: completion audit rows (`approval.completed`, `approval.rejected`)
with a non-null `details.effectNotApplied`, and completed requests with no
completion audit row. This says whether the failure has ever happened, and it
produces the list that the backfill below needs.

**Fix.**

- **A1. Close the silent path.** Check the transition read's error and a
  missing transition, and return a message like every other branch does. Small
  and independent; do it straight away.
- **A2. Record the outcome on the request.** A migration adds `outcomeStatus`
  and `outcomeDetail` to `approval_requests`. `outcomeStatus` is null until the
  outcome is attempted, then `APPLIED`, `SKIPPED` (a precondition refused it,
  which is intended) or `FAILED` (a database error). `handleRequestCompletion`
  returns a structured result instead of a string, and `processDecision` writes
  it.

  A column is needed because the entity's own state cannot answer the question.
  A released file gets reopened later, and a rejected ECO can go `REJECTED` →
  `DRAFT` → `SUBMITTED` again ([`status-flows.ts`](../../src/lib/status-flows.ts)).
  An old, correctly applied request would look unapplied.

  Backfill existing completed requests as `APPLIED` up to a fixed cutover
  timestamp written into the migration, so that pasting it twice is safe. The
  requests Step 0 lists are the exception: set them by hand after review.

- **A3. Surface what is unapplied.** Unapplied means completed with a null
  `outcomeStatus` for more than a few minutes, or `FAILED`. The reminders cron
  notifies admins of these. The requester's completion notification moves to
  after the outcome attempt, and says so when the outcome did not land.
- **A4. Reapply, tightly gated.** An admin-only `withTenant` route re-runs
  `handleRequestCompletion` for one request. It is allowed only when all three
  hold:
  1. `outcomeStatus` is null or `FAILED`. Never `APPLIED` or `SKIPPED`.
  2. The request is the most recent one for its entity.
  3. The call wins a compare-and-set on the outcome column, so two admins
     cannot apply it twice.

  Without the first two conditions, reapplying an old request would release a
  reopened file, or reject an ECO that is waiting on a newer approval, with no
  new approval behind it. Give the route its own permission, following the
  `FILE_PURGE` precedent: listed in `PERMISSION_INFO`, absent from
  `DEFAULT_ROLES` (Admin holds it through `"*"`), so no role backfill is
  needed. Call `logAudit`.

- **B. Atomic completion for ECOs (optional follow-up).** Move "settle request,
  apply ECO status, record outcome" into one Postgres function, the way
  `implement_eco` did in migration 011. An owner decision; see the open
  questions.

**Not included:** rewriting the engine, changing approval semantics, or making
notifications transactional.

**Acceptance:**

- A test makes the transition read fail and gets a warning and `FAILED`, not a
  silent success.
- A test fails the outcome write after settlement. The request is listed as
  unapplied, and reapply fixes it and sets `APPLIED`.
- Reapply is refused for `APPLIED`, for `SKIPPED`, and for a request that is
  not its entity's most recent.
- The requester's notification reflects whether the outcome landed.
- The migration has the standard header comment, is safe to run twice, and
  adds no table (so RLS is unchanged). `npm run probe:schema` passes once it is
  applied.

**Sequencing:** A1 now. The rest before item 8, which splits the same file.

### 2. No generated database types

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

**Tenant classification is hand-kept.** `TENANT_SCOPED_TABLES` (29 tables)
currently matches the migrations exactly; the audit parsed every `create
table` and `add column "tenantId"` and found the same 29 both ways.
`TENANT_CHILD_TABLES` (17) pass through unfiltered by design. But a table in
_neither_ list also passes through unfiltered, and no test compares either
list with the schema. `tenant-db.test.ts` only checks that the two lists are
consistent with each other.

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
4. **Check the classification.** Every table in the generated types must be in
   exactly one of three lists: scoped, child, or a new explicit list of global
   tables. A table is scoped if and only if it has a `tenantId` column. Types
   do not exist at runtime, so either make this a compile-time assertion that
   `tsc` checks, or have `gen:types` also write a small table-to-columns
   manifest for a Vitest test to read.
5. **Remove casts one domain at a time.**

**Not included:** removing every cast in one pass. Never silence an error with
`any`.

**Acceptance:**

- `db-types-generated: 1`, and the scoped client no longer returns `any`.
- The classification check fails when a table is in none of the three lists.
  Prove it by removing one entry temporarily.
- `npm run typecheck` is green with no new `any` or `@ts-expect-error` (4 and
  1 today; neither number rises).

### 3. No error reporting from production

**Problem.** There is no `src/instrumentation.ts` and no error tracker.
Failures surface only as `console.*` calls in Vercel's function logs, where
they are seen only if someone goes looking. There are 158 such calls outside
tests, 144 of them in `src/lib` and `src/app/api`. The wrapper's `handleError`
([`api-route.ts`](../../src/lib/api-route.ts), around line 207), `sideEffect`,
and the approval engine's logged-not-returned paths all end in `console.error`.

**Verify:** `ls src/instrumentation*` finds nothing; `grep -rn
'console\.\(error\|warn\|log\)' src --include=*.ts* | grep -v '\.test\.' | wc -l`.

**Fix:**

1. **`src/lib/log.ts` is the main mechanism for API routes.** `withTenant`,
   `withPublicRoute` and `withCron` catch every error and return a response, so
   Next never sees those errors and `onRequestError` does not fire for them.
   Add `log.error(message, context)`, which forwards to the tracker with
   `tenantId`, `userId` and the route where known. Call it from `handleError`,
   `sideEffect`, and the approval engine's logged failures first.
2. **`src/instrumentation.ts`** with `register()`, to initialise the tracker,
   and `onRequestError`, which covers what Next itself catches: server
   component and layout render errors, and any route that lets an error
   escape. Read
   `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/instrumentation.md`
   first.
3. **A `raw-console` conventions rule** for server code, with its own baseline,
   so the remaining calls burn down over time.

**Not included:** performance tracing or dashboards. The choice of tracker is
the owner's (open questions).

**Acceptance:**

- `instrumentation: 1`.
- An error thrown in a wrapped route reaches the tracker with tenant and route
  context (through `handleError`).
- An error thrown while rendering a server page reaches it too (through
  `onRequestError`).
- `raw-console` is baselined.

### 4. CI does not build the app, and Node is not pinned

**Problem.** `.github/workflows/ci.yml` runs typecheck, lint, format, the
linters and unit tests, but:

- **No `next build`.** Build-only failures reach `main`: server/client boundary
  errors, `next.config` mistakes, route segment config, and missing native
  externals.
- **Node is not pinned anywhere.** CI uses 20, the dev machine runs 22.23.2,
  and nothing records what production runs. `package.json` has no `engines`
  field and there is no `.nvmrc`.
- **Coverage is not enforced, and its thresholds are stale.**
  `vitest.config.mts` sets 19 / 15 / 16 / 19. Measured on 2026-12-14, actual
  coverage is 40 / 34 / 34 / 41 (statements / branches / functions / lines).
  The config's own comment says the thresholds should sit just under the
  current numbers.
- **`npm run check` omits `format:check`**, which CI runs, so a green local
  check can still fail CI.

**Verify:** read `.github/workflows/ci.yml`, the `check` script in
`package.json`, and run `npm run test:coverage`.

**Fix:**

1. **Add a `build` job** running `npm run build` with placeholder
   `NEXT_PUBLIC_*` values. This is feasible. The last local build prerendered
   nine pages (login, register, the password and invite pages, marketing,
   privacy, terms), and none of them reads the database while rendering. The
   browser Supabase client returns an inert proxy during prerender
   (`src/lib/supabase/client.ts`), and `next.config.ts` tolerates a missing
   Supabase URL.
2. **Pin Node to what production runs.** Check the Vercel project's Node
   setting first (24.x is Vercel's current default). Then set CI, `.nvmrc`,
   `@types/node` and `"engines": { "node": "24.x" }` to match. Use a bounded
   range, not `>=24`, so a new major is never picked up silently. The dev
   machine needs Node 24 installed before the suite can be run on it; the
   native packages (`@napi-rs/canvas`, `sharp`) are the likely breakages.
3. **Run `npm run test:coverage` in CI, and raise the thresholds** to just
   under the measured figures in the same change (about 39 / 32 / 33 / 39;
   measure again at the time).
4. **Add `format:check` to `npm run check`.**

**Not included:** Playwright in CI. It needs a database, and the only database
is production (open questions).

**Acceptance:** CI has a passing `build` job on the pinned Node version, the
raised coverage thresholds are enforced, and `npm run check` matches what CI
runs.

**Sequencing:** this edits `package.json` and the lockfile, as items 5 and 9
do. Run the three one after another, not in parallel.

### 5. `sharp` is used but not declared

**Problem.** [`thumbnail.ts`](../../src/lib/thumbnail.ts) imports `sharp`, and
`next.config.ts` lists it in `serverExternalPackages`, but it is not in
`package.json`. It is installed only because it is an _optional_ dependency of
`next`. A Next upgrade that changes or drops it, or an install with
`--omit=optional`, breaks image thumbnails at runtime and nowhere else.

**Verify:** `grep '"sharp"' package.json` finds nothing; `grep -n sharp
node_modules/next/package.json` shows it under `optionalDependencies`.

**Fix:** `npm install sharp@^0.35.4`, the version currently resolved.

**Acceptance:** `sharp` is listed in `dependencies`, and the lockfile resolves
the same version.

### 6. Environment variables are not validated

**Problem.** About 10 variables are read from `process.env` at more than 50
call sites, often with a non-null assertion: `db.ts` does
`process.env.SUPABASE_SERVICE_ROLE_KEY!`. A missing secret surfaces as an
opaque Supabase error at first use, not at startup.

**Verify:** `grep -rhno 'process\.env\.[A-Z_]*' src | sed 's/.*process/process/' | sort | uniq -c`.

**Fix:** add `src/lib/env.ts` with a Zod schema, split into `serverEnv` and
`publicEnv`.

- **Keep optional variables optional.** `RESEND_API_KEY` and `EMAIL_FROM` are
  optional by design: `src/lib/email/send.ts` sends nothing without the key,
  and the register route falls back to Supabase's mailer. The schema should
  require `EMAIL_FROM` only when the key is set. `NEXT_PUBLIC_MARKETING_URL` is
  optional. A missing `CRON_SECRET` already fails closed with a 401.
- **Do not validate at import time.** Tests and the CI build job (item 4) run
  without real values. Validate the server variables in `instrumentation.ts`'s
  `register()` (item 3), so a bad deploy fails at boot. Confirm whether
  `register()` also runs during `next build`; if it does, the build job's
  placeholders must satisfy the schema.
- **Public variables must still be read as literal `process.env.NEXT_PUBLIC_X`
  expressions** inside `env.ts`, or Next will not inline them into the client
  bundle.
- **Add a conventions rule** banning `process.env` outside `env.ts`,
  `next.config.ts` and `scripts/`.

While in `db.ts`: `getServiceClient()` builds a new client on every call. Make
it a module-level singleton unless a reason for per-call clients turns up.

**Acceptance:** a missing required variable fails at startup with its name in
the message; the app still starts with the email variables unset; there are no
`process.env.X!` assertions left in `src/`.

---

## Priority 2: codebase organization

### 7. The docs describe `src/features/` as if it exists

**Problem.** `AGENTS.md` ("Feature code lives in `src/features/<feature>/`")
and `docs/ENGINEERING.md` (lines 23, 75, 89) describe the feature-folder layout
in the present tense. `src/features/` does not exist; `ENGINEERING.md` itself
says so at line 251. Every new reader, and every AI agent that loads
`AGENTS.md`, starts with a false map. Feature code actually lives in
`src/components/vault`, `src/hooks/vault`, and
`src/app/(dashboard)/<feature>/components`.

The decision is also not being followed for new work. It dates from
2026-08-04. The change log and lead times views were added on 2026-09-22, and
both went into `src/app/(dashboard)/`.

**Fix (now, independent of the move itself):** reword those passages to "is
moving to", and add one line on where each kind of code lives today. When
hardening item 3 lands, revert the wording in the same commit.

Whether the decision still stands is the owner's call (open questions). If it
does, new features need to start there, or the move never gets cheaper.

**Acceptance:** nothing in `AGENTS.md` or `ENGINEERING.md` describes a
directory that does not exist.

### 8. Split the remaining oversized files

Hardening item 5 names two files, at line counts that are now stale: it quotes
about 1,050 and 960 lines for `file-detail-panel.tsx` and `search/page.tsx`,
which are now 1,350 and 1,124. The audit found more files doing several jobs.
Counts are from 2026-12-14:

| File                                                                           | Lines    | Suggested seam                                                                                       |
| ------------------------------------------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------- |
| `src/lib/approval-engine.ts`                                                   | 1,660    | `src/lib/approvals/` with `start.ts`, `decide.ts`, `recall-rework.ts`, `completion.ts`, `queries.ts` |
| `src/app/(dashboard)/boms/boms-view.tsx`                                       | 1,157    | list vs detail vs dialogs                                                                            |
| `src/lib/thumbnail.ts`                                                         | 1,028    | one module per format (SolidWorks/CFB, image, PDF) behind the existing `extractThumbnail` dispatcher |
| `src/app/share/[token]/share-viewer-client.tsx`                                | 871      | one module per view: file, BOM, release and part each have their own component already               |
| `src/app/(dashboard)/lead-times/lead-times-view.tsx`                           | 856      | table vs edit flows                                                                                  |
| `src/app/api/parts/import/route.ts`, `src/app/api/boms/[bomId]/items/route.ts` | 836, 831 | move parsing and validation into `src/lib/`, keep handlers thin                                      |

**Rules:**

- Move code; do not change behaviour. Each split is its own commit.
- Existing tests pass without edits. For the approval engine that means
  `src/lib/approval-engine.ts` stays as a file that re-exports today's 8
  exports, so no import path changes.
- The approval engine split waits for item 1.
- `search/page.tsx` is also touched by items 10 and 11. Do those first, then
  split what is left.

**Acceptance:** no non-test file in `src/` over about 800 lines without a
written reason, and every split is a pure move.

### 9. Repository hygiene (small)

- `MEMORY.md` at the repo root is tracked. It is a stray agent-memory index
  that points to two files not in the repo. Remove it, if the owner agrees.
- `package.json` `"name"` is `pace-pdm-temp`. Rename it to `pace-pdm`.
- **Tests fail from a lowercase drive-letter path on Windows.** When the
  working directory is `c:\Users\…`, **all 117 test files fail** with "Vitest
  failed to find the runner". From `C:\Users\…` they all pass. Confirmed in one
  shell: `cd /c/…` in Git Bash fails, `cd /C/…` passes. PowerShell normalises
  the letter, so this mostly hits Git Bash and the shells AI agents run in,
  which is how most automated test runs in this repo start.

  Fix it, do not just document it: uppercasing the drive letter of the working
  directory and then launching Vitest passes (tested). Add a small
  `scripts/run-vitest.mjs` that does that, and point `test`, `test:watch` and
  `test:coverage` at it. Passing `--root` with an uppercase path does _not_
  fix it (also tested).

---

## Priority 3: perceived performance

These follow rules already in `AGENTS.md`; the code has not caught up.

### 10. Ten dashboard pages fetch only after hydration

**Problem.** These pages are `"use client"` end to end: search, approvals,
parts, vendors, notifications, profile, and `admin/` lifecycle, workflows,
roles and sso. Each waits for JavaScript, hydrates, and only then asks for its
data. The vault's server `page.tsx` calls `preload()` with the exact URLs its
client component fetches, so the browser has the request on the way while the
bundle loads. That is the target shape.

`AGENTS.md` makes a server-side fetch the default for read-mostly pages. These
are interactive lists whose client hook owns refetching, so the vault's
preload pattern fits them better.

**Verify:** the `client-pages` and `preloading-pages` metrics; compare with
`src/app/(dashboard)/vault/page.tsx`.

**Fix:** a server `page.tsx` that resolves params and calls `preload(url, {
as: "fetch", crossOrigin: "anonymous" })` for each URL the view fetches on
mount, plus a client `*-view.tsx` holding today's component. Order: parts,
approvals, search, vendors, notifications. The admin pages and profile are
low-traffic; convert them when touched.

**Acceptance:** for each converted page, `client-pages` falls by one and
`preloading-pages` rises by one, and the preloaded URL is byte-for-byte the
one the hook requests (the browser will not pair them otherwise). Wrapping the
client component in a server page without preloading does not count. All ten
pages already have a `loading.tsx`.

### 11. `router.replace` for query-string state

[`search/page.tsx:274`](<../../src/app/(dashboard)/search/page.tsx#L274>) (3
sites) and [`parts/page.tsx:156`](<../../src/app/(dashboard)/parts/page.tsx#L156>)
use `router.replace` to keep the URL in step with client state. Each call
makes the server re-render a dynamic page for props that did not change. The
search page does it on every debounced keystroke. Switch them to
`window.history.replaceState`; the vault and `use-vault-navigation.test.tsx`
are the reference. Do this alongside item 10.

**Acceptance:** `router-replace-files: 0`.

### 12. Unknown BOM and ECO ids never reach a not-found page

**Problem.** `boms/[bomId]/page.tsx` and `ecos/[ecoId]/page.tsx` pass the id
straight to a client view. Neither checks that the record exists, and neither
calls `notFound()`. An unknown id, or one from another tenant, renders the
whole list view and leaves the client's failed fetch to explain.
`releases/[releaseId]` is the reference: it resolves the record on the server,
calls `notFound()`, and has a `not-found.tsx`.

**Verify:** `grep -rn 'notFound()' "src/app/(dashboard)" src/app/share` finds
one call, in the releases page, and a comment about it. (The `notFound()` in
API routes is the `ApiFailure` helper, a different thing.)

**Fix:** in each server page, do a tenant-scoped existence check (`select
id`), call `notFound()` when it finds nothing, and add a `not-found.tsx`
modelled on the releases one. Treat as missing whatever the detail API route
treats as missing, including soft-deleted ECOs. The cost is one indexed query
per detail page load; the session is already resolved by the cached resolver.

A `not-found.tsx` without the server check is dead code, so the metric counts
only segments where the page calls `notFound()`.

**Error boundaries need less than the first draft said.**
`(dashboard)/error.tsx` already catches every dashboard page inside the shell,
so per-segment files there would only change the wording. The one segment with
nothing between it and `global-error.tsx` is the public `share/[token]` page.
Give it an `error.tsx` composed from `route-error.tsx` (the prop is `retry`).

**Acceptance:** `not-found-wired: 3`. A made-up BOM or ECO id, and an id from
another tenant, both show the not-found page inside the dashboard shell.
`share/[token]` has an `error.tsx`.

### 13. Two pages read by hand

`approvals/page.tsx` and `admin/sso/page.tsx` load their data with `useEffect`
plus `fetchJson` and their own state, which the data-fetching decision says
not to do. Move both to `useFetch`. On the approvals page keep the paired
refresh and the `useRealtimeEchoGuard` wiring, and keep
`approvals/page.test.tsx` green.

`notifications/page.tsx` has the same shape but is cursor-paged with
append-on-scroll, which `useFetch` does not model. Leave it, with a comment
saying why.

Folds into item 10.

---

## Suggested order

Several agents share this working tree. Stage explicit paths and never
`git add -A`.

1. **Item 1, Step 0 and A1.** Measure in production, and close the silent
   path. Both are small and neither waits on a decision.
2. **Item 7** (docs), any time.
3. **Items 5, 9, 4, in that order, one at a time.** All three edit
   `package.json`. Item 9's test runner fix comes before item 4 so the CI
   change is tested with a working local suite.
4. **Item 3** (error reporting), once the owner has picked a tracker. Then
   **item 6** (env), which hooks into `register()`.
5. **The rest of item 1**, then **item 8** for the engine split.
6. **Item 2**, once the owner has created an access token: prove the
   generator, measure, then go domain by domain. Rebasing over in-flight work
   is the main risk, so coordinate.
7. **Items 10–13**, one page at a time, at any point.

## Open questions for the owner

- **Error tracker (item 3):** Sentry through the Vercel Marketplace, or
  Vercel's built-in observability only? This decides cost and how far item 3
  goes.
- **Supabase access token (item 2):** type generation needs a personal access
  token. Will you create one, kept in local env only?
- **Node version (item 4):** which version does the Vercel project run? CI and
  local should match it.
- **Feature folders (item 7):** is `src/features/` still the plan? Two features
  have been built outside it since the decision. If yes, new features should
  start there now. If no, retire the decision and the lint rule.
- **Item 1B:** is an atomic ECO completion function worth a migration now, or
  is the recorded outcome plus reapply (A2–A4) enough at current volume?
- **E2E in CI:** run Playwright against the Joinue tenant on production,
  nightly or on demand, or keep it manual? A second database was declined on
  2026-08-06; this is one of the costs of that decision.
