# File viewing — see what is in the vault without the authoring tool, at a desk or on a phone

**Started:** 2026-12-16 · **Last updated:** 2026-12-18 · **Status:** Stages 0
to 5 built and live; the iPhone check passed (owner, 18 Dec). What is left is
parked (§10) or a loose end. See "Where this stopped" below.
Section 12 lists what was checked and how; section 13 lists what still has to
be checked while building.

<!-- plan-metrics
hardcoded-extension-lists: 0
stray-preview-renderers: 0
e2e-phone-projects: 1-->

> `npm run lint:plans` recomputes these.
>
> - `hardcoded-extension-lists`: source files, other than
>   `src/lib/file-preview.ts`, that hardcode a list of file extensions.
>   Stage 0 takes it to 0.
> - `stray-preview-renderers`: components, other than
>   `src/components/vault/file-viewer.tsx`, that draw a PDF or a 3D model
>   themselves. Stage 0 takes it to 0.
> - `e2e-phone-projects`: Playwright projects that run at a phone's size.
>   Stage 2 takes it to 1.
>
> The first two count what is left outside the one module that should hold
> it, so they reach 0 however that module is written.

The vault is meant to be the one place a team's engineering files live. The
storage side is in good shape. The weak spot is **viewing**: anyone without
the authoring tool often has to download a file to see what is in it, and on
a phone that often means not seeing it at all.

Constraint for every item: **no paid SDK, no hosted conversion service, no
integration with a CAD vendor.** Only open-source libraries, in the browser
or in our own functions.

