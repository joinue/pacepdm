# Product review — what a first-time team hits, and what to fix

**Started:** 2026-12-16 · **Last updated:** 2026-12-16 · **Status:** not started — written for whoever picks it up next

<!-- plan-metrics
-->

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
- **Metrics.** The block above is empty because nothing here is counted yet.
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

| #   | Question                                                                                     | Recommended                                                              | Item |
| --- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---- |
| D1  | Give existing workspaces the new default ECO approval workflow, or only new ones?            | Only new ones. Existing workspaces get a prompt to set one up.           | C2   |
| D2  | Should "released files can only be reopened from an ECO" be on by default?                   | Off everywhere. It is a setting a workspace turns on.                    | C3   |
| D3  | When a shared file is made Obsolete, should its supplier link stop serving it?               | Yes, with a notice telling the supplier to ask for the current document. | R5   |
| D4  | The revision model: when a file's letter moves, and whether a part can be released at rev A. | See V1. **Needs an answer before V2 is built.**                          | V1   |
| D5  | Should new workspaces start with Projects, Change Log and Lead Times switched off?           | Off for new workspaces, unchanged for existing ones.                     | F1   |
| D6  | Releasing a BOM that contains unreleased parts: warn or block?                               | Warn, list them, let the person proceed, record it.                      | V4   |
| D7  | Rename the ECO button "Mark Implemented" to "Release changes"?                               | Yes. The status name "Implemented" can stay.                             | C5   |

**Owner actions nobody else can do:** set the app URL variable in Vercel (Q5),
and paste each migration the items produce.

---

## Stage Q — quick fixes

Small, independent, and each one is something a new user trips on.

### Q1. The release page's part link is a 404 — observed

`src/app/(dashboard)/releases/[releaseId]/release-page-client.tsx` near line 93
links to `/parts/{id}`. There is no such route; parts open at
`/parts?partId={id}`.

- **Build:** fix the link. Grep for any other `/parts/${` href.
- **Done when:** clicking a part number on a release opens that part's sheet.
  Depends on Q4 for parts outside the first page.

### Q2. Attaching a file while creating a part always fails — observed

New Part → "Attach file (optional)" → Upload → Create Part gives "Part created,
but file upload failed". The form
(`src/app/(dashboard)/parts/components/part-form-dialog.tsx`, near lines
247–275) posts multipart to `POST /api/files`, which now expects JSON with an
upload token (`src/app/api/files/route.ts`, near 278–294).

- **Build:** use the same upload path the vault's upload dialog uses. Put the
  shared piece in `src/lib` or `src/hooks/vault`; a route folder may not import
  from another route's folder.
- **Done when:** a part created with an attached PDF shows that file on its
  sheet and in the vault, and a real failure is an error toast that says the
  part exists and the file did not attach. A test pins the request shape.

### Q3. The file panel does not update after a check-in — observed once

After "Checked in as version 2" the open panel's header and Versions tab still
said "Rev A.1 · Current" until the page was reloaded.

- **Reproduce first:** open a file's panel, check out, check in a new file,
  read the header and the Versions tab without reloading.
- **Look at:** `src/hooks/vault/use-file-actions.ts`, the panel's own fetches in
  `src/components/vault/file-detail-panel.tsx`, and the hover-prefetch cache
  (`AGENTS.md`: invalidate it on every mutation).
- **Done when:** header, Properties and Versions are correct immediately after
  check-in, a state change, and a reopen.

### Q4. A link to a part outside the first 200 opens nothing — read in code

`src/app/(dashboard)/parts/use-part-deep-link.ts` near line 45 ignores a
`?partId=` that is not in the loaded list, and the list loads 200
(`PARTS_PAGE_SIZE` in `initial-requests.ts`). Search results, where-used rows,
BOM lines, vendor links and the release page all arrive this way.

- **Build:** when the id is not in the list, fetch that part and open it. If it
  does not exist, say so.
- **Done when:** a link to the 201st part opens it, and a link to a deleted part
  says the part no longer exists. Paging the list itself is tracked in
  `functional-audit.md`; do not widen this item to cover it.

### Q5. Share links are copied as `http://` — observed

