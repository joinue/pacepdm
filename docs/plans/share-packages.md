# Supplier sharing: checks before sending, a Shared page, then packages

**Started:** 2026-12-18 · **Last updated:** 2026-12-18 · **Status:** Steps 1
to 3 built. Step 4 (a BOM's parts' drawings) is a proposal; the rest waits
on sourcing.

<!-- plan-metrics
share-package-modules: 2-->

> Verified by `npm run lint:plans`. `share-package-modules` counts
> `src/lib/share-package*.ts` (tests excluded): the resolver and the server
> helpers.

Sourcing asked for one share link that gives a supplier several parts and
drawings at once, and for confidence that what goes out is the most
up-to-date data. Today a link points at exactly one thing, so an RFQ for
twelve parts means twelve links in an email.

The first version of this plan built the multi-item link first and hung
eleven checks, a send log, pinned links and strictness settings off it. It
was reviewed the same day and cut down, for three reasons:

- **The checks belong on every link, not only on packages.** A single-part
  link is how sourcing shares today, and it had none. So they come first.
- **A package has nowhere to live.** It is not attached to one record, and
  the only list of links is an admin page most of sourcing cannot open. So
  the page comes second.
- **Eleven warnings is ten too many to read.** The ones kept are the ones
  that predict a wrong quote.

The standing rules for all of this are in
[`../decisions/supplier-access.md`](../decisions/supplier-access.md). Read
"The sender is warned before the link is made" there before changing Step 1.

## Step 1: checks in the share dialog, and a notice when it changes — built

What exists:

- **The check.** Rules in `src/lib/share-check.ts`, facts in
  `src/lib/share-check-server.ts`, read by the dialog through
  `GET /api/share-tokens/check`. Four findings ask for a tick (the link would
  open on nothing; Obsolete; an ECO that is approved or in review; a PDF or
  STEP older than the SOLIDWORKS document of the same name). Two are only
  mentioned (a draft ECO; a SOLIDWORKS drawing with no PDF).
- **The server enforces it.** `POST /api/share-tokens` reads the findings
  again and answers 409 unless each warning's key is in `acknowledged`. What
  was acknowledged is in the `share.create` audit row.
- **The notice.** When an ECO releases a new revision of something with an
  active link, or makes it obsolete, the link's creator is told how many of
  their links carry it and how many had been opened
  (`src/lib/share-link-notices.ts`, called from the implement route).
- The help article "Share outside your workspace" describes both.

What Step 1 does not do, so nobody assumes it does:

- **A file or part released by hand sends no notice.** Only the ECO implement
  route calls `shareLinkCreatorsToTell`. The other ways into Released are
  `transitionFile` (directly, and through the approval engine when the
  transition has a workflow) and `/api/files/bulk-transition`. Hook them
  where `notifyFileTransition` is called.
- **The recipient is told nothing.** Their page shows the new revision; it
  does not say "this changed since you last looked". That is in Step 2's
  list, because it needs the same "since last opened" reading.
- **A BOM's lines are not checked.** A BOM link is checked for its own state
  and ECOs, not for whether a part on it is mid-change.

Learned while building it:

- The fake Supabase client in tests does not follow embedded selects, so the
  check's reads are flat (child table by id, then the parent through the
  scoped client). Keep them that way or the loader cannot be tested.
- The stale-copy check runs one query per exported copy, capped at 25. Fine
  for one part. A package of 200 parts must load its facts in bulk and call
  the pure `shareFindings`, not call `loadShareFindings` per item.

## Step 2: a Shared page, and a supplier on each link — built

Built (standing rules in `supplier-access.md`, "Finding a link again" and
"Which links need a look"):

- **The Shared page** (`/shared`, in the sidebar, "Create share links"): the
  caller's links from `GET /api/share-tokens/mine`. Someone with "Manage
  settings" gets "Everyone's" (`/api/share-tokens/all`). The admin page went;
  `/admin/share-links` redirects to `/shared?who=everyone`, and the admin hub's
  "Share links" card opens it.
- **Needs attention**, a filter with a count on your own links, and the
  reasons on every working row: revised since last opened, now obsolete, not
  opened a week after it was made, expires within a week
  (`src/lib/share-link-attention.ts`, dates from `src/lib/share-link-standing.ts`).
  Part release dates come from implemented ECOs (`ecos.implementedAt`); a part
  is only released through one. BOM release dates from `bom_snapshots`.
- **The recipient's page** says "Revised since this link was last opened",
  with the date, and marks each document of a part link released since.
- The ECO release notice opens `/shared?view=attention`.

Also built, after migration 094 was pasted (2026-12-18):

- **Who it was for.** "Supplier (optional)" in the share dialog, from Vendors
  (`share_tokens.vendorId`). The dialog and the Shared page say "Sent to"
  and the supplier on each link; clicking the name filters to that supplier
  (`?vendor=`, `vendorId=` on both list routes). A vendor's record has "Links
  sent to this vendor", which opens that list.