The order of work, and why. Stages 3 and 4 swapped on 16 Dec (see "Where
this stopped").

| Stage | What                                                       | State and why it is in this place                                                            |
| ----- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 0     | One format table, one viewer component                     | **Done.** Everything after it would otherwise be built three times                           |
| 1     | Read the preview picture that is inside SOLIDWORKS files   | **Done.** Half the vault showed nothing, and the pictures were already in the files          |
| 2     | PDFs through pdf.js, at a desk and on a phone              | **Done.** The most common viewable file; an iPhone showed only page 1                        |
| 4     | Part and release share links get a viewer                  | **Done 2026-12-18.** View on each row, a full window, SOLIDWORKS rows show their picture     |
| 3     | A SOLIDWORKS file opens its PDF or STEP copy               | **Done 2026-12-18.** A drawing shows its PDF and says so; a stale copy is called out of date |
| 5     | 3D viewer tools                                            | **Done 2026-12-18.** Views, edges, section, size, parts list, measure, a phone window        |
| —     | Parked: other formats, search inside PDFs, compare, stamps | No files of those types exist yet, or the idea needs its own decision (see §10)              |

Stages 0 to 4 are done (§4 to §8).

## Where this stopped (2026-12-18)

Stages 0 to 5 are on main. The owner checked PDFs on a real iPhone on 18 Dec
and it passed. Pick up here:

1. **Check the 3D window on a real phone.** It was checked in headless
   Chromium at phone size with touch on, which is not iOS Safari: one finger
   turning, two fingers zooming, and the Parts sheet are worth a look on the
   oldest iPhone the team uses, with a STEP assembly.
2. **Watch whether name matching holds (§7).** If people export copies under
   other names, or into one shared "Exports" folder with several same-named
   files, the next step is an explicit link stored on the file, which needs a
   migration and its own decision.
3. **Parse STEP off the main thread** (§9, "Later") once files grow: a large
   model freezes the page while it is read.
4. ~~ECO items and release pages inside the app do not lead to a file
   preview.~~ Done 2026-12-18: a file on an ECO's Affected Items, and each
   file on a release page, has **View** (`FileViewButton`,
   `src/components/vault/file-view-button.tsx`). It asks the preview route
   when pressed and opens `DocumentWindow`. An ECO item opens the current
   version; a release row opens the version frozen in the release, so an
   older SOLIDWORKS version says it has no picture instead of showing
   today's. A SOLIDWORKS drawing there opens its exported PDF when the
   vault panel would (one PDF of that name in its folder), with a line naming
   the copy and a warning when it is out of date. A part or assembly opens
   its saved picture with **Open 3D model** in the header when it has a
   STEP, IGES or STL copy (each named when there are several); the 3D viewer
   loads only when that is pressed, since a large STEP freezes the page
   (item 3). With no picture and one copy, View opens the copy. Copies only
   for the current version, since they are matched to that one.

Smaller loose ends:

- The 137 SOLIDWORKS files still without a thumbnail were filled in on
  2026-12-16 with a one-off run of `generateFileThumbnail`; none is missing
  now. New uploads get theirs at upload as before.
- The share content route does not return `fileSize`, so a long text file on
  a share link says "the first 256 KB" without the total.
- sharp cannot read BMP (§5), so `.bmp` uploads get no thumbnail.

---

## 1. What is in the vault (measured on 2026-12-16)

Live database, every workspace, the test workspace included: **287 files**.

| Type                | Files | Has a preview picture | Notes                                                             |
| ------------------- | ----- | --------------------- | ----------------------------------------------------------------- |
| PDF                 | 94    | 69                    | The other 25 have no attempt recorded                             |
| SOLIDWORKS part     | 70    | **0**                 | Extraction was attempted on all 70                                |
| SOLIDWORKS drawing  | 68    | **0**                 | Extraction was attempted on all 68                                |
| SOLIDWORKS assembly | 1     | **0**                 | Attempted                                                         |
| STEP                | 29    | 16                    | Captured in the browser the first time someone opened the 3D view |
| txt                 | 25    | 0                     |                                                                   |
| Anything else       | 0     |                       | No DXF, DWG, 3MF, GLB, CSV, image, video or Office file           |

- The largest STEP is 1.0 MB and the largest PDF is 0.7 MB.
- **All 68 SOLIDWORKS drawings have a PDF with the same name in the same
  folder.**
- 27 of the 70 SOLIDWORKS parts have a STEP, IGES or STL with the same name
  somewhere in the workspace. None of those is in the same folder as the
  part.

What this decides:

- SOLIDWORKS files are 139 of 287, and today every one of them shows "No
  preview". That is the largest gap, so it comes first (Stages 1 and 3).
- PDFs are the largest group that can be viewed properly (Stage 2).
- Formats nobody has uploaded are parked (§10), however cheap they are.
- Files are small. Size limits and background parsing are safeguards, not
  urgent work.

## 2. Where things stand in the code (checked on 2026-12-16)

### What each format shows today

| Format                        | Today                                                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| PDF                           | The browser's own viewer in an `<object>` tag. On an iPhone that shows page 1 only, with no way to scroll |
| png jpg jpeg gif webp svg bmp | A plain `<img>`, capped in height, no zoom                                                                |
| txt csv md json xml           | Raw text, first 5,000 characters. The whole file is downloaded first                                      |
| stl obj step stp iges igs     | three.js viewer, orbit only ([cad-viewer.tsx](../../src/components/vault/cad-viewer.tsx))                 |
| sldprt sldasm slddrw          | Meant to show the picture embedded in the file, current version only. In practice nothing: see Stage 1    |
| Everything else               | "Preview not available"                                                                                   |

### Duplication (Stage 0 removes it)

**File extension lists are hardcoded in nine files** (the
`hardcoded-extension-lists` metric lists them):

- [`api/files/[fileId]/preview/route.ts`](../../src/app/api/files/[fileId]/preview/route.ts)
- [`api/public/share/[token]/content/route.ts`](../../src/app/api/public/share/[token]/content/route.ts),
  whose comment says "kept in sync manually"
- [`lib/file-categories.ts`](../../src/lib/file-categories.ts) (`VIEWABLE_3D_EXTENSIONS`)
- [`components/vault/vault-types.ts`](../../src/components/vault/vault-types.ts)
  (`NATIVE_CAD_EXTENSIONS`, `NEUTRAL_CAD_EXTENSIONS`: these drive the upload
  dialog's "export a STEP too" notice)
- [`lib/thumbnail.ts`](../../src/lib/thumbnail.ts)
- [`lib/vault-uploads.ts`](../../src/lib/vault-uploads.ts)
  (`THUMBNAIL_SOURCE_EXTENSIONS`: which uploads are worth reading for a
  thumbnail)
- [`components/vault/cad-viewer.tsx`](../../src/components/vault/cad-viewer.tsx)
- [`components/vault/file-detail-panel.tsx`](../../src/components/vault/file-detail-panel.tsx)
- [`updates/feed-format.ts`](<../../src/app/(dashboard)/updates/feed-format.ts>)
  (which change-log attachments are pictures)

The `previewType` union is also typed by hand in the share route and in
[`share/[token]/share-types.ts`](../../src/app/share/[token]/share-types.ts).

**The preview is drawn by three components:**

- `FilePreview` inside `file-detail-panel.tsx`, for the vault
- [`file-preview-inline.tsx`](../../src/components/vault/file-preview-inline.tsx),
  for the part file dialog and approval requests
- [`share/[token]/file-content-view.tsx`](../../src/app/share/[token]/file-content-view.tsx),
  for a share link to one file

They are not identical. The vault's one passes thumbnail-capture callbacks to
the 3D viewer, and its "no preview" state has its own buttons (try
auto-extract, upload a thumbnail). Heights and error wording differ too.

### Where a file is listed and cannot be previewed

- **Share links to a part and to a release.** They list the documents with a
  Download link and nothing else
  ([part-content-view.tsx](../../src/app/share/[token]/part-content-view.tsx)).
  With downloads turned off, the guest sees a list of file names. The
  share-token route's own comment says the part link is the one sourcing
  actually uses.
- Inside the app, only the vault, the part file dialog and approval requests
  preview a file. Whether ECO items and release pages lead to a preview was
  not checked.

### Phones

- The vault's file panel becomes a full-screen sheet with Preview and Details
  tabs. Dialogs become bottom sheets
  ([ios-design.md](../decisions/ios-design.md)).
- [`ImageViewer`](../../src/components/ui/image-viewer.tsx) already does
  pinch, double tap and drag in a full-window overlay. Only change-log posts
  use it.
- The 3D viewer is at least 400px tall inside a scrolling sheet, so a finger
  on it turns the model instead of scrolling the page. Its hint reads "drag:
  rotate · scroll: zoom · right-drag: pan" on a phone.
- The share page sizes its preview with `vh`, which on an iPhone is taller
  than the visible screen while the toolbar shows.
- The end-to-end tests run desktop Chrome only.

### Facts the stages depend on

- Preview links are signed for **5 minutes** (300 s) in both preview routes.
- A download is not a redirect. `GET /api/files/[fileId]/download` returns a
  60-second link and writes a `file.download` audit row. Previews are not
  audited.
- An upload can be up to 5 GB. Thumbnail extraction skips anything over
  200 MB ([vault-uploads.ts](../../src/lib/vault-uploads.ts)).
- The 3D engine (`occt-import-js.wasm`) is 7.6 MB. pdf.js is about 1.6 MB
  (worker 1.1 MB, library 0.5 MB) before compression.
- STEP and IGES are parsed on the page's main thread.
- The content security policy is report-only
  ([next.config.ts](../../next.config.ts)). It already allows what pdf.js
  needs: workers from `'self'` and `blob:`, WebAssembly, connections to
  storage.

### Decisions already made that this plan must stay inside

- [`retention-and-formats.md`](../decisions/retention-and-formats.md) §2:
  neutral-format copies are **prompted, never required**. Blocking a check-in
  or a release on one was rejected, because the first person in a hurry
  attaches a stale STEP, and a stale copy that looks current is worse than
  none. The prompt is built (`needsNeutralExport`).
- [`supplier-access.md`](../decisions/supplier-access.md):
  - **Every renderer must stamp PRELIMINARY.** A link that opted into
    work-in-progress is only safe while that label cannot be missed.
  - **"View only" is not copy protection.** The preview link is the file
    itself.
  - A SOLIDWORKS preview picture is shown for the current version only.
- [`ios-design.md`](../decisions/ios-design.md): dialogs are sheets on a
  phone; rows under a finger are 40px tall.
- [`perceived-performance.md`](../decisions/perceived-performance.md): heavy
  viewers load through `next/dynamic`.

---

## 3. Rules every stage follows

### On a phone

1. **An inline preview is a still picture that scrolls with the page.** It
   has no pan, zoom or rotate of its own. Tapping it opens a full-window
   viewer, and inside that viewer every gesture belongs to the viewer. This
   is how `ImageViewer` already works, and it is the only way a preview
   inside a scrolling sheet does not fight the scroll.
2. **"Full window" is an in-page overlay** (`fixed inset-0`, as `ImageViewer`
   does it), not the browser's full-screen mode. It needs a close button in
   reach of a thumb, and it must respect the notch and home bar
   (`env(safe-area-inset-*)`) in both orientations. Drawings are landscape;
   people will turn the phone.
3. **Heavy engines load on a tap.** The 3D engine is 7.6 MB. On a phone the
   inline preview of a model is its thumbnail with a "View in 3D" button.
   pdf.js is small enough to load straight away.
4. Heights use `dvh`, not `vh`. Controls are at least 40px tall. Nothing
   depends on hover or on a right mouse button.
5. The three phone journeys to test by hand on a real phone at each stage:
   an approver reading a drawing before approving (the preview sits in a
   bottom sheet), a supplier opening a share link, and someone pulling up a
   released drawing in the vault.

### Everywhere

6. **PRELIMINARY shows inside every viewer**, including the full-window one,
   which covers the page's own badge. The viewer takes an `isPreliminary`
   prop and draws the label itself. Adding a renderer means updating the
   table in `supplier-access.md` in the same commit.
7. **A share link with downloads off gets no "download" or "open in the
   browser" button** from the viewer, including as an error fallback.
8. **A viewer that cannot draw a file faithfully says so.** A drawing with
   its dimension text missing is worse than no preview. In the vault the
   fallback is "Open in the browser's own viewer".
9. **Links expire after 5 minutes.** A viewer that loads more data later
   (another page, a seek in a video) asks for a fresh link when a request
   fails, once, before showing an error.
10. **One size guard.** A single constant in `file-preview.ts`; above it the
    viewer shows the size and asks before loading. Uploads go up to 5 GB and
    every viewer here reads the whole file into the browser's memory.
11. **Check the browser console for policy reports** on the vault, share and
    approvals pages after each stage. If the policy has to change, update
    `src/app/security-headers.test.ts` with it.
12. **Tests.** pdf.js, WebGL and canvas do not run in jsdom. Unit-test what
    is ours: the format table, which renderer is chosen, the size guard, the
    link refresh, the PRELIMINARY label, the missing download button. Cover
    the rest with Playwright, at desktop and phone size.

---

## 4. Stage 0 — one format table, one viewer: done 2026-12-16

- [`src/lib/file-preview.ts`](../../src/lib/file-preview.ts) is the only
  place extensions are listed: preview kind, the SOLIDWORKS rule, which
  extractor makes a thumbnail, STEP versus IGES. The nine files in §2 read
  from it, and `PreviewKind` replaced both hand-typed unions.
- [`src/components/vault/file-viewer.tsx`](../../src/components/vault/file-viewer.tsx)
  is the only component that draws a file. The vault panel, the inline
  preview (parts, approvals) and the share page render it and keep their
  own "no preview" states. It takes `isPreliminary`, `allowDownload`,
  `onLinkExpired` and the 3D viewer's thumbnail props.

Visible changes, all small:

- A preliminary version on a share link now carries the PRELIMINARY label
  inside the preview box too.
- The PDF fallback link reads "Open the PDF", and is not offered on a share
  link with downloads off (the share page offered none before either).
- Text previews show up to 200,000 characters everywhere (the vault and the
  dialogs stopped at 5,000; the share page already went to 200,000).
- The share page sizes its preview in `dvh`. Pictures in a dialog sit in a
  fixed 20rem box instead of a box that grew with the picture.
- A change-log attachment ending in `.bmp` or `.svg` now gets the picture
  icon.

For whoever builds on it:

- `className` sizes the box each kind is drawn in. A picture is capped by
  the box's height, so give the box a real height (`h-…`), not just a
  `max-h-…`. `file-preview-inline.tsx` keeps a small table of boxes per
  kind.
- `onLinkExpired` is used by pictures and text. The 3D viewer still fetches
  its URL once and shows its own error; it does not ask for a fresh link
  yet.
- Callers pass `onLinkExpired` inline. The viewer holds it in a ref, so a
  new function each render does not re-run the text fetch.

## 5. Stage 1 — read the preview picture inside SOLIDWORKS files: done 2026-12-16

**What was wrong.** Extraction had run on all 139 SOLIDWORKS files in the
vault and produced nothing, and the app blamed SOLIDWORKS's "Save preview
picture" setting. The pictures were there. Current SOLIDWORKS files are not
compound (OLE) files: they are a run of named chunks compressed with raw
DEFLATE, which neither the compound-file walk nor the zlib scan could read.

**What was built.**

- [`thumbnail-extract/sw-chunks.ts`](../../src/lib/thumbnail-extract/sw-chunks.ts)
  reads the chunks. Its header comment has the layout. The extractor tries
  it first on any file that is not a compound file, and falls back to the
  old byte scan. It picks `PreviewPNG`, then `Preview`, then `Images/Sheet_N`,
  and every picture is checked by sharp before it is stored.
- Checked against every SOLIDWORKS file in the vault, read-only: **139 of
  139** (70 parts, 68 drawings, 1 assembly) give their `PreviewPNG`, all
  640×480, about 3 ms each. The tests build chunked files by hand, because
  real customer files cannot go in a public repository.
- **The full 640×480 picture is kept.** SOLIDWORKS pictures were never
  shrunk to the 400px list size (only PDFs and uploaded images are), so the
  viewer already gets the full one. No second storage key was needed.
- **The existing files fill themselves in.** The folder listing retries any
  SOLIDWORKS file with no thumbnail whose last attempt predates
  `SOLIDWORKS_READER_SINCE` in
  [`vault-uploads.ts`](../../src/lib/vault-uploads.ts), once. It still takes
  three files per listing, so a folder of 68 drawings fills in over about two
  dozen visits. The claim is a compare-and-swap on the attempt stamp, so two
  listings never extract the same file twice.
- **Released files (decided by the owner, 2026-12-16):** a released file
  with no picture may gain one read from its own bytes; a released file's
  existing picture never changes. The regenerate route now follows that rule
  (it refused every released file before), and on a released file it writes
  nothing when no picture is found. The automatic fill-in only ever touched
  files with no picture, so it already did.

**Learned on the way.**

- **sharp cannot read BMP.** Its input formats are JPEG, PNG, WebP, TIFF,
  GIF, SVG and HEIF. So the extractor's bitmap fallbacks (the `Preview` DIB,
  BMPs in old compound files) have never produced a thumbnail, and nor has
  an uploaded `.bmp` image. Nothing in the vault needs them today. Fixing it
  means decoding BMP by hand into raw pixels for sharp.
- The chunk layout was confirmed on 139 files from one workspace, so
  probably a narrow range of SOLIDWORKS versions. Files from other versions
  may still lay it out differently; the extraction report says what it saw.

**Left for later:** opening the SOLIDWORKS picture in `ImageViewer`. It comes
with the images item in Stage 2.

## 6. Stage 2 — PDFs, at a desk and on a phone: done 2026-12-16

**What was built.**

- [`pdf-viewer.tsx`](../../src/components/vault/pdf-viewer.tsx), loaded
  through `pdf-viewer-lazy.tsx`, draws PDFs with pdf.js's own page viewer:
  every page, a page count, next and previous, zoom, fit to width, and
  search (desk only; it hides below 640px). The whole file is fetched once,
  so turning a page after the 5-minute link has expired still works.
- **At a desk** the PDF sits in the preview with its controls and a button
  to a full window. **On a touch screen** (`pointer: coarse`) the preview is
  page 1 as a picture with "N pages · Tap to read"; it scrolls with the
  page, and a tap opens the full window. The full window is an overlay, not
  the browser's full-screen mode, with safe-area padding, two-finger pinch
  zoom, 40px controls, and "Open in the browser" when downloads are allowed.
  Esc closes it.
- **PRELIMINARY** is a strip under the PDF's controls, inline and in the
  window, and a label on the phone's page-1 picture. In the zoom viewer it
  leads the picture's name.
- If pdf.js cannot open a file (after one fresh link), a desk falls back to
  the browser's own viewer and a phone to a message and an "Open the PDF"
  link (not offered when downloads are off).
- **Pictures** open in `ImageViewer` on a click or tap, with no download
  button when downloads are off. That includes the SOLIDWORKS pictures
  from Stage 1.
- **Text** asks storage for the first 256 KB with a `Range` header and says
  "Showing the first 256 KB of 3.0 MB" from `fileSize`, which the vault's
  preview route now returns. The share route does not send `fileSize` yet,
  so a share link says "the first 256 KB" without the total.
- **Playwright** has a `phone` project (Pixel 7, touch) that runs
  [`e2e/file-viewer.spec.ts`](../../e2e/file-viewer.spec.ts); the desktop
  project runs it too. It uploads a two-page PDF built in the test.

**Learned on the way.**

- **pdf.js cannot go through the bundler.** Webpack re-bundling pdf.js's
  own webpack output fails at load ("Object.defineProperty called on
  non-object"; `__webpack_exports__` is declared inside `pdf.mjs` and
  `pdf_viewer.mjs`). So `scripts/copy-pdfjs-assets.mjs` copies pdf.js, its
  viewer, its stylesheet and its worker, fonts, character maps and decoders
  to `public/pdfjs/` at install, and the page loads them with a plain
  `import()` marked `webpackIgnore`/`turbopackIgnore`. Its stylesheet is a
  `<link>`, so it never goes through the app's CSS build either. The types
  still come from `pdfjs-dist`.
- **The sign-in proxy swallowed them.** `src/proxy.ts` ran on every path
  without an image or `.wasm` extension, so a guest on a share link got the
  login page in place of `pdf.worker.min.mjs`. `/pdfjs/` is now excluded,
  with a test (`src/proxy.test.ts`).
- The vault's Upload button had no accessible name on a phone (its word is
  hidden below 640px). It has `aria-label="Upload"` now; the phone test
  found it.