A link created on the deployed app reads `http://app.pacepdm.com/share/…`.
`src/app/api/share-tokens/route.ts` near line 73 builds it from
`NEXT_PUBLIC_APP_URL` and falls back to the request's origin. The review did
not check which of the two produced the `http`: either the variable is set
that way, or it is unset and the origin is.

- **Owner action:** Vercel → the project → Settings → Environment Variables →
  set `NEXT_PUBLIC_APP_URL` and `APP_URL` to `https://app.pacepdm.com` → redeploy.
- **Build:** make the helper upgrade `http` to `https` for any host that is not
  `localhost` or `127.0.0.1`, with a test, so a mis-set variable cannot hand a
  supplier an insecure link again. Check the other readers of the app URL
  (invitation and notification emails).
- **Done when:** a link created in production starts with `https://`.

### Q6. "Check Out" is offered on a released file, then refused — observed

The row menu and the panel menu both offer Check Out on a Released file. The
click is refused with "Cannot check out a frozen/released file. Revise it
first." The row briefly shows "Checked out by you" first (read in code:
`src/components/vault/vault-file-list.tsx` near 344–354).

- **Build:** on a frozen file, do not offer Check Out. Offer the reopen action
  instead (C3 owns its behaviour), and do not apply the optimistic badge.
- **Done when:** a Released file's menus never offer an action that will be
  refused.

### Q7. The upload dialog asks for a part number twice — observed

"Part Number (optional)" is free text stored on the file. "Link this file to a
part" → "New Part" then asks for a second, required Part Number, even in a
workspace with automatic numbering (`src/components/vault/upload-file-dialog.tsx`,
near 442–448 and 602–609).

- **Build:** when the link box is ticked, hide the free-text field and store the
  linked part's number on the file. Make the new part's number optional with
  the placeholder "Auto-generated", as the New Part dialog already does.
- **Also:** "Initial State" lets an admin upload a file as Released with no
  approval. Keep it: it is how existing released drawings are loaded. Change
  the help text to say exactly that, and make sure the audit row records it.
- **Done when:** uploading with a new linked part takes one part number or none.

### Q8. Raw status values in messages — observed

ECO toasts read "Status changed to IN REVIEW" (`src/app/(dashboard)/ecos/ecos-view.tsx`
near line 352). The part sheet's where-used prints `RELEASED`, `IMPLEMENTED`
and `DRAWING`.

- **Build:** use `ECO_STATUS_LABELS`, `BOM_STATUS_LABELS`, `StatusBadge` and a
  label for file roles.
- **Done when:** no status or role appears in capitals with underscores.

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

### R1. The file shows and serves its released version — observed

**Today.** Once a released file is reopened, its row, panel, preview and every
Download give the newest check-in
(`src/app/api/files/[fileId]/download/route.ts` line 32 defaults to
`currentVersion`). The Versions tab marks a version only when an ECO released
it; a version released through the lifecycle carries no marker.

**Build.**

- The file read returns `releasedVersion` with that version's revision letter
  and date.
- File panel, top of Properties:
  - in work with a released version behind it — "Released: Rev B (version 3).
    You are looking at work in progress (version 4)." with Open and Download
    for the released version;
  - current is the released one — "Released · Rev B";
  - Obsolete — "Obsolete. Do not build from this." and no released download as
    the main action.
- Versions tab: a "Released" badge on the row that is `releasedVersion`. Keep
  the ECO link.
- Preview can show a named version (`/api/files/[fileId]/preview` takes the
  current one only; download already accepts `?version=`).
- Vault list: an in-work row with a released version behind it shows a second
  small chip, "Released: B".
- The main Download in the vault still gives the current version, and its label
  says which: "Download work in progress (v4)".

**Watch out.** A SolidWorks thumbnail is extracted from the current version.
Do not show it beside the released version (`supplier-access.md` explains).

**Done when.** In the test workspace the bracket drawing shows the banner with
Rev B, version 3, and that Download returns version 3. Route tests cover the
new fields and the version parameter.

### R2. The part sheet opens the released drawing — observed

**Today.** The part sheet says "Released · Revision B". Its file rows show a
name and a raw role, with no revision or state. Clicking one opens a dialog
titled "File preview" whose Download is the newest check-in. This is the path
someone building the part takes, and it handed over the unapproved version.

**Build.**

- `GET /api/parts/[partId]` file rows carry revision, state, current version,
  released version and its revision. Order them primary first, then role, then
  name.
