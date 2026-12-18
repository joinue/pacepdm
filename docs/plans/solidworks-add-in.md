# SolidWorks add-in — check out, edit and check in without leaving SolidWorks

**Started:** 2026-12-18 · **Last updated:** 2026-12-18 · **Status:** Proposal,
checked against the code on 18 Dec. Nothing built. Section 9 lists the
decisions to take before Stage 1.

<!-- plan-metrics
desktop-routes: 0
file-reference-users: 2
-->

> Verified by `npm run lint:plans`. `desktop-routes` counts route files under
> `src/app/api/desktop/` and is 0 until Stage 1 adds the sign-in exchange.
> `file-reference-users` counts non-test files in `src/` that name
> `file_references`. Today that is the tenant scoping map and the purge route;
> Stage 4 writes the table, which forces this plan to be updated.

Today an engineer checks a file out in the browser, downloads it, edits it in
SolidWorks, then goes back to the browser to upload it again. Every edit takes
that round trip, and assemblies make it worse: every part an assembly
references has to be downloaded into the right folder first. People who do
this round trip often enough end up keeping their own copies, and the vault
stops being the truth.

This plan is the **minimum useful add-in**. Engineers check out, check in, undo
a checkout and get the latest version from inside SolidWorks, for single parts,
drawings and assemblies. Files they have not checked out are locked on their
own disk. It is deliberately **not** SolidWorks PDM Standard. Section 2 lists
what is left out and why.

---

## 1. What "minimum useful" means

An engineer with the add-in installed can:

1. **Sign in once** through the browser. SSO and, once it ships, two-factor
   work with no extra effort, because sign-in happens on PACE's own page.
2. **Get latest** for a folder or an assembly. Files land in a local working
   folder that mirrors the vault's folder tree. Files the engineer has not
   checked out are read-only.
3. **Open a file and see its state** in a task pane: checked in, checked out
   to you, checked out to Dana, released, or out of date.
4. **Check out** from inside SolidWorks. If the copy on disk is older than the
   vault's, the latest version is downloaded first, then the file becomes
   writable.
5. **Be stopped from saving** a file they have not checked out, with an offer
   to check it out right there.
6. **Check in** a part, drawing or assembly with a comment. For an assembly or
   drawing the add-in also checks in the changed files it references, the
   referenced files first, and records what references what.
7. **Add a new file** to the vault: save it inside the working folder, then
   check it in.
8. **Undo a checkout**, which restores the vault's copy and makes the file
   read-only again.

Everything else (history, ECOs, releases, where-used, approvals) stays in the
web app, which the task pane links to.

## 2. Deliberately left out

| Left out                                                    | Why                                                                                                                               |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Windows Explorer integration (overlay icons, right-click)   | A shell extension is its own project, and crash-prone. The add-in covers the daily loop inside SolidWorks.                        |
| Writing PACE data into file custom properties (title block) | Valuable, but it changes file content on check-out and needs rules for which property maps to what. Stage 6, after the pilot.     |
| Reading custom properties into part records                 | Belongs with [`cad-erp-integration.md`](cad-erp-integration.md)'s item master and the BOM importer, not in the check-in path.     |
| Working offline with checkouts                              | A checkout is a server lock. Offline, files stay read-only. Edits keep working on files already checked out before going offline. |
| Workflows inside SolidWorks (submit an ECO, release)        | The web app does these. Rebuilding them in C# doubles the code for no gain.                                                       |
| Toolbox and library management                              | See the Toolbox decision in Section 9.                                                                                            |
| Delta sync and a local cache shared between users           | Fine at small-team vault sizes. Revisit when someone waits on it.                                                                 |
| Mac support                                                 | SolidWorks is Windows-only.                                                                                                       |

## 3. How files are locked on disk

**Yes, files are locked on disk**, in three layers. Each catches what the one
before it misses:

1. **The read-only flag.** Every file the add-in downloads is marked
   read-only, and the mark is cleared only when the engineer checks the file
   out. SolidWorks opens a read-only file as read-only, shows "Read-Only" in
   the title bar and refuses a plain Save. Check-in and undo set the flag
   again. SolidWorks PDM Standard locks files the same way.
