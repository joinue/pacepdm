# Home — what needs you, from what you are involved in

**Started:** 2026-12-16 · **Last updated:** 2026-12-18 · **Status:** all five steps built. What is left: seeing Home signed in as a role other than `*` (the E2E workspace has one login), then folding what lasts into `docs/decisions/` and deleting this plan

<!-- plan-metrics
home-section-files: 9-->

> These numbers are verified by `npm run lint:plans`, which recomputes them
> from the codebase and fails the build if this plan has drifted.

## Why

Home ([`src/app/(dashboard)/page.tsx`](<../../src/app/(dashboard)/page.tsx>))
is four count cards (approvals waiting on me, my checkouts, my open ECOs,
unread notifications), a list of my checked-out files, and the last ten audit
rows for the whole workspace. It is the same page for everyone:

1. **It shows counts, not the items themselves.** "2 approvals waiting" sends
   you elsewhere to find out what they are.
2. **It ignores who is reading.** A viewer gets four cards stuck at zero; a
   sales role gets nothing about the lead times they asked about.
3. **It has not caught up with the product.** Issues, projects, releases, lead
   times and Updates all shipped after it.
4. **The activity feed is the whole workspace**, and rarely about the reader.
5. **One card in four repeats the sidebar bell.**

## The rule: permissions limit, involvement decides, the person orders

Tenants build their own roles (Sales and Sales Manager came from migration
063, outside `DEFAULT_ROLES`), and a role can hold any mix of permissions. A
permission says what someone _could_ do, not what their job is. An admin can
approve but may sit in no approval group; a "Quality" role may decide every
approval without holding `eco.approve`, because the decide route
([`approvals/[decisionId]`](../../src/app/api/approvals/[decisionId]/route.ts))
declares no permission: group membership is what lets you decide. So no
section is shown _because_ of a permission. Each section passes three checks:

1. **Can you? (the limit).** The workspace has the area switched on
   (`enabledSections(tenant.settings)`, [`workspace-sections.ts`](../../src/lib/workspace-sections.ts):
   Projects, Updates, Lead times and Issues can each be off) **and** you hold
   the permission needed to read it. This is the check the sidebar makes in
   `visibleNavGroups`, and Home reuses the same inputs. It only ever hides;
   it never shows anything by itself.
2. **Are you involved? (the trigger).** The section's query returns rows tied
   to you: a group you are in, a record you own, lead, reported, flagged or
   touched, or one you were named on. No rows, no section.
3. **Do you want it? (the order).** Each person can hide a section or move it
   up. Stored in `tenant_users.preferences` beside `gettingStartedDismissed`
   ([`user-preferences.ts`](../../src/lib/user-preferences.ts)), written
   through `PATCH /api/profile/preferences`. Otherwise sections come in the
   fixed order below. The page never rearranges itself from week to week.

Never branch on a role's name ([`system-roles.md`](../decisions/system-roles.md)).

### Waiting on you, or on your team

An item is in **Needs you** only if this person can act on it _and_ it is
theirs. A shared queue (unowned issues, open lead-time flags) waits on a team,
not a person: `issue.manage` went to every role holding `file.edit`, so
listing each unowned issue in each engineer's Needs-you would show the same
rows to everyone. Shared queues get one line each in **Team queues**.

## Sections, in default order

| Section                        | Limit (check 1)                           | Shows when you are involved (check 2)                                                                                                                                                                   |
| ------------------------------ | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Needs you**                  | per item, below                           | Any item below exists                                                                                                                                                                                   |
| **Team queues**                | per line, below                           | A queue you can work has something in it                                                                                                                                                                |
| **Your reports and requests**  | Issues on (issues); Lead times on (flags) | An issue you reported changed status or got a reply since you last opened it; a lead time you flagged was answered                                                                                      |
| **Pick up where you left off** | none beyond reading the record            | Your own `audit_logs` rows in the last 30 days: the last 6 files, ECOs, BOMs or parts you changed, one row per record                                                                                   |
| **Your projects**              | Projects on, `project.view`               | You lead or are a member of a project not in a closed stage                                                                                                                                             |
| **Change pipeline**            | none (ECOs are readable by any session)   | You are in an approval group, or you created an ECO in the last 90 days. ECO counts by status (`ECO_STATUS_FLOW`, counted, never `.length`) and the longest waiting in `ECO_STATUSES_AWAITING_APPROVAL` |
| **What's new**                 | Updates on (for posts); none for releases | Always, when there are recent `releases` or unread `change_log_posts` (no `change_log_reads` row). Anyone with a session can read both, so **no one lands on a blank page**                             |
| **Activity**                   | as today                                  | Always; **Mine** by default, **Everyone** one click away                                                                                                                                                |