- Pinch zoom scales about the top-left of the page rather than between the
  fingers. Good enough to read a dimension; worth improving if people say
  so.

**Checked:** in a local browser against three real 10-page drawings, at
1280×800 and at a phone's size with touch (page turning, search "2 of 10",
the full window, a simulated two-finger pinch from 0.49× to 1.72×), and the
end-to-end journey signed in to the test workspace on a local server.
**Not checked: a real iPhone.** That is still the one test that matters
most: a large-format drawing, zoomed until a dimension is readable, on the
oldest iPhone the team uses.

## 7. Stage 3 — a SOLIDWORKS file opens its PDF or STEP copy: done 2026-12-18

Built as planned below, in the vault's file panel, for the current version
only. `GET /api/files/[fileId]/copies` finds the copies
(`src/lib/neutral-copies.ts` holds the rules) and `NeutralCopyNotice` says
which file the preview shows. What changed from the plan while building:

- **Stale means "well before".** A copy is called out of date only when its
  current version was checked in more than 30 minutes before the SOLIDWORKS
  file's (`STALE_GRACE_MS`). A drawing and its PDF are usually checked in
  together, in either order, and a plain "older than" flagged every PDF that
  went in a few seconds first.
- **A document of the same part counts under any name.** The part already
  says the two belong together.
