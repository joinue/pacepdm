# Product review — what a first-time team hits, and what to fix

**Started:** 2026-12-16 · **Last updated:** 2026-12-16 · **Status:** Stages Q, R, H, C and V done (the owner delegated the four revision decisions), and F: every item is struck

<!-- plan-metrics
released-version-readers: 13
part-package-released-version: 1
history-routes: 4-->

A product review on 2026-12-16 walked the app as a new hardware team would:
upload a drawing, revise it, release it, change it through an ECO, build a BOM,
send it to a supplier, then trace its history. It judged one thing: can the team
always tell **which revision of a part is the right one to build, and how it got
that way**.

The answer today is "not reliably". Two things cause most of it:

1. **Inside the app there is no released version.** "Released" is the current
   state of a file's newest check-in. The moment someone reopens a released
   drawing, the vault, the part, search and every Download serve the unapproved
   work, and nothing points back to what was released. Supplier file links
   already get this right; nothing internal does.
2. **Out of the box an ECO needs nobody's approval and records none.** One
   person can click a change order from Draft to Implemented, and the ECO shows
   no sign-off afterwards.

This plan is the work to close those, plus every smaller finding. It is written
so that someone with no memory of the review can start at the top and work
down.

---

## Read this before you start

**Read first.** [`AGENTS.md`](../../AGENTS.md), then these, because several
fixes sit right beside a standing decision:

- [`../decisions/supplier-access.md`](../decisions/supplier-access.md) — part
  shares resolve live, release shares are frozen, and file shares serve
  `files.releasedVersion`. Items R1 to R3 bring that same column inside the app.
- [`../decisions/self-approval.md`](../decisions/self-approval.md) —
  self-approval stays allowed by default. Item C2 makes approval **recorded**,
  not blocked.
- [`../decisions/bom-structure.md`](../decisions/bom-structure.md) and
  [`change-control.md`](change-control.md) section 4 — released parents are not
  repointed when a child is revised. Items V4 and V5 work with that.
