# Issues — problems reported to engineering, followed through to the fix

**Started:** 2026-12-16 · **Last updated:** 2026-12-16 · **Status:** designed, not built; revised the same day after a review against the code

<!-- plan-metrics
issue-routes: 0
-->

> These numbers are verified by `npm run lint:plans`, which recomputes them
> from the codebase and fails the build if this plan has drifted.

Updates (the change log, [`sales-visibility.md`](sales-visibility.md)) carries
what engineering changed _out_ to everyone else. Nothing carries a problem
_in_. A customer complaint, a field failure or a "this drawing is wrong" from
the shop floor reaches engineering by email or in a hallway, and the person who
raised it never hears what happened.

An issue is that inbound report. In PDM terms it is the problem report that
comes before a change: it may end in an ECO, in a project, in both, or in
"won't fix, and here is why".

## What it is not

- **Not a copy of Updates.** A post is a notice: it approves nothing and holds
  nothing up. An issue has an owner and a status, and it is not done until
  someone says what happened. A feed of reports with no follow-through teaches
  people to stop reporting.
- **Not a second change record.** An issue never changes a part, file or BOM.
  It points at the ECO or project that does.
- **Not a helpdesk.** No customer-facing portal, SLAs or email intake in the
  first cut. Reporters are signed-in workspace members.

## Who can do what

- **Reporting, reading and commenting need a session and nothing more.** The
  same rule as reading Updates and ECOs. There is no `issue.report`
  permission, on purpose: the people this is for hold custom roles (Sales and
  Sales Manager were created by migration 063, outside `DEFAULT_ROLES`), and a
  backfill of the system roles would never reach them.
- **`issue.manage`** covers acknowledging, setting the owner, linking work,
  resolving and closing as won't fix. It gets a `PERMISSION_INFO` entry and
  joins `ENGINEER_PERMISSIONS`, so Engineer and Manager hold it and Admin has
  `*`. The backfill grants it to every existing role that holds `file.edit`,
  the way migration 066 granted `project.edit`: by what a role can do, never
  by its name.
- **The reporter** may edit or withdraw their own issue until it is
  acknowledged, and may reopen it after it is closed.
- **Nobody rewrites a reporter's words.** Once an issue is acknowledged its
  title and body stand, because people will argue from them. More detail goes
  in a comment. A manager sets the fields beside the report (owner, severity,
  customer), not the report.

## The model

### `issues` (one migration, RLS on in the same file, deny-all)

| Column                                                 | Notes                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------- |
| `id`, `tenantId`, `createdAt`, `updatedAt`, `editedAt` | as everywhere; `editedAt` is shown, as on a post                    |
| `number`                                               | integer, unique per tenant, shown as `ISS-0042`                     |
| `title`, `body`                                        | what happened, in the reporter's words                              |
| `status`                                               | stored: `OPEN`, `ACKNOWLEDGED`, `RESOLVED`, `WONT_FIX` (see Status) |
| `resolution`                                           | required when closing. This sentence is what the reporter is told.  |
| `reporterId`, `ownerId`                                | `tenant_users`; no owner until acknowledged                         |
| `severity`                                             | optional; values from workspace settings                            |
| `customer`                                             | optional free text: who complained, when it was a customer          |
| `partId`, `fileId`, `releaseId`, `projectId`           | optional: what the issue is _about_                                 |
| `clientRequestKey`                                     | idempotent create                                                   |
| `deletedAt`                                            | withdrawn, not deleted; audit rows stay                             |

`src/app/api/ecos/route.ts` is the reference for creating a numbered record
idempotently: one past the highest number ever issued, a retry when two
creates pick the same number, and telling that collision apart from the
idempotency-key collision. Both are `23505`.

### Status

Four stored states. The flow lives in `src/lib/status-flows.ts`, never inline.

- `OPEN` → `ACKNOWLEDGED`, `RESOLVED`, `WONT_FIX`
- `ACKNOWLEDGED` → `RESOLVED`, `WONT_FIX`
- `RESOLVED` or `WONT_FIX` → reopened

**Reopening** needs a reason, saved as a comment. It lands on `ACKNOWLEDGED`
when the owner is still active and still holds `issue.manage`. Otherwise it
lands on `OPEN` with the owner cleared. The earlier resolution stays in the
history. Without reopen, a reporter who disagrees with "resolved" can only
file a duplicate.

**"In progress" is shown, not stored.** An open or acknowledged issue reads
"In progress" when it has at least one live link. `linkState()` in
`src/lib/issues.ts` decides:

| Linked to | Live                                          | Finished                | Stopped                |
| --------- | --------------------------------------------- | ----------------------- | ---------------------- |
| ECO       | `DRAFT`, `SUBMITTED`, `IN_REVIEW`, `APPROVED` | `IMPLEMENTED`, `CLOSED` | `REJECTED`, or deleted |
| Project   | not archived, stage not `isDone`              | stage `isDone`          | archived               |

A stored `IN_PROGRESS` could disagree with the facts: unlink the work, reject
the ECO or archive the project and the issue would still say it. A derived
label cannot.

The list's tabs filter on the stored column only, so the count endpoint counts
a column. The "In progress" label is worked out for the page of rows being
shown, from their links read with `selectAllIn`.

### `issue_links`: the work that answers an issue

| Column                      | Notes                            |
| --------------------------- | -------------------------------- |
| `id`, `issueId`, `tenantId` |                                  |
| `ecoId` _or_ `projectId`    | exactly one, enforced by a CHECK |
| `linkedById`, `createdAt`   |                                  |

Two partial unique indexes, `(issueId, ecoId)` and `(issueId, projectId)`, so
the same work cannot be linked twice.

Many to many on purpose. One project often answers several complaints, and one
complaint can go investigate (project) → change the part (ECO).

_About_ (`projectId` on `issues`) and _answered by_ (`issue_links`) are kept
apart. "This is about the Gen 3 line" is not the same as "the Gen 3 redesign is
the fix".

### `issue_comments`, `issue_files`

Same shape as `change_log_comments` and `change_log_files`. Any member may
comment or attach a file while the issue is open: a second salesperson's
photo of the same failure is evidence. Removing an attachment is its
uploader's alone.

## Every id is checked

An id from the client is resolved through the scoped client before it is
stored. A foreign key is not a tenant check.

| Id                           | Resolved with                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `partId`, `releaseId`        | a scoped read                                                                                                                        |
| `fileId`                     | `loadFile` (`src/lib/folder-access-guards.ts`), which applies the folder check, so nobody points an issue at a file they cannot open |
| `projectId`, about or linked | `linkableProject` (`src/lib/project-store.ts`): 403 without `project.view`                                                           |
| a linked `ecoId`             | a scoped read, not deleted                                                                                                           |
| `ownerId`                    | active and holding `issue.manage`, with a helper shaped like `assertEligible`                                                        |

**On read**, the same boundaries hold per reader:

- A project's name is sent only to a reader who holds `project.view`, through
  `projectRefs`, as the Updates feed does. Anyone else sees "a project on the
  board". The link still counts toward "In progress".
- A file's name is sent only to a reader whose folder access covers it.
  Anyone else sees that a file is attached to the issue's subject, not which.

**Updates has this gap today.** `POST /api/change-log` stores `partId`,
`fileId`, `ecoId` and `releaseId` exactly as sent. Nothing renders them yet,
so nothing leaks. Close it in the same change that gives Updates the record
picker (see Shared pieces).

## What an engineer can do with an issue

1. **Acknowledge it.** They become the owner, or name one. The reporter is
   told someone has it.
2. **Link an existing project or ECO.** If the issue has no owner, whoever
   links it becomes the owner and the issue becomes `ACKNOWLEDGED`.
3. **Start a project from it.** The button goes to
   `/projects?new=1&issue=<id>`. The board's own form opens with the name,
   description and customer filled in (`projects.customerName` exists). The
   person still picks the product line, stage, lead and target date, which a
   card cannot exist without. The form sends `issueId` to the existing
   `POST /api/projects`.
4. **Start an ECO from it.** `/ecos?new=1&issue=<id>`; the ECO page already
   opens its dialog on `?new` through `useOpenOnQuery`. Title and description
   are filled in. The reason defaults to `CUSTOMER_REQUEST` when the issue
   names a customer and `DEFECT_FIX` otherwise. The dialog sends `issueId` to
   the existing `POST /api/ecos`, then adds the issue's part as the first
   affected item through the existing items route. If that second call fails
   the ECO stands and the person is told to add the part by hand.
5. **Resolve it, or close it as won't fix**, with a resolution sentence. The
   reporter is told, with that sentence.

**There is no `/convert` route.** A project needs four fields an issue does
not have, both create dialogs are private to their route folders, and one
creation path per record is enough.

The two create routes accept an optional `issueId`. Both call one helper,
`linkWorkToIssue` in `src/lib/issues.ts`, which the links route also uses. It
checks that:

- the Issues section is on (these routes sit under other prefixes, so the
  path gate in `withTenant` does not cover them);
- the caller holds `issue.manage`;
- the issue is in this tenant and not closed or withdrawn.

If the record is created and the link then fails, throw `serverError` with
the consequence: "ECO-0123 was created, but could not be linked to ISS-0042.
Link it from the issue." The contributor failure in `POST /api/projects` is
the shape.

**Pictures are not copied.** Neither a project nor an ECO takes attachments.
The new record shows the issue it came from, and the pictures stay there.

### Rules

- **Starting work never closes the issue.** It stays the reporter's thread.
- **Finished work prompts. It does not close.** When a link turns finished,
  the owner is asked: "ECO-0123 is implemented. Resolve ISS-0042?" One project
  can finish while the specific complaint behind it is still not solved.
- **Stopped work prompts too.** When a link turns stopped: "ECO-0123 was
  rejected. ISS-0042 has no work behind it."
- **A prompt always reaches someone.** It goes to the owner. With no owner, or
  an owner who is no longer active, it goes to everyone holding
  `issue.manage`.

The prompts come from one helper, `tellIssueOwners` in `src/lib/issues.ts`,
called through `sideEffect` from the routes where a link changes state:

- `ecos/[ecoId]/implement/route.ts` (implemented)
- `ecos/[ecoId]/route.ts` (rejected, deleted)
- `approvals/[decisionId]/route.ts` (rejected)
- `projects/[projectId]/stage/route.ts` (moved to an `isDone` stage)
- `projects/[projectId]/route.ts` (archived)

The helper checks the Issues section itself. `notify()` does not look at
sections, and none of these routes is under `/api/issues`.

## Notifications

A new type, `issue`. It needs an entry in `NOTIFICATION_TYPES` and
`NOTIFICATION_TYPE_INFO`, **and** the CHECK on `notifications.type` widened in
the same migration. Migration 066 widened it last: copy its list and add
`issue`, because an older list would drop `mention` and `project`. Without the
CHECK every issue notification fails inside `sideEffect`, where it is logged
and never seen.

| Event                           | Who is told                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------------- |
| New issue                       | everyone holding `issue.manage`, found by permission as `POST /api/ecos` finds approvers |
| Acknowledged                    | the reporter                                                                             |
| Comment                         | the reporter, the owner and earlier commenters; an @mention as in Updates                |
| Resolved, or won't fix          | the reporter, with the resolution                                                        |
| Reopened                        | the owner, or everyone holding `issue.manage` when there is none                         |
| Linked work finished or stopped | the owner, with the same fallback                                                        |

The New tab shows how long each issue has waited, oldest first. There are no
reminder emails in the first cut.

## Workspace settings

Following the project board's rule (optional, per workspace, nothing fixed):

- **A section switch** under Admin → Settings → Sections, `sectionIssues`, on
  by default. Add an `issues` entry to `src/lib/workspace-sections.ts`: pages
  `/issues`, APIs `/api/issues`, notification type `issue`.
- **Issues is the first switchable section a core record links to.** That
  file's comment says none of them do; update it. With the section off, the
  ECO page and the project card show no issue markers, the two create routes
  refuse an `issueId`, and the link rows stay where they are, so switching it
  back on restores everything.
- **Severity options**: a list in `tenants.settings.issueSeverities`, empty
  by default, meaning the field is hidden. Same approach as lead-time options:
  a free-text column validated against the workspace's list in the route, no
  CHECK.
- **Customer field**: shown or hidden per workspace.

## Pages and routes

- **`/issues`**: the list. Tabs: New (`OPEN`), Being handled
  (`ACKNOWLEDGED`), Closed, Reported by me, Assigned to me. Fifty at a time
  with "Show more", because Closed grows for ever. Tab counts come from the
  count endpoint, never `.length` on a list.
- **`/issues/[issueId]`**: the issue, its linked work, the comment thread and
  its History, with `not-found.tsx`.
- A sidebar entry beside Updates, and a ⌘K entry.
- Each segment gets a `loading.tsx` shaped like its page and an `error.tsx`.

**History** follows [`record-history.md`](../decisions/record-history.md): it
is a reading of `audit_logs` through `loadRecordHistory`, not a second table.
Every issue audit row carries `number` and `title` in `details`, and each
action gets a sentence in `record-history-text.ts`, with a test. "Who
acknowledged this, and when" is the follow-through this feature exists to
show.

