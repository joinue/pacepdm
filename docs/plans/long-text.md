# Long text — names that are cut off, columns that vanish

**Started:** 2026-12-18 · **Last updated:** 2026-12-18 · **Status:** shared components and `MiddleTruncate` done (9e435c6); Stages 1–4 below not started

<!-- plan-metrics
middle-truncate-users: 10-->

> These numbers are verified by `npm run lint:plans`, which recomputes them
> from the codebase and fails the build if this plan has drifted.

## Why

On 2026-12-18 an audit read every screen for places where a long name, number
or message is cut off, clipped or pushed out of view because nothing handles
it. The data that matters most here is the data that gets cut: file names
with a revision and an extension at the end, part numbers that differ only in
their last characters, revisions, states and costs. Three things cause most of
it:

1. **`truncate` with no way to read the rest.** Of 183 `truncate`s, about 12
   carry a `title` or tooltip, and a `title` does nothing on a phone anyway.
   The title of the panel whose job is to show the whole record is among them.
2. **End-truncation of names whose end tells them apart.**
   `GBX-HOUSING-LH.SLDPRT` and `…-RH.SLDPRT`, or `PRT-100245-ALT-02` and `-03`,
   look identical once cut.
3. **Tables that clip instead of scrolling.** Cells default to
   `whitespace-nowrap`, and several tables sit in an `overflow-hidden` card, so
   on a phone the right-hand columns (Rev, Download, cost) disappear with no
   scrollbar. `max-w-*` on a `<td>` does nothing in an auto-layout table, so
   the `truncate max-w-xs` cells that look handled are not.

## Done

- **Shared components** (9e435c6). A `Select`'s value ends in "…" instead of
  being sliced mid-letter, the trigger never grows past its container, and
  options wrap. Dialog titles and descriptions and tooltips break a long name
  with no spaces (`wrap-anywhere`) instead of pushing sideways.
- **`MiddleTruncate`** ([`src/components/ui/middle-truncate.tsx`](../../src/components/ui/middle-truncate.tsx)).
  Cuts in the middle so the end stays in view, gives the full text as the
  tooltip, and copies whole. Used by the BOM part picker, the add-item and
  create-BOM dialogs, the parts link-file dialog and the search palette.
- **ECO affected items** wrap instead of truncating.
- **Page titles** wrap (`PageHeader`, 4550071, from the mobile header work).
- `AGENTS.md` has the rule (one line, under Layout primitives).

## How to fix one

Pick in this order:

1. **Let it wrap** when there is room for a second line: `min-w-0` with
   `wrap-anywhere` (or `break-words` for prose). Main titles of a record always
   wrap: the file panel, part panel, release page, issue page, shared pages.
2. **`MiddleTruncate`** for an identifier in a single-line row (a list, a
   picker, a table cell).
3. **`truncate` plus a `title`** for prose in a single-line row, where the
   start says enough. Never `truncate` alone.

For tables: `table-fixed` with set column widths, the less important columns
hidden below `sm` and folded into a second line under the name. The parts list
and [`releases-view.tsx`](<../../src/app/(dashboard)/releases/releases-view.tsx>)
are the reference. Failing that, `overflow-x-auto` on the wrapper, never
`overflow-hidden`.

Check a fix at 375px wide. A unit test cannot see layout.

## Stage 1 — critical: wrong record, or data gone

Line numbers are as of 4550071.

- **File panel title** ([`file-detail-panel.tsx`](../../src/components/vault/file-detail-panel.tsx)
  1585 and 1642): the name is cut and appears nowhere else in the panel. Wrap.
- **Part panel title** ([`part-detail-panel.tsx:122`](<../../src/app/(dashboard)/parts/components/part-detail-panel.tsx>)):
  same. Wrap.
- **Release page** ([`release-page-client.tsx`](<../../src/app/(dashboard)/releases/[releaseId]/release-page-client.tsx>)):
  the header's buttons never stack, so on a phone the name gets about 40px
  (line 40). All three tables (89, 140, 184) are `overflow-hidden` and lose
  their right-hand columns.
- **Shared pages, which outside guests see.**
  [`part-content-view.tsx`](../../src/app/share/[token]/part-content-view.tsx)
  (115, 129: the `truncate` is on an inline span and does nothing) and
  [`release-content-view.tsx`](../../src/app/share/[token]/release-content-view.tsx)
  (60, 99) clip Rev and Download. The `<h1>`s of all four content views
  truncate with no `title`.
- **BOM rollup** ([`bom-rollup-panel.tsx:190`](<../../src/app/(dashboard)/boms/components/bom-rollup-panel.tsx>)):
  `overflow-hidden` hides Ext. Cost.
- **ECO BOM impact** ([`eco-bom-impact.tsx`](<../../src/app/(dashboard)/ecos/components/eco-bom-impact.tsx>)
  94, 153): hides the Rev change column.
- **Move dialog** ([`vault-dialogs.tsx:230`](../../src/components/vault/vault-dialogs.tsx)):
  options now wrap, so sibling folders can be told apart, but the trigger still
  shows the path from its start. Show the leaf folder first, the parent muted
  (`shortFolderPath` in `vault-types.ts`).
