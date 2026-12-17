# Home — what needs you, shaped by what you can do

**Started:** 2026-12-16 · **Last updated:** 2026-12-16 · **Status:** proposal, checked against the code; nothing built

<!-- plan-metrics
home-section-files: 0
-->

> These numbers are verified by `npm run lint:plans`, which recomputes them
> from the codebase and fails the build if this plan has drifted.

## Why

Home ([`src/app/(dashboard)/page.tsx`](<../../src/app/(dashboard)/page.tsx>))
is four count cards (approvals waiting on me, my checkouts, my open ECOs,
unread notifications), a list of my checked-out files, and the last ten audit
rows for the whole workspace. It is the same page for everyone, and it falls
short in five ways:

1. **It shows counts, not the items themselves.** "2 approvals waiting" sends
   you to another page to find out which ECOs they are.
2. **It ignores what a person can do.** A viewer gets four cards stuck at zero.
   An admin gets nothing about the state of the workspace.
3. **It has not caught up with the product.** Issues, projects, releases, lead
   times and Updates all shipped after it, and none of them appear on it.
4. **The activity feed is the whole workspace.** It changes every few minutes
   and is rarely about the person reading it.
5. **One card in four repeats the sidebar bell** (unread notifications).

## What it becomes

One page, built from sections. Each section decides for itself whether to
render, from the person's **permissions** and whether it **has anything to
show**. There is no branching on a role's name: tenants have custom roles
(Sales, Sales Manager), and a name proves nothing
([`system-roles.md`](../decisions/system-roles.md)).

From top to bottom:

### 1. Needs you (everyone)

One list of the actual items waiting on this person, most urgent first, oldest
first within a kind. It replaces the four count cards.

| Item                       | Source                                                                                                                   | Shown when           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| Approval decision          | `approval_decisions` PENDING for my groups, parent `approval_requests` PENDING (the filter today's page already applies) | any                  |
| ECO I own that came back   | `ecos` I created, status `REJECTED`                                                                                      | any                  |
| ECO I own that is approved | `ecos` I created, status `APPROVED` (waiting on implement)                                                               | any                  |
| Stale checkout             | `files` checked out by me for 7+ days (`STALE_CHECKOUT_DAYS`)                                                            | any                  |
| Issue I own that is open   | `issues` with `ownerId` = me, not in `ISSUE_CLOSED_STATUSES`                                                             | any                  |
| New issue nobody owns      | `issues` status `OPEN`, no owner                                                                                         | holds `issue.manage` |
| Project I lead that is due | `projects` with `leadId` = me, `targetDate` within 14 days or past                                                       | holds `project.view` |

Each row names the record (ECO number and title, file name, issue title),
says how long it has waited, and links straight to it. When the list is empty
the section is one quiet line, not an empty card.

The list is capped (12 rows) with "and N more" per kind. Every read is bounded
or paged ([`postgrest-row-cap.md`](../decisions/postgrest-row-cap.md)); the
approvals read already pages with `selectAllIn`.

**Not in the first cut:** inline Approve or Check in buttons. Approving from a
row means deciding without seeing the change, which the ECO page exists to
prevent. Rows link to the place where the decision is made. Revisit if people
ask for it.

### 2. Sections that depend on permissions

| Section                        | Who sees it                                      | What it shows                                                                                                                                                                                    |
| ------------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Pick up where you left off** | `file.checkout` or `eco.create`                  | The last 6 files, ECOs, BOMs or parts this person changed, taken from their own `audit_logs` rows, deduplicated by record                                                                        |
| **Change pipeline**            | `eco.approve`                                    | ECO counts by status (`ECO_STATUS_FLOW`), and the ECOs that have waited in `ECO_STATUSES_AWAITING_APPROVAL` longest. Counts come from count queries, never from `.length`                        |
| **My projects**                | `project.view`, and leads or belongs to one      | Projects from `projects` / `project_members`: stage, target date, latest `project_updates` line                                                                                                  |
| **Lead times to watch**        | `leadtime.flag` or `leadtime.edit`               | Flagged rows from `equipment_lead_times` (`flaggedAt` not null), newest first                                                                                                                    |
| **Workspace health**           | `admin.users` or `admin.settings`                | Files checked out 30+ days by anyone, the oldest open approval in the workspace, issues with no owner, ECOs approved but not implemented for 14+ days. Counts, each linking to the filtered list |
| **What's new**                 | everyone; first for people with no other section | Recent `releases` and unread Updates (`change_log_posts` without a `change_log_reads` row). For a view-only person this is the main content of the page                                          |

### 3. Activity, scoped to me by default

The feed gains a two-way toggle: **Mine** (the default: rows about records I
created, own, lead, or was mentioned on) and **Everyone** (today's feed). The
choice is written to the URL with `window.history.replaceState`, not
`router.replace`, as the vault does.

The record-name and folder-access handling in `recordsForActivity` stays as it
is. A file in a folder this person cannot open stays unnamed.

### 4. Start something

A short row of actions above the sections: Upload (`file.upload`), New ECO
(`eco.create`), Report an issue (everyone). Each is hidden without its
permission. It sits beside the getting-started card and gives way to it on a
new workspace.

## How it is built

- **Sections are server components, each in its own `<Suspense>`.** Needs-you
  renders first and the rest stream in. Today the page awaits 8+ queries
  before anything shows, and more sections would make that worse.
- **Sections live in `src/app/(dashboard)/components/home/`**, one file per
  section with its query beside it. Home is the dashboard route's own page, so
  they stay in its folder ([`feature-folders.md`](../decisions/feature-folders.md)).
  The `home-section-files` metric counts them.
- **Reads use `createScopedDb(tenantId)`, not `getServiceClient()`** with a
  hand-written tenant filter. Today's page does the second.
- **The caller comes from `getCurrentTenantUser()`**, the cached resolver, so
  sections that each ask for it cost one lookup.
- **One `loading.tsx`, shaped like the new page,** composed from
  [`page-skeleton.tsx`](../../src/components/ui/page-skeleton.tsx). Each
  section's Suspense fallback is its own row skeleton.
- **Each section is wrapped in `<ErrorBoundary>`**, so a failing lead-time
  query does not blank the approvals.
- **No new tables, no migration.** Everything reads tables that exist.
- **Tests:** each section's query helper gets a test with a mocked client
  (what it filters on, which permission hides it). Needs-you's ordering gets a
  test. No markup tests.

## Order of work

1. **Needs you + section scaffolding.** Move the existing reads into
   `components/home/`, switch them to the scoped client, build the list, retire
   the four cards and the separate checkouts card (stale checkouts fold into
   the list; all checkouts stay one click away in the vault). New `loading.tsx`.
2. **Activity toggle** (Mine / Everyone).
3. **Permission sections:** pick up where you left off, change pipeline, my
   projects, what's new.
4. **Admin health and lead times.**
5. **Start something row.**

Check the layout with a signed-in screenshot before each push, at desktop and
phone widths. Help: `src/lib/help/categories/getting-started.ts` describes
Home (landing there, the checklist). Update it in the same commit if a step
changes what it says, and add a short Home section once step 3 lands.

## Open questions

- **"Mine" for activity:** mentions come from `comment_mentions`; records I
  "own" means different columns per table (`createdById`, `ownerId`,
  `leadId`). Decide in step 2 whether to filter in SQL across those or to
  build the list of my record ids first. Measure before choosing.
- **Workspace health thresholds** (30 days, 14 days) are hard-coded to start.
  Make them tenant settings only if someone asks.