Routes under `src/app/api/issues/`, all `withTenant`, every mutation
`logAudit`:

| Route                                           | Needs                                                                                                                   |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `GET /api/issues`                               | a session. Paged; filters by tab, and by `?eco=` or `?project=` for the reverse view (`?project=` needs `project.view`) |
| `POST /api/issues`                              | a session. Numbered and idempotent                                                                                      |
| `GET /api/issues/count`                         | a session                                                                                                               |
| `GET /api/issues/link-counts`                   | `project.view`. Issues per project, for the whole board in one call                                                     |
| `GET /api/issues/[issueId]`                     | a session                                                                                                               |
| `PATCH`, `DELETE /api/issues/[issueId]`         | the reporter, until acknowledged. `DELETE` withdraws                                                                    |
| `PATCH /api/issues/[issueId]/triage`            | `issue.manage`. Owner, severity, customer                                                                               |
| `POST /api/issues/[issueId]/status`             | `issue.manage`. Acknowledge, resolve, won't fix                                                                         |
| `POST /api/issues/[issueId]/reopen`             | the reporter, or `issue.manage`                                                                                         |
| `POST`, `DELETE /api/issues/[issueId]/links`    | `issue.manage`                                                                                                          |
| `GET /api/issues/[issueId]/history`             | a session                                                                                                               |
| comments (two files), attachments (three files) | a session, as laid out under `/api/change-log`                                                                          |

`reopen` is the one handler that reads the permission list itself, because
two different people may call it. The Updates feed does the same for project
names.

**The reverse markers are served from `/api/issues`**, so the section switch
covers them. The board calls `link-counts` only when
`useTenantUser().sections` has Issues on, and the ECO page calls
`GET /api/issues?eco=<id>`. Neither count is added to `/api/projects` or
`/api/ecos`.

## Shared pieces

Less carries over from Updates than "nearly identical" suggests.

- **The image viewer** is already shared (`src/components/ui/image-viewer.tsx`).
- **The comment thread** (`src/app/(dashboard)/updates/comment-thread.tsx`)
  hardcodes `/api/change-log/${postId}/comments`. Move it to
  `src/components/` and pass it the base URL.
- **Pictures and previews** (`post-pictures.tsx`,
  `src/lib/change-log-attachments.ts`, `src/lib/change-log-preview.ts`) take a
  storage prefix. Keep the rule that came with them: a withdrawn record's
  attachments are not handed out by id.
- **The composer is not shared.** An issue has a title, a severity and a
  customer. It is a different form.
- **The record picker** (part, file, release) is built once in
  `src/components/` and used by both composers. Giving it to Updates closes
  the gap `sales-visibility.md` lists under "Still to build"; do that in the
  same change as the id checks on `POST /api/change-log`, and update that
  plan.

Lift each piece when the issue route that needs it is built. Do not refactor
Updates ahead of the first issue.

## Order of work

1. **Migration.** The four tables with RLS on each, the unique indexes, the
   widened notification CHECK, and the `issue.manage` backfill.
   `DEFAULT_ROLES` and `PERMISSION_INFO` change in the same commit. Test-run
   on a local Postgres cluster, add the tables to `probe:rls` and to
   `TENANT_SCOPED_TABLES` in `src/lib/tenant-db.ts`. Take the migration
   number from `origin/main` right before committing; other work claims
   numbers.
2. **`src/lib/issues.ts`, the status flow, and the core routes**, with tests:
   create, list, count, read, edit, withdraw, triage, status, reopen, links,
   history. The new-issue notification goes in here, not later.
3. **Comments and attachments**: lift the thread and the pictures, then the
   routes.
4. **Pages**: list, detail, section switch, sidebar and ⌘K entries.
5. **The record picker**, in the issue composer and in Updates, with the id
   checks on the Updates route.
6. **Start a project or ECO from an issue**, and the reverse markers on the
   project card and the ECO page.
7. **Finished and stopped prompts**, from the five routes listed above.

Steps 1–4 are a usable first version: report, be told someone has it, resolve,
tell the reporter. Steps 6–7 are what make it a PDM feature and not a shared
inbox.

## Open questions

- Should an issue be able to point at more than one part? The first cut has
  one `partId`, the same as posts. A complaint about an assembly usually names
  the assembly.
- Is "about a project" worth keeping apart from "answered by a project"? Only
  someone with `project.view` can set or see it, which is rarely the
  reporter. The plan keeps the column and leaves it out of the first composer.
- Should an issue nobody has acknowledged send a reminder? The first cut only
  shows its age.