- **Where-used** ([`where-used-section.tsx`](../../src/components/where-used-section.tsx)
  258–321): BOM names cut with no `title`, and the "through PRT-…" suffix is
  inside the cut span, so it goes first.

## Stage 2 — moderate: hard to read, or spills over

- **ECO tabs** ([`ecos-view.tsx:777`](<../../src/app/(dashboard)/ecos/ecos-view.tsx>)):
  about 430px of tabs on a 375px screen, so History goes off the edge. Make
  the tab list scroll sideways (as `search-palette.tsx` does) or wrap.
- **Vault list** ([`vault-file-list.tsx`](../../src/components/vault/vault-file-list.tsx)):
  "Checked out by {full name}" (254) is a `nowrap` badge that runs over the ⋯
  button on a phone; the Rev · version (`w-24`) and State (`w-32`) columns
  overflow with "Rev AB · v103" or a long custom state.
- **Upload queue** ([`upload-queue.tsx:276`](../../src/components/vault/upload-queue.tsx)):
  `folder/…/name` is cut from the end, so a deep path hides the file name on
  the rows marked Failed. Name first, folder on a second muted line.
- **Search results** ([`search-results.tsx`](<../../src/app/(dashboard)/search/search-results.tsx>)):
  file names end-truncated (use `MiddleTruncate`), and the meta rows do not
  wrap on a phone.
- **BOM items and compare** ([`bom-items-table.tsx`](<../../src/app/(dashboard)/boms/components/bom-items-table.tsx>)
  286, 385; `compare-bom-dialog.tsx` 280): Name, Source and Changes never wrap,
  so a long name pushes Qty and cost off-screen.
- **Parts list** ([`parts-view.tsx`](<../../src/app/(dashboard)/parts/parts-view.tsx>)):
  the phone second line puts Rev and state last, so they are what gets cut
  (715); Cost is `w-24`, too narrow for $100,000.00 (675).
- **Vendors** ([`vendors-view.tsx`](<../../src/app/(dashboard)/vendors/vendors-view.tsx>)):
  linked-parts names cut with no `title` (603); the website link overflows
  the sheet (513).
- **Share links**: the revoke confirmation ("Revoke this link?",
  [`share-links-view.tsx:99`](<../../src/app/(dashboard)/admin/share-links/share-links-view.tsx>))
  does not say which link. URLs in [`share-dialog.tsx`](../../src/components/share/share-dialog.tsx)
  are cut from the end, so the token that tells them apart is hidden.
- **SSO** ([`admin/sso/page.tsx`](<../../src/app/(dashboard)/admin/sso/page.tsx>)
  359–495): DNS host, token, entity ID and provider ID can be copied but not
  read. `break-all` instead of `truncate`.
- **Platform users** ([`users-table.tsx`](../../src/app/platform/components/users-table.tsx)):
  a flat table without `table-fixed`, so Last sign-in is clipped between 768
  and 1100px.
- **Approvals** ([`approvals-view.tsx`](<../../src/app/(dashboard)/approvals/approvals-view.tsx>)
  421, 427): "Group: …" and "Signs as: …" sit inside a badge, which cannot
  wrap.
- **Home activity** ([`activity.tsx:42`](<../../src/app/(dashboard)/components/home/activity.tsx>)):
  one cut line with the record last, so on a phone the record is what goes.
- **BOM import** ([`import-bom-dialog.tsx:261`](<../../src/app/(dashboard)/boms/components/import-bom-dialog.tsx>)):
  why a row was skipped is only in a `title`, which a touch screen never shows.

## Stage 3 — minor

Each is a `truncate` with no `title`, or prose with no `wrap-anywhere`:
`trash-list.tsx` (name, path, deleted by), `share-activity-panel.tsx` (row
does not wrap), `pdf-viewer.tsx:241` and `image-viewer.tsx` titles,
`vault-toolbar.tsx` phone back link, `folder-access-dialog.tsx` title, the
release and part detail notes (`whitespace-pre-wrap`), ECO description and
approval comments, `issue-view.tsx` custom fields, `issues-view.tsx:330` (the
date drops first), `needs-you.tsx:108`, `record-picker.tsx`, role and group
names in admin, the mention picker's email, and the remove-user dialog (names
the person but not their email).

## Stage 4 — two decisions

- **Error toasts vanish after 4 seconds**, taking the error reference with
  them. Sonner cannot set a duration per toast type, and there are 233
  `toast.error` calls. The options are a `toastError` helper that every call
  moves to (a conventions rule can enforce it), or wrapping `toast.error` once
  in `sonner.tsx`. Needs the owner's call.
- **`Badge` is `nowrap` and `shrink-0`**, so a long tenant-defined state or
  role name spills out of its cell. Fix it in `StatusBadge` (an inner
  `truncate` and a `title`) once the session reworking `StatusBadge` has
  pushed.

## Watch out for

- Several of these files are edited by other sessions at any time (the file
  panel, BOM items table, share dialog, ECO tabs, header). Claim before
  starting, and expect line numbers to have moved.
- `whitespace-nowrap` on `TableCell` is deliberate for flat tables: they
  are fixed-width and drop columns on a phone. Do not change the primitive's
  default. Fix the table.