### Needs you: items

Each row names the record, says how long it has waited and links to where the
decision is made. It is capped at 12 rows with "and N more" per kind, and every
read is bounded or paged ([`postgrest-row-cap.md`](../decisions/postgrest-row-cap.md)).

| Item                              | Yours when                                                                                                           | Can act when                                                  |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Approval decision                 | PENDING `approval_decisions` for a group you are in, parent request PENDING (today's filter)                         | always (the engine decides)                                   |
| ECO waiting for a direct decision | an ECO no workflow governs is submitted or in review (`ecosAwaitingDirectDecision`, what the Approvals badge counts) | `eco.approve` and no workflow assigned to ECOs                |
| ECO sent back                     | you created it, status `REJECTED`                                                                                    | `eco.edit`                                                    |
| ECO approved, not implemented     | you created it, status `APPROVED`                                                                                    | `eco.edit` (the implement route's permission, not authorship) |
| Stale checkout                    | checked out by you 7+ days (`STALE_CHECKOUT_DAYS`)                                                                   | always (yours to check in)                                    |
| Issue you own                     | `ownerId` is you, not in `ISSUE_CLOSED_STATUSES`; Issues on                                                          | always                                                        |
| Project due                       | you lead it, `targetDate` within 14 days or past; Projects on                                                        | always                                                        |

**Approvals cover files as well as ECOs** (lifecycle transitions).
Name both with `loadApprovalSubjects` / `withSubject` from
[`approval-subject.ts`](../../src/lib/approval-subject.ts), which already
leaves a file in a folder you cannot open unnamed.

### Team queues: lines

One line per queue, each a count linking to the filtered list.

| Queue                                   | Limit                               |
| --------------------------------------- | ----------------------------------- |
| New issues nobody owns                  | Issues on, `issue.manage`           |
| Lead times flagged for review           | Lead times on, `leadtime.edit`      |
| ECOs approved, not implemented 14+ days | `eco.edit`                          |
| Files checked out 30+ days by anyone    | `file.checkin` and `admin.settings` |

Each line is gated by its own area's permission, not by `admin.*`. An
account-admin role with only `admin.users` gets none of them.

### Activity

**Your work** (the "Mine" of the review) is what other people did in the
last 30 days to records you created, own, lead or reported. When it is empty
the page opens on **Everyone** and the Your work tab says why. The choice is
written with `window.history.replaceState`, as the vault does.
`recordsForActivity` and its folder check stay as they are.

### Start something

A row of actions above the sections, each hidden without its permission:
Upload (`file.upload`), New ECO (`eco.create`), Report an issue (Issues on).
It shows alongside the getting-started line, which is one row now.

## Folder access

Any section that names a file checks `canViewFolder`, not only the activity
feed. A person can lose access to a folder after touching a file in it, so
"Pick up where you left off" checks too. Releases list only files you can
open. Team queue lines are counts, and the list they link to applies its own
folder check.

## How it is built

- **One module per section** in `src/app/(dashboard)/components/home/`, each
  exporting:
  - `available(user, sections): boolean`: check 1, pure, no queries;
  - an async server component that queries and renders `null` when there is
    nothing (check 2).

  The page filters by `available`, orders by preference (check 3), and wraps
  each in an `<ErrorBoundary>`. Needs you renders first; everything under it
  shows at once, in the activity placeholder's place, from a Suspense nested
  inside Needs you's, so a section arriving late never pushes down one
  already on screen. The `home-section-files` metric counts the modules.

- **Every read goes through `mustRead`** (`components/home/must-read.ts`).
  Supabase returns `{ data: null, error }` rather than throwing, and `data ??
[]` would turn a failed read into "Nothing is waiting on you". Steps 1–2
  shipped without it and were fixed on review (2026-12-17).
- **Reads use `createScopedDb(tenantId)`**, not `getServiceClient()` with a
  hand-written filter, as today's page does. The caller comes from the cached
  `getCurrentTenantUser()`.
- **One `loading.tsx` shaped like the new page**, from
  [`page-skeleton.tsx`](../../src/components/ui/page-skeleton.tsx).
- **No migration.** Every table exists, and preferences is an existing JSON
  column. Hiding and order add two keys to `UserPreferences`.
- **Tests: per section, not per role.** A role can hold any mix, so testing
  "the Engineer page" proves nothing about a custom role. Test each
  `available` against permissions and section switches, and each query's
  involvement filter with a mocked client. Then three edge cases for the page:
  a session with no permissions (What's new and Activity still show), `*`
  (sections are capped and ordered, nothing duplicated), and every workspace
  section off (no issue, project, lead-time or Updates queries run).

## Order of work

1. ~~**Scaffolding and Needs you.**~~ **Built 2026-12-17.** Sections live in
   `components/home/` (`needs-you.tsx`, `activity.tsx`, with
   `needs-you-items.ts` holding the reads and their tests); the page reads
   through `createScopedDb`; each section streams under its own Suspense and
   ErrorBoundary; the getting-started counts stream too. The four cards and
   the checkouts card are gone. The activity feed moved as it was. Testing
   note: `selectAllIn` asks until a page comes back empty, so a fake client
   in a test must honour `range()` or the test never ends.
2. ~~**What's new and Activity (Mine / Everyone).**~~ **Built 2026-12-17.**
   `whats-new.tsx` (unread Updates posts by others and releases, both from
   the last 30 days; a release is named by its name and ECO number, never its
   manifest's files) and `activity.tsx` with `activity-tabs.tsx`. Both feeds
   render on the server; the tabs only switch which shows and write
   `?activity=` with `replaceState`. The help article "Your Home page"
   (getting-started) describes all of it. The Home test fake lives in
   `components/home/fake-scoped-db.ts`.
3. ~~**Team queues and Your reports and requests.**~~ **Built 2026-12-18.**
   `team-queues.tsx` and `your-reports.tsx`, with their reads in
   `team-queues-items.ts` and `your-reports-items.ts`. They sit between Needs
   you and What's new. What changed from the plan above:
   - **No "oldest open approval in the workspace" line.** The approvals it
     would point at are the ones already in Needs you, and no page lists
     the whole workspace's approvals for it to open.
   - **Anyone's stale checkouts need `admin.settings` as well as
     `file.checkin`**: the check-in route lets only the holder or someone
     with `admin.settings` release a checkout. There is no list of everyone's
     checkouts, so the line opens the oldest file. Only files in folders the
     reader can open are counted, since a count would tell them the others
     exist.
   - **The line opens the list where one exists**: `/issues?tab=new`,
     `/lead-times`, `/ecos` (one stale ECO opens itself).
   - **"Since you last opened it" is an unread notification.** The reporter
     is notified of every reply, pick-up and close, so an issue they reported
     with an unread `issue` notification is exactly "news since you last
     looked". The issue page now calls `clearRef` when it opens, as the BOM
     and ECO pages already did, so opening it reads the news. No new
     last-seen record.
   - **An answered lead-time check is found in the audit log.** Answering
     clears `flaggedById`, so the answer is the first row after your own
     `leadtime.flag` that cleared the flag: a `leadtime.flag_cleared`, or a
     `leadtime.update` stamped `answeredCheck` (older rows: one that changed
     the number). An edit to a note is not an answer, and a check you
     withdrew yourself is not shown as answered. It shows for 7 days.
4. ~~**Pick up where you left off, Your projects, Change pipeline.**~~ **Built
   2026-12-18.** `pick-up.tsx`, `your-projects.tsx` and `change-pipeline.tsx`,
   reads in their `-items.ts`, placed after Your reports and before What's
   new. What changed from the plan above:
   - **Pick up names records through `recordsForActivity`**, so the folder
     check and the deleted check are the activity feed's. It reads your last
     200 audit rows of the four kinds and keeps your latest per record. Each
     row says how long ago (Today, Yesterday, N days ago, calendar days on the
     reader's clock), not the full date:
     on a phone the date left no room for the file name.
   - **Your projects** reads led projects and memberships separately, drops
     archived ones and those in an `isDone` stage, and orders by target date.
     Its badge uses the workspace's today, as the due-project rows in Needs
     you do.
   - **Change pipeline counts DRAFT to REJECTED**: every `ECO_STATUS_FLOW`
     status but IMPLEMENTED and CLOSED, one head count each. Nothing shows
     when all are zero. The longest-waiting ECO uses `updatedAt`, as the
     team queue does. The ECO list has no status filter in its URL, so the
     counts open `/ecos`.
   - **Seen signed in** with `*` (phone and desktop). Not seen with a project
     on it: the E2E workspace has none, and deleting a project only archives
     it, so a test one would stay behind. Its reads ran live without error.
5. ~~**Hide and reorder**, then Start something.~~ **Built 2026-12-18.**
   - **One Customize Home panel**, opened from a button at the foot of the
     page (`customize-home.tsx`): a switch and up/down arrows per section.
     Not a menu on each heading, because a section with nothing in it has no
     heading to hide it from. The panel lists only the sections this person
     can have; saving keeps the places of the others
     (`withRearranged`), so a section that comes back is where it was.
   - **Stored as `homeOrder` and `homeHidden`** in `tenant_users.preferences`,
     read by `readPreferences`, written by `PATCH /api/profile/preferences`.
     The section list and `arrangeHomeSections` live in
     `src/lib/home-sections.ts`. A section added later goes at the end for
     someone who has saved an order.
   - **Streaming keeps its shape** when Needs you leads. When the person has
     moved or hidden it, everything arrives at once under one placeholder.
   - **The route's `loading.tsx` draws the shape Home last had** for this
     person: the page writes it to a cookie (`home-shape.ts`,
     `HomeShapeCookie`), since reading their preferences is the slow step
     the placeholder covers. No cookie draws Home as it comes. Checked on a
     production build with a held navigation.
   - **Start something** (`start-something.tsx`) is pinned at the top: it can
     be hidden, not moved. Upload files (`file.upload`, `/vault?upload=1`),
     New ECO (`eco.create`, `/ecos?new=1`) and Report an issue (Issues on,
     `/issues?report=1`, new: the issues page now opens its dialog from the
     address). It shows alongside the getting-started line.
   - **Seen signed in** with `*`, desktop and phone: the panel, a move and a
     hide surviving a reload, the row, and Report an issue opening its dialog.
     The test account's preferences were put back after.

Check each step with a signed-in screenshot at desktop and phone widths before
pushing, as at least two different roles: one with `*` and one with only a
session. Help: [`getting-started.ts`](../../src/lib/help/categories/getting-started.ts)
describes Home. Update it in the same commit when a step changes what it says,
and add a short Home article once step 2 lands.

## Decided

- **No inline Approve or Check in on Home in the first cut.** Approving from a
  row means deciding without seeing the change. Rows link to where the
  decision is made.
- **Approval rows link to `/approvals`**, where the decision is made, and
  name the file or ECO on the second line through `loadApprovalSubjects`.
  One row per request, even when you sit in two of its groups.
- **Project stage approvals are not in Needs you** (decided in step 1).
  `project_changes.approvedById` records who was named, but nothing records
  whether they have seen it, so there is no way to say when it stops waiting.
  The person named is already notified. Revisit only with a "seen" record.
- **Neither activity tab shows your own actions, and the feed shows only
  work on records** (owner, 2026-12-17). The first cut left them out of Your
  work only, so in a workspace where the owner did most of the work Your work
  was empty and Everyone was ten rows of their own settings saves. The tabs
  are now "Your work" and "Everyone else"; both read `WORK_TYPES` (files,
  parts, BOMs, ECOs, issues, projects, the last two only when the reader may
  see them). Settings, roles, stages and the like stay in the audit log.
- **"Mine" is labelled "Your work" and leaves out your own actions** (step 2).
  It is what other people did to records you created, own, reported or lead;
  your own actions would fill it on a busy day. It collects only records
  whose `updatedAt` is within 30 days, so someone who created thousands of
  files does not turn it into thousands of ids.
- **Mentions are not in "Your work" yet.** `comment_mentions` points at
  comments (`issue_comment`, `approval_decision`, …), not at the records audit
  rows are about, so it needs a mapping per kind. A mention already sends a
  notification. Add it if people ask.
- **Thresholds are fixed to start** (7, 14, 30 days). They become tenant
  settings only if someone asks.

## Open questions

- None open.