- Only a drawing with exactly one same-named PDF in its own folder shows the
  copy without being asked. Everything else is offered as a button.
- The copy's extensions live in `file-preview.ts` (`neutralCopyExtensions`),
  like every other extension list.

The plan as written:

Nothing free draws a SOLIDWORKS file. What a workspace usually has is the
copy the engineer exported: a PDF of the drawing, a STEP of the model. In
this vault, 68 of 68 drawings have that PDF beside them under the same name.

**What it does.** When someone opens a SOLIDWORKS file and a viewable file
with the same name exists, the preview offers it, and for a drawing with a
same-folder PDF, shows it.

**Rules, which keep this inside the "prompted, never required" decision:**

1. **Never a silent swap.** The viewer says which file it is showing and
   that file's revision: "Showing Bracket.pdf, rev B, from this folder."
2. **Staleness is stated.** If the copy's latest version is older than the
   SOLIDWORKS file's current version, say so: "This PDF was uploaded before
   the latest change to the drawing." The decision rejected enforcement
   because a stale copy looks current; this makes it stop looking current.
3. **Nothing is required and nothing is blocked.** No lifecycle rule, no
   upload rule.
4. **The copy is its own file with its own permissions.** It is only offered
   if the caller can view it (`loadFile(…, "view")`).