2. **The add-in's save hook.** Someone can clear the flag in Explorer, so the
   flag alone is advisory. The add-in also listens for SolidWorks' save
   events on parts, assemblies and drawings (`FileSavePreNotify` and its
   equivalents) and cancels a save of any file inside the working folder that
   the engineer has not checked out. In its place it offers "Check out and
   save" or "Save as a copy outside PACE".
3. **The server.** This layer is already built. Check-in refuses a file that
   is not checked out to the caller (`assertCanAddVersion` in
   [`vault-version-upload.ts`](../../src/lib/vault-version-upload.ts)).
   Check-out refuses a file that is already checked out, frozen, in review or
   locked by an ECO, and the guarded update stops two people both winning a
   race for the lock ([`checkout/route.ts`](../../src/app/api/files/[fileId]/checkout/route.ts)).
   An engineer without the add-in can edit a local copy, but cannot get it
   back into the vault without the lock.

What none of the three layers catches: someone **checks out a file while
holding an old copy on disk** and checks in on top of newer work. The add-in
prevents this by downloading the latest version before clearing the read-only
flag. The server should refuse it as well, because a lock does not prove the
content is current. Stage 2 adds a `baseVersion` to the check-in, and the
server refuses a check-in whose base is not the file's current version.

## 4. The local working folder

- **One root per workspace**, `C:\PACE\<workspace slug>\` by default, with the
  vault's folder tree mirrored beneath it. The root should be the **same path
  on every machine**. SolidWorks stores the absolute path of each reference
  when it saves, then searches the same folder and the last-saved path. When
  everyone's root is the same, an assembly saved by one engineer opens on
  another engineer's machine with no "Find file" prompts.
- **Mirrored, not flat.** File names are only unique within a folder
  (`files_tenantId_folderId_name_key`), so a flat folder would collide on two
  `Bracket.SLDPRT`s from different folders.
- **Same-named files are a SolidWorks hazard regardless.** SolidWorks matches
  a reference to an already-open document by file name, so two
  `Bracket.SLDPRT`s from different folders can be swapped silently in memory.
  The add-in warns when a new file's name already exists elsewhere in the
  vault. A workspace setting that _enforces_ unique names is a possible later
  addition, not part of this plan.
- **Local state** lives in `<root>\.pace\state.db` (SQLite). For each file it
  records the vault file id, the version on disk, a checksum of the
  downloaded bytes, and whether the engineer holds the checkout. The checksum
  is how the add-in tells "modified" from "untouched" without asking the
  server. `file_versions.checksum` already exists and should be filled on
  commit if it is not.
- **Files in the working folder the vault does not know** show as "Local
  only" in the task pane, with an Add button. Nothing is uploaded
  automatically.

## 5. Signing in from a desktop program (server, this repo)

Today every route is authorised by the browser's session cookie.
`withTenant` calls `getApiTenantUser()`, which reads the Supabase session from
cookies ([`auth.ts`](../../src/lib/auth.ts)). The only bearer token anywhere
is the cron secret. A desktop program needs its own credential.

**Design: a browser hand-off issuing a PACE-owned token** (the loopback
redirect from RFC 8252, with PKCE):

1. The add-in starts a one-off listener on `http://127.0.0.1:<random port>`
   and opens the system browser at `/desktop/connect` with a PKCE challenge
   and that port.
2. The person signs in as usual: password, SSO, and later two-factor. The page
   asks "Connect SolidWorks on DESKTOP-4F2 to <workspace>?".
3. On Allow, the server stores a one-time code (60 seconds, single use, bound
   to the challenge) and redirects to the loopback address with it.
4. The add-in posts the code and the verifier to
   `POST /api/desktop/token` (`withPublicRoute`) and receives a token. The
   token is stored in Windows Credential Manager, not in a file.

**The token:**

