# Issues — problems reported to engineering, followed through to the fix

**Started:** 2026-12-16 · **Last updated:** 2026-12-16 · **Status:** designed, not built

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
  nothing up. An issue is the opposite. It has an owner and a status, and it is
  not done until someone says what happened. A feed of reports with no
  follow-through teaches people to stop reporting.
- **Not a second change record.** An issue never changes a part, file or BOM.
  It points at the ECO or project that does. The fix lives where fixes live.
- **Not a helpdesk.** No customer-facing portal, SLAs or email intake in the
  first cut. Reporters are signed-in workspace members.

## The model

### `issues` (one migration, RLS on in the same file, deny-all)

| Column                                       | Notes                                                                                                                |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `id`, `tenantId`, `createdAt`, `updatedAt`   | as everywhere                                                                                                        |
| `number`                                     | per-tenant sequence, shown as `ISS-0042`, the same way ECOs number                                                   |
| `title`, `body`                              | what happened, in the reporter's words                                                                               |
| `status`                                     | `OPEN` → `ACKNOWLEDGED` → `IN_PROGRESS` → `RESOLVED` or `WONT_FIX`; flow in `src/lib/status-flows.ts`, never inlined |
| `resolution`                                 | required text when moving to `RESOLVED` or `WONT_FIX`. This sentence is what the reporter is told.                   |
| `reporterId`, `ownerId`                      | `tenant_users`; the owner is optional until acknowledged                                                             |
| `severity`                                   | optional; values from workspace settings (see below)                                                                 |
| `customer`                                   | optional free text: who complained, when it was a customer                                                           |
| `partId`, `fileId`, `releaseId`, `projectId` | optional, what the issue is _about_, the same columns `change_log_posts` has                                         |
| `clientRequestKey`                           | idempotent create, as in `src/app/api/boms/route.ts`                                                                 |
| `deletedAt`                                  | withdraw, not delete; audit rows stay                                                                                |

### `issue_links`: the work that answers an issue

| Column                    | Notes                            |
| ------------------------- | -------------------------------- |
| `issueId`, `tenantId`     |                                  |
| `ecoId` _or_ `projectId`  | exactly one, enforced by a CHECK |
| `linkedById`, `createdAt` |                                  |

Many to many on purpose. One project often answers several complaints, and one
complaint can go investigate (project) → change the part (ECO). The issue page
lists all of it. The project and the ECO each show "from 3 issues".

_About_ (`projectId` on `issues`) and _answered by_ (`issue_links`) are kept
apart. "This is about the Gen 3 line" is not the same as "the Gen 3 redesign is
the fix".

### `issue_comments`, `issue_files`

Same shape as `change_log_comments` / `change_log_files`. The comment thread,
picture attachments, WebP previews and image viewer are reused from Updates.
Move what the issues page needs out of `src/app/(dashboard)/change-log/` into
`src/components/feed/` (or similar) first. The cross-route import rule forbids
reaching into the other route's folder.

## What an engineer can do with an issue

1. **Acknowledge it**: take ownership. The reporter is notified: someone has it.
2. **Link an existing project or ECO**: "already being handled by …". Moves
   the issue to `IN_PROGRESS`.
3. **Start a project from it**: opens the new-project dialog prefilled with
   the title, body and pictures, and links the new project back.
4. **Start an ECO from it**: same, prefilled; reason defaults to
   `DEFECT_FIX` or `CUSTOMER_REQUEST` (both already in `ECO_REASON_LABELS`),
   and the issue's part, if any, becomes the first affected item.
5. **Resolve or close as won't fix**, with a resolution sentence. The
   reporter is notified with that sentence.

### Two rules

- **Converting never closes the issue.** It stays the reporter's thread and
  moves to `IN_PROGRESS`. Otherwise the reporter loses sight of it the moment
  engineering picks it up.
- **Finished work prompts. It does not auto-close.** When a linked project
  reaches a stage with `isDone`, or a linked ECO is implemented, the issue's
  owner gets a notification ("ECO-0123 is implemented. Resolve ISS-0042?").
  Closing automatically is tempting and wrong: one project can finish while the
  specific complaint behind it is still not solved.

## Permissions

Two new permissions, each with a `PERMISSION_INFO` entry, and a backfill
migration for `DEFAULT_ROLES` in the same commit:

- `issue.report`: create an issue and comment on it. All four system roles,
  Viewer included, because reporting is the whole point for non-engineers.
- `issue.manage`: acknowledge, assign, link, convert, resolve. Admin,
  Manager, Engineer.

Starting a project or ECO from an issue also needs that feature's own create
permission. The convert route checks both.

Everyone who can see issues sees all of them in the first cut. Restricting
who sees which issues is a possible later setting, not a default.

## Workspace settings

Following the project board's rule (optional, per workspace, nothing fixed):

- **A section switch** under Admin → Settings → Sections, `sectionIssues`, on
  by default. Add an `issues` entry to `src/lib/workspace-sections.ts`
  (pages `/issues`, APIs `/api/issues`, notification type `issue`).
- **Severity options**: a list in `tenants.settings.issueSeverities`, empty
  by default, meaning the field is hidden. Same approach as lead-time options:
  free-text column, validated against the workspace's list in the route, no
  CHECK.
- **Customer field**: shown or hidden per workspace.

## Pages and routes

- `/issues`: list with status filter tabs (Open, In progress, Closed, Mine),
  `PageHeader`, `loading.tsx`, `error.tsx`. Counts come from a count endpoint,
  never `.length` on a list.
- `/issues/[issueId]`: the issue, its linked work, the comment thread;
  `not-found.tsx`.
- A sidebar entry beside Updates. An "open issues" badge only if it reads
  from the count endpoint.
- Routes under `src/app/api/issues/`, all `withTenant`, all `logAudit`:
  `GET/POST /api/issues`, `GET/PATCH /api/issues/[id]`,
  `POST /api/issues/[id]/status`, `POST/DELETE /api/issues/[id]/links`,
  `POST /api/issues/[id]/convert` (`{ to: "project" | "eco" }`),
  comments, attachments, `GET /api/issues/count`.
- Notifications through `sideEffect`.

## The record picker, built once

The sales-visibility plan already records that the Updates composer cannot
attach a part, file, ECO or release, although its API accepts all four. Issues
need the same picker even more. Build it in `src/components/` as a shared
picker, ship it in Updates first (a smaller change that closes a known gap),
then use it in the issue composer.

## Order of work

1. **Shared picker** in Updates. Closes the gap from the product review.
2. **Lift the feed pieces** (composer, comments, pictures) to a shared
   folder. Updates behaves the same, with its tests green.
3. **Migration**: `issues`, `issue_links`, `issue_comments`,
   `issue_files`, RLS on each, the two permissions and their backfill.
   Test-run on a local Postgres cluster, add the tables to `probe:rls`.
4. **Routes and tests**: create, list, count, status flow, links.
5. **Pages**: list, detail, section switch.
6. **Convert to project / ECO** and the reverse markers on project cards
   and ECO pages.
7. **"Linked work finished" prompts** and reporter notifications.

Steps 1–5 are a usable first version: report, own, resolve, tell the reporter.
6–7 are what make it a PDM feature and not a shared inbox.

## Open questions

- Should an issue be able to point at more than one part? The first cut has
  one `partId`, the same as posts. A complaint about an assembly usually names
  the assembly.
- Should a Viewer see issues reported by others, or only their own? This
  plan says all, for a team small enough that hiding them is overhead. Revisit
  if a workspace asks.
