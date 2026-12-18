# Supplier sharing: checks before sending, a Shared page, then packages

**Started:** 2026-12-18 · **Last updated:** 2026-12-18 · **Status:** Steps 1
and 2 built, but for the supplier on each link (needs a migration). Step 3
not started.

<!-- plan-metrics
share-package-modules: 0
-->

> Verified by `npm run lint:plans`. `share-package-modules` counts
> `src/lib/share-package*.ts` (tests excluded) and stays 0 until Step 3
> starts.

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

## Step 2: a Shared page, and a supplier on each link — Shared page built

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

Left, and why it is not done yet:

- **Who it was for.** `share_tokens.vendorId`, optional, picked from the
  Vendors list in the share dialog; the free-text label stays. A vendor's
  record then lists what they have been sent, the Shared page names the
  supplier on each row, and a part's share dialog names it on each link.
  `supabase/migrations/migration-094-share-link-vendor.sql` adds the column,
  its foreign key to `vendors` (ON DELETE SET NULL) and an index; it was run
  twice on a local PostgreSQL 15 cluster. The code waits until it is pasted
  and confirmed live (PostgREST OpenAPI lists `share_tokens.vendorId`): no
  code on a live path may touch the column before then. The route that writes
  it must check the vendor through the scoped client, since the foreign key
  accepts another workspace's vendor id.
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

## Step 3: packages

A package is a saved list of parts, files and BOMs, and a link points at a
package. Sourcing builds "Bracket assembly RFQ" once and makes **one link per
supplier** from it, each with its own password, expiry, access log and
revoke.

- **It is a live view, like a part share**, not a third model: each item
  resolves by the rule its own link would (`buildPartPackage`,
  `pickSharedFileVersion`, `shared-bom.ts`) under the link creator's folder
  access. `supplier-access.md` says a set of N files must be one of the two
  models; this is the live one. A frozen set is still a release.
- **Tables:** `share_packages` (id, tenantId, name, note, createdById) and
  `share_package_items` (packageId, itemType, itemId, position). RLS on with
  no policies in the same migration, and both added to `npm run probe:rls`.
- **A new share resource type needs four things** (`supplier-access.md`,
  "Consequences"): the `ShareResourceType` union, branches in the public
  resolve and content routes, and a widened CHECK on both
  `share_tokens.resourceType` and `share_token_access.resourceType`. Add a
  `package` branch to `resolveSharedDocument` too, so the file route serves
  only documents on the package.
- **The check runs over every item** and names the item in each finding. One
  tick covers the package's warnings, by key, as it does for one record.
- **What the link showed when it was made** (each item's revision and
  version) goes in the `share.create` audit row. No separate send log.
- **Screens:** "Share selected" from the parts list and the vault, and
  "Add to package" on a part or file. The package and its links live on the
  Shared page. The recipient sees a list of items, each opening the existing
  part, file or BOM view, and "Download all".
- **The zip** gets a `PACKAGE-CONTENTS.txt` listing every part, revision,
  file and version; each part keeps its own `manifest.json` and
  `READ-ME-FIRST.txt`.
- Cap of 200 items. Editing a package with active links changes what each
  supplier sees, so each edit is checked and audited like a new link.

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