- 32 random bytes with a `pace_dt_` prefix, so secret scanners can recognise
  it. Only its SHA-256 hash is stored, in a new `desktop_tokens` table:
  `id, tenantId, tenantUserId, deviceName, createdAt, lastUsedAt, revokedAt`.
  RLS is enabled and deny-all in the same migration, and the table is added
  to `probe:rls`.
- A token is not a Supabase session, and no Supabase refresh token ever
  leaves the browser. Revoking a token is one row update.
- Every request re-resolves the person through `findTenantUser`. Deactivating
  someone, or removing them from the workspace, cuts the add-in off on its
  next call with no extra code.
- **User settings → Connected computers** lists a person's tokens, with the
  device name and when each was last used, and a Revoke button for each.
  Every token issued and every token revoked is written to the audit log.

**Which routes accept a token:** this has to be an allowlist, not every route.
`withTenant` gains an option, `desktop: true`. Only routes that set it accept
`Authorization: Bearer pace_dt_…`, and every other route ignores the header.
A stolen add-in token can then check files in and out, but it cannot change
roles, purge files, mint share links or read the audit log. The first routes
on the list: check-out, check-in (prepare and commit), undo checkout,
download, the new-file upload pair, and the Stage 2 routes.

The request proxy already treats `/api` as public, so a request with a bearer
token and no cookie reaches the route ([`middleware.ts`](../../src/lib/supabase/middleware.ts)).
Signed storage URLs for download and upload need no cookie either. The upload
flow in [`vault-uploads.ts`](../../src/lib/vault-uploads.ts) (prepare, then
PUT, then commit) works unchanged for a desktop program.

## 6. Server additions besides sign-in

