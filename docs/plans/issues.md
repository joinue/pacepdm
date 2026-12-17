# Issues — problems reported to engineering, followed through to the fix

**Started:** 2026-12-16 · **Last updated:** 2026-12-17 · **Status:** all seven steps, both settings forms and the workspace's own fields built; what is left is the open questions at the end

<!-- plan-metrics
issue-routes: 15-->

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

## Where it stands

**Built (2026-12-16):** the migration, the permission, the routes, the thread
and attachments, and both pages. A person can report an issue with photos,
everyone who can manage issues is told, someone picks it up, links the ECO or
project that answers it, and closes it with the sentence the reporter is sent.
The reporter can reopen it. An issue can name the part, file or release it is
about; a project or an ECO can be started from it and shows the issues it
answers; and when that work finishes or stops, the issue's owner is told.

**Live (2026-12-16).** Migration 082 was pasted and confirmed from the live
schema: the four tables are there, and every role holding `file.edit` holds
`issue.manage`, which is the migration's last statement. Issues is in the
sidebar beside Updates, with a badge for unread issue notifications
(`NOTIFICATION_CATEGORIES`), and in ⌘K, which reads the same list.

**Settings built (2026-12-16).** Admin → Settings has an Issues card, shown
while the section is on: the severity list (`issueSeverities`, one per line,
most severe first) and a switch for the customer field
(`issueCustomerField`, on unless false). What is left is the open questions
at the end.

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
  resolving and closing as won't fix. It has a `PERMISSION_INFO` entry and is
  in `ENGINEER_PERMISSIONS`, so Engineer and Manager hold it and Admin has
  `*`. Migration 082 grants it to every existing role that holds `file.edit`,
  the way migration 066 granted `project.edit`: by what a role can do, never
  by its name.
- **The reporter** may edit or withdraw their own issue until it is
  acknowledged, and may reopen it after it is closed.
- **Nobody rewrites a reporter's words.** Once an issue is acknowledged its
  title and body stand, because people will argue from them. More detail goes
  in a comment. A manager sets the fields beside the report (owner, severity,
  customer), not the report.

## The model

### `issues` (migration 082, RLS on in the same file, deny-all)

| Column                                                 | Notes                                                                                                     |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `id`, `tenantId`, `createdAt`, `updatedAt`, `editedAt` | as everywhere; `editedAt` is shown, as on a post                                                          |
| `number`                                               | integer, unique per tenant, shown as `ISS-0042`                                                           |
| `title`, `body`                                        | what happened, in the reporter's words                                                                    |
| `status`                                               | stored: `OPEN`, `ACKNOWLEDGED`, `RESOLVED`, `WONT_FIX` (see Status)                                       |
| `resolution`, `closedAt`                               | set when closing, cleared when reopened. The resolution is what the reporter is told.                     |
| `reporterId`, `ownerId`                                | `tenant_users`; no owner until acknowledged                                                               |
| `severity`                                             | optional; values from workspace settings                                                                  |
| `customer`                                             | optional free text: who complained, when it was a customer                                                |
| `partId`, `fileId`, `releaseId`                        | optional: what the issue is _about_. Set when reporting, by the reporter while it is open, and in triage. |
| `projectId`                                            | reserved for "about a project". No route writes it (see Open questions).                                  |
| `clientRequestKey`                                     | idempotent create                                                                                         |
| `deletedAt`                                            | withdrawn, not deleted; audit rows stay                                                                   |

`POST /api/issues` numbers and deduplicates the way `src/app/api/ecos/route.ts`
does: one past the highest number ever issued, a retry when two creates pick
the same number, and telling that collision apart from the idempotency-key
collision (`isIssueNumberCollision`). Both are `23505`.

### Status

Four stored states. The flow is `ISSUE_STATUS_FLOW` in
`src/lib/status-flows.ts`.

- `OPEN` → `ACKNOWLEDGED`, `RESOLVED`, `WONT_FIX`
- `ACKNOWLEDGED` → `RESOLVED`, `WONT_FIX`
- `RESOLVED` or `WONT_FIX` → reopened

**Reopening** needs a reason, saved as a comment. It lands on `ACKNOWLEDGED`
when the owner is still active and still holds `issue.manage`. Otherwise it
lands on `OPEN` with the owner cleared. The earlier resolution is kept in the
reopen's audit row. Without reopen, a reporter who disagrees with "resolved"
can only file a duplicate.