5. **Not on a share link to one file.** That link grants one file. A part
   link already carries both documents (Stage 4).

**Matching, without a schema change at first:**

- Drawing (`slddrw`) to PDF; part or assembly (`sldprt`, `sldasm`) to STEP,
  IGES or STL.
- Same name without the extension, case ignored.
- Same folder first. That covers every drawing today.
- Then a file the same part lists as a document (`part_files`).
- Then anywhere in the workspace, shown with its folder path. That is what
  covers the 27 parts whose STEP is in another folder. If there are several,
  list them; do not pick.
- The lookup is one bounded query per preview.

If name matching turns out wrong in practice, the next step is an explicit
link stored on the file, which needs a migration and its own decision.

**Left alone:** the upload dialog's notice. The 43 parts with no STEP
anywhere still get the Stage 1 picture.

## 8. Stage 4 — part and release share links get a viewer: done 2026-12-18

Each row a guest can view has **View**, which opens `DocumentWindow`
(`src/components/vault/document-window.tsx`): the PDF window for a PDF, the
zoom viewer for a picture, a window of the same shape for a 3D model or a text
file. The URL it loads is the share file route, so every load signs a fresh
one-minute link and nothing expires while a page is open. Release rows got
`previewType` and `viewUrl` too; they had neither.

A SOLIDWORKS row shows the picture saved in the file, through the same route
with `?picture=1`, only while the version on the link is the file's current
one (`solidWorksPictures` in `src/lib/share-document.ts`). The picture is not
offered as a download: it is not the document.

