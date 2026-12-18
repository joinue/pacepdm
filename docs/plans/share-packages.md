# Share packages: one link, many parts and drawings, and proof they are current

**Started:** 2026-12-18 · **Last updated:** 2026-12-18 · **Status:** Proposal.
Nothing built. Checked against the share-link code as of `955ce10`.

<!-- plan-metrics
share-package-modules: 0
-->

> Verified by `npm run lint:plans`. `share-package-modules` counts
> `src/lib/share-package*.ts` (tests excluded) and stays 0 until Stage 1
> starts.

Sourcing asked for one share link that gives a supplier several parts and
drawings at once. Today a link points at exactly one thing (`share_tokens`
has one `resourceType` and one `resourceId`), so an RFQ for twelve parts
means twelve links in an email.

The second requirement matters more than the first: **when sourcing sends a
package, it must be the most up-to-date data, and the person sending it has
to know if it isn't.** If a supplier quotes Rev B while Rev C is in review,
the result is a wrong quote, or wrong parts on the dock. So this plan is
really about three controls: a check **before** sending, a record **at**
sending, and a watch **after** sending. The multi-item link is what carries
them.

## What already exists, and is reused rather than rewritten

- **Part links resolve at view time** (`src/lib/part-package.ts`). A link
  follows the part to its next released revision, and each file is handed
  over at its _released version_, not its latest check-in
  (`pickPartDocumentVersion`, `src/lib/released-version.ts`). Obsolete files
  never go out. A package is a list of these, not a new resolver.
- **Released-only by default; `includeWip` stamps PRELIMINARY.** The share
  viewer stamps each row, and the zip prefixes file names and writes
  `READ-ME-FIRST.txt` plus `manifest.json` (`partTrailer`). The package
  inherits both unchanged.
- **The creator's folder access applies** (`shareFolderFilter`,
  `src/lib/share-scope.ts`). A file the creator cannot open is not on the
  link, and the guest is not told it exists.
- **Stale neutral copies are already detected** (`src/lib/neutral-copies.ts`).
  A PDF/STEP last changed more than 30 minutes before its SOLIDWORKS source
  is `stale`. Today that is shown in the vault, and it becomes a pre-send
  check here.
- **Only the share dialog sees what was left out** (`filesWithheld`,
  `filesHidden`, `preliminaryCount`). The package check below generalises
  that.
- **Guest-facing plumbing:** password, expiry, revoke, the access log
  (migration 037), the click-time signed file route
  (`/api/public/share/[token]/file`, via `resolveSharedDocument` in
  `src/lib/share-document.ts`), and the rate-limited zip route.

What is missing: a link that holds a list, and any check that looks past
"is it released?" to "is it about to change, and is what I'm sending
consistent with itself?"

## Shape

**A package is a saved list; a link points at a package.** Sourcing builds
"Bracket assembly RFQ" once and then makes **one link per supplier** from it.
Each link has its own password, expiry, access log and revoke, so you can
see which supplier opened which drawing and cut one off without touching the
others. The item list lives on the package, so adding a forgotten drawing
reaches every supplier on it, and each edit is checked and audited like
the first send (see Stage 3).

```
share_packages        id, tenantId, name, note, createdById, createdAt, updatedAt
share_package_items   id, tenantId, packageId, itemType ('part'|'file'|'bom'),
                      itemId, position, addedById, addedAt
share_tokens          + resourceType 'package', resourceId = share_packages.id
share_link_sends      id, tenantId, shareTokenId, sentAt, sentById,
                      snapshot jsonb, findings jsonb, acknowledgedAt
```

- Part, file and BOM items. Releases are not item types: a release is
  already a frozen set and has its own link.
- `share_link_sends` is the record of what the link showed when it was made
  (and after each package edit). It is **not** what the page renders, because
  the page stays live. It is what drift is measured against and what an
  auditor reads. See the "At send" controls below.
- All three new tables get RLS on with no policies (deny-all) in the
  migration that creates them, are added to `npm run probe:rls`, and are only
  reached through `withTenant`. The `share_tokens_resourceType_check`
  constraint is widened in the same migration, idempotently.
- Cap: 200 items per package. That is well past a real RFQ and keeps the
  check and the zip bounded. Every read pages with `selectAll`/`selectAllIn`.

## The currency controls

Each check returns a finding with a level, an item, and one plain sentence.
The levels are:

- **Stop:** the link cannot be made with this item as it is. The sender
  removes it, swaps in the replacement, or turns on "include work in
  progress", which labels the item PRELIMINARY for the supplier.
- **Confirm:** the link can be made, but the sender has to tick that they
  have seen it. The tick, and the findings as they stood, go into
  `share_link_sends.findings` and the audit row.
- **Note:** shown, nothing required.