- Each row reads "Rev B · Released", or "Rev C · WIP — released Rev B
  available".
- Clicking opens the **released** version when there is one. A visible switch
  shows the in-work version, labelled as work in progress. The dialog's title
  says which version is on screen.
- If the part is Released and a linked file has never been released, say so on
  the row.
- The sheet's download icon follows R3, and tells the person when documents
  were left out and how many.

**Done when.** For `RVW-1001`, clicking the drawing from the part opens and
downloads version 3, labelled Rev B Released, with one click to reach the
in-work version.

### R3. Part packages serve the last released version — observed

**Today.** `buildPartPackage` in `src/lib/part-package.ts` (near lines 175–186)
includes a file only when its current state is Released, at its current
version. Reopen the drawing and it drops out. The supplier's page then reads
"rev B · Released" above "No documents are available for this part yet."

**Build.**

- Pick each file's version by the rule file shares use. Released-only link:
  the file's `releasedVersion` if it has one, whatever its current state,
  otherwise withheld. Link that includes work in progress: the current
  version, stamped PRELIMINARY unless it is the released one.
- The revision shown for a row is the released version's own letter
  (`file_versions.revision`), not `files.revision`, which has already moved on.
- Obsolete files stay withheld from released-only packages.
- The share dialog's counts ("n documents included · k preliminary · m
  withheld") follow the same rule.
- The internal zip and the public zip share this builder and change together.
- Update `supplier-access.md`: a file under revision stays in a part package at
  its last released version, as its file-share section already says for files.

**Done when.** With the bracket drawing reopened and version 4 checked in, a
part link shows the drawing at Rev B and downloads version 3; with work in
progress included it shows version 4 stamped PRELIMINARY. Tests cover:
released, reopened, never released, obsolete, and both link types. No
migration.

### R4. Search shows revision and state — observed

**Today.** On `/search`, part rows show no state:
`src/app/(dashboard)/search/search-results.tsx` near line 261 reads
`part.lifecycle` and the API returns `lifecycleState`. File rows show "v4" and
no letter. The ⌘K palette shows a state and no revision.

**Build.**

- Fix the field name and type it so it cannot recur.
- File rows: "Rev C · v4 · WIP", plus "released Rev B" when there is one
  behind it. Part rows: revision and state.
- Palette rows (`src/lib/search/palette.ts`): the same, compactly.
- The state filter only affects files and ECOs (read in code). Make parts
  honour it, or hide it for kinds it does not apply to.
- If the ranked-search function (migration 072) has to return more columns,
  that is a migration.

**Done when.** Searching `RVW-1001` shows revision and state for the file and
the part, in the palette and on the page.

### R5. The supplier's file page says what it is — observed

**Today.** A file link's page shows the workspace name, the file name, its
type, "Rev B" and Download. It does not say Released, give a date, name the
part, or say the link will update. A file later made Obsolete keeps being
served with no notice (read in code).

**Build.** Show "Released · Rev B · {date released}", the linked part numbers,
and the sentence the part page already has about the link staying current. If
no release date is stored, add one in a migration instead of borrowing an
upload date. **Owner decision D3:** an Obsolete file's released-only link
stops serving it and tells the supplier to ask for the current document.
Update `supplier-access.md`.

**Done when.** A supplier can tell from the page alone that the drawing is the
released revision and when it was released.

---

## Stage H — history on the record

Do H1 before Stage C. H2 to H4 can follow Stage C.

### H1. Every file, part, ECO and BOM shows its own history — observed

**Today.**

- The file panel has two tabs, Properties and Versions.
- The part sheet lists related ECOs by title, with no dates and no people.
- The ECO page shows no status history and not who implemented it.
- Everything else is in the audit log, which is under the avatar menu → Admin,
  needs `audit.view` (Admin and Manager only), loads the newest 200 rows and
  links to nothing.

`src/app/(dashboard)/audit-log/page.tsx` lines 12–14 already say per-record
history belongs on the detail pages and is deliberately outside `audit.view`.
It was never built.

**Build.**

- One reader in `src/lib` that returns a record's audit rows, tenant-scoped and
  paged, including rows logged against related records:
  - file — its own rows, approval requests and decisions for it, and ECOs that
    released it;
  - part — its own rows, the ECOs that carried it, and its documents' releases;
  - ECO — its own rows, its items, and its approval decisions;
  - BOM — its own rows.
