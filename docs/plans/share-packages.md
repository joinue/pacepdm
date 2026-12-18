# Supplier sharing: checks before sending, a Shared page, then packages

**Started:** 2026-12-18 · **Last updated:** 2026-12-18 · **Status:** Steps 1
to 3 built. What is left is optional and waits on sourcing.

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
  the vault, and Shared → Packages, with a sheet per package (rename, note,
  take out, make a link, delete). The recipient's page lists every item, each
  as its own link shows it.

Not done, on purpose:

- **No multi-select in the parts list.** Parts are added one at a time from
  their panel. Add selection there if sourcing builds big packages often.
- **BOM lines are not expanded into the package.** Adding a BOM shows its
  table; its parts' drawings are not added for you. Completeness (below)
  would do it.
- **A BOM inside a package still renders its own `h1`** on the recipient's
  page. Cosmetic.
- **Each item runs its own check**, so the pre-send check and the page do one
  set of reads per item. Fine at RFQ sizes; the 200-item cap bounds it. Load
  facts in bulk if packages grow.

## Left out until someone asks

- **Pinned links** that hold the revisions they were made with and say when a
  newer one exists. Live is the default everywhere; build this only if
  sourcing ties quotes to a revision on paper.
- **Workspace settings for strictness** (for instance, an approved ECO blocks
  sending outright). Two levels is enough until a team wants a third.
- **Completeness:** an assembly in a package that uses parts not in it.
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