| Route / change                               | Purpose                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/desktop/tree?folderId=&since=`     | One paged listing (`selectAll`) of folders and files beneath a folder: id, path, name, current version, checksum, revision, lifecycle state, frozen, and who holds the checkout. Filtered by folder access, as the vault's own listing is. `since` makes repeat syncs cheap. |
| `POST /api/desktop/resolve`                  | Takes up to 500 working-folder-relative paths and returns each path's file id and state, or "not in vault". Used when checking in an assembly.                                                                                                                               |
| `baseVersion` on check-in prepare and commit | Refuses a check-in based on a version older than the current one (Section 3). Optional in the body, so the browser keeps working. The browser should start sending it too.                                                                                                   |
| `PUT /api/files/[fileId]/references`         | Replaces the file's outgoing references with the list given. Writes `file_references`, a child table scoped through `files` ([`tenant-db.ts`](../../src/lib/tenant-db.ts)), so both ends must be loaded through the scoped client first. Audited.                            |
| `GET /api/files/[fileId]/references`         | What a file references, recursively, with each file's state. This is what "Get latest for this assembly" downloads.                                                                                                                                                          |

Every one of these is `withTenant` with `desktop: true`, Zod-validated, and
tested with a mocked client, as the rest of the API is. The file detail panel
can show references later. It does not need to for this plan.

## 7. The add-in (new repository)

- **Stack:** C# on .NET Framework 4.8, a COM add-in against the SolidWorks
  API. It lives in its **own repository** (`pace-solidworks`), because none of
  this repo's toolchain (Next, Vitest, the conventions linters) applies to it.
  This plan stays here because the server half and the decisions do.
- **UI:** commands on a PACE tab of the CommandManager and on the right-click
  menu (Check out, Check in, Undo check-out, Get latest, Open in PACE), plus a
  small native task pane. The pane shows the active document and its
  references, each with a state, and links to the web app. It is not a web
  view, because a native pane can read local state directly.
- **Assembly check-in, in order:**
  1. Walk the document's references through the SolidWorks API.
  2. Sort each reference into one of four kinds:
     - _in the vault and changed_: checked out to me, and the checksum
       differs, so it goes up;
     - _in the vault and unchanged_: skip it, but record the reference;
     - _inside the working folder but new_: offer to add it;
     - _outside the working folder_: stop, and name the file, with an
       instruction to move it in (Pack and Go) or leave it as an external
       reference, depending on the Toolbox decision.
  3. Show the list and take one comment for the whole check-in.
  4. Check in children before parents, so a parent version never points at
     something the vault does not have.
  5. Record each parent's references with `PUT …/references`.
  6. Set the read-only flag on everything checked in.

  It is not atomic. If a child fails, the add-in stops before the parent and
  shows what went up and what did not. Every version already written is valid
  on its own, so a retry finishes the job.

- **Check-out of an assembly** offers "this file only" or "this file and the
  parts it references that I can check out". The add-in uses the existing
  per-file check-out route. Files someone else holds are listed, not forced.
- **Installer:** an MSI (WiX), per machine, that registers the COM add-in and
  is code-signed, because an unsigned installer meets SmartScreen. The add-in
  checks a version endpoint at start-up and offers the download link.
  Updating itself silently is out of scope.

## 8. Stages

Rough sizes assume one developer who already knows the SolidWorks API.
Someone learning that API should add about half again.

| Stage | What                                                                                                                                                                                                                  | Where     | Size      |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | --------- |
| 0     | **Spike.** An add-in that loads and cancels a save. Confirm read-only behaviour, and that references resolve from a mirrored folder on two machines with the same root. Settle Section 9.                             | add-in    | 1 week    |
| 1     | **Sign-in.** `desktop_tokens` migration (RLS on, idempotent, comment block), connect page, token exchange, `desktop: true` in `withTenant`, Connected computers in settings, audit, tests, `probe:rls`, help article. | this repo | 1–2 weeks |
| 2     | **Desktop reads.** `tree`, `resolve`, `baseVersion` on check-in, checksums on commit.                                                                                                                                 | this repo | 1 week    |
| 3     | **Single files.** Sign-in, working folder, Get latest, check-out, check-in, undo, add new file, read-only flags, save hook, task pane.                                                                                | add-in    | 3–4 weeks |
| 4     | **Assemblies and drawings.** Reference walk, children-first check-in, `references` routes, Get latest with references, assembly check-out.                                                                            | both      | 3–4 weeks |
| 5     | **Pilot.** Installer and signing, PACE's own engineers on the real vault for two weeks, fixes, help articles for install and daily use.                                                                               | both      | 2 weeks   |

That is roughly **11–14 weeks** end to end. Stages 1 and 2 can run while the
add-in's Stage 3 is written. Stage 6 (writing properties into title blocks)
is the first thing to consider after the pilot, not before.

## 9. Decisions to take before Stage 1

1. **SolidWorks versions supported.** At least whatever PACE's own engineers
   run. Each extra version is a test pass on every release of the add-in.
2. **Working folder root.** Recommendation: fixed at `C:\PACE\<slug>\`, so
   that references resolve on every machine. Allowing it to be configured per
   person reintroduces "Find file" prompts.
3. **Toolbox and purchased-part libraries.** Either they live outside the
   vault on a shared path and the add-in treats them as external references
   (recommended for the minimum version), or they are vaulted like any other
   part.
4. **Who builds the add-in.** It is C# and the SolidWorks API, not this
   codebase's stack. A contractor who has shipped a SolidWorks add-in before
   is the fastest route. The server half (Stages 1 and 2) is ordinary work in
   this repo.
5. **Storage upload limit.** Storage refuses uploads over its project-wide
   limit (50 MB unless raised; see `vault-uploads.ts`). Large assemblies and
   drawings with embedded images pass that easily. Confirm the limit is raised
   before the pilot.

## 10. Risks

- **Reference resolution in SolidWorks is subtle.** Search order, in-memory
  documents and same-named files cause most PDM support tickets. Stage 0
  exists to find these on real files before anything is built on top.
- **A token weaker than the browser session.** The allowlist, hashing,
  Credential Manager storage and revocation are what keep it no weaker. Ask
  for a review of Stage 1 before it goes live, as for any change to
  `withTenant`.
- **Partial assembly check-ins.** They are tolerable, because every version
  is valid on its own, but the task pane must make "3 of 5 went up" obvious
  rather than burying it.
- **Two clients, one lock.** The browser and the add-in share the same
  check-out, so a file checked out in the browser shows as checked out to you
  in the add-in. It still needs downloading through the add-in to become
  writable in the working folder.
