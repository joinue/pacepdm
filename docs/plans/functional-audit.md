# Functional audit — what was broken, and what it says about the codebase

**Started:** 2026-08-05 · **Last updated:** 2026-12-17 · **Status:** items 1, 2 and 4–6 closed; item 3 open by nature; second pass items A–G fixed; third pass Stages 1–2 done (Stage 2 not yet verified in a browser); Stage 3 in progress (CHG-1 to CHG-4, AUD-1 to AUD-5 done)

<!-- plan-metrics
unchecked-delete: 0
unchecked-insert: 0
unchecked-update: 0
released-version-readers: 16
part-package-released-version: 1
history-routes: 5-->

A workflow-by-workflow audit against the **live database**, not against the
migration files or the tests. Prompted by `eco_items.bomId`: the column, the
FK, the index, the picker and the API all existed and agreed with each other,
and every insert had still been rejected for a day by a CHECK constraint
nobody re-read.

Seven findings across twelve areas. Every one was invisible to
`npm run check`.

**Read this before adding features.** Five of the seven were governance or
correctness holes — in the change-control story this product exists for, or in
who is allowed to weaken it.

---

## What was found

### 1. `POST /api/boms/[bomId]/revise` failed on every call with an ECO

Three faults stacked, each hidden behind the one in front:

1. Stale two-column CHECK rejecting BOM-only `eco_items` rows (23514)
2. Wrote `eco_items.createdAt` — no such column (PGRST204)
3. Omitted `changeType` — NOT NULL, no default (23502)

All three surfaced through the same branch, which was written for "the user
typed a bad ECO id" and returns a soft `warning` in the response body rather
than throwing. A hard schema rejection read as a mild note.

Fixed in migrations 049 and the route. **The branch now logs an error too** —
that is the general lesson, below.

### 2. `ECO_APPROVE` was never enforced

Defined in `PERMISSION_INFO`, granted to Admin and Manager in
`DEFAULT_ROLES`, asserted in `permissions.test.ts`, read by nothing.

On its own a dead constant. What made it matter: `findWorkflowForTrigger`
falls through to a **direct status update** when no workflow is assigned, and
no tenant is seeded with an ECO workflow — the assignment created at tenant
creation carries a `transitionId` and a null `ecoTrigger`, so it covers a file
transition. The gate was not unenforced, it was absent.

One Engineer could take an ECO `DRAFT → SUBMITTED → IN_REVIEW → APPROVED`
alone and implement it, which releases parts, freezes files and releases the
BOM revisions it carries.

Entering `APPROVED` or `REJECTED` now requires the permission.

### 3. Releasing a BOM needed only `file.edit`

`DRAFT → IN_REVIEW → APPROVED → RELEASED` was three PUTs from anyone who
could rename the thing. The two middle states were decoration.

The argument is not about BOMs, it is the asymmetry: in the same tenant a
_drawing_ cannot reach Released without a workflow and a member of the
Approvers group signing it. The bill of materials that drives purchasing
needed less than the drawing did.

`RELEASED` and `OBSOLETE` now require `ECO_APPROVE`, matching the ECO split.

**Findings 2 and 3 compound.** There were two independent unreviewed paths to
releasing the BOM of record, and migration 049's justification for releasing
a BOM straight from DRAFT — "the ECO's approval is the review" — rested on the
other one being enforced. It was not.

### 4. `ALL` and `MAJORITY` approval modes deadlocked permanently

A decision row records exactly one decider; `startWorkflow` created one row
per **step** regardless of mode. The first approver claimed it, the
"everyone approved" test could never see a second decider, and no one else
could act because the row was no longer `PENDING`. The request sat `PENDING`
with no exit but a recall, and the entity stayed stuck pre-transition.

ALL broke at ≥2 members, MAJORITY at ≥3. Both are offered in
Admin → Workflows with descriptions promising what could not happen.

The previous code carried three comments talking itself through the problem
(`"Actually, in ALL mode with a single decision row…"`, `"Let's track it
differently"`, `"For now"`) and then did not solve it.

Steps in those modes now get one row per group member.

### 5. A failed folder delete reported success and wrote a false audit row

`files_folderId_fkey` is `ON DELETE RESTRICT`, and the emptiness check
filtered `deletedAt IS NULL` — so a folder holding only trashed files looked
empty. Postgres refused the delete. The route discarded the error, returned
`{ success: true }`, and wrote a `folder.delete` audit entry.

The audit log is what the compliance story rests on. A false entry in it is
worse than the failed delete.

### 6. Inviting a user had no privilege ceiling

`permissionsExceedingActor` is the guard that stops anyone handing out a role
more powerful than their own. `users/[userId]` called it on role _changes_.
`users/invite` assigns a role too — to a user who does not exist yet — and did
not. Neither did `admin/sso`, where `jitRoleId` is the role every future SSO
user from a domain is provisioned into.

The invite gap was reachable on the seeded roles rather than only in theory:
`ADMIN_USERS` gates the route, and **Manager holds `ADMIN_USERS` without
holding `*`**. A Manager could invite an address they control as an Admin and
return through the front door with permissions nobody granted them.

The SSO gap needs a custom role carrying `ADMIN_SETTINGS` and less than
everything else — not the seeded set, but an ordinary thing for a tenant to
want.

Both now call the guard. The pattern is the same as finding 2: **a rule
applied to one of two paths that need it.**

### 7. A comma in a search term returned a 500

`.or()` is the one Supabase builder that takes a raw PostgREST filter
_string_, so an interpolated term is parsed as syntax rather than treated as a
value. `or=(name.ilike.*M6, 20mm*)` reads the comma as the separator between
two conditions, the remainder fails to parse, and PGRST100 surfaces as a 500.

Part descriptions routinely contain commas. Five call sites in
`/api/search`, plus `/api/parts` and `/api/parts/export`.

**Checked against the live database before assuming the worst**, because this
looks like injection: a `)` does _not_ escape the `or=(...)` group, and no
term reaches another tenant's rows — the tenant filter is a separate `.eq()`
that PostgREST ANDs with the group. Robustness, not isolation.

Fixed with `ilikeContains` in `src/lib/validation.ts`, which quotes and
escapes rather than stripping, so a term containing a comma still searches for
that term. `/api/releases` originally stripped `,()`; it now uses the helper
too, because the stripping version silently searched for something else.

---

## What this says about the codebase

Three patterns, each of which produced more than one finding:

**A deliberately-soft error path needs something that notices when it stops
being rare.** Finding 1 hid three hard schema faults for a day inside a
branch designed to absorb one specific user error. The fix is not to make it
throw — the original reasoning was sound — it is to log.

**A permission that is granted but never read is worse than no permission.**
Finding 2 looked enforced from `DEFAULT_ROLES`, from `PERMISSION_INFO`, and
from the tests. Now guarded by the `unenforced-permission` lint rule.

**Unresolved narration in shipped code is a defect marker.** Finding 4's
author wrote down that they had not solved the problem, in the function, and
it shipped.

**A rule applied to one of two paths is the most common shape here.** Findings
2 and 6 are both this: the guard existed, was correct, and covered one caller.
When you add a guard, grep for every route that does the same _act_, not the
same _thing_.

It has since happened twice more, which promotes it from a pattern to the
thing to check first. Self-approval needed the same guard on the approval
engine _and_ the direct ECO path (item 4). And the revision fix reached one of
**three** copies of the same reopen — see item 6. In every case the fix was
written at the call site the bug was found in, and no one looked for the
others. Neither the tests nor the linters can see this: each path is
individually correct-looking, and the one that was fixed proves the rule
exists.

---

## Guards added

| Guard                             | Catches                                                                 |
| --------------------------------- | ----------------------------------------------------------------------- |
| `npm run probe:schema`            | columns, NOT NULL, tables and RPCs that disagree with the live database |
| `unchecked-delete` lint rule      | a discarded `delete()` result — finding 5's shape                       |
| `unchecked-insert` lint rule      | a discarded `insert()` result — the QuickBooks vendor bug's shape       |
| `unchecked-update` lint rule      | a discarded `update()` result — the row silently keeps its old value    |
| `unenforced-permission` lint rule | a permission granted and described but never read — finding 2's shape   |
| `status-flows.test.ts`            | the SQL and TypeScript copies of the ECO-release rule drifting          |

`probe:schema` deliberately never writes. An intermediate version confirmed
findings by posting a row that omitted the column under test, assuming a
bogus foreign key would always reject it — true for child tables, false for
root ones. It inserted a junk row into the production `tenants` table, which
was caught by a guard and removed. **A read-only audit that can write under
some inputs is not read-only.**

---

## What is left

### ~~1. Burn down `unchecked-delete` — 20 sites~~ Done 2026-08-06

All 20 now bind `{ error }` and refuse before the audit row: a 409 carrying
the database's own message on the unwrapped routes, `conflict(...)` on the two
that are already on `withTenant`.

The original note said most were on CASCADE tables or pre-checked. Reading
them, four had a real gap the pre-check could not cover, and they are the ones
worth remembering:

- **`lifecycle/[lifecycleId]/states`** checks that no _file_ sits in the state,
  but a transition referencing it also pins it. Nothing else would have caught
  that.
- **`lifecycle/[lifecycleId]`** deletes transitions, states and the lifecycle
  in sequence. A failure partway used to report success, leaving a lifecycle
  with no states — which renders as an empty dropdown rather than as an error.
- **`workflows/[workflowId]` archive** drops the assignments so the workflow
  stops firing. Discarding that error reported "archived" while it went on
  triggering on every transition.
- **`workflows/[workflowId]/steps`** re-orders the remaining steps immediately
  after the delete, so a failed delete meant re-ordering around a step that was
  still there.

The lint rule stays; the ratchet is what stops the next one.

### ~~2. Turn the dead-permission scan into a lint rule~~ Done 2026-08-06

`unenforced-permission` in `scripts/lint-conventions.mjs`. It parses
`PERMISSIONS` and fails on any entry no server-side file reads, by constant or
by bare string value, reporting against the declaration line.

It could not be a per-file rule — a permission and its enforcement are never in
the same file — so it runs once over the whole scan.

Two things it deliberately does:

- **Server components count.** This is the trap the earlier scan fell into:
  classifying by directory reported `audit.view` as unenforced when its gate is
  a check in `audit-log/page.tsx` that runs before any query. (Since
  2026-12-16 the page reads through `GET /api/audit-log`, which declares the
  same permission.) Verified by disabling that branch — `AUDIT_VIEW` immediately
  false-positives, so the branch is load-bearing rather than defensive.
- **Client components do not count.** `usePermissions().can(...)` hides
  buttons, which is an affordance and not a control. A permission enforced only
  there is precisely the hole this rule exists to find, so counting it would
  defeat the rule.

Currently zero violations. Verified it can fail by adding a throwaway
permission and watching it fire at the right line — a rule that cannot fail
proves nothing.

### 3. Audit what this pass did not reach

Covered: file lifecycle, ECO, BOM, approvals engine, folders/ACLs/trash,
SSO/JIT provisioning, and cron authentication.

`withCron` came through clean — constant-time bearer compare, and a missing
`CRON_SECRET` is a 401 rather than a skipped check. SSO/JIT itself is careful:
domains must be `status='active'`, the adoption path rewrites `authUserId` on
the existing row so history stays attached, and races resolve through
`ON CONFLICT`. Finding 6 is in the admin route that configures it, not the
provisioning.

Also covered, on a second pass: parts, vendors, search, metadata fields,
saved searches, and notification delivery. Finding 7 came out of search;
everything else there held up:

- **Metadata fields and vendors** — wrapped, gated on the permission their
  screen implies.
- **Saved searches** — tenant-scoped through the wrapper, and a shared search
  is visible tenant-wide but deletable only by its author.
- **Notification delivery** — `notify` filters the actor out so nobody is told
  about their own action, and the email path honours per-type opt-out and
  skips inactive users.
- **Part deletion** — refuses while the part is used in any BOM item, and
  `eco_items.partId` is RESTRICT behind that.
- **Plain `.ilike()` / `.eq()` calls** — the value is a separate argument that
  Supabase escapes, so only `.or()` ever needed this.

Nothing is now entirely unwalked, but the coverage is uneven: this pass read
routes and schema rather than exercising flows against real data. Anything
depending on volume, concurrency, or a populated vault is still unproven.

**This is the one item in this plan still open, and it is open by nature.**
Items 1, 2 and 4 are closed. This one cannot be finished by reading — it needs
flows exercised against a populated vault, which means it stays open until the
item master is imported and real BOMs are in use. Do not mark it done on the
strength of another code read.

Two findings since, both of which support the point that reading is not enough:

- **The BOM rollup ignored every cost in the parts library.** It read
  `bom_items.unitCost` and had no fallback to the part at all, so a priced part
  contributed zero to every total it appeared in. Found while adding
  `estimatedCost`, not by auditing — it looks entirely correct in the source.
  Fixed 2026-08-06.
- **The trash listing hid its own contents past 200 rows.** A flat cap with no
  paging, so the oldest deletions stayed in the database and vanished from the
  UI. Also invisible to a code read; it only shows up with volume. Fixed
  2026-08-06.