**"In progress" is shown, not stored.** An open or acknowledged issue reads
"In progress" when it has at least one live link (`displayStatus` in
`src/lib/issues.ts`):

| Linked to | Live                                          | Finished                | Stopped                |
| --------- | --------------------------------------------- | ----------------------- | ---------------------- |
| ECO       | `DRAFT`, `SUBMITTED`, `IN_REVIEW`, `APPROVED` | `IMPLEMENTED`, `CLOSED` | `REJECTED`, or deleted |
| Project   | not archived, stage not `isDone`              | stage `isDone`          | archived               |

A stored `IN_PROGRESS` could disagree with the facts: unlink the work, reject
the ECO or archive the project and the issue would still say it. A derived
label cannot.

The list's tabs filter on stored columns only, so the count endpoint counts
columns. The "In progress" label is worked out for the page of rows being
shown, from their links (`linksOf` in `src/lib/issue-store.ts`).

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
uploader's alone. A closed issue takes neither; "it is still broken" is a
reason to reopen it.

## Every id is checked

An id from the client is resolved through the scoped client before it is
stored. A foreign key is not a tenant check.

| Id                                     | Resolved with                                                                                                         | Built     |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------- |
| a linked `ecoId`                       | a scoped read, not deleted                                                                                            | yes       |
| a linked `projectId`                   | `linkableProject` (`src/lib/project-store.ts`): 403 without `project.view`; refused when Projects is switched off     | yes       |
| `ownerId`                              | active and holding `issue.manage` (`assertCanOwn`)                                                                    | yes       |
| `partId`, `releaseId`                  | a scoped read of a live record (`checkedRecordIds`)                                                                   | yes       |
| `fileId`                               | a scoped read and the caller's folder access, answered alike so the route cannot be used to ask whether a file exists | yes       |
| `projectId` as what the issue is about | `linkableProject`                                                                                                     | not built |

**On read**, the same boundaries hold per reader:

- A linked project's name and address are sent only to a reader who holds
  `project.view`. Anyone else sees "A project on the board". The link still
  counts toward "In progress". Its audit row carries the project's id and
  never its name, because an issue's history is open to everyone.
- A file's name is sent only to a reader whose folder access covers it.
  Anyone else sees "A file you do not have access to", and it is not a link.
  The edit dialogs never send that file's column, so saving something else
  cannot unlink a file the person could not see (`changedRecordIds`).
- A record deleted since is left out: the issue then simply does not name it.

**Updates had this gap, and it is closed (step 5).** `POST /api/change-log`
stored `partId`, `fileId`, `ecoId` and `releaseId` exactly as sent. It now
checks them the same way, and the feed names them under the same rule. Both
go through `src/lib/record-refs-server.ts`: `checkedRecordIds` before a
write, `loadRecordLookup` and `recordRefsOf` for a reader.

## What an engineer can do with an issue

1. **Acknowledge it** ("Pick up"). They become the owner, or name one in the
   details dialog. The reporter is told someone has it. **Built.**
2. **Link an existing project or ECO.** If the issue has no owner, whoever
   links it becomes the owner and the issue becomes `ACKNOWLEDGED`. **Built.**
3. **Start a project from it.** The button goes to
   `/projects?new=1&issue=<id>`. The board's own form opens with the name,
   description and customer filled in (`projects.customerName` exists). The
   person still picks the product line, stage, lead and target date, which a
   card cannot exist without. The form sends `issueId` to the existing
   `POST /api/projects`. **Built.**
4. **Start an ECO from it.** `/ecos?new=1&issue=<id>`; the ECO page already
   opens its dialog on `?new` through `useOpenOnQuery`. Title and description
   are filled in. The reason defaults to `CUSTOMER_REQUEST` when the issue
   names a customer and `DEFECT_FIX` otherwise. The dialog sends `issueId` to
   the existing `POST /api/ecos`, then adds the issue's part as the first
   affected item through the existing items route. If that second call fails
   the ECO stands and the person is told to add the part by hand. **Built.**
5. **Resolve it, or close it as won't fix**, with a resolution sentence. The
   reporter is told, with that sentence. **Built.**

**There is no `/convert` route.** A project needs four fields an issue does
not have, both create dialogs are private to their route folders, and one
creation path per record is enough.

The two create routes accept an optional `issueId`. Each calls
`issueOpenForLinking` (`src/lib/issue-store.ts`) **before it creates
anything**, so a refusal leaves no ECO or card behind. It checks that:

- the Issues section is on (those routes sit under other prefixes, so the
  path gate in `withTenant` does not cover them);
- the caller holds `issue.manage`;
- the issue is in this tenant and not closed or withdrawn.

Once the record exists, `linkNewWorkToIssue` writes the link through
`linkWorkToIssue`, the one place a link is written. If that fails, the
answer is a `serverError` with the consequence: "ECO-0123 was created, but
could not be linked to ISS-0042. Link it from the issue." A retried create
(same idempotency key) links again and finds the link already there, which is
how a first attempt that lost its link gets finished.

On the page: an issue shows "Start an ECO" to someone who can create one and
"Start a project" to someone who can see and edit the board, both only to
someone who can manage issues and only while the issue is open. `IssueSeed`
in `src/lib/issues.ts` is what the two forms read from the issue, and
`takeIssueParam` takes the id out of the address so a reload does not start
the record again.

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
  `issue.manage`. `ownerOrManagers` in `src/lib/issue-store.ts` is that rule;
  reopening already uses it.

**Built (step 7).** The prompts come from one helper, `tellIssueOwners` in
`src/lib/issue-store.ts`, called through `sideEffect` from the routes where
a link changes state:

- `ecos/[ecoId]/implement/route.ts` (implemented)
- `ecos/[ecoId]/route.ts` (rejected or implemented with no workflow; deleted)
- `approvals/[decisionId]/route.ts` (a rejection that landed on an ECO:
  `tellIssueOwnersOfRejection` finds the ECO from the decision, through the
  request, and says nothing if the ECO had already moved on)
- `projects/[projectId]/stage/route.ts` (`tellIssueOwnersOfStageMove`: only
  on reaching an `isDone` stage from one that is not)
- `projects/[projectId]/route.ts` (archived)

What the helper holds to:

- It checks the Issues section itself. `notify()` does not look at sections,
  and none of these routes is under `/api/issues`.
- Only open issues are told about. A closed or withdrawn one hears nothing.
- An issue with **other** work still live is not called done or abandoned:
  the notice says the other work is still going.
- A project is never named in a notice. Whoever manages issues may not be
  able to see the board, so the callers pass "The linked project…".
- It never throws. The work that triggered it has already succeeded; a
  failure is logged with the tenant and the record.
- The person who made the change is not told about their own action.

## Notifications