- `GET /api/{files|parts|ecos|boms}/[id]/history` on `withTenant`, gated by the
  right to view the record (for files, the folder check `loadFile` applies).
  Add each to the tenant-isolation suite.
- A History tab or section on the file panel, part sheet, ECO page and BOM
  page. One line per event in plain words, newest first, with links to the ECO,
  approval or release involved. For example: "Released as Rev B. Requested by
  A, approved by B." / "Reopened to start Rev C: {reason}." / "Checked in
  version 4: {comment}."
- Older rows often lack names: a BOM status row carries only the statuses, and
  an ECO status row does not carry the ECO number. Render from the row's
  `entityId`, not from `details` alone. From now on, every `logAudit` call for
  these four record types includes the record's name or number.
- Labels come from `src/lib/audit-labels.ts`. That file had another session's
  uncommitted edits when this plan was written; check before you edit it.

**Done when.** The bracket drawing's History shows its upload, both check-ins,
the release approval with who asked and who approved, the reopen, the ECO
release with a link, and the second reopen. A user without `audit.view` can
read it.

### H2. The audit log page is a usable index — observed

Loading past 200 rows is already tracked (see
[Already tracked elsewhere](#already-tracked-elsewhere)); do it once. Beyond
that:

- Each row links to its record.
- The Entity column names the record ("ECO-0011", "RVW-2000 bracket assembly
  Rev A"), not only its type.
- The visible summary never shows a raw id. The review saw `partId: c861…`,
  `tokenId: …` and `ecoId: …`.
- Text search runs on the server over the whole log. In the review, searching
  `RVW-1001` matched 21 of 96 rows and missed the ECO's approval and the BOM
  rows.

**Done when.** Searching a part number finds every row about that part and the
ECOs and BOMs it was on, and each row opens its record.

### H3. Dashboard activity names the record — observed

"Recent activity" reads "{person} · File Upload" with no record and no link
(`src/app/(dashboard)/page.tsx`, near 321–338).

- **Done when:** each row names the record and links to it.

### H4. The reason for a change travels with the release — read in code

Only the ECO's title leaves the ECO. The reason category and description stay
inside it; the Release page, its ZIP manifest and the shared release page carry
neither, and a Release's notes field is always empty (`src/lib/releases.ts`,
near 307–319).

- **Build:** the version row and the Release page show the ECO's reason category
  and the start of its description. The manifest carries them. Fill the
  Release's notes from the ECO.
- **Done when:** someone holding only a release package can read why the change
  was made.

---

## Stage C — change control that records what happened

### C1. An ECO cannot record a change that did not happen — observed

**Today.** ECO-0012 in the test workspace lists a drawing that was Released and
unchanged. It went Submit → Begin Review → Approve → Mark Implemented, ended
"ECO implemented", created a Release, and the drawing's only version now reads
"Released by ECO-0012 — RVW spacer length 12 -> 14 mm". Nothing about the
drawing changed.

**Why the code allows it.**

- `src/lib/eco-release-check.ts` near lines 228–230 treats an already-Released
  file as fine. That is right for a part that carries several documents of
  which one changed; it is wrong when nothing on the ECO changed.
- `implement_eco` sets `file_versions.ecoId` on a file's current version
  whenever it is empty, whether or not this ECO released that file
  (`migration-056`, near lines 166–170 and 309–313). Check which definition of
  the function is live before writing the next one.

**Build.**

1. Submit and implement refuse an ECO that would change nothing: no file in
   WIP, no part revision to set, no BOM to release. The blocker names the fix:
   "Nothing on this ECO has changed since it was last released. Start the next
   revision of {file}, check in the change, then submit." Use the existing
   blockers list (`details.blockers`, `eco-blockers-panel.tsx`).
2. On the Affected Items tab, a file that is Released reads "Released,
   unchanged — this ECO will not change it". The add-item dialog says the same
   when a Released file is picked, with a "Start revision" action that runs the
   reopen from C3 with this ECO as its reason.
3. The ECO page says the order once, where a first-time author will see it:
   "Make the change first: start the revision, check in the new version, then
   submit. Submitting locks the files."
4. A migration redefines `implement_eco` to stamp only versions of files it
   moved to Released in that call. Do not rewrite existing stamps. Put a
   read-only query in the migration's header that lists versions stamped by an
   ECO that did not release them (`file.eco_implemented` audit rows with
   `transitioned: false`), so the owner can see how many there are.
5. The same guard for a BOM item: attaching a BOM row that is already Released
   releases nothing (read in code). Say so in the picker.

Steps 1 to 3 carry the fix for the user and need no migration.

**Done when.** Repeating ECO-0012's steps is refused at Submit with the
sentence above. A part ECO where one of two linked documents changed still
goes through and stamps only the changed one. Route tests cover both.

### C2. ECO approval leaves a record, and reaches an approver — observed

**Today.** A new workspace is seeded with one approval workflow, assigned only
to the file transition "Approve & Release" (`src/app/api/tenants/route.ts`,
near 341–351). No workflow is assigned to ECOs, so an ECO moves by status
buttons. In the review one person clicked Submit for Review, Begin Review,
Approve and Mark Implemented. The Approvals page stayed "All caught up", and
the ECO's Approval tab said "No approval request — Submit the ECO to start an
approval workflow (if one is configured)." before and after approval.
Approvers are notified when an ECO is created, not when it is submitted (read
in code).

**Constraint.** `self-approval.md` stands. The aim is a truthful record and an
approver who knows something is waiting. Do not block self-approval.

**Build.**

1. **Record the decision on the direct path.** Approve and Reject open a
   dialog: comment optional to approve, required to reject. Store who, when and
   the comment. Prefer the shape approval decisions already have, so the
   Approval tab has one renderer; this needs a migration either way. The tab
   then reads "Approved by {name} on {date}" with the comment, and says so when
   the approver is also the author. For ECOs approved before this change, show
   what the `eco.status_change` audit rows say; do not rewrite data.
2. **Tell approvers.** When an ECO enters Submitted on the direct path, notify
   everyone holding `eco.approve` except the person acting, with a link to the
   ECO. Show those ECOs under "Needs My Review" on the Approvals page. On the
   ECO itself, a person who cannot approve sees who can.
3. **New workspaces route ECOs through Approvals.** Seed a second workflow,
   "Standard ECO Approval": one step, any one member of Approvers, signature
   label "Approved", assigned to the ECO Submitted trigger. Do not reuse
   "Standard Release Approval": its label makes the sign-off read
   `Sign off as "Released"`.
4. **Existing workspaces.** **Owner decision D1:** no backfill. Instead the
   Approval tab tells admins "No approval workflow is assigned to ECOs, so
   anyone with Approve ECOs can approve in one click", with a link to Admin →
   Workflows.
5. Hide Approve on the ECO page when a workflow governs approval. Today it
   shows and answers with a 409 (`functional-audit.md`, CHG-1, "Not done").

**Done when.** An ECO approved on the direct path shows who approved it, when
and their comment, and still shows it after the ECO is closed. An approver
other than the author is notified and finds the ECO from Approvals. A
workspace created after this change needs no setup for ECOs to go through
Approvals. Tests cover the recording, the notification and the seed;
`e2e/eco-release.spec.ts` still passes.

### C3. Reopening or obsoleting a released file asks why and tells people — observed

**Today.** ⋯ → Change State → "Revise → WIP" runs at once, with no
confirmation and no reason. "Mark Obsolete" is the same, and the seeded
lifecycle has no way back from Obsolete. Only the file's creator is notified
(read in code: `src/lib/notifications.ts`, near 205–235). No setting can
require an ECO.

**Build.**

1. Any transition out of the released state, and any into Obsolete, shows a
   confirmation that states the consequence and requires a reason. Build the
   consequence from facts: "Starts revision C. Rev B stays the released version
   on RVW-1001 and for suppliers until C is released." List the linked parts
   and how many share links are active. Store the reason on the audit row; H1
   shows it.
2. Notify the same people "File released" goes to: "{name} reopened {file},
   released at Rev B, to start Rev C: {reason}".
3. A workspace setting under Admin → Settings → Change control: "Released
   files can only be reopened from an ECO". **Owner decision D2:** off by
   default. When it is on, the vault refuses with a sentence that names the
   way, and the ECO's "Start revision" (C1) is the way.
4. The reopen runs in three places and all three must behave the same:
   `src/app/api/files/[fileId]/transition/route.ts`,
   `src/app/api/files/bulk-transition/route.ts` and
   `src/lib/approvals/completion.ts`. [`change-control.md`](change-control.md)
   records what happened the last time one of the three was missed.

**Done when.** Reopening from the vault asks for a reason, and the reason is on
the audit row and in the file's History. Everyone who can see the folder is
notified. With the setting on, the vault refuses and the ECO route works. Tests
cover all three code paths.

### C4. Approvers can open what they are approving — observed

**Today.** An approval card shows a title, "Transition … from In Review to
Released", the requester, a date and three buttons. Nothing on it is a link,
it shows no revision, and its chips "Approvers" and "Released" (the group and
the signature label) read as statuses. The notification links to the Approvals
list (read in code: `src/lib/approvals/start.ts`, near 277).

**Build.**

- The card's title links to the record: a file at `/vault?fileId=…`, an ECO at
  `/ecos/{id}`. Show "Rev A · version 2" for a file, with a preview. The same
  on "My Requests" and in the approve dialog.
- Label the chips: "Group: Approvers", "Signs as: Released".
- Opening a file by a bare `?fileId=` is reported to leave Change State, Rename
  and Delete dead unless the file is in the vault root (read in code:
  `src/components/vault/vault-browser.tsx`, near 147–193). Check, and fix it
  here if true, since this item adds another such link.

**Done when.** From the Approvals page, one click opens the exact file version
or ECO under review.

### C5. Releasing is called releasing — observed

**Today.** The word covers four things: a file's state, a BOM's status, the
Releases page (ECO packages only), and what "Mark Implemented" does. To release
a file a person opens ⋯ → Change State twice, the second time choosing
"Approve & Release → Released", which starts an approval and toasts "Approval
workflow started", then approves it on another page: nine clicks, and no
control is named Release. The file's own panel does not say an approval is
pending; only the list row does.

**Build.**

1. The file panel shows the file's available lifecycle transitions as buttons
   in its header, the one toward the released state first, instead of only
   under ⋯ → Change State. A transition that needs approval says so and names
   the group. The transitions read has to return that; it does not today (read
   in code: `src/app/api/lifecycle/[lifecycleId]/transitions/route.ts`).
2. After the request: "Sent for approval to Approvers", and a banner on the
   panel saying who it is waiting on and who asked.
3. **Owner decision D7:** rename the ECO button "Mark Implemented" to "Release
   changes". Before it runs, list exactly what it will release, from the plan
   the release check already computes, and say it cannot be undone.
4. The Releases page says that a file released on its own, without an ECO,
   does not appear there.
5. Update `e2e/eco-release.spec.ts`, any other spec that clicks these labels,
   and [`../GLOSSARY.md`](../GLOSSARY.md) if a term changes.

**Done when.** A first-time user releases a WIP file from its panel without
opening a menu and can see who it is waiting on. "Release changes" on an ECO
shows what it will release before it does.

---

## Stage V — one revision story

### V1. Write the revision model down and get the owner's answer — decision before code

Do not change when a revision letter moves until this is agreed. V3 to V6 do
not depend on it.

**What is true today.**

- A file has a revision letter and a version number, shown fused as "A.2"
  under the headings "Rev" and "Revision". Toasts say "version 2"; search says
  "v2". Nothing in the app explains the difference.
- A file's letter moves when a Released file is reopened, before anything
  changes. Each version row keeps the letter it was uploaded under. So after a
  reopen the header says "Rev B.2" while the Versions tab calls the same bytes
  "Rev A.2 · Current" (observed).
- A part has its own revision and state, and only implementing an ECO moves
  them (deliberate: `functional-audit.md`, CHG-4). Releasing a part's drawing
  from the vault leaves the part at WIP, rev A (observed).
- A part's first release by ECO must move it to B; choosing A is refused (read
  in code: `eco-release-check.ts` near 141–167, `ecos/[ecoId]/items/route.ts`
  near 188–207, and `implement_eco`).
- Implementing an ECO never changes a file's letter.
- Nothing can set or correct a file's letter. Every upload starts at A.
- Admin → Settings → "Revision Scheme" is saved and read by nothing.

**Recommended model to put to the owner**, as a new
`docs/decisions/revisions.md`:

1. Revision and version are shown separately everywhere: "Rev B · v3".
2. A file's letter moves at the first check-in after a reopen, not at the
   reopen. Until then the file is "Rev B, reopened", and a reopen with nothing
   checked in can be cancelled back to Released.
3. A part can be released at the revision it was created with.
4. A part and its documents may sit at different revisions: a drawing can be
   corrected without changing the part. The part sheet shows them side by side
   (R2) and does not hide the difference.
5. A starting revision can be given when uploading a file and when creating a
   part (V6).
6. The Revision Scheme setting is either wired or removed.

**Done when.** The decision doc exists, the owner has answered, and this plan's
V2 says what was agreed.

### V2. Build what V1 agreed

Not specified until V1 is answered. If the recommendation stands, it touches
the three reopen paths named in C3, `src/lib/vault-version-upload.ts`, the
release check and `implement_eco`, and needs a migration. Use `R2` and `Z` in
the tests.

### V3. Show revision and version as two things — observed

- **Build:** "Rev B · v3" in the vault's column, the panel header, Properties,
  the Versions tab, search and toasts. One line of help where it first appears:
  a version is every check-in; a revision is a released step. The Check-in
  permission is described as "Upload a new revision and release the lock"
  (read in code); it uploads a version.
- **Done when:** the same file is described the same way on every screen, and
  [`../GLOSSARY.md`](../GLOSSARY.md) agrees.

### V4. Releasing a BOM says what is not released — observed

**Today.** A BOM with a WIP part on it went Draft → In Review → Approved →
Released, by one person, in six clicks, with no warning and no confirmation.
"Move to Obsolete" is as immediate and has no way back. Delete on the BOM's own
⋯ menu has no confirmation, though the list's Delete does (read in code:
`src/app/(dashboard)/boms/boms-view.tsx`, near 933–940 against 1025–1048).