Not done, on purpose:

- A link made before 094, or without a supplier, cannot be given one
  afterwards. Add an edit on the Shared page row if sourcing asks.
- "Needs attention" is not offered on Everyone's: those links come a page at
  a time, and filtering one page would hide the rest. The reasons still show
  on each row.

Learned while building it:

- `lastAccessedAt` on the token row the content route reads is the open
  _before_ this one: `bumpAccessCount` is void-called after the row is read.
  That is what makes "since you last opened" work without a second column.
- `files.releasedAt`, `ecos.implementedAt` and `bom_snapshots.snapshotAt` are
  `timestamp` without a zone; `lastAccessedAt` has one. Compare through
  `instantMs` (which uses `parseInstant`), never as strings or with
  `Date.parse` on the raw value.

## Step 3: packages — built

Built (migration 096; standing rules in `supplier-access.md`, "Consequences"):

- `share_packages` and `share_package_items`, RLS on with no policies, both
  in the tenant registry and the RLS probe. The `package` link type, with the
  two resourceType CHECKs widened.
- Each item resolves by its own link's rule (`src/lib/share-package.ts`),
  under the link creator's folder access. The file route serves only the
  package's documents. "Download all" is one zip: a folder per part, loose
  files at the top, `PACKAGE-CONTENTS.txt`, and `READ-ME-FIRST.txt` with
  `PRELIMINARY-` names when anything is preliminary.
- The pre-send check runs each item's own and names it; the `share.create`
  audit row records what each item showed.
- Adding to a package with working links needs the added items' warnings
  ticked (409 with the findings otherwise). Deleting a package revokes its
  links.
- Needs attention and the ECO release notice reach package links: a package
  is as revised as its latest item.
- Screens: "Add to package…" on a part's panel, "Share (n)" for a selection in
  the vault or the Parts Library (ticked parts are kept across filters and
  searches until cleared), and Shared → Packages, with a sheet per package (rename, note,
  take out, make a link, delete). The recipient's page lists every item, each
  as its own link shows it.

Not done, on purpose:

- **BOM lines are not expanded into the package.** Adding a BOM shows its
  table; its parts' drawings are not added for you. Step 4 plans it.
- **No screen adds a BOM to a package yet.** The routes take BOM items; Step
  4 adds the entry point.
- **A BOM inside a package still renders its own `h1`** on the recipient's
  page. Cosmetic.
- **Each item runs its own check**, so the pre-send check and the page do one
  set of reads per item. Fine at RFQ sizes; the 200-item cap bounds it. Load
  facts in bulk if packages grow.

## Step 4: a BOM's parts' drawings in a package — proposal

**Status:** proposal, 2026-12-18. Nothing built. About half a day, plus a
migration the owner pastes.

**Why.** A supplier quoting an assembly needs the drawing of every part they
will make, not just the BOM table. Today a BOM in a package shows the table
only, and the sender has to add each part by hand and keep the list in step
with the BOM. Worth building if sourcing sends whole assemblies to one shop;
if they split assemblies across shops, ticking parts in the Parts Library
already covers it (see the open question below).

### Decisions

- **A choice made per BOM item, not automatic.** When a BOM is added to a
  package, the sender picks what goes with it:

  | Choice                      | What the supplier gets                                         |
  | --------------------------- | -------------------------------------------------------------- |
  | The table only              | Today's behaviour                                              |
  | The parts we make (default) | Table, plus each Manufactured or Sub-Assembly part's documents |
  | Every part                  | Table, plus every part's documents                             |

  "Parts we make" is by part category: `MANUFACTURED` and `SUB_ASSEMBLY` in,
  `PURCHASED`, `STANDARD_HARDWARE` and `RAW_MATERIAL` out. One constant in
  `src/lib/share-package.ts`, so the rule is not written twice. A shop quoting
  machined parts does not need the fastener catalogue pages, and a purchased
  part's drawing is often the vendor's, not ours to send.

- **Live, like everything else in a package.** The expansion is worked out on
  every request from the BOM revision the link shows (`pickSharedBom`), so a
  revision that adds a part puts its drawing on every link, and one that drops
  a part takes it off. That is the point of packages. The cost, accepted: a
  supplier can be sent a new part without anyone choosing to send it. The
  revision notice and "Needs attention" already flag the link when the BOM is
  released, which is when that happens.
- **Every level, each part once.** Sub-assemblies are followed through
  `bom_items.linkedBomId` (docs/decisions/bom-structure.md), each child BOM at
  its own released revision in effect. A part used in three places appears
  once. A cycle stops the walk, as `bom-rollup.ts` does (`BomCycleError`). A
  free-text line with no part has no documents and is skipped.
- **A part also added on its own is shown once,** at the top level, and the
  BOM's list says it is above.