The plan as written:

A supplier with a part link sees the documents as a list with Download
links. With downloads off they see names only.

1. Each document the viewer can open gets a **View** action that opens the
   full-window viewer (Stage 0's component, Stage 2's PDF viewer).
2. **Built (d1c09b5, by another session): see "Where this stopped".** **The link is signed when View is tapped**, not when the page loads. A
   page of documents read for more than 5 minutes would otherwise hold dead
   links. That means a new public route, wrapped in `withPublicRoute`:
   - rate-limited like the content route
   - it resolves the token, checks the password cookie, and confirms the
     file is in that token's package by building the package the same way
     the content route does
   - it applies the same version rules (`pickSharedFileVersion`): released
     only, unless the link opted into work in progress
   - it logs the access (`logShareAccess`)
3. PRELIMINARY shows in the row, as today, and inside the viewer (rule 6).
4. A SOLIDWORKS document shows its Stage 1 picture, current version only, as
   the file link does today.
5. "View only" still does not stop copying, and nothing here should suggest
   it does.
6. Test on a phone: this is the page a supplier opens from an email.

## 9. Stage 5 — 3D viewer tools: done 2026-12-18

Built in `cad-viewer.tsx`, with the arithmetic in `src/lib/cad-view.ts`. The
toolbar sits at the bottom of the viewer: Front, Top, Right, Iso, Fit, Edges,
Section (X, then Y, then Z, then off, with a slider), Parts (STEP and IGES
assemblies only) and Measure (mouse only). The size is in the top corner.
`CadWindow` is the full window, the 3D counterpart of the PDF window, and a
share link's View opens it. What changed from the plan while building:

- **The phone shows the saved thumbnail and "View in 3D"** in place of the
  model; the preview route and a file share link hand it over as `posterUrl`.
  A model with no thumbnail yet shows a box icon instead. Its first view in
  the window saves one, as the inline viewer always did.
- **Fit allows for a narrow screen.** It used the vertical angle only, which
  cropped the model in a phone held upright.
- **Parts list:** a column on the right at a desk, a sheet above the toolbar on
  a narrow screen. A root that only wraps the assembly is dropped, and a file
  with one body gets no list.
- **Colours:** a STEP mesh keeps the colour the file gives it.
- **Measuring** snaps each point to the nearest corner of the triangle under
  the pointer and ignores what a section has cut away. The readout says
  "approximate", as planned.
- The importer is asked for millimetres by name (`linearUnit`).
- Checked on the CAx-IF test assembly `as1_pe_203.stp` (shipped in
  `occt-import-js`'s test files): 18 bodies, five rows in the parts list.

The plan as written:

Only 29 files are STEP today and the largest is 1 MB, so this comes after
the stages above. All of it is three.js inside `cad-viewer.tsx`.

**First, for every screen:**

- Standard views (front, top, right, isometric) and reset.
- Edges drawn over the shaded model (`EdgesGeometry`), which is what makes a
  machined part readable.
- A parts list for STEP and IGES assemblies, with show, hide and isolate.
  `occt-import-js` returns the hierarchy with names (`root`); the viewer
  throws it away today.
- Overall size of the bounding box, **in millimetres and inches**. The
  importer converts to the unit it is asked for (millimetres by default) and
  does not report the file's own unit, so the viewer cannot say what unit
  the file was drawn in. STL and OBJ carry no unit: say "units unknown".
- One section plane per axis, with a slider.

**On a phone** (rules 1 to 4):

- Inline: the thumbnail and a "View in 3D" button. 16 of the 29 STEP files
  have a thumbnail today; the rest get one the first time anyone opens them.
- Full window: one finger turns, two fingers zoom and pan. Tools sit in a
  bar at the bottom. The parts list is a sheet.
- Replace the mouse-only hint.

**Measuring is desktop-first and labelled approximate.**

- Point to point, snapping to vertices.
- The model is a triangle mesh, so a distance across a curved face is an
  approximation, and there are no diameters or radii. The readout says
  "approximate".
- On a touch screen a finger covers the point being picked and there is no
  hover. Measuring by touch needs its own design and is not in this stage.

**Later, when files are bigger:** parse STEP in a web worker instead of on
the page's main thread.

## 10. Parked, and why

Each of these needs its own decision before it is built.

- **Other formats: 3MF, GLB, PLY, DXF, video, CSV as a table, TIFF,
  Gerber.** There are none in the vault. After Stage 0 each is a small
  addition, so add one when a workspace has the files. Notes for that day:
  - GLB may be Draco-compressed and need a decoder. `.gltf` with separate
    files cannot work through one signed link.
  - Video needs `playsInline` on an iPhone and the link refresh of rule 9.
  - TIFF can be converted on the server with `sharp`, the way the change-log
    preview route makes a WebP.
  - DXF: `dxf-parser`. Gerber: `@tracespace`. Check both are still
    maintained and confirm their licences.
- **Search inside PDFs.** The first draft proposed a `tsvector` index. That
  is a different matching model from the one search uses: `search_ranked`
  matches with `ILIKE` and trigrams, word by word, and has to show why a row
  matched ([`search.md`](../decisions/search.md)). It needs a design of its
  own inside that function. Before any of that, run pdf.js's text extraction
  over the 94 PDFs and count how many yield text. Scanned drawings and some
  CAD exports yield none.
- **Comparing two versions** of a PDF or image, one over the other.
- **Stamped PDFs** ("Released rev C", "Uncontrolled copy"). The preview link
  is the raw file, so stamping only the download stamps the people who
  played fair. It only means something if every PDF view is served through
  our function as well. If it is ever built, the natural first use is
  printing PRELIMINARY on the page itself. `pdf-lib` looked unmaintained;
  check before choosing it.
- **Comments and markup on a file.** Would reuse the change-log comment
  model.

## 11. Out of scope

- Drawing SOLIDWORKS or DWG files natively. Nothing free does it.
- Paid viewers (Autodesk APS, HOOPS, ODA) and hosted conversion.
- Office files. A rough render of a spec sheet is worse than a download
  button, and there are none in the vault.
- **Requiring a neutral copy** to check in or release. Rejected in
  `retention-and-formats.md`; Stage 3 is what replaces it.
- A desktop sync client.

## 12. Checked during the review

| Question                                            | Answer                                                                                                                            | How                                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Does a signed storage link honour `Range`?          | Yes: a partial response, and cross-site requests with a `Range` header are allowed. The total size is not readable by the browser | A real signed link, requested with `Range: bytes=0-15` and an `Origin` |
| Does an iPhone show only page 1 of an embedded PDF? | Yes, long-standing, no fix found                                                                                                  | caniuse's note on the built-in PDF viewer; WebKit bug 253671           |
| How big are real files?                             | Largest STEP 1.0 MB, largest PDF 0.7 MB                                                                                           | Live database                                                          |
| What is in the vault?                               | §1                                                                                                                                | Live database                                                          |
| Do SOLIDWORKS files hold a preview?                 | Yes, a 640×480 PNG, in a format the extractor does not read                                                                       | Two files taken apart by hand; both pictures opened and looked at      |
| Do drawings have a PDF beside them?                 | 68 of 68, same name, same folder                                                                                                  | Live database                                                          |
| Does the STEP importer report the file's unit?      | No. It converts to the unit asked for                                                                                             | `occt-import-js` README                                                |
| Does it return the assembly tree?                   | Yes (`root`, with names and children)                                                                                             | `occt-import-js` README                                                |
| Will the content security policy block pdf.js?      | Not as written, and it is report-only                                                                                             | `next.config.ts`                                                       |

## 13. Still to check while building

1. The chunk layout in §5 on files from SOLIDWORKS versions other than the
   one workspace's. Confirmed on 139 files, including an assembly.
2. pdf.js's legacy build on the oldest iPhone the team supports, with a
   large-format drawing zoomed in (§6).
3. ~~Whether ECO items and release pages lead to a file preview (§2).~~ They
   do now (see "Where this stopped", item 4).
4. Why 25 PDFs have no thumbnail and no attempt recorded.
5. Licences of anything new before it is added.