**Build.**

- Before a BOM becomes Released, by hand or when an ECO carrying it is
  submitted, list the lines whose part is not Released, whose sub-assembly is
  not Released, or that are not linked to anything. **Owner decision D6:** the
  person can go back or release anyway, and the list goes on the audit row.
- Confirm before Released and before Obsolete. Use the list's confirmation for
  the detail menu's Delete.

**Done when.** Releasing a BOM like `RVW-2000 bracket assembly` first shows
"1 line is not released: 002 PRT-00001 (WIP)" and needs a deliberate
confirmation.

### V5. A released BOM shows what it was released with — read in code

**Today.** A part line stores no revision. The items table and Export show the
part's revision and state as they are now, on released and superseded BOMs
too. The as-released picture exists only behind "View" in the Baselines panel,
which cannot be exported.

**Do not** repoint parents or store structure; `bom-structure.md` and
`change-control.md` section 4 say why.

**Build.**

- On a Released or Obsolete BOM, the revision column shows the value from the
  baseline captured at release, with a chip when the part has since moved
  ("now Rev C").
- Export of a released BOM writes the as-released values and adds a "Current
  Rev" column. The file states the BOM's status and release date.
- The baseline view gets Export.

**Done when.** After a child part is released at a new revision, its released
parent still shows the revision it was released with, plus the chip.