The check is one function, `checkSharePackage` in
`src/lib/share-package-check.ts`. The compose dialog calls it to show the
findings, and **the mint route runs it again on the server** and refuses a
link whose Stop findings are unresolved or whose Confirm findings were not
acknowledged. The acknowledgement names the finding ids it covers, so a
finding that appeared between dialog and click (someone released something)
is not covered by a stale tick. The client cannot skip it.

### Before send: is everything in it current?

| #   | Check                                                                                                                                                                                                               | Level                             | Source of truth                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------- |
| 1   | **Nothing released.** The part or file has no released version, so a released-only link would show the supplier an empty row.                                                                                       | Stop (or PRELIMINARY with WIP)    | `releasedVersion`, `pickSharedFileVersion`                                |
| 2   | **Obsolete or superseded.** The part or file is Obsolete; the BOM was superseded (`supersededById`). Offer the replacement in one click when there is one.                                                          | Stop                              | `isObsoleteState`, `boms.supersededById`                                  |
| 3   | **Change in progress.** The item is on an open ECO. Approved-but-not-released says "Rev C is approved and will release soon; the supplier will see Rev B." Draft and in-review say "ECO-014 is changing this part." | Confirm (approved) / Note (draft) | `eco_items.partId`/`fileId` joined to `ecos.status` via `status-flows.ts` |
| 4   | **Newer work than released.** The file is checked out, or reopened with check-ins past its released version. The supplier gets the released one; the sender is told a newer one is in progress.                     | Note                              | `checkedOutById`, `currentVersion > releasedVersion`                      |
| 5   | **Stale exported copy.** The PDF or STEP going out was last changed before its SOLIDWORKS drawing or model.                                                                                                         | Confirm                           | `rankCopies(...).stale`                                                   |
| 6   | **No viewable copy.** A SOLIDWORKS drawing with no PDF beside it. Most suppliers cannot open `.SLDDRW`.                                                                                                             | Confirm                           | `neutralCopyExtensions`, `rankCopies`                                     |
| 7   | **Revision mismatch.** The part is at Rev C but its primary drawing's released version was checked in as Rev B.                                                                                                     | Confirm                           | `parts.revision` vs `file_versions.revision`                              |
| 8   | **Part with no released drawing.** The part is released but no document on it is.                                                                                                                                   | Confirm                           | `filesWithheld` with no released file                                     |
| 9   | **Hidden from you.** Linked files in folders the sender cannot open are left out. Shown as a count, the same way the share dialog shows it today.                                                                   | Note                              | `filesHidden`                                                             |
| 10  | **Duplicate.** A file listed on its own and also on a part in the package. It is shown once.                                                                                                                        | Note                              | item resolution                                                           |
| 11  | **Incomplete assembly (later).** A BOM or assembly in the package uses parts that are not in it. Offer "add the 4 missing parts."                                                                                   | Note                              | `where-used`, BOM lines                                                   |

Checks 1, 2 and 9 are what the part link already enforces silently. The
change is that the sender now sees them per item, before sending. Checks
3–8 are new. Check 11 is about completeness, not currency, so it is Stage 6.

**Strictness is a workspace setting, not hard-coded.** Under
Settings → Sharing: "Require confirmation for change-in-progress and
stale-copy warnings" (default on), and "Block sending a part that is on an
approved ECO" (default off). Some teams want the hard stop and others
quote ahead of every release. Neither choice belongs in the code.

### At send: record exactly what went out

When the link is minted, write a `share_link_sends` row:

- `snapshot`: for each item, what the page resolves to at that moment: the
  part number and revision, and each file's id, name, version, revision
  letter, released-at, and whether it is PRELIMINARY.
- `findings`, and which ones the sender acknowledged.

The audit row (`share.create`) carries the package id, item count, finding
counts and the send id. That answers "what exactly did supplier X receive
on Dec 18, and was anyone warned?" without reconstructing history.

The zip gets a top-level `PACKAGE-CONTENTS.txt` listing every part, revision,
file and version with its released date, plus "Generated <time>. This
link always shows the latest released revision; if you saved files from it,
check the link again before ordering." Each part folder keeps its existing
`manifest.json`/`READ-ME-FIRST.txt`.

### After send: catch drift and tell both sides

The link stays live, so a supplier who reopens it sees the new revision. The
risk is the supplier who downloaded on day one and quotes on day ten, so:

1. **Sender is notified.** When `implement_eco` releases a new revision of
   a part or file that is on an active package link, or makes one Obsolete,
   the link's creator gets an in-app notice (and email when email is on):
   "RVW-1001 is now Rev C. 3 active links show it; Acme last opened theirs
   on Dec 12, when it was Rev B." This is built in the release path beside
   `eco-release-notices.ts`, wrapped in `sideEffect`, and computed by
   comparing against the latest `share_link_sends.snapshot`.