- [`functional-audit.md`](functional-audit.md), "Still open from the second
  pass" and "Stages 3–4 — still to do". Some findings here were already listed
  there; see [Already tracked elsewhere](#already-tracked-elsewhere).

**How each finding is labelled.**

- **Observed** — seen on the running app during the review.
- **Read in code** — traced through the code, not run. Reproduce it before you
  fix it; if it does not reproduce, strike the item and say why.

**The review ran against commit `7c28ea1`.** File and line references are from
that commit and will drift; treat a line number as "near here". Other sessions
were working on Stage 3 of the functional audit and on the change log at the
time, so before starting any item check `git log` and the other plans for
whether it has since been done.

**How to see it run.** There is one database and it is production. Use only
the E2E test workspace, the login in `.env.e2e.local`, either on the deployed
app after a deploy or on a local `npm run dev`. Do not sign up a new workspace
to test, and do not use a real team's workspace. Revoke any share link you
create while testing.

The review left records in that workspace, in the vault folder
**UX review 1216**, that reproduce the main findings. The E2E suite also writes
there, so check each is still in this state:

| Record                                             | State it was left in                                                                                          | Reproduces |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------- |
| Part `RVW-1001` and `RVW-1001-bracket-drawing.pdf` | Part is Released at rev B. The drawing was released as version 3, then reopened; unapproved version 4 is WIP. | R1, R2, R3 |
| `RVW-1002-spacer-drawing.pdf`                      | Released, one version, never changed. ECO-0012 was run against it anyway.                                     | C1         |
| ECO-0011                                           | Implemented by one person with four status clicks; Approval tab is empty.                                     | C2         |
| BOM `RVW-2000 bracket assembly`                    | Released, with a WIP part on line 002.                                                                        | V4         |
| Part `RVW-1003`                                    | Created with an attached file whose upload failed.                                                            | Q2         |

Screenshots from the review are on the owner's machine at
`c:\tmp\pace-pdm-review-2026-12-16` (not in the repository).

## How to work this plan

- **One item, one commit.** Each item below is sized to land on its own. Strike
  it here in the same commit and add a line on anything you learned that would
  have saved you time.
- **Order.** Quick fixes (Q) first: they are small and independent. Then R, the
  highest-impact stage. Then H1, because C2 and C3 show their records through
  it. Then C, the rest of H, V and F. Inside a stage, go in number order unless
  an item says otherwise.
- **Every item has "Done when".** That is the acceptance test. If you cannot
  make it true, say so in your hand-back instead of closing the item.
- **Tests.** Route handlers and engine logic get tests as `AGENTS.md` says. For
  anything revision-related use values naive arithmetic gets wrong (`R2`, `Z`),
  not `A → B`; [`change-control.md`](change-control.md) explains why.
- **Migrations are hand-applied.** If an item needs SQL: write it idempotent,
  with RLS for any new table and the lead comment block; make the app work both
  before and after it is applied, or say plainly when it must be applied; and
  end your hand-back with the exact file for the owner to paste. Verify what is
  live by introspection, not from the migration files.
- **When a fix changes what a decision doc describes, update the doc in the
  same commit.** The items say which.
- **Changing a button label can break an E2E spec.** Search `e2e/` for the old
  label.
- **Owner decisions.** Items marked **Owner decision** name a recommended
  default. Build the default and flag it in your hand-back. The one exception
  is V1: get the owner's answer before writing code for V2.
- **Hand-back after each stage,** in a few lines: what shipped, what the owner
  must do (paste a migration, set a variable), what you deferred and why.
- **Metrics.** Stage R is counted in the block above: how many source files
  read the released version through `src/lib/released-version.ts`, and whether
  part packages do (R3). The other stages are not counted yet.
  When you land the first item of a stage, add a gate for it to `METRICS` in
  [`scripts/lint-plans.mjs`](../../scripts/lint-plans.mjs) where one can be
  computed (for example: a seeded ECO workflow exists in
  `src/app/api/tenants/route.ts`; `part-package.ts` reads `releasedVersion`;
  the number of `history/route.ts` files), and declare it in the block.
- **When everything here is struck, delete this file.** Anything durable goes
  to [`../decisions/`](../decisions/).

## Where each review finding went

| Review finding                                               | Items                   |
| ------------------------------------------------------------ | ----------------------- |
| 1. No released version inside the app                        | R1, R2                  |
| 2. ECOs need no approval and record none                     | C2                      |
| 3. An ECO can be implemented with nothing changed            | C1                      |
| 4. Anyone can reopen a released file, no ECO or reason       | C3                      |
| 5. "Share with supplier" loses the drawing during a revision | R3                      |
| 6. Part and drawing revisions are separate counters          | V1, V2, R2              |
| 7. A released BOM guarantees nothing about its children      | V4, V5                  |
| 8. History is scattered; audit log out of reach              | H1, H2, H3, H4          |
| 9. Approvers cannot open what they approve                   | C4                      |
| 10. Search hides the revision                                | R4                      |
| 11. "Release" is hard to find and overloaded                 | C5                      |
| 12. Broken pieces                                            | Q1 to Q5, tracked table |
| 13. Smaller friction                                         | Q6, Q7, Q8, V3          |
| 14. Sales and Projects are dead weight for this user         | F1                      |
| 15. Day-one gaps                                             | V6, C3, F2, F3          |
| Journey notes (first run, where-used, building a BOM)        | F3, F4, F5, R5          |

## Decisions the owner needs to make

Each has a recommended default so work is not blocked.

| #   | Question                                                                                     | Recommended                                                                                             | Item |
| --- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---- |
| D1  | Give existing workspaces the new default ECO approval workflow, or only new ones?            | Only new ones. Existing workspaces get a prompt to set one up. **Built as recommended (C2).**           | C2   |
| D2  | Should "released files can only be reopened from an ECO" be on by default?                   | Off everywhere. It is a setting a workspace turns on. **Built as recommended (C3).**                    | C3   |
| D3  | When a shared file is made Obsolete, should its supplier link stop serving it?               | Yes, with a notice telling the supplier to ask for the current document. **Built as recommended (R5).** | R5   |
| D4  | The revision model: when a file's letter moves, and whether a part can be released at rev A. | See V1. **Needs an answer before V2 is built.**                                                         | V1   |
| D5  | Should new workspaces start with Projects, Change Log and Lead Times switched off?           | Off for new workspaces, unchanged for existing ones.                                                    | F1   |
| D6  | Releasing a BOM that contains unreleased parts: warn or block?                               | Warn, list them, let the person proceed, record it. **Built as recommended (V4).**                      | V4   |
| D7  | Rename the ECO button "Mark Implemented" to "Release changes"?                               | Yes. The status name "Implemented" can stay. **Built as recommended (C5).**                             | C5   |

**Owner actions nobody else can do:** set the app URL variable in Vercel (Q5),
and paste each migration the items produce.

**Migration waiting to be pasted** (Supabase → SQL editor; safe to paste
twice):

- `supabase/migrations/migration-081-part-first-release-keeps-revision.sql`
  (V2). It replaces `implement_eco` and **contains everything migration 079
  does**, so 079 does not need pasting on its own (pasting it first is
  harmless). Until 081 is pasted: a part's first release still has to name a
  later revision, as it always did, and an ECO that releases one of a part's
  documents still stamps the part's other, untouched documents as "Released
  by" it. The app works either way.

Migration 077 (R5, release dates) is live: `files."releasedAt"` was there when
checked on 2026-12-16.

---

## Stage Q — quick fixes

Small, independent, and each one is something a new user trips on.

### ~~Q1. The release page's part link is a 404 — observed~~ Done 2026-12-16

The link now goes to `/parts?partId={id}`. No other `/parts/{id}` href exists
in `src/` or `e2e/`.

### ~~Q2. Attaching a file while creating a part always fails — observed~~ Done 2026-12-16

The form now uploads through `uploadNewFile` in `src/lib/vault-upload-client.ts`,
the same prepare, PUT, commit path the vault's dialog uses, and a failure is an
error toast: "Part {number} was created, but the file did not attach: {why}".
"Link from Vault" had the same green-toast-on-failure fault and got the same
fix. The file lands in the first top-level folder; a same-named file already
there is refused as a duplicate and the toast says so.

### ~~Q3. The file panel does not update after a check-in — observed once~~ Done 2026-12-16

Not reproduced on the running app; fixed from the code, where the cause is
plain. Check-in, Change State and Rename run in dialogs the page owns, and the
panel, which holds its own copy of the file, heard about them only through the
realtime feed. The vault now counts those mutations (`fileMutations` in
`use-vault-browser.ts`) and the open panel re-reads when the count moves
(`refreshSignal`). The preview is keyed by version, so a check-in also swaps
the preview. There is no hover-prefetch cache for file details, only for
folder listings, and that one was already cleared on every refresh.

### ~~Q4. A link to a part outside the first 200 opens nothing — read in code~~ Done 2026-12-16

Already fixed by `14839c7` ("A link to a part opens it, loaded in the list or
not"), which landed after the review's commit: `use-part-deep-link.ts` opens
the part by id whether or not the list holds it. What was left was the wording
for a part that is gone; a link to one now says "That part no longer exists. It
may have been deleted." instead of "Part not found".

### ~~Q5. Share links are copied as `http://` — observed~~ Done 2026-12-16

`httpsUnlessLocal` in `src/lib/app-url.ts` upgrades `http` for any host that is
not `localhost`, `127.0.0.1` or `*.localhost`. Both app-URL getters in
`env.ts` pass through it, so a mis-set variable is corrected for every reader
at once, and `requestOrigin(request)` does the same for the fallback. The
share-link route and the five routes that build an emailed link from the
request (invite, resend invite, register, resend confirmation, forgot
password) use it.

**Nothing left for the owner here:** `NEXT_PUBLIC_APP_URL` and `APP_URL` are
set in Vercel (confirmed by the owner, 2026-12-16).

### ~~Q6. "Check Out" is offered on a released file, then refused — observed~~ Done 2026-12-16

On a frozen file the row menu and the panel menu no longer offer Check Out,
Rename or Move, and a Released file is not offered Delete: the server refuses
each of those. A Released file is offered "Start a revision…", which opens the
Change State dialog (C3 gives the reopen its confirmation and reason). With
Check Out gone from the menu, the optimistic "Checked out by you" badge cannot
appear on a frozen row.

`src/lib/lifecycle-states.ts` is new: `isReleasedState`, `isObsoleteState`,
`isReopenTransition`. Use it for every new reader of the state named
"Released" (see "Already tracked elsewhere").

### ~~Q7. The upload dialog asks for a part number twice — observed~~ Done 2026-12-16

With "Link this file to a part" ticked the free-text field is gone and the
file takes the linked part's number. A new part's number is optional with the
placeholder "Auto-generated" unless the workspace numbers by hand (the dialog
reads `partNumberMode` from `/api/settings` once "New Part" is on screen). When
the number is generated, the file is recorded before the part exists, so the
dialog writes the number to the file afterwards through
`PUT /api/files/{id}/metadata`.

"Initial State" stays, with help text that says what it is for, and the
`file.upload` audit row now carries `initialState` whenever it is not WIP.

### ~~Q8. Raw status values in messages — observed~~ Done 2026-12-16

The ECO toast uses `ECO_STATUS_LABELS`. The shared where-used section renders
BOM and ECO statuses through `StatusBadge` and dropped its own colour maps, so
an Implemented ECO is now purple there as it is everywhere else. File roles
have one map, `src/lib/file-roles.ts` (`fileRoleLabel`), used by the part
sheet, the file panel, the upload dialog and the supplier's part page.

Found by grepping for a status or role printed as stored, and fixed the same
way: the BOM picker and items tab on an ECO, the approval step tooltip, ECO
priority on the search page, the release page's BOM status, and the BOM status
on the two public share pages.

---

## Stage R — the released version is visible and served

`files.releasedVersion` has existed since migration 074: a trigger stamps it
whenever a file row is written in the Released state. Today only public share
links read it, through `pickSharedFileVersion` in `src/lib/share-tokens.ts`.
This stage makes the rest of the app read it. Reuse or extract that picker; do
not write a second rule for "which version is the released one".

Confirm by introspection that the column and trigger are live before relying on
them. The review saw file links serve the released version during a revision,
which says they are.

### ~~R1. The file shows and serves its released version — observed~~ Done 2026-12-16

Checked on the review's bracket drawing through a local dev server: the panel
reads "Released: Rev B (version 3). You are looking at work in progress
(version 4).", "Download released" asks for version 3, the Versions tab marks
Rev B.3 "Released", and the vault row carries "Released: B".

- The rule moved out of `share-tokens.ts` into `src/lib/released-version.ts`
  (`releasedVersionOf`, `pickSharedFileVersion`, `releaseStanding`,
  `releasedVersionInfo`). It has no server imports, so client components use
  it too. `share-tokens.ts` re-exports the picker.
- `GET /api/files/[fileId]` returns `released: { version, revision,
checkedInAt }`. The date is the version's check-in date; a real release date
  is R5's migration, and the banner shows no date until then.
- `GET /api/files` rows carry `releasedVersion` and `releasedRevision`.
- `GET /api/files/[fileId]/preview?version=N` previews a named version. A
  SolidWorks file has no preview for any version but the current one, and the
  panel says why.
- A file reopened with nothing checked in yet reads "Reopened for the next
  revision. Nothing has been checked in yet, so Rev B (version 3) is still the
  released version."
- `src/lib/revision-label.ts` holds the two ways a revision and version are
  written ("Rev B (version 3)", "Rev B · v3"); V3 should use it everywhere.
- To see it run: copy `.env.local` into a worktree, `npx next dev --webpack`,
  and sign in with Playwright after waiting for `networkidle` on `/login` (a
  click before hydration submits the form natively and stays on the page).

### ~~R2. The part sheet opens the released drawing — observed~~ Done 2026-12-16

- `GET /api/parts/[partId]` file rows carry `revision`, `lifecycleState`,
  `currentVersion`, `releasedVersion` and `releasedRevision`, ordered primary
  first, then role, then name. A file in the trash is no longer listed.
- Each row has a second line from `documentStanding`
  (`parts/document-standing.ts`): "Rev B · Released", "Rev C · WIP — released
  Rev B available", and in red "never released, though the part is" or
  "Obsolete — do not build from this".
- Clicking a row opens the released version when there is an older one. The
  dialog's second line says which version is on screen ("Released · Rev B
  (version 3)"), a two-way switch reaches "Work in progress (v4)", and Download
  follows whichever is showing.
- The sheet's download icon (the package) is R3's and landed with it.
- Not done here: `GET /api/parts/[partId]` lists a linked file's name whether
  or not the caller may see its folder. The preview and download routes do
  check the folder, so nothing opens, but the name shows. Worth a line in
  `functional-audit.md` if it is not already there.

### ~~R3. Part packages serve the last released version — observed~~ Done 2026-12-16

`buildPartPackage` picks each file's version with `pickPartDocumentVersion`
(`src/lib/released-version.ts`), the file-share rule plus one addition. The
row's revision is the picked version's own letter, and a released version
reads "Released" whatever state the file is in now. The internal zip, the
public zip, the package preview behind the share dialog's counts and the
supplier's page all go through this builder, so they changed together. No
migration.

- **An Obsolete file is in no package, including one that includes work in
  progress.** The plan asked only for released-only packages to withhold it.
  Under the general rule an obsolete file whose newest check-in is its
  released one would have gone out unstamped in a WIP package, and
  "preliminary" is the wrong label for a withdrawn drawing. Before this an
  obsolete file went into a WIP package stamped PRELIMINARY.
  `supplier-access.md` records it; say so if the owner wants the old
  behaviour.
- The part sheet says, beside its download icon, when the package leaves
  documents out and how many (the piece of R2 that waited for this).
- Tests cover released, reopened, never released and obsolete, for both link
  types, and the letter in the zip manifest.

### ~~R4. Search shows revision and state — observed~~ Done 2026-12-16

- The search rows are typed once, in `src/lib/search/results.ts`; the search
  page and the ⌘K palette both read that file, and
  `src/app/api/search/route.test.ts` pins the field names from the server's
  side. The page's own copy named a part's state `lifecycle`.
- File rows read "Rev C · v4" with the state badge, plus "released Rev B" when
  a released version sits behind work in progress. Part rows read "Rev B" and
  the state. The palette shows the same beside the status badge ("Rev C · v4 ·
  released B").
- The route adds `releasedVersion` and `releasedRevision` to file rows. Only a
  file in that in-work standing needs its released letter looked up, so most
  searches make no extra read. No migration: `search_ranked` already returns
  whole rows.
- Parts honour the state filter. The filter-only path filters in the query.
  **The ranked path filters parts after `search_ranked` has cut to its limit**,
  because the function applies `p_state` to files and ECOs only; a term
  matching more parts than the limit can come back short. Add
  `AND (p_state IS NULL OR pa."lifecycleState" = p_state)` to the parts branch
  the next time a migration redefines that function, and drop the filter in
  the route.
- BOMs and folders have no lifecycle state and an ECO's statuses are its own,
  so with a state chosen the page says "Narrows files and parts."
- Found on the way: part rows on the search page looked their category up in
  the file-category labels, so a manufactured part read "MANUFACTURED". They
  use `PART_CATEGORIES` now.

### ~~R5. The supplier's file page says what it is — observed~~ Done 2026-12-16

The page reads "Released · Rev B · {date released}", lists the part numbers
the file is linked to, and ends with the sentence about the link staying
current. Owner decision D3 is built as recommended: an Obsolete file's link
shows "This document has been withdrawn…" and signs nothing, on either kind of
link, and the attempt is logged with the reason `withdrawn`.

**Migration: `supabase/migrations/migration-077-file-released-at.sql`, not yet
pasted.** No release date was stored, so it adds `files.releasedAt`, stamped
by the trigger that stamps `releasedVersion`, and dates already-released files
from the audit log. Test-run twice on a local PostgreSQL 15 cluster. The app
reads the column through `select("*")` and shows no date until it exists, so
nothing waits on the paste. The file panel's banner (R1) shows the same date
once it is there.

`releasedVersionInfo` carries `releasedAt` beside `checkedInAt`, and the two
are never substituted for each other.

---

## Stage H — history on the record

Do H1 before Stage C. H2 to H4 can follow Stage C.

### ~~H1. Every file, part, ECO and BOM shows its own history — observed~~ Done 2026-12-16

Checked on the review workspace: the bracket drawing's History reads, newest
first, both reopens ("Reopened to start Rev C."), the ECO release with its link
("Released as Rev B by ECO-0011."), the approval ("Released as Rev A. Requested
by …, approved by …."), both check-ins with their comments, and the upload.
`RVW-1001`, ECO-0011 and the RVW-2000 BOM read as sensibly.

- `src/lib/record-history.ts` picks the rows (tenant-scoped through the scoped
  client, 50 a page, cursor `<createdAt>|<id>`); `record-history-text.ts` is
  one sentence an action, with no database in it, so it is all unit tests.
  [`../decisions/record-history.md`](../decisions/record-history.md) is the
  durable write-up.
- `GET /api/{files|parts|ecos|boms}/[id]/history`, gated by the right to view
  the record and nothing else; all four are in `tenant-isolation.test.ts`,
  including a member without `audit.view`.
- History is a third tab on the file panel, a tab on the ECO page, and a
  section on the part sheet and the BOM page (`RecordHistory`).
- **Approval decisions needed no extra read.** They are already logged against
  the record they decide (`approval.completed`, `approval.rejected`,
  `{type}.approval.requested`), so "who asked and who approved" comes from the
  rows themselves.
- Downloads and thumbnail changes are left out of a record's history; they
  stay in the audit log.
- A release row does not record its revision. It is read from the file's
  version rows (the newest version checked in by then). C3 should put the
  reason on the reopen row as `details.reason`; the sentence already quotes it.
- Audit rows now carry the record's name or number where they did not:
  `file.transition.approved`, `bom.update` and the BOM line and baseline rows
  (`bomName`: a `name` on `bom.update` means a rename), the part link and
  vendor rows (`partNumber`), and `share.create` (`name`). `share.revoke` still
  carries only the token id.
- The sentence for a new audit action goes in `record-history-text.ts`. One
  that has none still reads as its label, never as a dotted key.

### ~~H2. The audit log page is a usable index — observed~~ Done 2026-12-16

The audit log page reads from `GET /api/audit-log` (`src/lib/audit-log.ts`),
a page of 100 at a time with "Load older entries", so it no longer ends at 200. Each row names its record and links to it (file, part, ECO, BOM), and
says what happened as a sentence; the stored row is behind a chevron. Search
and every filter run on the server over the whole log. Checked on the review
records: searching `RVW-1001` returned 40 rows across the part, its drawing,
its ECOs and its BOM, where the old page matched 21.

Things the next person should know:

- **A search is resolved to records first, then the log is read for those
  records.** The term is matched against parts, files, ECOs, BOMs and people;
  a part brings in the ECOs and BOMs it is on and its linked files. That is
  what finds an ECO's approval when you type a part number, which a text match
  on the rows never could. It follows at most 100 records; past that the page
  says the search is too broad.
- **The sentences are the ones a record's own History uses**
  (`describeHistoryRow`), so there is one place to word an action. An action
  with no sentence yet falls back to its details as "key: value", with ids
  turned into names or left out, never printed.
- **The filters list every action the app names**, not only those on the rows
  loaded, since the page no longer holds the whole log.
- **CSV exports everything the search and filters match**, up to 10,000 rows,
  not only what is on screen.
- Column sorting is gone: sorting one page of a longer log by user or action
  put rows in an order that meant nothing. Filter instead.
- `fake-supabase` now evaluates `.or()`, for tests of reads that use it.
- The page's `audit.view` check still stands, and the new endpoint declares
  the same permission: there are now two gates, and both are needed.

### ~~H3. Dashboard activity names the record — observed~~ Done 2026-12-16

Each row of "Recent activity" now names the record and links to it:
"Indy Bones · File Upload · RVW-1001-bracket-drawing.pdf". Files, parts, ECOs
and BOMs are named (`recordsForActivity` in `src/lib/audit-log.ts`).

- **This feed is not behind `audit.view`**, so a file in a folder the reader
  cannot open stays unnamed, as before, and nothing is taken from the row's
  stored details. Folder access is only resolved when a row is about a file.
- A deleted record is still named, as text: "ECO Delete · ECO-0015" has no
  page left to open.
- Rows about settings, roles and people are left as they were. They have no
  record page, and their names are not everyone's to read.

### ~~H4. The reason for a change travels with the release — read in code~~ Done 2026-12-16

A release now carries why it was made. When an ECO releases its changes, the
ECO's title, reason category and description are captured into the release's
manifest (`src/lib/release-change.ts`) and the release's note is filled from
them ("Defect / Failure Fix: …"). The Release page and the page a shared
release link opens both show "Why this change was made"; the ZIP's
`manifest.json` has a `change` entry; and the file panel's Versions tab says
the reason and the start of the description under "Released by ECO-…".

- **No migration.** The manifest is jsonb and `releases.note` already existed.
- **Releases made before this are filled at read time** from their ECO
  (`withChange` in `src/lib/releases.ts`), so they read like new ones. A
  release that captured its own is never re-read from the ECO: what was
  captured is the record. Checked on the review workspace's ECO-0011 release.
- **The shared page shows the ECO's description to whoever holds the link.**
  That is what the item asks for; an ECO description is now something a
  supplier can read, so it should be written as one.
- The reason labels moved to `ECO_REASON_LABELS` in `status-flows.ts`, one
  definition for the ECO form and the release.

---

## Stage C — change control that records what happened

### ~~C1. An ECO cannot record a change that did not happen — observed~~ Done 2026-12-16

Checked on the review workspace: a new ECO listing the released, untouched
spacer drawing is refused at Submit with "Nothing on this ECO has changed
since it was last released. Start the next revision of
RVW-1002-spacer-drawing.pdf, check in the change, then submit." and stays a
Draft. (The test ECO was deleted.)

1. `checkEcoRelease` (`src/lib/eco-release-check.ts`) adds that blocker when
   the ECO has no file to release, no part revision to set and no BOM to
   release, and nothing else is wrong. Submit and implement both go through
   it. Its plan now also returns `partsToRelease`, `bomsToRelease` and
   `filesUnchanged`, which C5's "what this will release" list can use. A part
   ECO where one of two documents changed still goes through (tested).
2. **An ECO with no items is refused too**, with its own sentence. The page
   used to offer "Continue anyway"; it now says why and offers "Add an item".
   `e2e/eco-release.spec.ts` asserted the old behaviour and was changed to
   assert the refusal. It has not been run: run it once against the deployed
   app.
3. On the Affected Items tab a Released file or BOM on a not-yet-implemented
   ECO reads "Released, unchanged — this ECO will not change it", and a draft
   shows the order once: "Make the change first: start the revision, check in
   the new version, then submit. Submitting locks the files."
4. The add-item dialog warns when a Released file or a Released BOM is picked.
   **Its "Start revision" action is not built here.** It needs C3's reopen
   with a reason, and lands with C3.
5. **Migration: `supabase/migrations/migration-079-implement-eco-stamps-what-it-released.sql`,
   not yet pasted.** `implement_eco` stamps a version only inside the branch
   that releases its file. Generated from 056's text with the two stamping
   blocks moved and nothing else changed, and run on a local PostgreSQL 15
   cluster. Existing stamps are not rewritten; the header holds the read-only
   query that lists them. 056 was confirmed live from the audit rows it writes
   (a file released through a part has its own `file.eco_implemented` row
   naming the part).
   `src/lib/status-flows.test.ts` reads the function's SQL from the newest
   migration that defines it, which is now 079.

### ~~C2. ECO approval leaves a record, and reaches an approver — observed~~ Done 2026-12-16

Checked on the review workspace: ECO-0011, approved before this change, now
reads "Approved by Indy Bones on 12/16/2026" on its Approval tab, with "The
approver is also the person who raised this ECO." It is Implemented, so the
record outlives the approval. The five ECOs the E2E suite left in Submitted
appear under "Needs My Review" and in the sidebar badge.

1. **The record is the audit log, so there is no migration.** The plan
   expected one. Every direct decision already wrote an `eco.status_change`
   row with who and when; it now carries the comment too, and
   `src/lib/eco-sign-off.ts` reads those rows back. That is why ECOs decided
   before this change show their approver without any data being rewritten.
   The cost: `logAudit` logs a failed write and does not fail the request, so
   an approval whose audit row did not land would show no approver. If the
   owner wants the record written in the same statement as the status, add
   `decidedById`, `decidedAt` and `decisionComment` to `ecos` and have
   `loadEcoSignOff` prefer them.
   Approve and Reject open a dialog: comment optional to approve, required to
   reject (the route refuses a rejection with no reason).
2. Submitting with no workflow notifies everyone holding `eco.approve` except
   the submitter, linking to the ECO. `GET /api/ecos/awaiting-decision` lists
   those ECOs for the Approvals page, `/api/approvals/count` counts them (a
   head count), and someone who cannot approve sees who can on the ECO. The
   notification approvers get when an ECO is _created_ was left as it is.
3. New workspaces are seeded with "Standard ECO Approval": one step, any one
   member of Approvers, signature "Approved", on the ECO Submitted trigger.
4. Owner decision D1, built as recommended: no backfill. With no workflow the
   Approval tab says so, names who can approve, and gives an admin the link to
   Admin → Workflows.
5. Approve is not offered on the ECO while a workflow governs approval.
   `GET /api/ecos/[ecoId]/approval` now answers `{ request, signOff }`; it used
   to answer the request or null.

Tests cover the recording, the notification, the seed, the count and both
pages. `e2e/eco-release.spec.ts` was not run (see C1).
`../decisions/self-approval.md` has the durable part.

### ~~C3. Reopening or obsoleting a released file asks why and tells people — observed~~ Done 2026-12-16

Checked on the review workspace without changing anything: "Start a
revision…" on the released spacer drawing shows "Starts revision B. Rev A
stays the released version, for suppliers too, until B is released." and a
reopen sent with no reason is refused with the drawing left Released at Rev A.

1. A transition out of the released state, or into Obsolete, opens a
   confirmation (`TransitionReasonDialog`) that states the consequence from
   `GET /api/files/[fileId]/reopen-facts` (the next revision, the linked
   parts, the live share links) and requires a reason. The server refuses
   without one. The reason is on the audit row with `fromRevision` and
   `toRevision`, and the file's History quotes it.
2. A reopen is broadcast to everyone who can see the folder, as a release is:
   "{name} reopened "{file}", released at Rev B, to start Rev C: {reason}".
   Obsolete was already broadcast and now carries its reason.
3. Admin → Settings → Change Control has "Released files can only be reopened
   from an ECO" (`reopenRequiresEco`). **Owner decision D2, built as
   recommended: off by default.** With it on the vault refuses and names the
   way; making a file Obsolete is not covered by it.
4. All three paths apply the same rules, each with tests: `transitionFile` in
   `src/lib/file-transition.ts` (the single-file route's body, moved there),
   `files/bulk-transition`, and `lib/approvals/completion.ts`. The approval
   path cannot ask anyone, so the reason given at the request rides in the
   request's description ("Reason: …").
   [`../decisions/released-file-reopen.md`](../decisions/released-file-reopen.md)
   is the durable write-up.

Also here, because it needed this item:

- `POST /api/files/[fileId]/start-revision` reopens a released file without
  the caller knowing the transition's id. The vault's "Start a revision…"
  uses it, and so does **the ECO's "Start revision"** (C1, step 2): on the
  add-item dialog when a Released file is picked, and on a draft ECO's
  Affected Items for a file that is Released. It passes the ECO, whose number
  and title become the reason.
- The bulk route has no screen. Its new rules are covered by route tests only.
- Not done: a way back from Obsolete. The confirmation says there is none.

### ~~C4. Approvers can open what they are approving — observed~~ Done 2026-12-16

Every approval request now carries its **subject**: the file or ECO it is
about, as a link, with the revision and version under review
(`src/lib/approval-subject.ts`). On the Approvals page the card's title is
that link (`/vault?fileId=…` or `/ecos/{id}`), a file shows "Under review: Rev
C (version 4)" with a Preview button that draws that exact version, and the
approve / reject dialog names the file and revision again, opening it in a new
tab so a typed comment is not lost. The chips read "Group: Approvers" and
"Signs as: Released". "My Requests" and its detail dialog link the same way.

Things the next person should know:

- **The version under review is the file's current version, and that is
  sound only while the request is open.** A file with a pending approval
  cannot be checked out, so nothing newer can land. Once a request is closed
  the file may have been revised, so "My Requests" shows the revision only on
  a pending or rework request. An exact record of what a closed request
  reviewed would need the version stored on `approval_requests`; nothing asks
  for it yet.
- **No link when there is nothing to open.** A file in a folder the approver
  cannot see, or a deleted record, leaves the title as text. The request is
  still theirs to decide; the folder ACL is not widened by being asked.
- **The bare `?fileId=` report was true, and wider than "the vault root".**
  Change State, Rename and Delete looked the file up in the folder listing on
  screen, so they did nothing for any file opened by link from another
  folder. The panel now hands those actions the file it loaded.
- `approvals/requests` was the last hand-rolled route in this domain; it is on
  `withTenant` now, with its first tests. The inline preview moved to
  `src/components/vault/file-preview-inline.tsx`, shared by the part sheet and
  the approval card.
- The notification still links to the Approvals list, on purpose: that is
  where the decision is made, and the file is now one click from there.

### ~~C5. Releasing is called releasing — observed~~ Done 2026-12-16

A file's panel now carries its next lifecycle moves as buttons under the
header, the one toward release first (`file-lifecycle-bar.tsx`). A move that
needs approval says so before the click and names the group. After the
request the toast reads "Sent for approval to Approvers" and the panel shows
a banner: who it is waiting on, who asked and when, with a link to Approvals.
On an approved ECO the button is **Release changes** (owner decision D7,
built as recommended; the status is still Implemented). It opens a list of
exactly what it will release, what it will leave alone, and "This cannot be
undone", and releases only on confirm. The Releases page says a file released
on its own is not listed there, and the glossary separates the three meanings.

Things the next person should know:

- **One read feeds the buttons, the banner and the Change State dialog:**
  `GET /api/files/[fileId]/transitions` (`src/lib/file-lifecycle.ts`). It
  takes the approval answer from the workflow assigned to the transition,
  which is where `transitionFile` takes it, so the button cannot promise one
  thing and the click do another. The old
  `GET /api/lifecycle/[lifecycleId]/transitions?fromState=` had no other
  caller and is deleted.
- **"Toward release" is worked out, not configured:** the fewest moves from
  each state to the Released one, over the lifecycle's own transitions. A
  tenant's custom lifecycle gets a sensible first button without a setting.
- **A released or obsolete file gets no buttons.** Leaving either state asks
  why (C3), and stays under ⋯, where "Start a revision…" is.
- **The release list is the plan the release acts on.**
  `GET /api/ecos/[ecoId]/implement` returns `checkEcoRelease`'s plan; the POST
  beside it runs the same check again before releasing.
- No E2E spec clicked "Mark Implemented" or "Change State", so none changed.
- The panel header still writes "Rev C.4": that is V3.

---

## Stage V — one revision story

### ~~V1. Write the revision model down and get the owner's answer — decision before code~~ Done 2026-12-16

Decided. The owner delegated the four questions on 2026-12-16 ("make the four
decisions how an engineer would make them"), and
[`../decisions/revisions.md`](../decisions/revisions.md) is now an active
decision with the reasoning for each:

1. A file's letter moves at the first check-in after a reopen, and an
   untouched reopen can be cancelled. **Yes.**
2. A part that has never been released keeps the revision it was created
   with. **Yes.**
3. A part and its documents may sit at different revisions. **Yes, kept.**
4. The Revision Scheme setting is **removed**.

V2 below is what was built from them.

### ~~V2. Build what V1 agreed~~ Done 2026-12-16

Built from the four decisions in
[`../decisions/revisions.md`](../decisions/revisions.md).

**1. The letter moves at the first check-in.** None of the three reopen paths
(the vault, a bulk state change, an approval completing) touches the letter
any more. One function moves it, `revisionForNewVersion` in
`src/lib/file-revision.ts`, called where a version row is written: check-in,
"upload as a new version" and restore. A reopened file reads "Rev B, reopened
for the next revision" until then, so its header and its Versions tab agree.
The panel's banner has **Cancel the reopen**
(`POST /api/files/[fileId]/cancel-revision`): Released again at the revision
and date it had, refused once anything has been checked in.

**2. A first release keeps the part's revision.** The release check and the
ECO items route let a part that is not yet Released keep its revision, and
default to it. `implement_eco` refused that in SQL, so it needed
**migration 081**, which replaces the function (and contains everything 079
does). Until 081 is pasted the app keeps the old rule: it asks the database
first (`implement_eco_capabilities()`, `src/lib/eco-capabilities.ts`), so an
ECO is never approved and then refused at the last step.

**3. Nothing to build.** The part sheet already shows the part's revision and
each document's (R2).

**4. The setting is gone** from Admin → Settings and from the settings route's
allow-list. A line in its place says revisions continue in the scheme they
start in.

Things the next person should know:

- **No migration was needed for decision 1.** "Is this the first check-in
  since the release" is read from the released version's own row: if the file
  is still at the letter that version was checked in under, the letter has not
  moved yet. That also leaves files reopened under the old rule alone.
- **Migration 081 was run twice on a throwaway PostgreSQL 15** with stub
  tables: a never-released part at A released as A; a released part at R2
  named R2 again refused, with nothing changed; named Z, accepted.
- **Cancelling a reopen needs no approval**, deliberately: nothing new is
  released. The trigger from migration 077 stamps "released at" with now on
  the way back in, so the route puts the original date back afterwards.
- Ten tests pinned the old rule (the letter moving at the reopen) and were
  changed to the decided one; that was the behaviour changing, not a
  regression.
- Not seen on the live workspace: its one reopened file was reopened under
  the old rule and already has a version checked in, so it has no reopen to
  cancel. The routes are covered by tests.

### ~~V3. Show revision and version as two things — observed~~ Done 2026-12-16

Revision and version are written as two things on every screen: "Rev C · v4"
in the vault's column (now headed "Rev · version"), the panel header and the
Versions tab, and as separate Revision and Version rows in Properties, with
one line of help under them: a version is every check-in, a revision is a
released step. Search and the approvals page already used the same helper
(`src/lib/revision-label.ts`), which is now the only way the pair is written.
The Check-in permission reads "Upload a new version and release the lock",
the restore toast says "Restored version 2, as version 5", and the glossary
says how the pair is written.

- Sentences use the long form, "Rev B (version 3)"; rows and headers the
  short one, "Rev B · v3". Both come from `revision-label.ts`; do not write a
  third.
- This changes how the pair is written, not when a letter moves. That is V1.

### ~~V4. Releasing a BOM says what is not released — observed~~ Done 2026-12-16

Releasing a BOM now asks first. "Move to Released" opens a confirmation that
lists the lines that are not released: a part not in the released state, a
sub-assembly that is not a released BOM, or a line linked to nothing. For the
review's BOM it reads "1 line is not released: 002 PRT-00001 (WIP)" (checked
on the live record). The person can go back or "Release anyway" (owner
decision D6, built as recommended), and the list goes on the audit row and
shows in the BOM's History. "Move to Obsolete" is confirmed too and says it
has no way back. Delete on the BOM's own ⋯ menu uses the list's confirmation.

- **The server enforces it, not only the dialog.** A release with unreleased
  lines is a 409 naming them unless the request carries
  `confirmUnreleased: true`, so no client can release past them unseen
  (`src/lib/bom-release-check.ts`, `PUT /api/boms/[bomId]`).
- **An ECO that carries the BOM shows the same list** in its "Release
  changes" dialog, at the moment the BOM is released, not at submission: by
  then the plan knows which parts and sub-assemblies the same ECO releases,
  and those lines are not counted. It writes a
  `bom.released_with_unreleased_lines` audit row on the BOM.
- Found on the way: a BOM's history printed a raw part id for "Linked to
  part …". It now names the part by number.

### ~~V5. A released BOM shows what it was released with — read in code~~ Done 2026-12-16

A Released or Obsolete BOM now shows the revision each part was released
with, read from the baseline captured at release
(`src/lib/bom-as-released.ts`). When the part has since moved, a chip beside
it says "now Rev C". Export of such a BOM writes the as-released revision in
"Part Rev" and adds "Current Rev", "BOM Status" and "BOM Released"; the file
is named "… Rev A (Released 2026-12-16).csv". The baseline viewer has an
Export button.

- **Nothing is stored or repointed.** The baseline already held the answer;
  the items read attaches it (`asReleased`) and the table prefers it.
- **Status and release date are columns and the file name, not lines above
  the header.** A preamble would stop the sheet being read back in by the BOM
  line import.
- **A BOM released before baselines were captured shows live values**, as it
  always did: there is nothing to read. The same for a line the baseline does
  not hold.
- In an export, a released sub-assembly's lines answer from that
  sub-assembly's own release baseline.
- On the review records no part has moved since RVW-2000 was released, so no
  chip shows there; the route tests cover the moved case with `R2` and `Z`.

### ~~V6. A starting revision for existing data — read in code~~ Done 2026-12-16

The upload dialog has a Revision field (default A): type D and the file, and
its first version, start at Rev D. The New Part form has one too. An admin can
correct the revision of a file that has never been released, from the file's
⋯ menu ("Correct revision…", `PUT /api/files/[fileId]/revision`); every
version of the file is relabelled, and the correction shows in its History.
Releasing does not change a file's letter, so a drawing uploaded at D is
released as D.

- **A file may not start at a reserved letter (I, O, Q, S, X, Z); a part
  may, with a warning.** This is where the build departs from "warn as the
  parts importer does". Nothing can name a file's next revision, so a file
  left at S could never be reopened: `nextRevision("S")` has no answer. A
  part's next revision can be typed on the ECO, so for a part the letter is
  kept and warned about. One function decides both,
  `startingRevisionProblem` in `src/lib/revision.ts`.
- **The correction stops at the first release**, on the route, not only in
  the menu: a file that is Released, Obsolete, or was ever released
  (`releasedVersion` set) is refused, as is one checked out or waiting for
  approval.
- **The "set the next revision by hand" message** in `file-transition.ts`
  pointed at an action that does not exist and still would not for a released
  file. It now says what is true: the letter is not one the sequence can
  continue, and a released file's revision cannot be edited. With the check
  on upload, no new file can get into that state.
- The multi-file upload queue still starts every file at A; the field is on
  the single-file dialog, which is where a starting revision is a decision.

---

## Stage F — fit for a small team

### ~~F1. Projects, Change Log and Lead Times are optional — sidebar observed, rest read in code~~ Done 2026-12-16

Admin → Settings has a **Sections** card with a switch each for Projects,
Updates (the change log) and Lead Times. Off hides the section from the
sidebar, ⌘K and the admin hub, removes its notification type from the
notifications page and from each person's settings, closes its pages, and
makes every route under it answer 404. All three are **on by default**, so no
workspace changes until an admin touches a switch.

- **Owner decision D5 is still open.** The plan says to ship with everything
  on until the owner answers whether new workspaces should start with the
  three off. Making that the default for new workspaces is one line where a
  tenant is created (seed the three settings as `false`).
- **One list says what a section is** (`src/lib/workspace-sections.ts`): its
  setting, its pages, its API prefixes and its notification type.
- **Routes refuse in the wrapper, not one by one.** `withTenant` looks the
  request's path up in that list, so a route added to a section later is
  covered without knowing about any of this. A new section, or a new API
  prefix for an old one, is one entry in the list.
- **Notifications stop at the source.** With the routes closed nothing
  writes a change-log or lead-time event, and the project reminder job skips
  a workspace that has Projects off, whatever its reporting settings say.
- The dashboard has no cards for these three any more, so there was nothing
  to hide there.
- A page that is not there now has a not-found screen inside the app's shell
  (`src/app/(dashboard)/not-found.tsx`); it had none.
- Not checked with a section actually switched off on the live workspace:
  that would change the shared test workspace's settings under the E2E
  suite. The wrapper, navigation and notification filtering are covered by
  tests.
- As asked, the change-log composer's missing part / file / ECO / release
  picker was added to `sales-visibility.md`, not built here.

### ~~F2. The right people hear about a revision — read in code~~ Done 2026-12-16

When an ECO releases a part at a new revision, whoever created a current BOM
that carries the part gets one notification naming their BOM: "RVW-1001 at Rev
C was released by ECO-0011. It is on your BOM RVW-2000 bracket assembly Rev
A." Someone with several such BOMs gets one notice listing them. The
workspace-wide "ECO implemented" notice now names what was released, not only
how many: "… Released RVW-1001 at Rev C and RVW-1001-bracket-drawing.pdf."
(`src/lib/eco-release-notices.ts`, called from the implement route.)

- **A file in a folder with its own access rules is counted, not named**, in
  the workspace-wide notice ("and 1 file in a restricted folder"). Everyone
  reads that notice, and the earlier code counted for exactly this reason.
  Parts and BOMs have no folder rules and are always named.
- **"Current BOM" leaves out** a BOM that is obsolete, superseded by a later
  revision or deleted. The creator is the only owner a BOM has; no owner
  field was added.
- **"Or made obsolete" has nothing to hook to:** no route or function makes
  a part obsolete today. A part's state moves only when an ECO releases it.
  When obsoleting a part exists, call `bomCreatorsToTell` from it.
- **Not observed with a second person.** The test workspace has one user and
  the person acting is never notified; adding a user there was out of bounds.
  The route tests cover the recipient, the single notice and the wording.

### ~~F3. The first run points at the core job — read in code~~ Done 2026-12-16

The getting-started card has six steps, in the order the work goes: upload a
file, **release your first file**, create a part, build a BOM, submit an ECO,
and **invite a teammate** (shown only to someone who may invite). Each link
opens the action: `/vault?upload=1`, `/parts?new=1`, `/boms?new=1`,
`/ecos?new=1`, `/admin/users?invite=1` (`src/hooks/use-open-on-query.ts`).
The ECO step ticks when an ECO has been submitted, not drafted; the release
step when a file has been released. Closing the card is saved on the person's
account (`tenant_users.preferences`), so it stays closed in every browser.

- **Empty states carry their action:** New Part, New BOM, New ECO and New
  Vendor sit under "No … yet". The Approvals empty state says how a request
  comes to exist.
- **Placeholders no longer name one company or vendor:** the workspace-name
  fields say "Your company's name", and the thumbnail hint no longer names
  the storage provider.
- **The search pill already showed "Ctrl K" on Windows** (`useIsMac`); seen
  on the running app, so nothing to change.
- **The invite entry is the checklist step.** It is on the dashboard, in
  front of a new admin, until someone has been invited or the card is closed.
  No second, permanent entry was added outside the avatar menu.
- The "Release your first file" step opens the vault: releasing is done from
  a file's own panel (C5), so there is no single dialog to open.
- The three extra counts the card needs are only fetched while it is showing.

### ~~F4. Where-used answers the question — section observed, rest read in code~~ Done 2026-12-16

Where-used now reaches parent assemblies, which is the tracked finding this
item waited on (`functional-audit.md`, "Still open — BOMs"; struck there too).
The walk follows the two links that carry structure: the part each BOM builds
(`boms.partId`) and sub-assembly lines (`bom_items.linkedBomId`). It used to
follow `boms.fileId`, which nothing sets, so it never found a parent.

- **One row per assembly at its current revision.** BOMs a later revision has
  replaced, and obsolete ones, are folded behind "Show N superseded
  revisions"; the count on the heading is the BOMs in effect. A part that is
  only on superseded BOMs says "Not on any BOM in effect."
- **A failed load says so.** The part sheet used to swallow the error and
  show "Not used anywhere yet.", the one wrong answer to give someone about
  to change a part. It now says the list could not be loaded.
- **A file shows where its parts are used.** A drawing is rarely a BOM line
  itself; the file panel lists the BOMs that carry a part the file is linked
  to, as "Used in BOMs, through its parts … through RVW-1001".
- The walk goes up eight levels and ends a loop (two BOMs carrying each
  other) instead of following it round.

### ~~F5. Building a BOM by hand — picker observed, rest read in code~~ Done 2026-12-16

- **The part picker shows each part's revision and state** ("Rev B",
  Released), so a WIP part is not put on a BOM unnoticed.
- **"Add and add another"** keeps the Add item dialog open on the next item
  number, with a fresh idempotency key so the second line is not taken for a
  retry of the first.
- **The BOM list has a search box.** Matches are shown flat, whatever level
  of the tree they sit at.
- **The page's Import says what it is for.** A file that is not a QuickBooks
  build list now gets a message pointing at "Import CSV" on the BOM itself.
- **The per-BOM import shows what it read before it writes:** item number,
  part number, name, quantity and unit for the first 25 lines, the rows it
  will skip and why, then "Import N lines". Checked on the test workspace
  with a two-line file and cancelled: nothing was added.

Import depth (column mapping, sub-assembly matching, encodings) was left to
[`cad-erp-integration.md`](cad-erp-integration.md), which owns it.

---

## Already tracked elsewhere

Found again by this review. Do each once, and strike it in both plans.

| Finding                                                                                                                                                                             | Where it lives                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| A closed ECO can be deleted, which breaks the "Released by ECO-…" link and the Release's link back                                                                                  | `functional-audit.md`, CHG-6                           |
| ~~The audit viewer loads the newest 200 rows~~ Done in H2                                                                                                                           | `functional-audit.md`, AUD-1 to AUD-5                  |
| Settings that do nothing: ~~Revision Scheme~~ (removed in V2), Release Number Prefix, Require checkout comment, Maximum Upload Size, Allowed File Extensions (confirm each by grep) | `functional-audit.md`, Stage 4, "dead settings"        |
| Lifecycle states are matched by name, so renaming "Released" strands the freeze, the share links and everything in Stage R                                                          | `functional-audit.md`, "Still open — Vault", and CHG-5 |
| ~~Where-used never reaches parent assemblies~~ Done in F4                                                                                                                           | `functional-audit.md`, "Still open — BOMs"             |
| `GET /api/parts` stops at 200 with no paging                                                                                                                                        | `functional-audit.md`, "Still open — Parts"            |
| Effectivity is recorded on an ECO and ignored when it is implemented                                                                                                                | [`change-control.md`](change-control.md), item 3       |

Stage R adds new readers of the state named "Released". If no helper exists
for "is this the released state", add one and use it in everything new, so the
name-matching item above has one place to fix.

## Backlog from the code traces

These came out of reading the code for the review and were not in its ranked
findings. All are **read in code**; confirm each before fixing, and promote any
that matters into a stage above.

**Share links**

- Download links on an open share page are signed for 300 seconds and never
  refreshed, so Download after reading a drawing may fail
  (`src/app/api/public/share/[token]/content/route.ts`,
  `src/app/share/[token]/share-viewer-client.tsx`).
- Opening a link to a never-released file counts as zero views, and the
  activity panel shows the raw key `not_released`.
- "Downloaded" is logged when the share page loads, not when the button is
  clicked. Per-file downloads on a part link are not logged.
- Expired links stay under "Active share links". A link row shows no creator
  and no created date. There is no workspace-wide list of links
  (`functional-audit.md` Stage 4 lists share-link admin).
- A BOM link is live, can be made for a Draft, has no explanation in the
  dialog, and keeps pointing at a revision after it is superseded.
  `supplier-access.md` says a share is either live or frozen; decide which a
  BOM link is before changing it.
- A release package carries BOM header rows without lines, and shows the BOM's
  cost total to the recipient. Check that against
  [`../decisions/erp-ownership.md`](../decisions/erp-ownership.md).
- A "view only" part link shows file names with nothing to open.
- The public file page showed "PDF preview failed to load." in a headless
  browser during the review. Check in a real browser before treating it as a
  bug.

**ECOs and parts**

- An ECO item's Add, Modify or Remove choice is never read: a part added as
  "Remove" is released like any other (`migration-056`).
- A released part's design fields are locked for non-admins with "raise an
  ECO", but an ECO item carries no field changes (`src/lib/part-lock.ts`).
- While an approval request is pending, the ECO page still shows Begin Review
  and Reject, which answer with an error.
- With no workflow, "Begin Review" is a second click by the same author that
  decides nothing.
- "New Part" and "Import CSV" are shown to a Viewer, who gets a 403.
- The Parts and Search state filters hard-code WIP, In Review, Released and
  Obsolete although the lifecycle is configurable.

**BOMs**

- Revision history shows "Released {date}" from the row's last-modified time,
  which is rewritten when the revision is superseded, and both a released Rev A
  and a draft Rev B carry "Current".
- Compare cannot show Rev A against Rev B once B is released, because
  superseded revisions are not listed.
- Nobody is assigned or notified when a BOM moves to In Review.

**Vault**

- "In Review" on a file is a label only: the file can still be checked out and
  changed, and nobody is notified.
- Moving or renaming a released file is refused until it is revised
  (`files/[fileId]/move/route.ts`, `rename/route.ts`). Moving folders should
  not cost a revision.
- Check-in accepts any file as the next version, with no check on name or
  type. Warn on a mismatch.
- A downloaded file's name carries no revision. Multi-select and folder ZIPs
  take current versions whatever their state, with no manifest.
- On a phone the file view opens on the preview, with revision and state
  behind a "Details" tab.
- Search does not look at custom property values (Drawing Number, Vendor Part
  Number), vendors, releases or BOM lines.
- The thirteen default custom properties put Vendor, Vendor Part Number, Unit
  Cost and Lead Time on every file, duplicating what parts hold.

## Related

- [`functional-audit.md`](functional-audit.md) — the correctness audit this
  overlaps with
- [`change-control.md`](change-control.md) — the earlier workflow review, and
  two deliberate omissions
- [`../decisions/supplier-access.md`](../decisions/supplier-access.md) — the
  rule Stage R extends inside the app
- [`../decisions/self-approval.md`](../decisions/self-approval.md) — why C2
  records approval and does not block the author