A type of their own, `issue`: in `NOTIFICATION_TYPES` and
`NOTIFICATION_TYPE_INFO`, and in the CHECK on `notifications.type`, which
migration 082 widens (066's list plus `issue`). Without the CHECK every issue
notification fails inside `sideEffect`, where it is logged and never seen.

| Event                           | Who is told                                                               | Built |
| ------------------------------- | ------------------------------------------------------------------------- | ----- |
| New issue                       | everyone holding `issue.manage`, found by permission (`issueManagers`)    | yes   |
| Acknowledged                    | the reporter; and the owner, when someone else named them                 | yes   |
| Comment                         | the reporter, the owner and earlier commenters; an @mention as in Updates | yes   |
| Resolved, or won't fix          | the reporter, with the resolution                                         | yes   |
| Reopened                        | the owner, or everyone holding `issue.manage` when there is none          | yes   |
| Linked work finished or stopped | the owner, with the same fallback                                         | yes   |

The New tab shows how long each issue has waited, oldest first. There are no
reminder emails in the first cut.

## Workspace settings

Following the project board's rule (optional, per workspace, nothing fixed):

- **A section switch** under Admin → Settings → Sections, `sectionIssues`.
  **Built**: the `issues` entry in `src/lib/workspace-sections.ts` (pages
  `/issues`, APIs `/api/issues`, notification type `issue`). Like the other
  sections it is on for a workspace that existed before the switch and off
  for one created since (`newWorkspaceSectionSettings`).
- **Issues is the first switchable section a core record links to.** With the
  section off, the ECO page and the project card show no issue markers
  (`LinkedIssues` and the board ask nothing), and the two create routes
  refuse an `issueId`; the link rows stay where they are, so switching it
  back on restores everything.
- **Severity options**: a list in `tenants.settings.issueSeverities`, empty
  by default, meaning the field is hidden. The routes validate against it and
  the dialogs read it. **Built**: set on the Settings page, one per line, up
  to 10 of up to 40 characters, duplicates dropped, an empty list stored as
  nothing (`/api/settings`). Same approach as lead-time options: a free-text
  column validated against the workspace's list in the route, no CHECK.
- **Customer field**: `tenants.settings.issueCustomerField`, on unless false
  (`issueCustomerFieldOf`). **Built**: off, the report dialog does not ask;
  the edit and triage dialogs and the issue page still show the field for an
  issue that already has a customer, so it can be read and cleared. The
  routes accept a customer either way: the switch shapes the form, it does
  not refuse data.
- **Issue fields** (2026-12-17, migration 086), called that on the Settings
  page to keep them apart from metadata fields, which are file properties
  (Admin → Metadata) and never appear on an issue. Up to two,
  each a name the workspace picks ("Serial number") in
  `tenants.settings.issueField1` / `issueField2`, and a line of text per
  issue in `issues.customField1` / `customField2` (`issueCustomFieldsOf`).
  Kept by slot, so a rename keeps the values and an emptied name hides
  them. Shown in the report, edit and triage forms and on the issue page,
  on the list row only when a search matched on one, labelled ("Serial
  number: SN-0042"). **Search** (2026-12-17): the box above the tabs sends
  `GET /api/issues?q=`, which searches every tab at once (open and closed)
  by number ("ISS-0042", "42"), title, customer and the named issue fields,
  newest first; the tabs step aside while a search is active. **Global
  search** (2026-12-17): ⌘K and `/search` have an Issues group too, scored in
  `lib/search/issue-score.ts` on the database's scale (the exception is
  written up in docs/decisions/search.md). A field with
  no name is not searched, since its value is not shown. An ECO or project started from the issue opens with them
  under the description, one `Name: value` line each (`issueSeedDescription`;
  the issue's GET returns them named as `fields`). Up to 40 characters a name, 120 a value; the routes accept a
  value whether or not its slot is named, like the customer.

## Pages and routes

- **`/issues`**: the list, as flat rows on the page with no card around them,
  like every other list (`docs/decisions/ios-design.md`). Tabs: New (`OPEN`), Being handled
  (`ACKNOWLEDGED`), Closed, Reported by me, Assigned to me. Fifty at a time
  with "Show more", because Closed grows for ever. Tab counts come from the
  count endpoint. It opens on New for someone who can manage issues and on
  Reported by me for everyone else; `?tab=` says otherwise.
- **`/issues/[issueId]`**: the issue, its linked work, the comment thread and
  its History. No `not-found.tsx`: the page does not look the issue up on the
  server, for the reason `production-readiness.md` item 12 gives for BOMs and
  ECOs. The view shows "Issue not found" inside the app when its route
  answers 404.
- Each segment has a `loading.tsx` shaped like its page and an `error.tsx`.
- A sidebar entry beside Updates, and with it the ⌘K entry.

**History** follows [`record-history.md`](../decisions/record-history.md): it
is a reading of `audit_logs` through `loadRecordHistory`, not a second table.
Every issue audit row carries `number`, and each action has a sentence in
`record-history-text.ts`, with a test. Replies are left to the thread.

Routes under `src/app/api/issues/`, all `withTenant`, every mutation
`logAudit`:

| Route                                           | Needs                                                                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/issues`                               | a session. One tab, paged by `offset`; or `?eco=<id>` / `?project=<id>` for the issues a record answers (`?project=` needs `project.view`) |
| `GET /api/issues/link-counts`                   | `project.view`. Issues answered per project, for the board                                                                                 |
| `POST /api/issues`                              | a session. Numbered and idempotent                                                                                                         |
| `GET /api/issues/count`                         | a session                                                                                                                                  |
| `GET /api/issues/owners`                        | `issue.manage`. The people an issue can be given to                                                                                        |
| `GET /api/issues/[issueId]`                     | a session                                                                                                                                  |
| `PATCH`, `DELETE /api/issues/[issueId]`         | the reporter, until acknowledged. `DELETE` withdraws                                                                                       |
| `PATCH /api/issues/[issueId]/triage`            | `issue.manage`. Owner, severity, customer                                                                                                  |
| `POST /api/issues/[issueId]/status`             | `issue.manage`. Acknowledge, resolve, won't fix                                                                                            |
| `POST /api/issues/[issueId]/reopen`             | the reporter, or `issue.manage`                                                                                                            |
| `POST`, `DELETE /api/issues/[issueId]/links`    | `issue.manage`                                                                                                                             |
| `GET /api/issues/[issueId]/history`             | a session                                                                                                                                  |
| comments (two files), attachments (three files) | a session, laid out as under `/api/change-log`                                                                                             |

`reopen` is the one handler that reads the permission list itself, because
two different people may call it. The Updates feed does the same for project
names.

**The reverse markers are served from `/api/issues`**, so the section
switch covers them: `GET /api/issues?eco=<id>` and `?project=<id>` (the
latter needing `project.view`) for a record's own page, and
`GET /api/issues/link-counts` (`project.view`) for the whole board in one
call. Neither count is added to `/api/projects` or `/api/ecos`. On the
page they are `src/components/issues/linked-issues.tsx` ("Issues this
answers", on the ECO's Details tab and in the project drawer) and "From 3
issues" on a project card. A withdrawn issue is not counted or listed.

## Shared pieces

What Updates and Issues both use now lives outside either route folder:

- **`src/components/feed/comment-thread.tsx`**: the thread. It is handed the
  address replies go to (`commentsUrl`) and belongs to no page. The project
  board's comments can use it the same way.
- **`src/components/feed/attachment-pictures.tsx`**: the picture tiles, handed
  where a tile's picture comes from.
- **`src/components/feed/feed-parts.tsx`** and **`src/lib/feed-format.ts`**:
  the time, clamped text, and file sizes.
- **`src/lib/attachment-picture.ts`**: serving an attached picture as a kept
  WebP copy. Each preview route resolves its own attachment and hands it
  over. `storedAttachmentKey` in `src/lib/change-log.ts` takes the storage
  prefix (`change-log/`, `issues/`).
- **`src/lib/joined-person.ts`**: a person as a join returns them.
- **The image viewer** was already shared.
- **The composer is not shared.** An issue has a title, a severity and a
  customer. It is a different form.

- **`src/components/records/`**: `RecordPicker` (one part, file, ECO or
  release each, found through the app's own search, which already hides files
  in folders the person cannot open) and `RecordChips` (what is named, as
  links). The report, edit and details dialogs on an issue use the picker with
  part, file and release; the Updates composer uses it with all four. The
  kinds, their columns and their addresses are in `src/lib/record-refs.ts`.

## Order of work

1. ~~**Migration.**~~ Built: `migration-082-issues.sql`, test-run twice on a
   local Postgres with its constraints checked by insert. The tables are in
   `probe:rls` and `TENANT_SCOPED_TABLES`.
2. ~~**`src/lib/issues.ts`, the status flow, and the core routes**~~, with
   tests. Built.
3. ~~**Comments and attachments.**~~ Built, with the thread and the pictures
   lifted to `src/components/feed/`.
4. ~~**Pages.**~~ Built: list, detail, section switch, sidebar and ⌘K
   entries.
5. ~~**The record picker**~~, in the issue dialogs and in Updates, with the
   "about" ids on the issue routes and the id checks on the Updates route.
   Built. An issue's reporter sets them while it is open; whoever manages it
   sets them afterwards, through triage.
6. ~~**Start a project or ECO from an issue**~~, and the reverse markers on
   the project card, the project drawer and the ECO page. Built.
7. ~~**Finished and stopped prompts**~~, from the five routes listed above.
   Built.

Steps 6–7 are what make it a PDM feature and not a shared inbox.

## What would have saved an hour

- **The test fake does not sort.** `order()` is a no-op in
  `src/lib/__mocks__/fake-supabase.ts`, so "the highest number" read with
  `order().limit(1)` is the first row inserted. `highestIssueNumber` reads the
  numbers and takes the maximum, as the ECO route does.
- **The fake's unique violation carries no index name.** To test the number
  retry, hand `failNext.insert.issues` the error Postgres really sends, with
  the index name in `message` and the columns in `details`.
- **A list this page draws must not blank on refetch.** `useFetch` reports
  every refetch as loading. The list only refetches on a tab change, where a
  skeleton is right; the issue page keeps its data and merges what each route
  answers with.

## Open questions

- Should an issue be able to point at more than one part? The first cut has
  one `partId`, the same as posts. A complaint about an assembly usually names
  the assembly.
- Is "about a project" worth keeping apart from "answered by a project"? Only
  someone with `project.view` can set or see it, which is rarely the
  reporter. The plan keeps the column and leaves it out of the first composer.
- Should an issue nobody has acknowledged send a reminder? The first cut only
  shows its age.