### V6. A starting revision for existing data — read in code

A team bringing in rev D drawings gets rev A on every one.

- **Build:** an optional Revision field on the upload dialog (default A),
  checked by `src/lib/revision.ts`, warning on reserved letters as the parts
  importer does. A Revision field on the New Part form; the API has accepted a
  starting revision since CHG-4. An admin can correct the letter of a WIP file
  that has never been released.
- **Also:** `files/[fileId]/transition/route.ts` near 149–152 tells the person
  to "Set the next revision on the file by hand", an action with no UI. Once
  this item lands, point the message at it.
- **Done when:** a drawing can be uploaded at rev D and released as rev D.

---

## Stage F — fit for a small team

### F1. Projects, Change Log and Lead Times are optional — sidebar observed, rest read in code

**Today.** Every workspace's sidebar has Projects, and a "Sales" group with
Change Log and Lead Times. None of the three links to a part, file, ECO or
release. Lead Times is a table of machine models. A change-log post or a
lead-time change notifies every active member by default, while reopening a
released drawing notifies one person.

**Build.** Per-workspace switches under Admin → Settings for the three
sections. Off hides the sidebar entry, the ⌘K entry, the dashboard cards and
the notification types, and the section's routes refuse. Existing workspaces
keep all three on. **Owner decision D5:** new workspaces start with them off.
Until the owner answers, ship the switches with everything on.

