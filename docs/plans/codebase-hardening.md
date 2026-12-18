# Codebase hardening — continuation plan

**Started:** 2026-08-04 · **Last updated:** 2026-12-17 · **Status:** in progress

<!-- plan-metrics
routes-total: 200
routes-wrapped: 199
unwrapped-route: 0
raw-fetch: 13
generic-error-toast: 2
swallowed-error: 5
token-violations: 0
component-tests: 79-->

> These numbers are verified by `npm run lint:plans`, which recomputes them from
> the codebase and fails the build if this plan has drifted. If it fails, fix the
> prose below, then run `npm run lint:plans -- --update`.

## Read this before picking up the queue below

The deployment target is now known: **PACE Technologies, internally, single
tenant** — the BOM of record and change-control system for our equipment line,
with SolidWorks upstream and NetSuite downstream. That was not the assumption
this plan was written under, and it reorders the priorities below.

- **Item 1 (finish the route wrapper) is done (2026-12-17).** Before that it was no longer the highest-value work. Its
  value is tenant-isolation correctness by construction, and with one tenant a
  missing `tenantId` filter cannot leak to anyone. Still worth doing — it is
  what makes the routes readable and testable — but it is hygiene now, not
  urgency. The same goes for the RLS lockdown, share links, and SSO.
