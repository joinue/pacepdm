# Supplier access: shares resolve at view time, and release released work by default

**Status:** active
**Applies to:** `share_tokens`, `files.releasedVersion`, `src/lib/released-version.ts`, `src/lib/part-package.ts`, `src/lib/shared-bom.ts`, `src/lib/share-document.ts`, `src/lib/share-check.ts`, `src/lib/share-link-notices.ts`, `src/lib/releases.ts`, `/api/share-tokens/*`, `/api/public/share/*`

## The rule

There are two ways to hand engineering data to someone outside the company,
and they answer different questions:

| Question the recipient is asking         | What to send        | What it does                                             |
| ---------------------------------------- | ------------------- | -------------------------------------------------------- |
| "What is current for this part?"         | A **part** share    | Resolves the part's released documents on every request. |
| "What exactly did change order 14 ship?" | A **release** share | Reads a frozen jsonb manifest. Never moves.              |

Never make a part share behave like a release, and never make a release
behave like a part share. The opposite choices are the whole point.

A part share contains **released versions only** unless the link explicitly
opts in, and anything it lets through beyond that is stamped PRELIMINARY on
every surface that renders it. A single-file share follows the same rule — see
[File shares show the released version](#file-shares-show-the-released-version) —
and so does a BOM share: see
[A BOM share is live](#a-bom-share-is-live-and-shows-the-released-revision). See
[Why there is a WIP opt-in anyway](#why-there-is-a-wip-opt-in-anyway-and-what-it-must-always-carry).

## Why a part share resolves at view time

Sourcing sends a supplier a link in March. In June an ECO revises the part.
The supplier is working from whatever that link shows them.

If the package were frozen when the link was minted, it would silently be
wrong from June onward — and nothing would tell either side. That is the exact
failure this feature exists to eliminate: the old workflow was one share link
per file, minted by hand, with no guarantee the set was complete and no
mechanism at all for it to stay current. Freezing the set would have kept the
convenience and kept the bug.

So the package is resolved on each request, and the public viewer says so in
plain language: _"This page always shows the current released documents. Check
back here rather than saving a copy."_ The recipient needs to know the link is
live, or they will save a PDF and stop looking.

**The cost, accepted deliberately:** a supplier cannot use a part share to
prove what they were told in March. That is what a release share is for, and
it is why both exist.

## Why a release does the opposite

A release is history. `createReleaseFromEco` freezes parts, files and BOM
snapshots into a jsonb manifest at implement time, and the release page and
public viewer read the manifest rather than live tables. A part renamed or
deleted next year does not change what a historical release shows.

If releases resolved live, the compliance story would evaporate — "what we
shipped" would silently become "what we have now."

## Why released versions only, by default

`part_files` links whatever an engineer attached, including work in progress.
A WIP drawing in front of a supplier is precisely the accident the vault's
lifecycle states exist to prevent, so `buildPartPackage` hands over each
file's **released version**, by the rule file links use
(`pickPartDocumentVersion` in
[`released-version.ts`](../../src/lib/released-version.ts)):

| File                                  | Released-only package         | Package including work in progress |
| ------------------------------------- | ----------------------------- | ---------------------------------- |
| Released, untouched since             | Its current version           | The same, unstamped                |
| Released, then reopened for a new rev | The version that was released | The current version, stamped       |
| Never released                        | Withheld                      | The current version, stamped       |
| Obsolete                              | Withheld                      | Withheld                           |

**A file under revision stays in the package at its last released version.**
The package used to include a file only while its newest check-in was
Released, so reopening a drawing dropped it: the supplier's page read "rev B ·
Released" above "No documents are available for this part yet." The revision
shown for a row is that released version's own letter
(`file_versions.revision`), not `files.revision`, which has already moved on.

**An Obsolete file is in no package.** Its `releasedVersion` still names what
was once released, and "preliminary" would be the wrong label for a withdrawn
drawing, so it is withheld even from a link that includes work in progress.

The filter is silent to the guest and loud to the sender:

- The **public payload never carries `filesWithheld`.** A supplier has no
  business learning that other drawings exist.
- The **share dialog shows it before the link is minted** — "4 documents
  included · 2 withheld (not released, or obsolete)" — because after the link
  is sent it is too late, and a sender who believes they sent a complete set is
  the person this hurts. The part's own sheet says the same beside its
  download icon whenever a document would be left out.

## Why there is a WIP opt-in anyway, and what it must always carry

The released-only default assumes a release process is running. At PACE, as of
2026-08-05, one is not: every file in the vault is WIP, so a part share
resolves to an empty package and sourcing cannot get a quote at all. Quoting
genuinely does have to happen before a formal release.

The wrong fix is to relax the default. The right one is to let a **single
link** opt in, and make the resulting package say so everywhere it can be
read. `share_tokens.includeWip` (migration 050) does that:

- **Off by default**, reset every time the dialog opens. An opt-in that
  persists between dialogs is one somebody eventually sends without meaning to.
- **Persisted on the token, not passed per request**, so "was this supplier
  sent preliminary drawings, and who decided that" is answerable months later.
  `share.create` records it in the audit log too.
- **Rejected on any resource type but part and file** rather than stored and
  ignored — a stored flag nothing reads later looks like permission that was
  granted.

**Every renderer must stamp it.** This is the part to preserve if you change
anything here, because the opt-in is only safe while the label is unavoidable:

| Surface             | Stamp                                                  |
| ------------------- | ------------------------------------------------------ |
| Viewer, per row     | `PRELIMINARY — NOT FOR PRODUCTION` badge               |
| Viewer, per package | Warning banner above the specs and the download button |
| Zip, per file       | Filename prefixed `PRELIMINARY-`                       |
| Zip, per archive    | `READ-ME-FIRST.txt`                                    |
| Manifest            | `preliminary: true`, `containsPreliminary`             |

The filename prefix is the one that matters most and is the easiest to think
unnecessary. Once a zip is extracted onto a supplier's desktop the filename is
the only context that survives — the manifest goes unread, the web page is
closed, and the drawing gets emailed onward on its own.

Released files also sort **before** preliminary ones, so a recipient reading
only the top of the list reads the approved work.

Widening the default means changing `pickPartDocumentVersion` in
[`released-version.ts`](../../src/lib/released-version.ts), which should
require an argument, not a shrug.

## File shares show the released version

A file share used to serve `files.currentVersion`. Send a vendor a released
drawing, let an engineer reopen it and check in an edit, and the vendor's link
showed the unfinished edit with nothing to say so. Fixed in migration 074.

A file link now resolves the same two ways a part link does:

| Link           | Shows                                                                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| Released-only  | `files.releasedVersion` — the version current the last time the file was Released. Nothing at all if never. |
| Opted into WIP | `currentVersion`, stamped PRELIMINARY unless it _is_ the released version.                                  |

**Why a recorded column, not inferred from history.** `file_versions` has no
lifecycle state, and the two release paths bump the revision at different
moments (the transition route on reopen, `implement_eco` at release), so "the
released version" cannot be read reliably off the version list. A trigger on
`files` stamps `releasedVersion` whenever a row is written in the Released
state, so every write path — routes, the approval engine, SQL RPCs — is covered
without each having to remember. [`released-version.ts`](../../src/lib/released-version.ts)
is the one place that reads it: `pickSharedFileVersion` for links, and
`releasedVersionOf` and `releaseStanding` for the app itself. Do not write a
second rule for "which version is the released one".

**The app reads the same column.** A supplier's link got this right for
months while the vault did not: reopen a released drawing and the file's row,
panel, preview and Download all gave the newest check-in. The file panel now
says where the file stands ("Released: Rev B (version 3). You are looking at
work in progress (version 4)."), opens and downloads the released version, and
marks it in the Versions tab; an in-work row in the vault carries "Released:
B". The main Download still gives the current version and says so.

**Like the part link, it follows releases, not check-ins.** A released-only
link moves forward when a new revision is released, and never to a check-in in
between.

**A released-only link to an unreleased file says "not released yet",** not
404: the link is fine and will start working on release. It does not say what
state the file is in.

**The page says what the document is.** It used to show the file name, its
type, "Rev B" and Download, so a supplier could not tell the drawing was the
released revision. It now reads "Released · Rev B · {date released}", names
the parts the file is a document of, and closes with the sentence the part
page has: the link always shows the current released version, so check back
instead of saving a copy.

**The release date is recorded, never borrowed.** `files.releasedAt`
(migration 077) is stamped by the same trigger as `releasedVersion`, when the
file enters the Released state. A version's check-in date is when the bytes
were uploaded, which can be weeks before anyone approved them, so it is not
shown as a release date anywhere. A file released before migration 077 was
dated from the audit log where a row recorded the release; where none did, the
page shows the revision with no date.

**An Obsolete file's link stops serving it.** The link kept handing over the
last released version after the file was made Obsolete, with nothing to say it
had been withdrawn. It now shows "This document has been withdrawn… Ask the
person who sent you the link for the current document", on a released-only
link and on one that includes work in progress alike, and signs no URL. The
attempt is logged with the reason `withdrawn`. Part packages leave an Obsolete
file out for the same reason (above).

**The SolidWorks thumbnail is only shown for the current version.** It is
extracted from the current version, so beside an older released version it
would put the unreleased geometry on screen.

**Existing links were migrated, not broken.** Every PACE file was WIP when this
shipped, so migration 074 opted live file links to never-released files into
WIP, once. They keep working and are now honestly stamped. The dialog lists
"Includes work in progress" on each such link, so a sender can revoke and
reissue it as released-only.

The PRELIMINARY contract below applies to file links too: banner and badge in
the viewer, and a `PRELIMINARY-` prefix on the downloaded filename.

## A BOM share is live, and shows the released revision

A BOM link used to show the one row it was made for, in whatever state that
row was in. A link made for a Draft showed the draft with nothing to mark it.
A link made for Rev A went on showing Rev A after Rev B replaced it, and the
dialog explained none of it.

Decided 2026-12-16: **a BOM link behaves as a file link does.** Each revision
of a BOM is its own row, so a BOM's revisions are to it what versions are to a
file, and the same two rules apply (`pickSharedBom` in
[`shared-bom.ts`](../../src/lib/shared-bom.ts)):

| Link           | Shows                                                                                   |
| -------------- | --------------------------------------------------------------------------------------- |
| Released-only  | The released revision that has not been superseded. Nothing at all if none is released. |
| Opted into WIP | The newest revision, stamped PRELIMINARY unless it _is_ that released one.              |

- **It follows the BOM.** The link is resolved on every request by walking the
  lineage from the row it was made for (`bom-lineage.ts`, shared with the
  revision history panel). When Rev B is released, a link made for Rev A shows
  Rev B. The page says so in the sentence the file and part pages use.
- **A link to an unreleased BOM says "not released yet"**, not 404, and does
  not say what state the BOM is in. The public payload carries no status.
- **A BOM made Obsolete with nothing replacing it is withdrawn**, on either
  kind of link, as an Obsolete file is.
- **Each line names its part at the revision the BOM was released with**, read
  from the baseline taken at release, not the part's revision today
  ([`bom-as-released.ts`](../../src/lib/bom-as-released.ts) says why). A
  preliminary BOM shows the parts as they are now.
- **The dialog explains all of this before the link is made**, and offers the
  same work-in-progress opt-in.

The frozen alternative already exists: to send exactly what one change order
shipped, share its release. That is why a BOM link was not made a frozen
pointer to one revision: it would have been a second, weaker release share.

## Cost never reaches a recipient

No share page and no ZIP carries a cost. A release's stored manifest holds
each BOM's cost total (the internal release page shows it); it was sent to the
share page whole, so a supplier read what the sender pays. `publicReleaseManifest`
in [`releases.ts`](../../src/lib/releases.ts) is what a recipient is sent
instead: no cost, no storage keys, and each BOM with the lines it was released
with (a release used to show a BOM as a name and a line count). The ZIP's
`manifest.json` drops the cost too and gains one CSV of lines per BOM, for the
internal download as well: a ZIP is made to be sent on.

A new field on a shared payload is a decision about what a supplier sees. Do
not spread a stored row into one.

## A document is signed when it is clicked

The share page used to be sent a signed storage link for every document the
moment it loaded. Those links last five minutes, so Download after reading a
drawing failed; and "Downloaded" was written to the link's activity for every
page view, so the log could not say whether anyone had taken the file.

`GET /api/public/share/[token]/file` signs one document at the click, for one
minute, and answers with a redirect to it:

- `?download=1` saves it under its name with the revision in it
  (`bracket_RevB.pdf`, native CAD names untouched: see
  [`download-name.ts`](../../src/lib/download-name.ts)), `PRELIMINARY-` first
  when it is not released. It needs a link that allows downloads, and it is
  what writes "Downloaded", against the file.
- Without it the file is served inline for a viewer, and only when the browser
  can draw the type. Otherwise "inline" would hand over a native CAD file on a
  view-only link.
- `?id=` names a document on a part or release link.

What may be fetched is decided by `resolveSharedDocument` in
[`share-document.ts`](../../src/lib/share-document.ts) from the rules the page
is built with: `pickSharedFileVersion`, `buildPartPackage`, the release's
manifest. A document that is not on the page cannot be fetched through the
route. The preview on a file link is still a link signed at page load: it is
used at once.

**An opened link counts as a view even when there was nothing to show.** A
link to a file or BOM with nothing released logged a failed view and left the
count at zero, so a sender waiting for a supplier to look was told nobody had.

## Finding a link again

The share dialog lists a record's links with who made each and when, and
lists expired ones apart from those that still work (`shareLinkStatus` in
[`share-link-status.ts`](../../src/lib/share-link-status.ts)).

The Shared page (`/shared`, in the sidebar) lists the links the caller made
(`GET /api/share-tokens/mine`, "Create share links"). Someone with "Manage
settings" can switch it to everyone's (`GET /api/share-tokens/all`): each row
carries the public URL, across every folder, so the whole list stays behind
the wider permission. Admin → Share links opens that view; the old
`/admin/share-links` redirects to it.

## Which links need a look

A working link is flagged ([`share-link-attention.ts`](../../src/lib/share-link-attention.ts))
when what it shows was released after it was **last opened**, when it carries
something Obsolete, when nobody has opened it a week after it was made, and in
its last week before it expires. "Last opened", not "when it was made": the
app cannot know when a link was sent, and a "mark as re-sent" button is a step
people forget.

When something was released ([`share-link-standing.ts`](../../src/lib/share-link-standing.ts)):
a file's `releasedAt`; for a part, the latest implemented change order that
carries it (a part's revision moves only through one) and the release of any
document of it the link's creator can open; for a BOM, the release snapshot of
the revision the link shows. Columns without a zone are UTC (`parseInstant`).

The same reading is on the recipient's page: "Revised since this link was
last opened", with the date, and "Revised" on each document of a part link
released since. It is worked out from the token row read before the request
counts as an open, so `lastAccessedAt` there is the open before this one. A
preliminary version is never "revised since": it carries its own label. The
page says what to do, never why: no change order numbers, no reasons.

A link can name the supplier it was sent to (`share_tokens.vendorId`,
migration 094), picked from Vendors in the share dialog. Optional: a link to
a contract manufacturer or a customer has no vendor record, and the label
still says who it is for. `POST /api/share-tokens` checks the vendor through
the scoped client, because the foreign key alone accepts another workspace's
vendor id. Deleting a vendor sets it to null and leaves its links working.
Both list routes take `?vendorId=`, which is how a vendor's record lists what
it was sent: it opens the Shared page filtered to that supplier, rather than
listing links itself, so the same permissions apply in one place.

Your own active links come whole rather than a page at a time, so "Needs
attention" can be counted and filtered. Everyone's come a page at a time and
show the reasons on each row, without the filter.

## "View only" is not copy protection

`allowDownload: false` withholds the download, and the file route refuses one.
It cannot withhold the preview, and for a PDF, image or STEP file the preview
URL _is_ the file, for as long as it is signed. The share dialog says so when the box is
unticked. Do not describe "view only" to customers as preventing copying.

## Password-gated links

- The unlock cookie carries a signed expiry (`<expiry>.<hmac(token, expiry)>`),
  one hour out. The cookie's `maxAge` alone was only advice to the browser: a
  value copied out of one unlocked a link until it was revoked.
- Wrong passwords are counted per link from `share_token_access`, which every
  server instance writes to: ten in fifteen minutes locks the link for
  everyone. The per-IP token bucket stays as the first line, but it lives in
  each instance's memory, so on its own its ceiling grew with the instance
  count. The count fails open: a logging outage must not lock a vendor out.

## The sender is warned before the link is made

A live link keeps the page honest. It does not tell the person sending it
that the part is on a change order approved yesterday, or that the PDF going
out was exported from the drawing's last revision. Those are how a supplier
quotes from the wrong thing while every rule above is being followed.

So the share dialog reads a check before "Create link"
(`GET /api/share-tokens/check`, rules in
[`share-check.ts`](../../src/lib/share-check.ts), facts in
[`share-check-server.ts`](../../src/lib/share-check-server.ts)):

| Finding                                                                | Level   |
| ---------------------------------------------------------------------- | ------- |
| The link would open on nothing (nothing released, or an empty package) | confirm |
| The part, file or BOM is Obsolete                                      | confirm |
| A change order that is approved, submitted or in review carries it     | confirm |
| A PDF or STEP older than the SOLIDWORKS document of the same name      | confirm |
| A draft change order lists it                                          | note    |
| A SOLIDWORKS drawing going out with no PDF                             | note    |

- **Two levels, and few findings.** A `confirm` has to be ticked; a `note` is
  only said. A warning on every link is one nobody reads, so a finding that
  is often true of a correct send is a note or is not there at all. A drawing
  with no PDF is a note because plenty of suppliers run SOLIDWORKS. Adding a
  `confirm` needs the same argument.
- **The server holds the sender to it.** `POST /api/share-tokens` reads the
  findings again and answers 409 with them unless every `confirm` is named in
  `acknowledged`. Each finding has a key that lasts as long as its cause, so a
  warning that appeared after the dialog loaded, or an ECO that went from in
  review to approved, is not covered by an earlier tick.
- **What was acknowledged is in the audit row** (`share.create`,
  `details.warnings`), in the words the sender read.
- **An ECO on a part counts for its files, and the other way round.** An ECO
  that lists a part releases every file linked to it
  (`lib/eco-content-lock.ts`).
- **A copy is measured against the version of its source the link stands
  for:** the source's released version on a released-only link, its newest on
  one that includes work in progress. A drawing reopened for its next revision
  does not make the released PDF stale. Sources are matched by name only, on
  the same part or in the same folder, and only where the sender can open
  them. "Out of date" is `isStale` in `neutral-copies.ts`, the vault's rule.
- **A release has no findings.** It never moves.

When an ECO releases a new revision of something with an active link, or makes
it obsolete, the link's creator is told
([`share-link-notices.ts`](../../src/lib/share-link-notices.ts)): what
changed, how many of their links carry it, and how many had already been
opened. A file reached through a part link is named by the part, never by the
file, because the creator may not be able to open the file's folder. It opens
the Shared page on "Needs attention". A file released by hand, outside an
ECO, does not send this notice yet (a part is only released through one)
(see [`../plans/share-packages.md`](../plans/share-packages.md)).

## Consequences for anything you build next

- **A new share resource type needs four things**, and missing any one of them
  fails at runtime rather than at compile time: the `ShareResourceType` union,
  a branch in `/api/public/share/[token]` (display name) and
  `/api/public/share/[token]/content`, and **a widened CHECK constraint on
  both `share_tokens.resourceType` and `share_token_access.resourceType`**.
  The access log constraint is the one that gets forgotten — `logShareAccess`
  is void-called as a side effect, so a rejected insert is silent.
- **Do not add a "share this folder" or "share these N files" type** without
  first deciding which of the two models above it follows. A frozen set of
  files is a release; a live view of a container is a part share. There is no
  third thing.
- **A package is the live model** (migration 096, `src/lib/share-package.ts`):
  a saved list of parts, files and BOMs, each resolved on every request by
  the rule its own link follows, under the link creator's folder access.
  `resolveSharedDocument` serves only `packageDocuments` of it. Its pre-send
  check is each item's own, keyed `<type>:<id>:<key>` and named. Adding to a
  package with working links is checked the same way (`PATCH
/api/share-packages/[id]` answers 409 with the findings), because every link
  shows what is in it now. Deleting a package revokes its links. The
  `share.create` audit row records what each item showed at that moment
  (`packageSnapshot`): there is no separate send log.
- **The zip is the same package as the page.** `/api/parts/[partId]/zip`
  (internal, authenticated) and `/api/public/share/[token]/zip` (guest, token)
  both call `buildPartZipStream` over the same `buildPartPackage` result, so
  the emailed attachment and the link cannot disagree.
- **A new way to render a package must stamp preliminary files.** The table
  above is the contract, not a description of the current implementation. A
  renderer that omits the stamp turns a deliberate opt-in back into the silent
  accident it was designed to replace.

## Related

- [`bom-structure.md`](bom-structure.md) — the same derived-vs-declared split, applied to hierarchy
- [`tenant-isolation.md`](tenant-isolation.md) — `buildPartPackage` takes a raw client and scopes by the tenantId passed in, the `captureBomSnapshot` contract