- **Each part's documents follow the part's own link rule**
  (`buildPartPackage`: released versions, the creator's folder access,
  PRELIMINARY with work in progress). That can disagree with the BOM: a BOM
  released with RVW-1001 at Rev B, while the part is now released at Rev C,
  shows the Rev C drawing under a table that says B. This is a currency
  problem, so it is shown, not hidden:
  - the pre-send check adds a **confirm** warning, "BOM Frame lists RVW-1001
    at Rev B; its released drawing is Rev C";
  - the supplier's page says it on the part: "This BOM was released with
    Rev B. The documents here are Rev C, the current release."
- **A cap on what a package resolves to, not just what it stores.** The 200
  stored items stay; the expanded parts count toward a new cap of 300 parts
  per package. Adding a BOM whose expansion would pass it is refused with the
  count. If a BOM later grows past it, the page shows the first 300, and the
  pre-send check, the package sheet and "Needs attention" say so. The
  recipient is not told.

### Changes

1. **Migration** (next free number, checked against `origin/main` before
   committing): `share_package_items."bomParts"` text, nullable, CHECK in
   (`'none'`, `'made'`, `'all'`). Null reads as `'none'`, so existing BOM
   items keep today's behaviour. Idempotent. No new table, so no new RLS.
2. **`src/lib/share-package.ts`:** `expandBomParts(db, tenantId, bomId,
mode, includeWip)` walks the lines of the revision the link shows and
   returns part ids in BOM order, with the revision each line was released
   with (the `bom-as-released.ts` baseline) and the BOM path for display.
   `resolveSharePackageItems` adds `parts: PartPackage[]` to a BOM item.
   `packageDocuments`, `packageSnapshot` and the zip include them; the zip
   puts them in a folder per part inside the BOM's folder.
3. **Bulk part packages.** Expansion makes "one `buildPartPackage` per part"
   too slow for a page view. Add `buildPartPackages(db, tenantId, partIds,
options)`, the same rule over batched reads, and have the single-part
   function call it. Its existing tests are the contract.
4. **Check** (`share-check-server.ts`): run each expanded part's own checks,
   named "BOM Frame › RVW-1001", plus the revision-mismatch warning and the
   cap warning. Load facts in bulk here too: per-item checks over 100 parts
   would be hundreds of reads.
5. **Standing and notices:** a package link's standing includes the expanded
   parts. The release notice reaches a package link when a released part is
   on a BOM it expands: part → `bom_items` → the BOMs carrying it → package
   items with `bomParts` set.
6. **Routes:** `POST /api/share-packages` and `PATCH` accept `bomParts` on a
   BOM item, and `PATCH` can change it on an existing one (checked like an
   addition when links are out). The cap is enforced in both.
7. **Screens:**
   - "Add to package…" in a BOM's ⋯ menu and on the BOM page, with the
     choice above (default "The parts we make"). No screen adds a BOM to a
     package today.
   - `AddToPackageDialog` shows the choice whenever a BOM is among the items.
   - The package sheet shows a BOM item as "Frame, with 12 parts we make",
     and lets the choice be changed.
   - The supplier's page: under the BOM's table, each part as it shows on a
     part link, a heading level down, with the mismatch note where it
     applies. The BOM's own heading stops being an `h1` inside a package.
8. **Help** ("Share outside your workspace"), `supplier-access.md`
   (expansion is live; the mismatch rule), and this plan.

### Tests

- `expandBomParts`: made, all and none; nested BOMs at their own released
  revision; a part used twice; a cycle; a free-text line; another
  workspace's linked BOM ignored; a part in a closed folder leaves out its
  documents only.
- The mismatch warning and the supplier's note, both directions.
- The cap: refused at add, truncated at view, said to the sender only.
- The notice reaching a package through a BOM it expands.
- Route tests for `bomParts` on create and change; the dialog offering the
  choice only when a BOM is among the items.

### Open question for sourcing

Do they send a whole assembly to one shop, or split it by process
(machined, sheet metal, purchased)? Whole assemblies: build this. Split: the
Parts Library's tick-and-share already does the job, and this can wait.

## Left out until someone asks

- **Pinned links** that hold the revisions they were made with and say when a
  newer one exists. Live is the default everywhere; build this only if
  sourcing ties quotes to a revision on paper.
- **Workspace settings for strictness** (for instance, an approved ECO blocks
  sending outright). Two levels is enough until a team wants a third.
- **A notice when a new ECO is opened** against something already shared.
  Useful and noisy.

## Open questions for sourcing

1. **One link per supplier, or one for all?** The plan assumes one each. A
   shared link cannot tell suppliers apart in the access log, and revoking it
   cuts everyone off.
2. **Is a quote ever tied to a specific revision on paper?** If so, pinned
   links move up.
3. **Should a supplier see BOM quantities,** or only the parts and drawings?
4. **Who should hear that a shared part was revised:** the person who made
   the link (built), or the whole sourcing team?

## Not in scope

RFQs, quotes, supplier replies and supplier accounts. Procurement lives in
the owner's other project; this stops at "send a supplier the right drawings
and know when they go stale."