**Coordinate.** The change log had another session's uncommitted work when
this was written, and [`sales-visibility.md`](sales-visibility.md) is its plan.
The board's plan is [`project-board.md`](project-board.md). Read both before
touching either. The change-log composer cannot attach a part, file, ECO or
release although its API accepts them; add that to `sales-visibility.md`
instead of building it here.

**Done when.** A workspace with the three switched off shows a sidebar of
Dashboard, Library and Change, and receives none of their notifications.

### F2. The right people hear about a revision — read in code

The review workspace had one user and the person acting is never notified, so
none of this was observed. Test it with a second user in the test workspace.

- Reopen and obsolete are covered by C3.
- When a part is released at a new revision or made obsolete, notify the
  creators of the current BOMs that contain it, naming the BOM. A BOM has no
  owner field, only who created it; use that and do not add an owner concept
  here.
- The "ECO implemented" notification names the files and parts, not only how
  many.
- **Done when:** the creator of a BOM gets one notification naming their BOM
  when a part on it is released at a new revision.

### F3. The first run points at the core job — read in code

- The getting-started checklist
  (`src/app/(dashboard)/components/getting-started.tsx`, near 30–33) has four
  items: upload, part, BOM, ECO. Add "Release your first file" and "Invite a
  teammate". Each item opens the action, not the list page. The ECO item ticks
  when an ECO is submitted. Dismissing it is remembered per user on the server.