2. **Supplier sees it on the page.** An item whose revision differs from the
   send snapshot shows "Revised since this link was sent: Rev B → C". The
   package header says "2 items have been revised since Dec 18". No
   internal detail (no ECO numbers, no reasons) is shown unless the ECO's
   change summary is already what a release link shows.
3. **Share links admin page:** a "Changed since sent" column, filterable,
   so sourcing can see every link that needs a "please re-quote" email.
4. **Re-send.** "Mark as re-sent" reruns the check and writes a new
   `share_link_sends` row, which becomes the new baseline. The badge
   clears, and the audit shows the second send.
5. **Later:** a Note when a new ECO is opened against an item on an active
   link ("ECO-020 now changing a part Acme is quoting"). This is useful but
   noisy, so it ships behind its own notification preference.

### Live, or pinned?

Live is the default and matches part links: a link always shows the current
released revision. Some RFQs need the opposite: "quote exactly these
revisions." **Pinned** is an option on the link: the page renders the
`share_link_sends` snapshot's versions, and when a newer revision exists the
item says "A newer revision has been released. Ask <workspace> for an updated
package" instead of silently showing old data as current. Pinning needs
version-exact file serving, which `resolveSharedDocument` already does by
version. It is Stage 5 and gets built only if sourcing asks after using
live links.

## Stages

Each stage ships on its own and leaves main working.

**Stage 0: settle the open questions** (below) with sourcing. No code.

**Stage 1: data and resolver.** Migration (three tables, RLS deny-all,
widened check constraint, idempotent, leading comment block per
`migration-039`), `probe:rls` list, `src/lib/share-package.ts`:
`resolveSharePackage(db, row)` maps each item through `buildPartPackage` /
`pickSharedFileVersion` / `shared-bom.ts` under the creator's
`shareFolderFilter`. Add a `package` branch to `resolveSharedDocument` so the
file route serves only documents on the package. Tests: tenant isolation on
every item read, a part in another tenant's id, a file the creator can no
longer see, an obsolete item, more than 1,000 part files.

**Stage 2: the check.** `src/lib/share-package-check.ts` with checks 1–10
as pure functions over a loaded snapshot, each with its own test. Read-only
endpoint `POST /api/share-packages/check` (`withTenant`,
`SHARE_CREATE`). Workspace settings for strictness, with a `PERMISSION_INFO`
entry if a new permission turns out to be needed (I don't expect one).

**Stage 3: package CRUD and minting.** `/api/share-packages` (create, rename,
add/remove items, delete) and the `package` branch of
`POST /api/share-tokens`, which runs the check again, rejects unresolved
Stops and unacknowledged Confirms (400 with the finding ids), writes
`share_link_sends`, and calls `logAudit`. An item edit on a package with
active links runs the check and writes a send row for each link. Idempotency
key on create per `src/app/api/boms/route.ts`. Route tests with a mocked
client.

**Stage 4: the screens.**

- "Share selected" from the parts list and the vault (multi-select), and
  "Add to package…" on a part or file's own panel.
- The package dialog: items with their findings inline, the Confirm
  checkboxes, the existing link options (password, expiry, download,
  include WIP), and "New link for another supplier" on a package that
  already has links.
- The guest viewer: a `package` branch in `share-viewer-client.tsx`, a list
  of items, each opening the existing `PartContentView` / file / BOM view,
  plus "Download all".
- The zip route's package branch, with `PACKAGE-CONTENTS.txt`.
- `loading.tsx` shaped like the page; `MiddleTruncate` on part numbers and
  file names.
- Help article in `src/lib/help/categories/` for sharing, same commit.

**Stage 5: drift.** Release-path notices, "revised since sent" on the guest
page, the admin column, "Mark as re-sent". Then pinned links if asked.

**Stage 6: completeness.** Check 11 (missing assembly children) and the
"ECO opened on a shared item" notice.

E2E (Playwright): build a package of two parts, see a Confirm finding for
a stale PDF, acknowledge, mint, open as guest, release Rev C of one part,
see the sender's notice and the guest's "revised since sent" badge.

## Open questions for sourcing

1. **One link per supplier, or one link for all?** The plan assumes one per
   supplier. If they want one shared link, the access log can't tell
   suppliers apart and a revoke cuts everyone off.
2. **Live or pinned by default?** The plan says live, with pinned as an
   option later. Ask whether quotes are ever tied to a specific revision on
   paper.
3. **Should "on an approved ECO" block sending?** The plan makes this a
   workspace setting, default off. Ask which they expect.
4. **Do they need the BOM in the package, or only the parts?** BOM items are
   cheap to include since `shared-bom.ts` exists. Ask whether suppliers
   should see quantities.
5. **Who gets the drift notice?** The plan says the link's creator. A
   sourcing team may want everyone with `SHARE_CREATE`, or a named buyer.

## Not in scope

RFQs, quotes, supplier replies and supplier accounts. Procurement lives in
the owner's other project, and this plan stops at "send a supplier the right
drawings and know when they go stale."