- **~~Trash / undelete is promoted to the top.~~ Shipped 2026-08-05, completed
  2026-08-06.** Retention is settled (nothing is destroyed on a timer), the
  200-row listing cap is gone, and permanent deletion exists behind
  `FILE_PURGE`. See
  [Product gaps](#product-gaps-found-along-the-way). Folders are still
  hard-deleted and none of it applies to them.
- **One operational item now ranks above everything in the queue: verified
  backups.** The separate development database was considered and deliberately
  declined on 2026-08-06 — see item 4 in
  [Do these first](#do-these-first-not-code). That makes backups the only thing
  standing between a bad afternoon and the loss of the BOM of record.
- **The SolidWorks and NetSuite seams have their own plan** →
  [`cad-erp-integration.md`](cad-erp-integration.md). Both of its "decide before
  loading real data" items are now settled →
  [`../decisions/erp-ownership.md`](../decisions/erp-ownership.md).

Suggested order: ~~undelete~~ → ~~BOM import~~ → ~~dev database~~ → **verify
backups** → item master import (in the integration plan) → then back to item 1
below.

The one remaining operational item is yours to do in the Supabase console; there
is nothing in this repo to change for it.

The foundations are in and pushed to `main` (`9695e8d`). What remains is volume, not design: every outstanding item is mechanical, has a counter that can only go down, and can be picked up and put down without losing your place.

**Read [`../ENGINEERING.md`](../ENGINEERING.md) and [`../../AGENTS.md`](../../AGENTS.md) first if you are coming to this cold.**

---

## Picking this up on another machine

```bash
git clone https://github.com/joinue/pacepdm.git
cd pacepdm
npm install                # `prepare` wires up the husky pre-commit hook
cp .env.example .env.local # then fill in the Supabase keys
npm run check              # should be green before you change anything
npm run dev
```

Two things that bite on a fresh clone:

- **The pre-commit hook only exists after `npm install`.** Until then nothing gates your commits.
- **There is no local database.** `.env.local` points at the live Supabase project, so `npm run dev` is talking to production data. Be careful with destructive testing.

---

## Where things stand

Run these rather than trusting the numbers below. Several agents work this
repo at once, so the counters move between one person reading them and the
next; `npm run lint:plans` is the only reading that is current.

```bash
npm run check                                          # the gate: types, lint, tokens, conventions, tests
node scripts/lint-conventions.mjs --list               # everything outstanding, by rule
node scripts/lint-conventions.mjs --list unwrapped-route
node scripts/lint-tokens.mjs --list
npm run probe:rls                                      # live RLS posture
```

| Metric                                | At session start | Now                                   | Target                                               |
| ------------------------------------- | ---------------- | ------------------------------------- | ---------------------------------------------------- |
| Token violations                      | 373              | **0**                                 | 0 (done: the marketing redesign removed the last 6)  |
| Pages on `PageContainer`/`PageHeader` | 0                | **18**                                | — done                                               |
| `StatusBadge` call sites              | 0                | **31**                                | — done, 0 hand-rolled status maps remain             |
| Routes on `withTenant`                | 0                | **67 / 123**                          | 123                                                  |
| `raw-fetch` in client components      | 112              | **18**                                | 0                                                    |
| `generic-error-toast`                 | 14               | **2**                                 | 0                                                    |
| `swallowed-error`                     | 11               | **5**                                 | 0                                                    |
| Component tests                       | 0                | **18** files (57 stateful components) | the ones with real logic — the 5 named ones are done |
| Route segments with `error.tsx`       | 0                | **4** + `global-error`                | every segment that fetches                           |

### How the ratchet works

Both linters compare against `scripts/*.baseline.json`. Existing debt is frozen; a **new** violation fails the build. Fixing violations passes and prints how far the count fell — then run `node scripts/lint-conventions.mjs --update` to lower the baseline in the same commit. **Never raise a baseline to make a build pass.**

---

## Do these first (not code)

**~~1. Check whether migration 012 is actually applied.~~ Resolved 2026-08-05 — it is.** `get_folder_access_scope` exists in the live catalog with the signature `folder-access.ts` calls (`p_tenant_id, p_user_id, p_role_id, p_bypass`). **Folder ACLs are real**, not the no-op the 2026-08-04 reading suggested.

Two things follow, and both are live behaviour rather than trivia:

- **The resolver fails closed.** On a genuine RPC error `folder-access.ts` returns `closedScope`, so a Supabase blip hides folders from non-bypass users rather than exposing them. Intended, but it is a visible change from the open-scope fallback the app was effectively running under while 012 looked missing.
- **Every folder-gated path is now actually gated**, including the trash: its listing post-filters on `canViewFolder` and restore requires `canEditFolder`. A user with view-only access to a folder sees nothing from it in the trash and cannot restore from it.

**If `PGRST202` ever reappears after a function-adding migration, suspect the schema cache before the migration.** PostgREST caches the schema and returns `PGRST202 — function does not exist` for a function that is genuinely there until the cache reloads. That is the most likely explanation for the 2026-08-04 reading. The fix is not to re-run the migration:

```sql
notify pgrst, 'reload schema';
```

**2. Confirm migration 039 is applied.** `npm run probe:rls` passed on 2026-08-04, which implies it is. Re-check after any schema work — the migration files are not a ledger of what is live ([`../decisions/hand-applied-migrations.md`](../decisions/hand-applied-migrations.md)).

**3. Delete the remote `master` branch** once you have confirmed nothing deploys from it. It is fully contained in `main`, so nothing is lost:

```bash
git push origin --delete master
```

**~~4. Stand up a separate Supabase project for development.~~ Closed
2026-08-06 — deliberately not doing this.** Working directly on production is
an accepted risk while PACE and Joinue are the only tenants, with Joinue acting
as the test environment. Recorded in
[`../decisions/retention-and-formats.md`](../decisions/retention-and-formats.md),
including what reopens it: a third tenant, at which point another customer's
data is in reach of a dev session.

**5. Confirm backups exist and that a restore works.** ← **the one operational
item still open, and the decision above raises its stakes rather than lowering
them.** There is no second copy of the BOM of record anywhere. An untested
restore is not a backup. Nothing in this repo can do it; it is a Supabase
console task.

**~~6. Paste migration 070.~~ Closed 2026-12-16: already live.**
`folder_child_summaries` and `folder_ancestors` were on the live database
before the code that calls them landed; the file was first written as 054 in
September, and the functions were evidently pasted then. Checked by calling
both through PostgREST with the code's own arguments and reading back the
columns the routes use. The routes keep their fallback for a database that
lacks them (it logs a warning naming 070), but production does not need it.

---

## The work queue

### ~~1. Finish the route wrapper~~ Done 2026-12-17

> 70 → 66 → 68 of 110. The count went _up_ because the supplier-access work
> added three new routes (`GET /api/releases`, `/api/parts/[partId]/zip`,
> `/api/parts/[partId]/package`), all wrapped from the start. The genuine
> conversion in that batch was **`/api/share-tokens`**, done because adding a
> fourth resource type to a handler that hand-rolls auth, the permission check
> and the tenant filter meant writing the tenant filter by hand a fourth time.
> That is the shape to copy: convert the handler you are already inside, in
> the same commit as the feature.
>
> `POST /api/vendors/import` and `POST /api/vendors/[vendorId]/logo-from-website`
> (2026-12-16) are wrapped from the start; they add to both totals and leave
> the unwrapped count where it was. So is `PUT /api/settings/timezone`
> (2026-12-18).

Makes tenant isolation correct by construction rather than by review. Note the reprioritisation above: with a single tenant this is readability and testability rather than a live isolation risk, so it no longer outranks the operational items.

```bash
node scripts/lint-conventions.mjs --list unwrapped-route
```

None remain (2026-12-17). The `unwrapped-route` rule has no baselined entries left, so a new hand-rolled route fails the build.

**`folders` is done (2026-12-15)** — all five files, converted while fixing the
listing's contents counts (a folder organised into subfolders read "0 files").
The domain gained `loadFolder` (below), two SQL helpers in migration 070 that
replace a two-queries-per-folder count and a one-query-per-level ancestor
walk, and route tests for every handler. 070 turned out to be live already
(item 6); the routes would fall back to the old queries, with a warning, on a
database without it. One thing learned on the way: the tree helpers had to walk `parentId`, because `folders.path` was stale
for every descendant of a renamed folder (fixed 2026-12-17) — see
[Product gaps](#product-gaps-found-along-the-way).

**`boms` is done (2026-12-16)**: the items, rollup, export and compare
routes were converted while rebuilding how BOM lines are made, and the two
`baselines` routes after it, with route tests they never had. The rebuild moved every line-cost
reader onto one resolver (`src/lib/bom-line-cost.ts`) and the revision and
assembly links into `src/lib/bom-revision-links.ts`; migration 071 added the
items route's idempotency key and cleared the cost copies. One thing learned:
the converted routes validate `bomId` as a UUID, so a test fixture with an id
like `"bom-1"` now gets a 400 before the route runs. Give fixtures real UUIDs.

**The last 16 are done (2026-12-17)**: `admin/sso` (4 files),
`approval-groups` (3), `lifecycle` (4), `users/[userId]` and `workflows` (4),
each with route tests it never had. `users/[userId]` keeps its
`permissionsExceedingActor` ceiling, now tested for both the role assigned
and the person changed. The only deliberately cross-tenant reads left in them
go through `db.unscoped(reason)`: the proved-SSO-domain claim and the
"active in another workspace" check on reactivation. Found on the way:

- **Deleting a lifecycle state was a cross-tenant delete.** The route checked
  that the lifecycle was the caller's, then deleted `lifecycle_states` by
  `stateId` alone, so an admin of any tenant who knew another tenant's state
  id could delete it. It now loads the state by id and `lifecycleId` first.
- **The "files are in this state" guard never fired.** It compared
  `files.lifecycleState` with the state's id, but files store the state's
  _name_. A state with files in it could be deleted. It now counts live files
  in this lifecycle by name.
- **Updating a state with a wrong `stateId` and `isInitial: true` cleared the
  lifecycle's real initial state** before failing. It now 404s first.
- **Failed counts read as zero** before three deletes: a workflow with pending
  requests (whose `workflowId` the database would then null), an approval
  group still used by steps or decisions, and a state or lifecycle with files.
  Each now refuses.
- **A trigger could be assigned a second workflow.** `findWorkflowForTrigger`
  reads one assignment, so which governed was arbitrary. A second assignment
  for the same transition or ECO trigger is now a 409, and an assignment must
  name exactly one trigger (a transition, or `SUBMITTED`/`IN_REVIEW`). The
  engine is unchanged.
- **A failed SSO domain verification never said why.** The 400 had `reason`
  but no `error`, so the admin saw "Bad Request". It now carries both.
- **Removing something that did not exist reported success and wrote an audit
  row**: workflow steps, assignments and lifecycle transitions. Each is a 404
  now; editing a missing workflow or group, a 500 before, is too.
- **Database text reached people** in a dozen "Could not …: ${message}"
  sentences across these routes. All are `serverError` sentences now.
- `GET /api/lifecycle` and `GET /api/approval-groups` made two queries per
  row; each is now two queries in total, paged.

Two of the product questions this raised are settled (2026-12-17):

- **A lifecycle state is not renamed while anything depends on its name.**
  Files and parts record their state as a name, and code and SQL match on
  `WIP`, `Released` and `Obsolete` (`SYSTEM_STATE_NAMES` in
  `src/lib/lifecycle-states.ts`). Renaming one of those three is refused
  outright, and any other state is refused while a file of its lifecycle
  (trash included) or a part of the workspace is in it. The proper fix is a
  fixed kind per state that code matches on instead of the name; only worth
  it if someone needs to rename the system states.
- **A workflow's steps do not change while a request is on it.** Adding or
  removing a step is refused while a request on the workflow is `PENDING` or
  `REWORK` (a rework is resubmitted onto the decisions it has). Versioned
  workflows would let in-flight requests finish on the old steps; not needed
  yet.

The last two are done too (2026-12-17):

- **SSO activation claims the domain row before calling Supabase.** The claim
  is an update conditional on the row still being as it was read (its
  `updatedAt`, no `providerId`, status `verified` or `error`), so of two
  activations at once only one reaches Supabase and the other is a 409. No
  status means "activating", and adding one would need a migration for the
  check constraint; the version check needs none.
- **A lifecycle is deleted in one transaction** by `delete_lifecycle`
  (migration 092), which also re-checks the workspace and the live files
  under a row lock. 092 is live (applied 2026-12-17).

**`files` is done (2026-12-16)**: the last eleven file routes (download,
metadata, move, parts, preview, rename, restore, both thumbnail routes,
transition, bulk transition), and the listing's thumbnail backfill now takes
`db.unscoped(reason)` instead of importing the raw client. Every one loads
its file through `loadFile`, so the tenant filter, the soft-delete exclusion
and the folder ACL are one call. Found on the way:

- **`/api/files/[fileId]/parts` checked no folder ACL and no ECO lock.** A
  user denied a folder could list, add and remove part links on its files,
  and a link to a part an in-flight ECO carries could be changed from the
  file's side although the part's side refused it (AUD-003 CHG-2).
- **Regenerating a thumbnail ignored a pending approval**, which setting one
  by hand refuses.
- **Bulk transition decided "needs approval" from the assignment table**
  rather than the engine the single-file route asks, so a deactivated
  workflow blocked a bulk move while the single move went through.

**`parts` is done (2026-12-16)**: the list and create, single-part, files,
vendors and export routes (import was already wrapped, and only needed its
`TenantUser` type from `api-route`). Numbering, the cost lock and the
release lock are unchanged. Found on the way:

- **Removing a part's vendor link had no tenant check.** `DELETE /api/parts/[partId]/vendors`
  deleted by link id and part id alone, so anyone with file.edit in any
  tenant who knew both ids could remove another tenant's link. It now
  resolves the part first, like POST.
- **The parts export included the trash**, so an export → re-import round
  trip brought deleted parts back.
- **Where-used listed retired BOM revisions** beside their successors.
- **A vendor price or lead time of 0 was saved as empty** (`|| null`).

**`ecos` is done (2026-12-16)**: the list and create route and the BOM
impact route were the last two. Behaviour kept: ECO numbering (one past the
highest ever issued, soft-deleted included, retried on a collision) and the
idempotency key. Two corrections on the way: BOM impact no longer counts a
superseded BOM revision as affected (it listed an assembly twice, once per
revision), and it reports each line's cost through `resolveLineCost`, the
same figure the BOM shows. The approver notification now asks
`hasPermission` rather than reading the permission list by hand.

**`search` is done (2026-12-16)**, converted while rebuilding the ⌘K palette.
With a term it ranks in the database: `search_ranked` (migration 072, with
pg_trgm indexes) scores exact code, exact name, prefix, word start, substring
and description matches, plus trigram similarity for typos, and returns the
best N per kind in one round trip. 072 was pasted on 2026-12-16; a revision
(fuzzy candidates capped at 200, an inlinable scorer) was then tested against
PGlite and awaits a re-paste (it is all CREATE OR REPLACE). On a database
without it the route falls back to the per-table queries (parallel now, one
failing bucket logs and comes back empty) and logs a warning naming 072. Two things learned, both
checked against the live PostgREST schema:

- **BOMs never appeared in search.** The BOM branch filtered on
  `boms.description`, which does not exist; PostgREST answered 42703 and the
  old route swallowed it. Both paths now match BOMs on name.
- `.neq("parentId", null)` on a text column compares against the string
  `'null'`, which happens to exclude NULL too, so folder search did work. It is
  `.not("parentId", "is", null)` now because that says what it means.

**Share links are done (2026-12-16)**: the three public share routes
(resolve, unlock, content) moved to `withPublicRoute` and the activity route
to `withTenant`, while fixing file links (migration 074). `public` is off the
remaining list. Found on the way, all fixed, and recorded in
[`../decisions/supplier-access.md`](../decisions/supplier-access.md):

- **A file link served whatever was checked in last**, so a vendor sent a
  released drawing saw later WIP edits. Links now show `files.releasedVersion`,
  stamped by a trigger, unless they opted into WIP.
- **A copied unlock cookie never expired**; the expiry is now signed into it.
- **Password guessing was limited per instance only**; wrong passwords are
  now also counted per link from the shared access log.
- **The access counter lost concurrent visits** (read-modify-write).

Migration 074 has a one-time backfill gated on its own column; until it is
pasted the routes fall back to the old behaviour rather than failing.

**Finish `ecos` next.** `ecos/[ecoId]/implement`, the only caller of
`implement_eco`, and `ecos/[ecoId]/items` moved to `withTenant` with AUD-003
CHG-2 and CHG-3 (2026-09-15). `ecos/route.ts` and `ecos/[ecoId]/bom-impact`
are what is left of the domain.

**Convert a whole domain at a time, not individual handlers.** Routes within a domain share helpers and permission choices, and splitting one across two styles is how a guard gets dropped.

The pattern, with `src/app/api/vendors/[vendorId]/route.ts` as the reference:

```ts
const ParamsSchema = z.object({ vendorId: uuid });

export const GET = withTenant({ params: ParamsSchema }, async ({ db, params }) => {
  const { data } = await db.from("vendors").select("*").eq("id", params.vendorId).maybeSingle();
  if (!data) throw notFound("Vendor not found");
  return data; // plain value → 200 JSON
});
```

For file routes use **`loadFile(db, tenantUser, fileId, "view" | "edit")`** — it applies the tenant filter, the soft-delete exclusion, and the folder ACL check in one call. That is the preamble 19 file routes each used to write by hand. **`loadFolder`** is the same thing for folders, with a third level, `"admin"`, for managing a folder's own ACL rows.

Things that will trip you up:

- **Child tables have no `tenantId`.** `bom_items`, `file_versions`, `eco_items` and friends pass through the scoped client **unfiltered**. Load the parent through `db` first, then query the child by the parent's id, and record why with a `lint-conventions-allow: child-table-direct-query` comment. The linter will ask.
- **Params are validated as UUIDs.** A route test using `"eco-1"` now correctly gets a 400. Fixtures need real UUIDs.
- **Roughly a third of routes have tests written against the old shape.** Rewrite them rather than patching: several had mocks that ignored `.eq()` filters, so their "cross-tenant" cases would have passed with or without the scoping. `src/app/api/files/[fileId]/checkout/route.test.ts` is the reference for a mock that honours filters.
- **Helpers that take a raw client** (`captureBomSnapshot`, `getFileWhereUsed`, `getReleaseById`) need `db.unscoped("reason")`. They scope by the `tenantId` you pass them.
- **Add a case to `src/app/api/tenant-isolation.test.ts`** for any route that resolves a record by id. That file is the registry of what is proven safe.

### 2. Adopt `useFetch` / `fetchJson` — 34 sites

```bash
node scripts/lint-conventions.mjs --list raw-fetch
```

Worst offenders: `vault/file-detail-panel.tsx` (10), `parts/components/part-form-dialog.tsx` (6), then `vault/upload-file-dialog.tsx` and `vault/cad-viewer.tsx` (2 each). Everything below that is a one- or two-line tail spread across sixteen files.

**These headings are prose, so `lint:plans` does not check them.** Only the
`plan-metrics` block is verified; a count written into a heading drifts
silently, and both of these had. Recompute from `npm run lint:plans` rather
than trusting them — especially now, with a parallel effort burning this
list down while you read it.

**A perf pass on 2026-08-05 cleared the page-level reads.** `parts/page.tsx`,
`vendors/page.tsx`, `search/page.tsx`, the profile page, `admin/roles`,
`admin/lifecycle`, `admin/workflows`, `admin/metadata`, `admin/settings`,
`admin/users`, `admin/approval-groups` and `boms-view` are all on
`useFetch`/`fetchJson` now, which is what took `raw-fetch` 70 → 55 and
`generic-error-toast` 12 → 8. What is left is **dialogs and providers**, not
pages — a different shape of work:

- `file-detail-panel` and `upload-file-dialog` are upload/streaming flows where
  `uploadFile` (not `useFetch`) is the right target.
- **~~`add-vendor-dialog`, `link-file-dialog`~~ Done 2026-08-05.** Both are now
  URL-driven `useFetch` typeaheads: a debounced query builds the URL, a null
  URL means no request, and the hook aborts a superseded search instead of
  letting a slow early response land on top of a fast later one. Each also
  dropped its private copy of `useDebounce`. **`part-form-dialog` still has one
  and is the last of the three** — copy `link-file-dialog`, and note the
  gotcha: `useFetch` keeps its last payload when the URL goes null, so gate
  the rendered results on the same condition that built the URL, not on
  `data`.
- `part-form-dialog` is a typeahead search. `useFetch` handles these well —
  build the URL from a debounced query, the way `link-file-dialog` and
  `vendors/page.tsx` now do — but it still needs its local
  `useDebounce` helper replaced rather than kept alongside.
- **~~`notification-provider`~~ Done 2026-08-05** — a long-lived subscription
  rather than a page read, so it went to `fetchJson` and kept its own state.
  Two behaviour fixes came with it, both perf rather than convention: it now
  reads `/api/approvals/count` instead of fetching the entire
  `/api/approvals` list to call `.length` on it, and the 60s safety poll skips
  its tick while the tab is hidden.

Two of `parts/page.tsx`'s came out while fixing a bug, and the bug is the argument for the whole item: `loadPartDetail` used bare `fetch` with no staleness guard, so a response that started before a write could land after it and silently revert the UI. `useFetch`/`fetchJson` do not fix that on their own, but the routine that reaches for them is the one that notices.

Reads → `useFetch`. Mutations → `fetchJson` in the handler, then `refetch()`. Always `toast.error(errorMessage(err))` in the catch. Streamed zips still take a `lint-conventions-allow: raw-fetch` comment with the reason; **`FormData` uploads no longer need one** — `uploadFile` in [`src/lib/api-client.ts`](../../src/lib/api-client.ts) hands the FormData to fetch untouched and maps errors the same way `fetchJson` does. → [`../decisions/data-fetching.md`](../decisions/data-fetching.md)

The 14 `generic-error-toast` and 11 `swallowed-error` violations mostly live in the same files, so they fall out of this pass.

### ~~3. `src/features/` migration~~ Cancelled 2026-12-15: the decision was revised

There is nothing to migrate. [`../decisions/feature-folders.md`](../decisions/feature-folders.md) now says a feature's UI lives beside its route, which is where every feature already was, and that nothing imports from another route's folder. The `deep-feature-import` lint rule became `cross-route-import`, which found one violation (the search page borrowing an ECO constant) and it is fixed. The vault's components stay in `src/components/vault/`: the share viewer renders them too, so they are shared code. The decision doc records why the move was dropped.

### 4. Component tests

The jsdom project is configured and working. Two reference files now: `src/components/ui/status-badge.test.tsx` for a pure presentational mapping, and `src/app/(dashboard)/boms/components/import-bom-dialog.test.tsx` for a stateful dialog — the latter is the better model, since it drives real interactions with `userEvent` and asserts on behaviour (nothing is POSTed before confirmation, the server's own error text reaches the user) rather than markup.

**~~The five named components are done.~~** `vault-file-list` (selection, bulk actions), `part-form-dialog` (validation), `add-item-dialog` (quantity maths), `approval-timeline` (state rendering), `mention-input` (parsing) all have suites. Four things the next person should know:

- **jsdom applies no CSS**, so `vault-file-list` renders both the `md:hidden` card view and the `hidden md:block` table. Scope queries with `within(screen.getByRole("table"))` or every `getByText` is ambiguous.
- **base-ui menus and dialogs portal a tick late.** `findAllByRole("menuitem")` after clicking the trigger; the synchronous `getAllByRole` finds nothing and reads like the menu is broken.
- **Two dialogs had no `htmlFor`/`id` on their labels**, so `getByLabelText` could not reach a single field. Both now pair them, matching `import-bom-dialog.tsx`. Check this first when a form test cannot find its inputs — the fix belongs in the component, not the query.
- **Writing these found two defects**, both fixed in the same commit: `verifyPassword` accepted any password against a malformed stored hash, and `mention-input` let a queued search re-open a dropdown the user had just dismissed. Neither was reachable through the paths the old tests covered.

Remaining stateful components are lower-value; take them opportunistically when touching one. Skip presentational primitives.

`vault-toolbar.test.tsx` was taken that way, when the breadcrumb trail was redesigned (2026-09-15). It pins the trail's shape (vault icon, folded levels in a menu, parent, current folder as the heading) and that ancestor crumbs are real links: a plain click navigates in place, a modified click is left to the browser. One gotcha from it: a click on an `<a href>` that nothing `preventDefault`s makes jsdom log "Not implemented: navigation to another Document". It is a message, not a failure, but the test that deliberately declines the click adds its own `preventDefault` listener to keep the run quiet.

`item-source-cell.test.tsx` is a useful third pattern alongside the other two: the component is trivial to render but encodes a precedence rule (sub-assembly before part before file) whose breakage is invisible — it sent every sub-assembly line to the parts list for a day. Small pure-decision components inside big files are worth exporting purely so the decision can be pinned. → [`../decisions/testing-strategy.md`](../decisions/testing-strategy.md)

`entity-thumbnail.test.tsx` is the fourth, and shows where the line sits on a shared primitive: the tile itself is not tested, only the two decisions inside `ThumbnailPicker` — a disabled picker renders no control at all, and re-picking the same file still fires (the input's value is cleared for exactly that reason, and re-uploading after a failure is what breaks without it).

`use-vault-contents.test.tsx` and `use-realtime-echo-guard.test.tsx` are the
fifth and sixth, and are **hook** tests rather than component tests — note they
must be named `.test.tsx`, because `vitest.config.ts` runs `.test.ts` in node
and `renderHook` needs jsdom. Both pin rollback behaviour that is invisible
until it is wrong: an optimistic edit restores only its own row (so a
concurrent edit or a realtime refresh that landed in between survives), and a
`removeFile` rollback does not re-insert a row a refresh already brought back.

`approvals/page.test.tsx` and `eco-approval-tab.test.tsx` (2026-09-14) pin two
things the approval engine now returns that the UI used to drop: a decision's
`warning` — an approved request whose file did not move must say so — and the
`NOT_NEEDED` seat status, which the ECO tab rendered as "Pending".

`search-palette.test.tsx` (2026-12-16) drives the ⌘K palette with real keys.
Two gotchas: the palette highlights the typed term in a `<mark>`, so a row's
title is split across elements and `findByText` misses it; match on
`findByRole("option", { name })` instead. And cmdk listens for keys on its
root, so a control inside it (the kind tabs) has to stop the keys it handles
itself, or Enter on a tab also opens the selected result.

`use-close-on-back.test.tsx` (2026-12-18) is another hook test, for the sheet's
"back closes the panel" history entry. It runs against jsdom's real history,
whose `back()` does fire `popstate` (asynchronously, so `waitFor` the close).
Spy on `history.back` only in the tests that must not traverse. A spy created
inside the hook under test is a new `vi.fn()` each render, so count calls with
one declared outside it.

### 5. Split the oversized files

`file-detail-panel.tsx` (~1050 lines) and `search/page.tsx` (~960). Both are doing several jobs. The `src/features/` move they were going to ride along with is cancelled (item 3). [`production-readiness.md`](production-readiness.md) item 8 split the search page on 2026-12-14 and tracks the detail panel.

### 6. Lift the `eslint-plugin-react-hooks` pin

`package.json` overrides the plugin to 7.0.1. `eslint-config-next` 16.5 brings
7.1.1, which reports 20 errors 7.0.1 did not: 17 places that call `setState`
synchronously in an effect (mostly resetting state when a query changes, or
copying fetched settings into form state), a ref read during render in
`use-fetch.ts`, and in `boms-view.tsx` a variable used before its declaration
and a memo the compiler could not preserve. The
pin landed with the Next 16.5 upgrade on 2026-12-16 so that bump did not rewrite
effects in files other sessions were editing. To finish: delete the override,
`npm install`, run `npx eslint`, and fix each site by deriving the value during
render or resetting with a `key`, not by silencing the rule.

---

## Product gaps found along the way

Not refactors — real missing behaviour, worth their own tickets.

**~~No trash / undelete.~~ Done** (migration 042 + `GET /api/files/deleted` + `POST /api/files/[fileId]/undelete` + the `trash` flat view). Recovering a file no longer needs database access. Three things the next person should know:

- It is **files only**. Folders have no `deletedAt` column, so deleting a folder is still one-way — the delete dialog now says so for folders and promises the trash for files. Extending soft-delete to folders is its own piece of work, and needs a decision about what happens to the files inside.
- Migration 042 made `files_tenantId_folderId_name_key` **partial** on `deletedAt IS NULL`. That fixed a live bug (a deleted file kept reserving its name, so re-uploading the same filename failed with "already exists" about an invisible file) and introduced the collision undelete now returns a 409 for.
- **~~Retention.~~ Settled and built 2026-08-06: nothing is ever destroyed on a timer.** No auto-purge, no 90-day window. Reasoning in [`../decisions/retention-and-formats.md`](../decisions/retention-and-formats.md) — this is the BOM of record, the trash exists precisely so recovery does not need database access, and a timer that quietly destroys evidence is that failure in slower motion. Storage growing is the accepted cost.

  **The 200-row cap is gone**, replaced by offset paging with an exact total. That cap was the real bug: past 200 deletions the oldest rows stayed in the database and vanished from the UI — invisible, un-restorable and un-deletable through any supported route.

  **`DELETE /api/files/[fileId]/purge`** destroys one named file for good, gated on the new `FILE_PURGE` permission. Four things the next person should know:

  - **`FILE_PURGE` is deliberately absent from `DEFAULT_ROLES`.** Admin holds it through `"*"`; Manager holds `FILE_DELETE` and does not get this. That is why no backfill migration was needed — see [`../decisions/system-roles.md`](../decisions/system-roles.md) for when one is.
  - **~~Storage is removed before any row.~~ Reversed 2026-09-14: referenced files are refused, and the database goes first.** Storage-first destroyed the contents of any file an ECO listed, because `eco_items_fileId_fkey` is RESTRICT and refused the row delete only after the blobs were gone. A file an ECO lists or released is now refused before anything is touched; the `files` row goes in one cascading statement, then storage. A storage failure after that orphans blobs (logged, keys on the audit row) rather than losing data. See [`../decisions/retention-and-formats.md`](../decisions/retention-and-formats.md).
  - **A live file cannot be purged.** `loadDeletedFile` resolves only rows with `deletedAt` set, so destruction is always two separate decisions.
  - **The audit row outlives the file.** Append-only and untouched by the route, so what existed and who destroyed it survives. A permanent deletion that erased its own evidence would be worse than none.

  Still open: **folders are still hard-deleted** and have no `deletedAt`, so none of the above applies to them.

**~~No confirm on multi-file delete.~~ Already fixed** before this plan was written — `showBulkDeleteConfirm` gates it and `VaultDialogs` renders the AlertDialog. The plan was stale on this point. Its copy claimed the delete was permanent, which is now corrected.

**SolidWorks files can never render in 3D.** `.SLDPRT`/`.SLDDRW` are proprietary OLE binaries; occt-import-js is OpenCascade and reads neutral formats only (`step`, `stp`, `iges`, `igs`, `stl`, `obj`). Only the embedded 2D preview bitmap can be extracted.

**~~Settled 2026-08-06: prompt, do not enforce.~~ Built 2026-08-06.** Selecting a SolidWorks file in the upload dialog now shows a non-blocking notice that it will not preview in 3D and that a STEP export alongside it fixes that. Enforcing — refusing check-in without a STEP — was rejected because the friction lands mid-task, and the first person in a hurry attaches a stale STEP, which is worse than none since it looks current. See [`../decisions/retention-and-formats.md`](../decisions/retention-and-formats.md).

The decision is on the selected file's extension only, not on whether a sibling export already exists: the dialog takes one file at a time and holds no folder listing. So uploading the STEP second shows the notice on the first file. That is the right way round to be wrong — a redundant nudge is ignorable, a missing one leaves a file nobody can open.

**~~Folder rename leaves descendant paths stale.~~ Fixed 2026-12-17.**
`PUT /api/folders/[folderId]` now rebuilds the path of every folder below the
renamed one from names and parent links (`src/lib/folder-paths.ts`). No
backfill was run: a path left stale by a rename before the fix is repaired the
next time a folder above it is renamed. Storing `path` at all is still the
open question; deriving it at read time would retire this class of bug.

---

## Conventions worth re-reading before you start

- Every route is wrapped, and the `db` you get is already tenant-scoped → [`../decisions/api-route-contract.md`](../decisions/api-route-contract.md)
- Every new table gets RLS in the migration that creates it → [`../decisions/rls-new-tables.md`](../decisions/rls-new-tables.md)
- Migrations are hand-applied and the files are not a ledger → [`../decisions/hand-applied-migrations.md`](../decisions/hand-applied-migrations.md)
- Tokens only; `/admin/kitchen-sink` (dev only) shows every primitive → [`../decisions/design-tokens.md`](../decisions/design-tokens.md)