- Inviting someone takes avatar → Admin → Users → Invite User. Give admins an
  "Invite teammate" entry where they will see it.
- Empty states on Parts, BOMs, ECOs and Vendors get their action button. The
  Approvals empty state says how a request comes to exist.
- Replace placeholders that name one company or one vendor ("PACE
  Technologies" as a company name, "Stored in Supabase Storage on save.").
- The search pill shows "⌘K" on Windows; show "Ctrl K" there.
- **Done when:** a new workspace's dashboard leads to a released file and an
  invited teammate without the person opening the avatar menu.

### F4. Where-used answers the question — section observed, rest read in code

Reaching parent assemblies is already tracked (see below). When it is done,
also: one row per assembly at its current revision, with superseded revisions
behind a toggle; a failed load says so (today it reads "Not used anywhere
yet.", `src/app/(dashboard)/parts/parts-view.tsx` near 213–216); and the file
panel shows where-used through the file's linked parts.

### F5. Building a BOM by hand — picker observed, rest read in code

- The part picker shows each part's revision and state (observed missing).
- "Add item" can add several lines without closing.
- The BOM list has a search box.
- The page's "Import" accepts only the QuickBooks build-list layout. An
  ordinary spreadsheet gets "No BOM rows found…" with no pointer to the per-BOM
  "Import CSV". Add the pointer, and give the per-BOM import a preview before
  it writes. [`cad-erp-integration.md`](cad-erp-integration.md) owns import
  depth; read it first.

---

## Already tracked elsewhere

Found again by this review. Do each once, and strike it in both plans.

| Finding                                                                                                                                                         | Where it lives                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| A closed ECO can be deleted, which breaks the "Released by ECO-…" link and the Release's link back                                                              | `functional-audit.md`, CHG-6                           |
| The audit viewer loads the newest 200 rows                                                                                                                      | `functional-audit.md`, AUD-1 to AUD-5                  |
| Settings that do nothing: Revision Scheme, Release Number Prefix, Require checkout comment, Maximum Upload Size, Allowed File Extensions (confirm each by grep) | `functional-audit.md`, Stage 4, "dead settings"        |
| Lifecycle states are matched by name, so renaming "Released" strands the freeze, the share links and everything in Stage R                                      | `functional-audit.md`, "Still open — Vault", and CHG-5 |
| Where-used never reaches parent assemblies                                                                                                                      | `functional-audit.md`, "Still open — BOMs"             |
| `GET /api/parts` stops at 200 with no paging                                                                                                                    | `functional-audit.md`, "Still open — Parts"            |
| Effectivity is recorded on an ECO and ignored when it is implemented                                                                                            | [`change-control.md`](change-control.md), item 3       |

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