- **The QuickBooks importer never linked a single vendor.** It wrote
  `part_vendors.vendorName` and omitted `vendorId`, NOT NULL behind a RESTRICT
  FK since migration 009, so every insert was rejected with 23502 — and the
  result was never bound, so the row still counted as `updated`. Fixed
  2026-08-07; details in
  [`cad-erp-integration.md`](cad-erp-integration.md#sequencing).

Both of the first two are the shape this item is about: correct-looking code
whose defect only appears once there is data in it. **The third is a different
and more encouraging shape** — `npm run probe:schema`, the guard this plan
added, found it by name without anyone auditing anything. Two lessons carried
forward:

- **A discarded write result is the common factor across four findings now**
  (1, 5, the `unchecked-delete` burn-down, and this one). ~~An unbound
  `insert()` is the same defect and is not yet linted.~~ **`unchecked-insert`
  added and burned down 2026-08-07 — see [item 5](#5-burn-down-unchecked-insert--23-sites-done-2026-08-07).**
- **A mock that accepts any object turns a test into decoration.** The test
  asserting the vendor link was written against the shape the code produced,
  not the shape the database requires, so it passed for as long as the bug
  existed. Its mock now enforces the NOT NULL columns.

### ~~5. Burn down `unchecked-insert` — 23 sites~~ Done 2026-08-07

The sibling of `unchecked-delete`, added after the QuickBooks importer turned
out to have never linked a vendor. Same ratchet, same rule shape. All 23 sites
now bind the result — but **not all the same way**, and the split is the part
worth keeping:

**Refuse the request** where the missing row makes what follows wrong.

- **`file_versions` × 4** (`files`, `checkin`, `upload-version`, `restore`).
  Each inserted the version row and then bumped `files.currentVersion`, which
  is what every read resolves the current blob through. A discarded failure
  aimed the vault at a version row that was never written. All four now stop
  before the bump, which leaves the file whole and the upload retryable. The
  initial-upload case additionally deletes the file row it had already
  committed, since a file at `currentVersion: 1` with no version row shows in
  the vault and can never be opened.
- **`approval_decisions`** in `startWorkflow`. A request with fewer decision
  rows than the step has seats can never satisfy ALL or MAJORITY — which is
  finding 4, arrived at from a different direction. Now returns
  `{ success: false }` naming the seat, and a test pins it.
- **`metadata_values`**. Reported `{ success: true }` over a value the user
  watches vanish on their next refresh. Now collects every field that failed
  and names them, rather than abandoning the loop at the first.
- **Tenant creation × 12.** The whole signup sequence. Each step feeds the
  next — the Admin references a role, the transitions reference the states,
  the assignment references the group and the workflow — so a discarded
  failure produced a workspace that looked created and was not. They run
  through a local `setupStep` helper that names the step in its message, and
  a failure now **deletes the tenant row**, which cascades the partial
  workspace away and frees the slug so the caller can retry. Without that,
  signup failing halfway left someone outside a workspace that half existed.

**Log and carry on** where the row records something that already happened, so
throwing would fail a request that succeeded.

- `logAudit`, `notify`, `addHistory`, mentions, share-token access. This is
  finding 1's lesson applied: the fix for a deliberately-soft path is not to
  make it throw, it is to make it noticeable.
- `notify` additionally skips its email loop when the rows did not land —
  `sendNotificationEmail` writes back onto a notification row that would not
  exist.

One of these was worse than a plain discarded result. **`logShareAccess`
already had a try/catch that logged**, and it had never once fired: PostgREST
_returns_ a rejected write rather than throwing, so a refused insert walked
straight past the handler. An error path that cannot be reached reads as
coverage, which is how it survived review.

Verified the rule can fail by adding a throwaway unchecked insert and watching
it fire at the right line.

### ~~6. Burn down `unchecked-update` — 49 sites~~ Done 2026-08-07

The third and last of the set. Same rule shape, and by far the biggest — 49
sites across 28 files, more than `delete` and `insert` combined.

It is also the quietest of the three. A rejected delete leaves data that
should be gone; a rejected insert leaves a gap. A rejected **update** leaves a
row that already existed and still reads perfectly well — the only symptom is
that it holds the value it held before. Nothing is missing, so nothing looks
wrong.

Four shapes came out of it:

- **The approval engine, 13 sites.** The largest cluster and the worst
  consequences: a request that reports approved and stays PENDING, a next step
  reported active while every seat on it is still WAITING and nobody can act,
  a recall that leaves its approvals open. They run through a local `applied`
  helper that names what did not happen. The two writes that actually move
  the entity — the file transition and the ECO status, both in
  `handleRequestCompletion` — are a deliberate exception: they return a
  **warning** rather than an error, because by then the approval genuinely is
  complete and telling the approver it failed would be false. What failed is
  the effect, and an approved request whose file never moved looks identical
  to one that did.
- **Exclusive-flag clears, 6 sites** (default lifecycle ×2, initial state ×2,
  primary vendor, primary file). All of the form "unset the other one, then
  set this one". No constraint enforces any of these, so a discarded failure
  leaves two defaults and the winner depends on row order.
- **State transitions**, in `files/[fileId]/transition`, `bulk-transition`,
  `ecos/[ecoId]`, and the checkout releases in `users/[userId]`. All now
  refuse before the audit row, which is finding 5's lesson on the update side:
  a false audit entry is worse than the failed write.
- **Log-like write-backs** (email delivery status, notification read flags,
  share access counts) — logged, never fatal.

One left deliberately unbound, with an allow-comment: the last-resort
`thumbnailAttemptedAt` stamp inside the handler for the failure it is
reacting to. A second warning there would say nothing the first did not.

**This burn-down found a live bug, which is the argument for doing it by hand
rather than mechanically.** See below.

## The revision fix had reached one of three paths

`src/lib/revision.ts` exists because `String.fromCharCode(rev.charCodeAt(0) + 1)`
corrupted rather than failed — Z became `[`, R2 became `S`, written straight
into the field a release is identified by. [`change-control.md`](change-control.md)
records that as fixed.

It was fixed in `POST /api/files/[fileId]/transition`. Reading the update
sites turned up **two more copies still running the old arithmetic**:

- `approval-engine.ts` — the same reopen, when the transition requires
  approval. So a released file reopened directly got the right revision and
  one reopened through a workflow did not.
- `files/bulk-transition` — the same reopen, in bulk.

Both now use `nextRevision`. They cannot refuse identically: the route returns
409 and stops, the bulk loop skips that file with a per-file reason, and the
approval path has nothing left to decline — the approval already happened — so
it thaws the file, leaves the revision alone, and returns a warning naming it.

This is the plan's own headline pattern for the fourth time: **a rule applied
to one of the paths that need it** (findings 2 and 6, self-approval, and now
this). The existing test covered A → B, which both the old and new code get
right, so it never fired. The new tests use R2 and Z.

### ~~4. Self-approval is still permitted~~ Settled and built 2026-08-06

Permitted by default, with a tenant setting (`blockSelfApproval`) an admin can
turn on under Admin → Settings → Change Control. Reasoning in
[`../decisions/self-approval.md`](../decisions/self-approval.md).

Enforced in [`src/lib/self-approval.ts`](../../src/lib/self-approval.ts), called
from **both** decision paths — the approval engine and the direct ECO status
update. The second is the one that matters: no tenant is seeded with an ECO
workflow, so `findWorkflowForTrigger` falls through and almost every ECO is
decided without the engine ever running. Gating only the engine would have left
the setting looking enforced and doing nothing, which is this plan's finding 2
happening a second time.

---

## Second pass — first week of production use (2026-09-14)

A workflow-by-workflow read of vault, ECOs and approvals, BOMs, parts and
imports, and users and roles, done as the tenant started entering real data.
`npm run check` and `next build` were green on main throughout; none of the
findings below were visible to either.

Fixed so far, in the order they landed:

### ~~A. Any member could write the first folder ACL~~ Fixed 2026-09-14

`canAdminFolder` returned true whenever the tenant had no ACL rows, and the
scope resolver lists every _unrestricted_ folder in `admin` just as it does in
`allowed`. The access route accepts folder-level admin in place of
`FOLDER_MANAGE_ACCESS`, so in a fresh tenant — every tenant, until someone
configures access — a Viewer could add rows to any folder. One ALLOW on the
root restricts the whole vault to whoever it names.

Folder-level admin now requires an explicit ADMIN grant on a restricted folder.
Managing access on an unrestricted folder is `FOLDER_MANAGE_ACCESS` only. The
predicate is the only thing that changed, so it holds for the access route
whether or not it has been moved onto `withTenant` yet.

### ~~B. Re-importing parts erased what the sheet left out~~ Fixed 2026-09-14

The generic CSV path of `POST /api/parts/import` built every absent column as
null and wrote the whole row on update, with category defaulting to
`MANUFACTURED`. A three-column sheet — the bulk category fix
[`cad-erp-integration.md`](cad-erp-integration.md) recommends — wiped
descriptions, materials, weights, costs and notes library-wide, and reported
every row as `updated`.

Two volume faults sat behind it. The existing-part lookup was one `.in()` over
every part number, capped at 1,000 rows with its error discarded, so re-importing
a larger sheet sent the overflow down the insert path to fail on the unique
index. And the QuickBooks path paged with `.range()` and no `.order()`, which
is not stable between requests.

An update now writes only cells with a value; the lookup is chunked and throws;
a part number repeated in one file updates the row inserted above it; the
QuickBooks pages are ordered. The test mock now caps at 1,000 rows, enforces
the unique index and reverses unordered reads — a mock that does none of that is
why none of this was caught.

### ~~C. A file could change under review, and purge destroyed what it could not delete~~ Fixed 2026-09-14

Checkout, check-in and upload-version never looked for a pending approval. A
version checked in mid-review was what the approval released, and a checkout
still open when the last decision landed left the file frozen _and_ checked out
— which check-in, transition, delete and upload-version all refuse, so only SQL
could free it. Checkout, check-in with a file, upload-version, restore,
metadata, thumbnail and rename now refuse while a request on the file is
`PENDING` ([`src/lib/pending-approval.ts`](../../src/lib/pending-approval.ts)).
Undoing a checkout is allowed on a frozen file, so files already stuck can be
unlocked from the UI.

Purge removed storage and version rows before the file row, and
`eco_items_fileId_fkey` is RESTRICT: a file that had been on an ECO lost its
contents and then failed to delete, leaving a release manifest pointing at
nothing. Purge now refuses a file an ECO lists or released, and deletes the row
before the blobs.

### ~~D. An approved ECO's BOM could still change before it shipped~~ Fixed 2026-09-14

The items route blocked edits only on RELEASED and OBSOLETE, implementing needs
only `ECO_EDIT`, and `implement_eco` releases a carried BOM straight from DRAFT.
So an Engineer could edit a BOM after its ECO was approved and implement the
edits into release. Revise linked a new revision to any `ecoId` with no tenant
or status check — the comment cited the FK, which proves existence, not
ownership. And the relink repair rewrote lines on released and superseded BOMs.

Now one helper, [`src/lib/bom-lock.ts`](../../src/lib/bom-lock.ts), answers
"is this BOM's content locked" for the items, relink and header routes; see
[`change-control.md`](change-control.md) item 1 for the ECO states it uses. The
header route applies only the ECO lock, keeping the manual correction on issued
BOMs that item 5 there records as deliberate.

Same pass, same route: **a BOM line could name another tenant's part or file.**
The tenant-filtered lookup came back empty and the id was saved anyway, after
which `GET` returned that part's number, name, cost and a signed thumbnail URL.
Lines now refuse a `partId` or `fileId` that does not resolve in the caller's
tenant. Rows written before this need a one-off read-only query to find.

### ~~E. Invitation links landed on a login error~~ Fixed 2026-09-14

`users/invite` called `inviteUserByEmail` with `redirectTo` `/auth/callback`,
which reads only a PKCE `?code=`. Invites cannot use PKCE (auth-js says so), so
Supabase's default template signs the invitee in through a URL `#fragment` the
server route never sees, and they landed on `/login?error=missing_code`. It
worked only if someone had pointed the dashboard's invite template at
`/auth/confirm` — a setting the repo cannot show, and the invite route was never
changed to match when the recovery flow was.

The route now calls `generateLink` and sends the invitation itself through
Resend, linking to `/auth/confirm?token_hash=…&type=invite` — the same
click-to-verify page the recovery flow uses. No dashboard template or redirect
allowlist is involved. Supabase's mailer is the fallback only when
`RESEND_API_KEY`/`EMAIL_FROM` are unset, and logs that it is. The existing-account
lookup also searched only the first 50 auth users, case-sensitively; it now
pages through all of them.

**Verify after deploy:** invite an address you control; the button must link to
the app's `/auth/confirm`, not `supabase.co/auth/v1/verify`. Anyone invited
before this who could not get in needs removing and re-inviting.

### ~~F. ECO numbers came from a row count~~ Fixed 2026-09-14

`POST /api/ecos` numbered the next ECO `count + 1`, which assumes numbers run
1..count with no gaps. Two creates at once read the same count, and the loser's
23505 on `ecos_tenantId_ecoNumber_key` went to a handler that assumed every
unique violation was the idempotency key — a 500. Worse, any gap is permanent:
ECOs were hard-deleted until soft delete arrived (cf39805, 2026-04-17), so a
tenant that deleted one before then has `count + 1` equal to a number it
already holds, and **every** create collides.

The next number is now one past the highest ever issued, soft-deleted rows
included; a collision on the number index — told apart from the key index by
constraint name, never by key text — retries with the next free number. Part
AUTO numbers were already safe (a compare-and-swap counter on `tenants`).

To find a tenant wedged by this before deploy:
`select "tenantId", count(*), max(substring("ecoNumber" from '^ECO-(\d+)$')::int) from ecos group by 1 having count(*) <> max(substring("ecoNumber" from '^ECO-(\d+)$')::int)`.

### ~~G. A leftover approval seat could decide a finished request~~ Fixed 2026-09-14

Finding 4's fix gave ALL and MAJORITY steps one seat per member, and nothing
closed the seats a step resolved without. `processDecision` checked only that a
seat was `PENDING` — not that its request was, or that it was on the current
step — and took the next step from `currentStepOrder + 1`. So on a two-step
workflow whose first step was MAJORITY of three, the third member approving
after step 2 opened completed the request with step 2 undecided; rejecting after
completion wrote REJECTED onto the ECO, implemented or not.

Around it: resolving a request was a plain update, so two deciding votes could
both apply the outcome; completion applied a file transition without re-reading
the file, releasing and freezing one still checked out (the stuck-file half of
C); the ECO route let anyone move an ECO directly while its request was out; and
a workflow that failed to start left the ECO SUBMITTED behind a seatless PENDING
request.

Now: stale seats are refused, a resolved step's seats become `NOT_NEEDED`,
settling a step is a compare-and-swap, completion re-checks the file (not
deleted, not checked out, still in the from-state) and the ECO (still SUBMITTED
or IN_REVIEW) and returns a warning the Approvals page shows, the ECO route
refuses status changes while a request is `PENDING`, and a failed start reverts.
Typed effectivity is written at last — see
[`change-control.md`](change-control.md) item 3.

**Before deploy**, look for seatless requests an old failed start left behind —
they will now hold their ECO until recalled:
`select id, "entityId", title from approval_requests r where status = 'PENDING' and not exists (select 1 from approval_decisions d where d."requestId" = r.id and d.status = 'PENDING')`.

### Still open from the second pass

Found by the same read, triaged below the line for the first week. Each was
confirmed by reading the full path unless marked _plausible_. Take them in
roughly this order within an area.

**Users and roles**

- ~~**Removing a user on an active SSO domain does nothing.**~~ Fixed
  2026-12-16: removal is refused with "deactivate them instead", since an
  inactive row is never re-provisioned.
- ~~**Reactivating skips the one-active-workspace guard**~~ Fixed 2026-09-15 with
  the third pass's SEC-1, below.
- ~~A refused last-admin deactivation still releases that admin's checkouts~~
  Fixed 2026-12-16: the guard runs before anything changes.
- ~~No ceiling on reactivating, demoting or removing a more privileged user; no
  guard on stripping `*` from the last admin role.~~ Fixed 2026-12-16: the
  caller must hold every permission of the target's current role (users) or
  of the role being edited or deleted (roles), and `*` cannot leave a role
  while no active user holds another `*` role.
- ~~Any tenant can register an unverified SSO domain, and the unique index then
  blocks its real owner permanently.~~ Fixed 2026-12-16 (migration 085, live):
  only a verified claim holds the domain; verify refuses if another workspace
  holds one.
- ~~JIT adopts a row by email alone, not by provider.~~ Confirmed real and
  fixed 2026-12-16. Supabase's `samlacs.go` does not check an assertion's
  email against the provider's domains, so another workspace's IdP could
  assert `ceo@acme.com` and adopt that member's row. JIT now requires the
  identity to come from the domain's own `providerId` (`sso:<id>` on the
  Supabase user); password accounts on an SSO domain are not provisioned.
- Deactivated members still count as seats and still receive approval requests.
- ~~No "resend invite".~~ Done 2026-09-23, see the fourth pass. ~~The tenant
  duplicate-email check is case-sensitive.~~ Fixed 2026-09-15, and it was
  worse than listed: see SEC-1 below.

**Approvals and ECOs**

- `ECO_APPROVE` is not required on the engine path, and "self" means
  `requestedById` there but `createdById` on the direct path.
- ~~ALL steps count the requester as a seat, so with `blockSelfApproval` on they
  can never complete.~~ Fixed 2026-12-17: with the setting on, the requester
  gets no seat on ALL or MAJORITY steps, and is refused at submit when they are
  the group's only member. A request already out when the setting is turned on
  keeps its seats. One rejection vetoes a MAJORITY step.
- ~~Inbox and badge count seats rather than requests (five cards for an ALL group
  of five).~~ Fixed 2026-12-17 (`src/lib/approval-inbox.ts`): the inbox, its
  badge and the home page show one entry per request, and drop a step the
  caller has already voted on. The badge now reads two ids per open seat
  instead of a head count. Reminders ignore request status, notify the whole
  group once per seat, and are not reset on resubmit.
- ~~`implement_eco` (migration 049) bumps part revisions with `chr(ascii+1)`,
  onto reserved letters, and audits a skipped checked-out file as
  transitioned.~~ Fixed 2026-09-15 with CHG-3 (migration 056), below.
- A PUT that combines field edits with a status change drops the fields. ~~A
  REWORK request cannot be recalled.~~ Fixed 2026-09-15 with CHG-1, below.

**BOMs**

- ~~**CSV import into an existing BOM has never worked**~~ Fixed in `30b6f37`
  (`parsePostBody` picks the bulk schema whenever `items` is present).
- Deleting a BOM ignores use: a superseded revision can be deleted out from under
  its parents and history, and a BOM on an approved ECO can be deleted, which
  implement then skips silently. Child BOMs of a carried BOM are not locked.
- Four different cost figures for one BOM (items table, rollup, header, baseline),
  because the add-line dialog copies the part's cost into a permanent line
  override.
- Releasing a sub-assembly revision detaches it from its parent in the tree.
- ~~Where-used never reaches parent assemblies — it walks `boms.fileId`, which
  nothing sets.~~ Done 2026-12-16: the walk follows `boms.partId` and
  `bom_items.linkedBomId` (`src/lib/where-used.ts`).
- The build-list import cannot link to sub-assemblies that already exist, and has
  no cycle check. It also overwrites part revisions (an R3 part back to R2),
  writes no audit rows, and reads the file as UTF-8 where QuickBooks writes
  Windows-1252.
- Unpaged `bom_items` reads in `GET /api/boms`, relink and rollup — _plausible_
  truncation past 1,000 rows.
- Revision history dates come from `updatedAt`; revise is not atomic; the rollup
  panel goes stale after a quantity edit.

**Parts**

- ~~Under `costSource: LOCKED` every part edit is refused~~ Fixed in `a2c691b`
  (`unitCostWouldChange`); the generic import withholds `unitCost` when locked.
  Still open: a **new** part imported with `Lifecycle State` = Released is
  created Released without an ECO (updates already ignore the column). See
  "Next up" below.
- QuickBooks: a single candidate entry for the wrong revision is applied without
  a warning; a `0.00` cost is stored as 0 and hides `estimatedCost` in rollups.
- ~~`GET /api/parts` stops at 200 with no paging; export includes soft-deleted
  parts and truncates at 1,000.~~ Fixed in `3cf5f41` (Load more, with a total)
  and `4ff1acc` (export pages with `selectAll` and skips deleted parts).

**Vault**

- ~~A transition marked "requires approval" runs directly when no workflow is
  assigned, or when its workflow is inactive.~~ Fixed 2026-12-17: single and
  bulk transitions refuse with a 409 naming the fix, and
  `findWorkflowForTrigger` throws on a read error instead of reading it as
  "no workflow".
- ~~Folder rename does not rewrite descendants' `path`, so a zip of the renamed
  folder omits its subfolders and the old paths block new folders.~~ Fixed
  2026-12-17: a rename rebuilds every descendant's path from names and parent
  links (`src/lib/folder-paths.ts`), which also repairs paths stale from
  earlier renames under it. Not transactional: a path write that fails is
  logged and reported in the toast, and the next rename above it repairs it.
  Paths stale under folders nobody renames again stay stale; no backfill.
- Lifecycle states are matched by name: the state-delete check always counts 0,
  renaming a state strands its files, and upload hard-codes `WIP`.
- Folder zip and `GET /api/files` read versions unpaged — _plausible_ silent
  omissions at volume.
- Storage keys use the raw filename — _plausible_ refusal of non-ASCII and
  `#%[]{}~^`. Uploads go through a route handler — _plausible_ 4.5 MB ceiling on
  Vercel.
- ~~Two concurrent upload-versions pick the same number~~ Fixed in `13d5d7b`
  (the unique index's 23505 is handled and the file row moves by
  compare-and-set). Still open: checkout has no compare-and-set, and
  `file_versions.fileSize` is INTEGER. See "Next up" below.
- ~~`GET /api/share-tokens` lists links to files in folders the caller cannot
  see.~~ Fixed 2026-12-16: it runs the same `loadFile(…, "view")` as minting.
- ~~Custom metadata values cannot be cleared~~ Fixed 2026-12-18: the panel
  sends what changed, empty included, and the route deletes the value. Still
  open: the Rejected badge outlives a later release; a desktop drop uploads
  only the first file.

### Next up (planned 2026-12-16, revised after review 2026-12-17)

Re-checked against the code and the live schema. The items struck above were
already fixed; these three are what is left from that batch. An adversarial
pass on the first draft of this section corrected all three: the notes say
what changed, so nobody re-derives the draft's mistakes.

**1. ~~Two people can check out the same file at once.~~** Done
2026-12-17. The update carries `isCheckedOut = false` and `isFrozen = false`
and reads back with `maybeSingle()`; no row back is a 409 naming who holds the
file (or saying it was just released), an update error is a 500 saying nothing
changed, and the audit row is written only after the lock landed. Accepted
gap: the pending-approval refusal reads another table, so an approval
completing in the same instant can still slip between; closing that needs a
database function.

**2. `file_versions.fileSize` is INTEGER (max 2,147,483,647 bytes).** Live,
confirmed through PostgREST's OpenAPI. **Not reachable today**, which the
draft got wrong: it described a 2.5 GB upload failing at the end, but the
`vault` bucket has no limit of its own, so Supabase's project-wide upload
limit applies (50 MB unless raised; see Stage 1 above). The largest version
stored is 2.6 MB. The app's own 5 GB ceiling (`MAX_UPLOAD_SIZE_MB_CEILING`)
is not the binding limit.

- Do it before anyone raises the project limit past 2 GB, not before.
  Migration: `ALTER TABLE "file_versions" ALTER COLUMN "fileSize" TYPE
bigint;`. Re-running is a no-op. The column is not in any policy or view
  (the select policy uses `fileId`), so the change is allowed. It rewrites
  the table under an exclusive lock: small today. Test on local PostgreSQL
  first.
- No code change: PostgREST returns bigint as a JSON number, exact to 2^53,
  and the readers (`vault-zip.ts`, file list, preview) treat it as a number.

**3. ~~Part import writes any `Lifecycle State` text onto a new part.~~**
Done 2026-12-17. `canonicalPartState` (`parts-csv-import.ts`) accepts WIP,
Released and Obsolete in any capitalisation and stores the canonical
spelling; any other text fails the row with the accepted values named. The
`parts.import` audit row carries `importedStates`, the count of new parts per
non-WIP state. Importing a released library stays a deliberate escape hatch
(AUD-003 CHG-4, `part-lock.ts`); whether it should need more than
`FILE_EDIT` is the owner's call, unchanged. Help: "Parts from a spreadsheet".

Left: 2, insurance tied to raising the storage limit past 2 GB.

---

## Third pass — pre-rollout audit AUD-003 (2026-09-15)

Before the team starts using the product. Eight parallel reads covering route
authorization, auth and public surfaces, both halves of the list above,
releases and audit, admin configuration, frontend journeys, and operations.
The live database was **not** queried — the pass was blocked from production
reads — so everything that depends on it is marked for checking below. The
full report (85 findings, P0–P3, with a staged fix order and a day-one admin
checklist) was published privately to the owner; the headline order is kept
here so this file stays the place to look.

It re-traced all 60 parts of the "Still open" list above: 54 still open, 4
partly fixed, 1 downgraded (concurrent upload-versions fail loudly on the
unique index), 1 unreachable (`fileSize` INTEGER behind a 100 MB body limit).

### Stage 1 — before anyone logs in. Done in code 2026-09-15

- **SEC-1: any stranger could lock a user out of their workspace.** The invite
  route's "active elsewhere" check compared emails case-sensitively while the
  auth lookup lowercased, so inviting `Bob@Acme.com` added a second active
  membership to Bob's account, and `findTenantUser`'s `.single()` failed on
  two rows. Sign-up is open, so it needed only an address. The route now
  lowercases input, compares with `ilikeExact`, checks memberships by
  `authUserId` once the account is known, and maps 23505 to a 409.
  Reactivation got the same check. **Migration 054** adds a partial unique
  index — one active membership per account — and refuses to apply while any
  account already breaks the rule, naming them. Still open: an invite to an
  existing account that is _not_ active anywhere is not held for acceptance,
  so a stranger can pre-claim an address before your admin invites it. Since
  2026-09-23 that person is at least emailed that they were added, and an
  _unconfirmed_ pre-claim is simply re-invited (the token is reissued to the
  mailbox, which the stranger does not hold).
- **SEC-2:** `next` 16.3.0 → 16.3.5 (critical advisory), plus fflate, vitest
  and transitive updates. `npm audit` reports 0. npm 11.0.0's installer
  crashes on vitest's peer set (`reading 'edgesOut'`); `npx npm@11.6.2`
  resolves it.
- **OPS-1: ALL and MAJORITY steps with two or more members probably cannot
  start.** Migration 002 made `approval_decisions_requestId_groupId_key` a
  unique _index_; migration 006 tried `DROP CONSTRAINT IF EXISTS`, a no-op for
  an index. Finding 4's one-seat-per-member fix inserts rows that collide with
  it. **Migration 055** drops it. The same class as finding 1: a mocked
  database cannot see an index.
- **UI-1: no loose file could be added to an ECO.** The picker called
  `/api/files?q=`, which answers 400 without a folder, and swallowed the error
  into "No files found". Now `/api/search?type=files`, which also applies
  folder access.
- **VLT-3: downloads saved as `<ms>-<name>`**, breaking SolidWorks assembly
  references. Signed with `{ download: file.name }`; public shares get a
  separate `downloadUrl` so previews stay inline. The four client copies of
  fetch-then-`window.open` are now `downloadVaultFile`, which surfaces errors.
  One of them had opened the JSON route itself.
- **SEC-4:** the SSO page preselected Admin as the JIT role. No default now,
  and a warning on a full-access choice.
- **SEC-7:** `/auth/confirm` and `/auth/callback` accepted any `next`. Now
  `safeNextPath`. Its first version let `/..//evil.example` through — dot
  segments resolve to a same-origin path beginning `//` — and the test caught
  it.
- **SEC-5:** no security headers at all. Enforced: `frame-ancestors 'none'`,
  `X-Frame-Options`, `nosniff`, HSTS, `no-referrer` on `/share/*`. The full CSP
  ships as **Report-Only**: it has never run against the real app, and
  enforcing it blind could blank a PDF preview or the CAD viewer. Enforce it
  once a pass through vault, share, BOM and CAD pages shows a clean console.
- **OPS-3:** notification emails were started unawaited, so Vercel could
  freeze the instance before they went out, and all at once into Resend's
  2-a-second limit. Now `runAfterResponse` (Next's `after`), one at a time,
  with a 429 retry. Links fall back from `APP_URL` to `NEXT_PUBLIC_APP_URL`.
- **OPS-4:** Playwright ran against `next dev`, whose `.env.local` is
  production. `e2e/global-setup.ts` now refuses to run unless
  `E2E_SUPABASE_PROJECT` names the project and a local app is configured for
  it. **Decided 2026-09-15: no separate Supabase project.** The suite runs
  against production, so the `E2E_EMAIL` account must be the Admin of a
  workspace used only for testing; tenant isolation keeps what the suite
  creates out of the team's. The invite test used to email
  `qa+invite@example.com` through the production sending domain on every run;
  it now skips unless `E2E_INVITE_EMAIL_BASE` is an address someone controls.

**Deploying Stage 1:**

1. ~~Apply migrations 054 and 055.~~ Applied by the owner 2026-09-15.
2. ~~Confirm Auth's "Confirm email" is on (SEC-3).~~ Confirmed on, so SEC-3
   stays P1.
3. The `vault` bucket is private (checked 2026-09-15) and has no bucket-level
   size restriction, which means the project-wide upload limit in Storage
   settings applies — 50 MB unless raised. Raise it toward 100 MB (VLT-1);
   past that, Vercel's request limit is the ceiling until Stage 2.
4. After deploy: invite an address you control, capitalised differently from
   an existing member's, and confirm the 409; download a file and confirm it
   saves under its own name.

### Stage 2 — before loading the real vault. Done in code 2026-09-15

**The upload pipeline — done 2026-09-15.** VLT-1, VLT-4, VLT-6, and the
listing half of OPS-6.

- **Bytes no longer pass through a function.** Upload, check-in and "upload as
  new version" are each three steps: a prepare route checks what it can
  before any bytes move (permission, folder access, name, size, duplicate name,
  checkout, frozen, pending review) and returns a signed storage upload URL
  plus an HMAC-signed _grant_; the browser PUTs the file straight to storage
  with progress (XHR, because fetch cannot report upload progress); the commit
  route re-checks, confirms with `storage.info()` that the object arrived at
  the authorised size, and writes the rows. See `src/lib/vault-uploads.ts`.
  The grant names tenant, user, file id, key, name, size and purpose, so it
  cannot be replayed for another file, user, tenant or route. The 100 MB
  Vercel ceiling is gone; the storage project limit is now the only one, and
  the client names it when storage refuses.
- **Commits are retry-safe.** A retried commit returns the file or version it
  already created (recognised by file id, or by storage key for versions)
  instead of recording a duplicate or deleting its own object. A commit that
  loses a race refuses without damage: the file only moves if its version and
  checkout are exactly as loaded, and otherwise the version row just written is
  deleted again — which also closes VLT-7's cleared-checkout race and VLT-9's
  "retry collides forever" wedge on these paths.
- **Keys from ids.** `<tenant>/files/<fileId>/<uuid>` for content and
  `<tenant>/thumbnails/files/<fileId>-<uuid>.<ext>` for thumbnails (the
  regenerate and manual-set routes too). Names are display values only; a name
  is refused only for `/`, `\`, dot segments or control characters.
- **Thumbnails after the response.** Extraction runs through
  `runAfterResponse`, skips files over 200 MB or of types the extractor cannot
  read, stamps `thumbnailAttemptedAt` on every outcome, and only lands on the
  version it was extracted from. The folder listing no longer extracts inline:
  it claims up to three untried files per view and queues them. Upload and
  check-in responses no longer carry thumbnail `warnings`.
- **Multi-file and folder upload.** The picker takes several files; a drop
  walks folders (`src/lib/dropped-files.ts`, including batched `readEntries`
  and skipping `.DS_Store` and `~$` lock files) and recreates subfolders under
  the current folder, creating each once. Several files go through a queue
  with a line each, three at a time, with "upload as version N" or skip for
  names that already exist.
- **Listing paged.** `GET /api/files` reads files, versions and approvals with
  `selectAll` / `selectAllIn` (`src/lib/paged-query.ts`), and signs thumbnail
  URLs in one call.
- Also fixed on the way: the upload dialog's part link reports its own failure
  (UI-5), refuses a typed-but-unpicked part, and forgets picked files on close;
  the preview dialog's Download opened the JSON route.
- Routes converted to `withTenant`: `files` (GET, POST), `checkin`,
  `upload-version`, plus three new prepare routes.
- Tests run against `src/lib/__mocks__/fake-supabase.ts`, an in-memory client
  that filters rows, caps responses at 1,000, refuses `.in()` past 200 ids,
  enforces the `files` and `file_versions` unique indexes and keeps storage
  objects — so the races and retries above are exercised, not asserted.

**Not verified in a browser.** The XHR PUT mirrors storage-js's
`uploadToSignedUrl` body (multipart, `x-upsert: false`, `apikey`), but the
first real upload after deploy is the check: a 60 MB file should show progress
and arrive. If storage refuses with a CORS error, the signed-upload path needs
the storage CORS settings checked.

**The SolidWorks preview scan — done 2026-09-15.** VLT-2. The zlib pass handed
the rest of the file to fflate's raw-DEFLATE decoder at every `78 xx` pair: it
could not decode a zlib stream at all, and took 51 s and 824 MB on 50 MB of
noise. It now uses `node:zlib`, which reads the header and Adler-32 and stops at
the stream's end; a cheap header check in JS rejects most offsets before any
native call, a small probe classifies a stream from its first 44 output bytes,
and only an image is fully inflated (capped at 32 MB). The raw pass had the same
quadratic shape on crafted input and now reuses end markers. Every expensive step
has a cap that reports itself in the extraction report. 50 MB: 0.54 s, 197 MB;
100 MB: 1.0 s. Worth knowing: fflate's `unzlibSync` looked like the obvious fix
and is not — it cannot stop at an output size and accepted 8.5K of 32.7K random
offsets as valid streams.

**Zip downloads — done 2026-09-15.** VLT-5, plus paging in the folder zip.

- The download is a hidden form POST (`/api/files/bulk-download/zip`,
  `/api/folders/[folderId]/download/zip`) carrying the selection in the body.
  The old GET put a signed token listing every storage key in the URL and failed
  past about fifty files. The prepare step still validates and reports the size;
  the zip route re-authorises from the session and folder access at download
  time, refuses a request whose `Sec-Fetch-Site` says it came from another site,
  and requires `file.view`.
- All four zip builders share one pull-based stream in `src/lib/vault-zip.ts`:
  nothing is fetched until the body is read, links are signed fifty at a time,
  and a disconnect closes the storage read.
- Honest limits. fflate 0.8.3 has no Zip64 writer, so a vault zip is capped at
  1 GiB and 1,000 files (what can stream in 300 s at a realistic office link)
  and prepare says so with a way forward. Every zip route exports
  `maxDuration = 300`, and the stream stops starting new files near the time or
  format limit rather than producing a corrupt archive.
- A file that cannot be signed or fetched is named in `MISSING.txt` (and in the
  release or part manifest's `unavailable`) instead of silently vanishing.
- Rough edge: if the zip POST itself fails after prepare succeeded (a session
  expiring in between), the browser shows the JSON error page.
- Release and part zips have no prepare step, so they rely on the in-stream
  limits. Their folder-ACL gap (ACL-1) is closed, see "ACL-1–3" in Stage 3.

**Small fixes — done 2026-09-15.**

- **BOM-1, CSV import into an existing BOM — done.** The `items` key now decides the schema, so a bad batch is a 400 instead of one blank line. The client parser (`boms/bom-csv-import.ts`, on `parseCsv`) matches headers exactly, including SOLIDWORKS names like `ITEM NO.` and `QTY.`, refuses bad quantities with a reason instead of coercing them, and skips Level > 1 rows so a re-imported export does not double-count. Part numbers link to the tenant's parts, chunked.
- **BOM-2, LOCKED cost source — done.** Part edits are refused only when the cost would actually change (`unitCostWouldChange`), the form stops sending cost under the lock, create refuses a cost, and the CSV importer skips cost and says so. The QuickBooks importer still writes cost under the lock, on the reading that QuickBooks is the system the lock defers to; the owner deferred that question on 2026-09-15, so leave it until they raise it.
- **BOM-7, AUTO part numbering — done.** On a collision the next number is moved past the highest existing number the prefix and padding could produce (trash included — trashed parts keep their number under the unique index), using PostgREST's regex `match` operator, with the same compare-and-swap. Manual numbers and CSV imports advance the counter. Not yet checked against production PostgREST; if `match` is refused, creation falls back to stepping one number at a time.
- **UI-2, unsaved panel edits — done.** A refresh updates only fields the user has not changed (`file-properties-draft.ts`); a concurrent change to a field being edited shows a notice with a reload option. The vault warns before in-vault navigation or closing the tab with unsaved edits. Navigating to another app page from the sidebar still does not warn.
- **UI-3, record links — done.** Links point at `/ecos/[id]` and `/boms/[id]`; the list pages redirect old `?ecoId=` / `?bomId=` links. The vault accepts `?file=` — which existing notification rows store — as well as `?fileId=`, and follows query-string changes it did not make. ECO notifications (created, status change, implemented) link to the ECO too, since 2026-09-15.

**Stage 2 is done in code.** Nothing from the Stage 2 list is left. Before loading the real vault, check in a browser: a 60 MB upload shows progress and arrives; a drop of a folder with subfolders recreates them; a 70-file folder zips; a CSV imports into an existing BOM.

### Stage 3 — before the product is the release record. In progress

**CHG-1, recall and rework left an ECO open to direct approval — done
2026-09-15.**

- Recalling or reworking an ECO's request now returns the ECO to DRAFT (a
  conditional write, audited as `eco.status_change` with the reason). It used
  to stay in SUBMITTED or IN_REVIEW with nothing pending: read-only for its
  author, so rework could only be resubmitted unchanged, and approvable
  directly by a Manager, so the workflow never ran.
- A reworked ECO is resubmitted by submitting the ECO again, which starts a
  fresh request; `startWorkflow` then closes any request for the same entity
  still in REWORK (as RECALLED, with a SUPERSEDED history row) — for file
  transitions too, which had the same second-request hole. Resubmitting an ECO
  request from the Approvals page is refused with that instruction. The rework
  notification links to the ECO.
- A request in REWORK can now be recalled (A5b above).
- Recall is conditional on the request's status, so a decision landing first
  is not overwritten or recorded as recalled.
- `PUT /api/ecos/[ecoId]` refuses a direct move to APPROVED while any active
  workflow is assigned to an ECO trigger (`findEcoApprovalWorkflow`, which
  throws on a failed lookup instead of reading it as "no workflow"). Direct
  rejection stays allowed: it releases nothing, and REJECTED → DRAFT is the way
  back for an ECO that was stuck before this fix.
- Not done: the ECO page still shows Approve to approvers when a workflow
  governs; clicking it now returns a 409 naming the workflow. Hiding it belongs
  with UI-6.

To find ECOs stuck by the old behaviour — waiting in SUBMITTED or IN_REVIEW
with no request pending — run this read-only query; each can be rejected and
resubmitted, or approved through the workflow after resubmission:

```sql
select e."tenantId", e."ecoNumber", e.status from ecos e
where e.status in ('SUBMITTED', 'IN_REVIEW') and e."deletedAt" is null
  and not exists (select 1 from approval_requests r
    where r."entityType" = 'eco' and r."entityId" = e.id and r.status = 'PENDING');
```

**CHG-2, an approved ECO's files could change, and implement reported partial
work as success — done 2026-09-15.** No migration: the database function is
unchanged, and the app now makes sure it is never called on content it would
mishandle.

- **One lock for carried content** (`src/lib/eco-content-lock.ts`). A file is
  locked while an ECO that lists it, or lists a part it is linked to, is
  Submitted, In Review or Approved — the statuses that already lock carried
  BOMs. `fileChangeRefusal` combines this with the existing pending-approval
  lock and replaces it at every caller: checkout, check-in and upload-version,
  restore, rename, metadata, manual thumbnail. It is also new on the trash
  (implement released trashed files) and on lifecycle transitions, single and
  bulk (implement skipped any file not in WIP). A carried part's file links are
  locked too (`lockingEcoForPart` on `parts/[partId]/files` POST and DELETE):
  linking a file after approval released a file nobody reviewed. Undoing a
  checkout stays allowed, as it does for the approval lock.
- **The release check** (`src/lib/eco-release-check.ts`) runs the function's
  own selection in advance and names each file or part it would mishandle: in
  the trash, checked out, awaiting its own lifecycle approval, or in any state
  but WIP or Released. Submitting an ECO refuses with that list — the cheapest
  moment to fix it, and from then on the lock keeps it fixed — and implement
  checks again, for ECOs submitted before the lock existed. Both return the
  full list in `details.blockers`.
- **Implement announces only real releases.** It notified a release for every
  file the ECO touched, including ones already released or skipped; it now
  notifies only the files the check found in WIP, and logs when the function's
  count disagrees. The route is on `withTenant`.
- **The ECO page lists every blocker.** The refusal's message names four, all
  a toast has room for; the page now reads `details.blockers` and shows the
  whole list on the ECO, with a Try again button
  (`ecos/components/eco-blockers-panel.tsx`).
- ~~A file released through a part gets no audit row of its own.~~ Fixed with
  CHG-3 (migration 056). The release manifest now filters by state too
  (AUD-4, below).

**CHG-3, an approved ECO whose implement failed was stuck for good — done
2026-09-15.** Needs migration 056, applied after the deploy (its header says
why the order matters and how to check it is live).

- **The way back.** `ECO_STATUS_FLOW` allows APPROVED → REJECTED, for holders
  of `eco.approve` like any decision, and the ECO page shows Reject on an
  approved ECO. REJECTED → DRAFT already existed, so a rejected ECO reopens,
  its items can change, and its files unlock. It is allowed while a workflow
  governs approvals, as a direct rejection already was: it releases nothing.
  The content-lock and release-check messages now point to it for an approved
  ECO instead of recall or rework, which only apply while a request is out.
- **One revision rule.** `implement_eco` bumped a blank "To revision" with
  `chr(ascii + 1)`: R3, 01 and Z raised after approval, and the letters it did
  produce included the reserved I, O, Q, S and X. The function now requires
  the revision on the item and refuses releasing a part as the revision it is
  already at. The app works the revision out with `nextRevision`
  (`lib/revision.ts`) and writes it onto the item when the ECO is submitted, so
  the approvers see the letter they approve; implement writes it for an ECO
  submitted before this change.
- **Explicit revisions are checked.** `revisionTargetProblem` refuses a "To
  revision" equal to the part's current one, or earlier in the same scheme.
  Adding a part refuses it, and refuses a blank one the rules cannot follow
  on from; submit and implement check again, since the part's own revision
  can still be changed by hand (CHG-4). A move to another scheme (R4 → A) is
  allowed.
- **Every released file is in its own history.** A file released through a
  part now gets a `file.eco_implemented` row naming the part, as a listed file
  does; and that row no longer says "transitioned" for a file left alone
  because it was checked out.
- `ecos/[ecoId]/items` is on `withTenant`. The add-item dialog's hint and the
  items tab say where a blank revision comes from.
- To find ECOs stuck by the old behaviour: approved ECOs with a part item
  whose revision the old bump could not follow.

```sql
select e."ecoNumber", p."partNumber", p.revision
from ecos e
join eco_items i on i."ecoId" = e.id
join parts p on p.id = i."partId"
where e.status = 'APPROVED' and e."deletedAt" is null
  and coalesce(trim(i."toRevision"), '') = ''
  and p.revision !~ '^[A-Y]$';
```

Each can now be implemented if the app can follow the revision on (R3 → R4),
or rejected and reopened to set one.

**CHG-4, a part could be marked Released, or re-lettered, without an ECO —
done 2026-09-15.** No migration.

- **Revision and lifecycle state are ECO-only.** `PUT /api/parts/[partId]`
  refuses a body naming either, rather than dropping it silently; creating a
  part refuses any state but WIP, and takes a starting revision, which releases
  nothing. Both fields are still schema fields so the refusal can name them —
  the old behaviour coming back unnoticed is the risk worth spending a line on.
- **A released part locks what the release recorded** (`src/lib/part-lock.ts`):
  part number, name, description, category, material, weight, unit and the
  end-item flag. Cost, estimated cost, currency, notes, the thumbnail and
  vendor links stay editable — they are not in the release manifest, and an
  ECO to correct a supplier price helps nobody. The refusal only fires on a
  field that actually changes, because the part form sends every field it
  shows. Admins are exempt, as they are on a frozen file's metadata, so a typo
  is fixable without a change order. Anything that has left WIP is covered, so
  Obsolete locks too.
- **Importers stopped moving the record.** A CSV re-import of a part already
  in the workspace ignores its Revision and Lifecycle State columns and warns
  on the row; a new part still arrives with both, which is how an existing
  library is loaded. The BOM importer did the same thing more quietly — it
  overwrote an existing part's revision from the sheet — and now warns
  instead.
- **The audit row says what changed.** `part.update` carried only the part
  number, so the log could not answer "who changed this, and from what". It
  now carries each changed field with its old and new value; `logAudit`'s
  `details` accepts nested values for it.
- Not done: `parts` is still the largest unconverted route domain (7 routes on
  hand-rolled auth). Converting it is queued in `codebase-hardening.md`, not
  here — this change touched three of those routes and left their shape alone.

**AUD-1, removing a user erased them from the record — done 2026-12-17.**
Needs migration 091, applied before the deploy.

- Removal keeps the `tenant_users` row: inactive, `removedAt` and
  `removedById` stamped, out of approval groups, hidden from the Users page.
  Inviting the address again revives the row (`user.rejoin`). Only a pending
  invitation is still deleted (`user.invite_revoke`), falling back to a removal
  if the database refuses because the row has history.
- Migration 091 recreates the eight who-did-it foreign keys (audit log,
  approval decisions, history and requests, ECO author and implementer,
  releases, file versions) as NO ACTION instead of SET NULL, and stamps the
  actor's name and email on every audit row by trigger. The audit log reader
  falls back to the stamped name.
- The SSO refusal on removal is gone: the kept row is inactive, and sign-in and
  SSO provisioning both find it rather than creating a new one.
- **Not recoverable:** two removals before the fix nulled 14 audit rows, 7
  approval history rows and 2 approval requests in production. The ids are
  gone.
- The rule, for later work: [`../decisions/member-removal.md`](../decisions/member-removal.md).

**AUD-3, governance changes logged with only a name — done 2026-12-17.**
Role, workflow, settings, part and metadata updates had already moved to
before-and-after values (`fieldChanges`, `src/lib/audit-changes.ts`). What was
left was the parts import, which wrote one workspace row with counts: both the
CSV and the QuickBooks paths now also write a row per part (`part.create`, or
`part.update` with its changes, marked `source`), through `logAuditMany`, which
inserts in batches of 500 so a 6,000-row export stays a dozen writes. A part
the sheet left unchanged gets no row.

**AUD-4 and AUD-5, what a release ships and whether it exists — done
2026-12-17.** No migration.

- **AUD-4.** `createReleaseFromEco` keeps only Released files. A part can still
  be linked to its WIP rework or an obsolete drawing, and those went to the
  supplier looking released; they are now left out and named in
  `manifest.excludedFiles`. The ZIP's `manifest.json` carries each file's
  `lifecycleState`. (The file-level audit row for a file released through a
  part came with CHG-3.)
- **AUD-5.** Implement writes `release.create` on the ECO's history, or
  `release.failed` when capture throws, and its response carries
  `releaseFailed`. `POST /api/ecos/[ecoId]/release` builds the release for an
  implemented or closed ECO that has none (same permission as implement),
  marked `rebuiltAt` because it holds the versions current when rebuilt.
  Already done before this pass: zips name a file they could not fetch in
  `MISSING.txt` and `manifest.json`, and release pages, shares and zips show
  the BOM snapshot's lines.
- **The ECO page** warns when implement returns `releaseFailed`, and offers
  "Rebuild release" on an implemented or closed ECO whose release is missing
  (a 404, not merely still loading).

### Stages 3–4 — still to do

- **Stage 3, before the product is the release record.** ~~Lifecycle edits
  silently remove approval gates, and the gate fails open (CHG-5)~~ done
  2026-12-17: a file transition whose assigned workflow is switched off
  refuses (single and bulk) instead of running unapproved, through
  `findTransitionWorkflow`; a transition with a workflow assigned cannot be
  deleted, and a workflow assigned to a transition cannot be archived or
  deleted, until the assignment is removed on purpose; and a deleted
  transition's audit row records its name, states and whether it required
  approval. ECO triggers are unchanged: with no active workflow an ECO is
  still decided by whoever holds "Approve ECOs". Not covered: a transition
  can still be added with no approval into Released; whether that should be
  allowed is a product call; ~~implemented ECOs are deletable (CHG-6)~~ done 2026-12-17,
  see "CHG-6" below the list; ~~folder ACLs are skipped
  by part and release zips, part and release shares, and direct PostgREST
  reads under tenant-only RLS (ACL-1–3)~~ done 2026-12-17, see "ACL-1–3" below
  the list; ~~removing a user nulls them out of
  the audit log and every signature (AUD-1)~~ done 2026-12-17, above; ~~the
  audit viewer shows only 200 rows (AUD-2)~~ done 2026-12-16: it pages and
  searches on the server, `src/lib/audit-log.ts`; ~~governance changes logged
  without before-and-after values (AUD-3)~~ done 2026-12-17, above; ~~release
  packages listing files the ECO never released (AUD-4)~~ and ~~a failed
  release invisible and not rebuildable (AUD-5)~~ done 2026-12-17, above; no
  error monitoring (OPS-2).
- **Stage 4, first 90 days.** Row caps; ~~onboarding (a teammate who signs up
  before being invited can never join)~~ done, see the fourth pass; MFA,
  CAPTCHA and rate limits; share-link admin and expiry; storage backups; dead
  settings and misleading permission copy.

**ACL-1–3, done 2026-12-17.**

- **ACL-1, the app's own zips and pages.** A part package and zip
  (`buildPartPackage`, whose `canView` is now required, so every caller says
  whose access applies), a release's page, API, zip and the ECO's release tab
  (`hideReleaseFiles` in `releases.ts`) leave out files in folders the reader
  cannot open, and say how many. A release record itself is not changed.
- **ACL-2, share links.** Part and release links serve only what the link's
  creator can open, checked on every request (`shareFolderFilter` in
  `src/lib/share-scope.ts`), so a file moved into a restricted folder later
  drops out. A creator who is deactivated, removed or unknown holds no grants:
  their links serve only unrestricted folders. The guest is not told anything
  was left out; the share dialog tells the creator. File links already checked
  the creator at creation. BOM links serve no files.
- **ACL-3, direct reads.** Migration 093 adds `app_viewable_folder_ids()` and
  puts it in the `files` and `folders` SELECT policies, so a signed-in session
  reading PostgREST directly, or subscribed to realtime, sees only the folders
  the app would show it. `file_versions` follows through its EXISTS on files.
  093 is live (applied 2026-12-17; its first version failed with 42883 and
  was fixed in the same day). `npm run probe:rls` afterwards: 63 tables, no
  anonymous read. The signed-in check in its header was left to the owner.

**CHG-6, done 2026-12-17.** Only a DRAFT or REJECTED ECO with no
`implementedAt` can be deleted (`ecoCanBeDeleted` in `status-flows.ts`, used by
the route and by the Delete button). CLOSED had been deletable, and CLOSED is
only reached through IMPLEMENTED, so the change record behind a release could
be deleted. Implemented ECOs deleted before the fix stay hidden. This
read-only query lists them; restoring one (`"deletedAt" = null`) is a
judgement for whoever owns the record:

```sql
select "ecoNumber", status, "implementedAt", "deletedAt"
  from ecos
 where "deletedAt" is not null
   and ("implementedAt" is not null or status in ('IMPLEMENTED', 'CLOSED'));
```

## Fourth pass — how people get in (2026-09-23)

Prompted by users saying the invitation and sign-up flows were confusing. Not
one bug: eleven small gaps whose failure modes all dumped the person on
`/login` with nothing saying which door they should have used, while the
admin's Users page said they were already in. Done in code; **migration 064
must be applied before this deploys**, because every membership insert now
writes `acceptedAt`.

**Invitations.**

- `tenant_users.acceptedAt` (migration 064) is null from invitation until the
  invitee sets a password, and is what the Users page, the invite route and the
  dashboard all read. The migration backfills it from `auth.users.last_sign_in_at`,
  so accounts that never signed in show as Invited, which is the truth.
- **Resend exists.** `POST /api/users/[userId]/resend-invite`, and "Resend
  invitation" in the pending row's menu. Inviting an address that is already
  pending is also a resend (name and role restated) instead of "already exists".
  The Users page shows pending rows as **Invited**, with "Invited <date>" where
  "Joined" used to claim a date the person never joined on; the menu offers
  "Revoke invitation" rather than "Remove from workspace".
- **An existing account is emailed.** `alreadyExisted` used to add the row and
  send nothing. Now the person gets "you've been added — your password works,
  or set one with this link", and the row is stamped accepted because their
  account already works. The link is a `recovery` token, which is what
  `generateLink` hands back for a confirmed account (`lib/invitations.ts`);
  it also covers an invitee who clicked Continue once and never set a
  password. The `listUsers` scan is now only on the no-app-email fallback.
- **No more signed-in-without-a-password limbo.** `getCurrentTenantUser`
  sends a session whose membership is still pending to `/accept-invite`.
  Setting a password is what accepts — through `POST /api/auth/set-password`,
  which both `/accept-invite` and `/reset-password` call, so an invitee who
  used "Forgot password?" instead is accepted just the same.
- `/auth/confirm` chooses its copy by where the link lands, not the token
  type, and an expired link says what to do next for each case. `/login` has
  an "Invited to a workspace?" line, so an invitee with a dead link no longer
  creates a workspace of their own.

**Sign-up.** `/register` now posts to `POST /api/auth/register`, which issues
the token with `generateLink({ type: "signup" })` and sends the email itself
to `/auth/confirm` — the same treatment invitations and password reset already
had. That closes three things at once: the link works on any device (no PKCE
verifier cookie), link scanners cannot consume it (verified on a click), and
an address that already has an account is told so instead of shown "check
your email". Re-registering an unconfirmed address reissues the link, which is
the "Send it again" on the check-your-email screen. From `/login`, "Email not
confirmed" now offers `POST /api/auth/resend-confirmation` (a recovery token
landing on onboarding; verifying one confirms the account). Saying "already
registered" is a deliberate choice over Supabase's enumeration guard, for the
reason in the route's comment. Supabase's own mailer remains the fallback
without `RESEND_API_KEY`/`EMAIL_FROM`, with its same-browser limitation.

**Sign-in and after.** `/login` reads the `?error=` that `/auth/callback` had
been sending it all along. The middleware carries the requested path as
`?next=`, so a link from a notification email lands on the file after signing
in. `/onboarding` is a server component that reads the caller's memberships
first: a deactivated member sees "your access to X is no longer active"
instead of a Create Workspace form (with a link to create one anyway).

**Not done.** The SSO probe still runs before every password sign-in, and
"Sign in with SSO" shows for everyone. Neither confused anyone in the reports.

**Verify after deploy:** apply 064, then invite an address you control, wait
for the link to expire (or just resend), and confirm the row reads Invited
until the password is set, then Active. Sign up with a second address from a
laptop and open the email on a phone.

## From the product review (2026-12-16): what is still open

The product review's plan (`product-review.md`) is finished and deleted: all 31
of its items were built. Its decisions live in
[`../decisions/`](../decisions/) (`revisions.md`, `record-history.md`,
`released-file-reopen.md`, `supplier-access.md`). What it found and did
**not** fix is kept here.

**Nothing is waiting on the owner.** Migrations 081, 083 and 084 are live
(checked on 2026-12-16: `implement_eco_capabilities()` answers
`removeMakesObsolete` and `itemCarriesChanges`, `eco_items.proposedChanges`
exists, and a part search filtered by state returns that state at a limit of
one). So an ECO item added as Remove makes its part, file or BOM obsolete, a
part item carries the design fields the ECO changes, and a search filtered by
state returns every matching part.

**Not run**

- `e2e/eco-release.spec.ts` was edited to expect the "This ECO has no items"
  refusal and has not been run against a deployed build.
- Remove and field changes on an ECO item have been run on a throwaway
  database and in tests, not yet on a real ECO in the test workspace:
  releasing one there makes a test part obsolete for good.
- Nothing in the review's notification work (a BOM's creator hearing about a
  part's new revision; a reopen and its cancellation) has been seen with a
  second person: the test workspace has one user.

**Found while building, not fixed**

- ~~`GET /api/parts/[partId]` lists a part's linked file names whatever the
  caller's folder access.~~ **Fixed 2026-12-16.** The part and its where-used
  list leave out documents in folders the caller cannot open, and the panel
  says how many were left out.
- ~~The header breadcrumb shows a raw id on an ECO's page.~~ **Fixed
  2026-12-16.** The crumb reads the ECO's number, and shows an ellipsis until
  the name loads, never the id.
- ~~Ranked search filters parts by state after the SQL limit, so a state filter
  can return fewer rows than exist.~~ **Fixed 2026-12-16.** `search_ranked`
  filters parts by state itself, before the cut to the limit (migration 084).
  The route's own filter stays for a database that does not have it yet.
- ~~The multi-file upload queue starts every file at Rev A; only the
  single-file dialog takes a starting revision.~~ **Fixed 2026-12-16.** The
  queue takes one starting revision for the batch, with the same
  reserved-letter check as the single-file dialog.
- ~~A part cannot be made obsolete by any route, so nothing tells a BOM's
  creator when one is (`bomCreatorsToTell` in `src/lib/eco-release-notices.ts`
  is the function to call when that exists).~~ **Fixed 2026-12-16.** An ECO
  item added as Remove makes the part Obsolete when the ECO is released
  (migration 083), and the people who made BOMs that still carry it are told.
  See `eco-items.md`.

**From the review's code traces.** All are **read in code**; confirm each
before fixing.

**Share links**

- ~~Download links on an open share page are signed for 300 seconds and never
  refreshed, so Download after reading a drawing may fail
  (`src/app/api/public/share/[token]/content/route.ts`,
  `src/app/share/[token]/share-viewer-client.tsx`).~~ **Fixed 2026-12-16.**
  Download is a link to `GET /api/public/share/[token]/file`, which signs the
  file when it is clicked. The preview is still signed at page load, and used
  at once.
- ~~Opening a link to a never-released file counts as zero views, and the
  activity panel shows the raw key `not_released`.~~ **Fixed 2026-12-16.** It
  counts as a view, on file and BOM links, and the log keeps the reason. The
  activity panel already read "nothing released yet" for it.
- ~~"Downloaded" is logged when the share page loads, not when the button is
  clicked. Per-file downloads on a part link are not logged.~~ **Fixed
  2026-12-16.** It is logged by the file route at the click, against the file,
  on file, part and release links. A refused download on a view-only link is
  logged too.
- ~~Expired links stay under "Active share links". A link row shows no creator
  and no created date. There is no workspace-wide list of links
  (`functional-audit.md` Stage 4 lists share-link admin).~~ **Fixed
  2026-12-16.** The dialog lists expired links apart, and every row says who
  made it and when. Admin, Share links lists every link in the workspace with
  what it points at, who made it, how often it was opened, and Revoke (`GET
/api/share-tokens/all`, Manage settings).
- ~~A BOM link is live, can be made for a Draft, has no explanation in the
  dialog, and keeps pointing at a revision after it is superseded.
  `supplier-access.md` says a share is either live or frozen; decide which a
  BOM link is before changing it.~~ **Fixed 2026-12-16.** Decided: a BOM link
  is live, as a file link is. It shows the released revision in effect and
  follows the BOM when a newer one is released; a link to an unreleased BOM
  says "not released yet" unless it opted into work in progress, which is
  stamped PRELIMINARY. The dialog says so. Recorded in `supplier-access.md`.
- ~~A release package carries BOM header rows without lines, and shows the
  BOM's cost total to the recipient. Check that against
  [`../decisions/erp-ownership.md`](../decisions/erp-ownership.md).~~ **Fixed
  2026-12-16.** A recipient is sent no cost and no storage keys
  (`publicReleaseManifest`), and each BOM comes with the lines it was released
  with, on the page and as a CSV in the ZIP. `erp-ownership.md` rule 4 is about
  ERP sync; the rule for recipients is now in `supplier-access.md`.
- A "view only" part link shows file names with nothing to open. **Moved to
  [`file-viewing.md`](file-viewing.md), Stage 4**, which gives part and
  release links a viewer. The route it needs exists: the file route serves a
  document inline, signed at the click, and each row of the payload carries
  `viewUrl` and `previewType`.
- The public file page showed "PDF preview failed to load." in a headless
  browser during the review. **Moved to [`file-viewing.md`](file-viewing.md),
  Stage 2**, which replaces how a PDF is drawn; check it in a real browser
  there.

**ECOs and parts**

- ~~An ECO item's Add, Modify or Remove choice is never read: a part added as
  "Remove" is released like any other (`migration-056`).~~ **Fixed
  2026-12-16.** Remove makes the item Obsolete instead of releasing it: a part,
  a file, or a released BOM (migration 083). The release check, the Release
  changes dialog and the history all say so. Until the migration is pasted, a
  Remove item cannot be added or submitted.
- ~~A released part's design fields are locked for non-admins with "raise an
  ECO", but an ECO item carries no field changes (`src/lib/part-lock.ts`).~~
  **Fixed 2026-12-16.** A part item on an ECO carries the new name,
  description, category, material, weight and unit ("Change its details" on the
  item, while the ECO is a draft). They are approved with the ECO and applied
  at release (migration 083). The lock's message says how.
- ~~While an approval request is pending, the ECO page still shows Begin Review
  and Reject, which answer with an error.~~ **Fixed 2026-12-16.** The ECO page
  offers no direct transition while a request is pending, and says where the
  request is decided.
- ~~With no workflow, "Begin Review" is a second click by the same author that
  decides nothing.~~ **Fixed 2026-12-16.** Without a workflow a submitted ECO
  is decided where it stands: an approver gets Approve and Reject on it, and
  Begin Review is not offered (`SUBMITTED` may go straight to `APPROVED`). It
  stays where a workflow is assigned, which may start on that step.
- ~~"New Part" and "Import CSV" are shown to a Viewer, who gets a 403.~~
  **Fixed 2026-12-16.** Both, and the empty state's button, need Edit Files.
- ~~The Parts and Search state filters hard-code WIP, In Review, Released and
  Obsolete although the lifecycle is configurable.~~ **Fixed 2026-12-16.**
  Search reads the workspace's lifecycle states (`useLifecycleStateNames`),
  with the four defaults standing in while that loads. Parts keeps its four,
  and that is right: a part's state is not configurable. It is created as WIP
  and moves only when an ECO releases it.

**BOMs**

- ~~Revision history shows "Released {date}" from the row's last-modified time,
  which is rewritten when the revision is superseded, and both a released Rev A
  and a draft Rev B carry "Current".~~ **Fixed 2026-12-16.** The date is the
  release baseline's, with the ECO's implementation date behind it; when
  neither exists the row says "Released" with no date. "Current" is the one
  released revision in effect.
- ~~Compare cannot show Rev A against Rev B once B is released, because
  superseded revisions are not listed.~~ **Fixed 2026-12-16.** Compare offers
  every revision of the open BOM and starts on the previous revision against
  it. It is offered with one BOM in the list.
- ~~Nobody is assigned or notified when a BOM moves to In Review.~~ **Fixed
  2026-12-16.** Everyone who can approve (Approve ECOs) is notified. Nobody is
  assigned: a BOM has no approval request of its own, and an ECO is the route
  that has one.

**Vault**

- ~~"In Review" on a file is a label only: the file can still be checked out
  and changed, and nobody is notified.~~ **Fixed 2026-12-16.** A file in a
  review state (not the first state, one step from Released) cannot be checked
  out, restored or given a new version; it says to send it back first. Entering
  the state notifies the first approval group of the releasing transition's
  workflow, or with no workflow everyone who can change file states
  (`src/lib/file-review-lock.ts`).
- ~~Moving or renaming a released file is refused until it is revised
  (`files/[fileId]/move/route.ts`, `rename/route.ts`). Moving folders should
  not cost a revision.~~ **Fixed 2026-12-16.** A released file can be moved,
  and the move is recorded as made while released. Renaming is still refused:
  the name is on the released record and on every link to it.
- ~~Check-in accepts any file as the next version, with no check on name or
  type. Warn on a mismatch.~~ **Fixed 2026-12-16.** The dialog warns when the
  chosen file's name differs, and asks for a tick before it will check in a
  file of a different type (`src/lib/checkin-mismatch.ts`). The server still
  accepts either: a rename between versions is legitimate.
- ~~A downloaded file's name carries no revision. Multi-select and folder ZIPs
  take current versions whatever their state, with no manifest.~~ **Fixed
  2026-12-16.** A document or neutral format downloads as `name_RevB.pdf`;
  native CAD keeps its name, because assemblies find their parts by it
  (`src/lib/download-name.ts`). Every ZIP carries a `MANIFEST.csv` with each
  file's revision, version and state, and marks a copy that is not released.
- ~~On a phone the file view opens on the preview, with revision and state
  behind a "Details" tab.~~ **Fixed 2026-12-16.** The phone header shows
  revision, version, state and folder above the tabs.
- Search does not look at custom property values (Drawing Number, Vendor Part
  Number), vendors, releases or BOM lines. **Still open, and the last item of
  this list.** It is a change to `search_ranked` and to both places results
  are shown, so it follows [`../decisions/search.md`](../decisions/search.md):
  vendors and releases as two new kinds with the same three steps and tiers
  (the ECO branch is the template: code, name, description), a file matched
  by a property value and a BOM by a line's part number at the description
  tier (15), each needing a trigram index on its child table
  (`metadata_values.value`, `bom_items.partNumber`); then two buckets in
  `GET /api/search`, two groups in the palette and two lists on the search
  page. Measure it on a large workspace before it ships, as 075 was.
- ~~The thirteen default custom properties put Vendor, Vendor Part Number, Unit
  Cost and Lead Time on every file, duplicating what parts hold.~~ **Fixed
  2026-12-16.** A new workspace gets nine: the four that parts already hold are
  gone from the seed. Existing workspaces keep theirs and can delete them in
  Settings.

## Related

- [`functional-audit.md`](functional-audit.md) — the correctness audit this
  overlaps with
- [`change-control.md`](change-control.md) — the earlier workflow review, and
  two deliberate omissions
- [`../decisions/supplier-access.md`](../decisions/supplier-access.md) — the
  rule Stage R extends inside the app
- [`../decisions/self-approval.md`](../decisions/self-approval.md) — why C2
  records approval and does not block the author

## Related

- [`change-control.md`](change-control.md) — findings 1–3 land on its item 1
- [`codebase-hardening.md`](codebase-hardening.md) — the ratchet these guards join
- [`../decisions/hand-applied-migrations.md`](../decisions/hand-applied-migrations.md) — why auditing against the database rather than the migration files is the only reading that counts
