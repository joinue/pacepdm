# Project board — engineering projects as cards, product families as columns

**Started:** 2026-12-14 · **Last updated:** 2026-12-15 · **Status:** owner
decisions settled; the launch minimum is built: server side, reminder job,
the board page and its settings page, including the reporting settings form. Reviewed against the code on 14 Dec,
which found the previous version wrong in two places; this version folds in
the fixes. **Built straight to `main`** (owner's instruction). The board is
reachable from the sidebar; reporting is still switched off. Section 6 has
what is left, and the reporting rule is due to start **Mon 4 Jan 2027**
(fallback in section 6).

<!-- plan-metrics
project-routes: 8-->

> These numbers are verified by `npm run lint:plans`, which recomputes them
> from the codebase and fails the build if this plan has drifted.

The engineering team tracks its projects in people's heads and in email. The
ask: a Trello-style board inside PACE. **Each card is a project** (for example
"MEGA cutting-arm redesign"). The card shows the engineers on it, and opening
it shows detail, history, attachments and a comment thread. **Each column is a
product family.**

It also has to work for other tenants. Nothing about the columns, the stages,
the people or the reporting schedule may be hardcoded to this company, and a
tenant that never switches reporting on gets a plain board with no emails.

**The whole board is optional per workspace (2026-12-16).** Admin → Settings →
Sections has a Projects switch: on for every workspace that existed before it,
off for a workspace created since. Off hides the board and Board
Setup, closes every route under `/api/projects`, `/api/product-lines`,
`/api/project-settings`, `/api/project-stages` and `/api/project-types` (in
`withTenant`, by path: `src/lib/workspace-sections.ts`), and makes the
reminder job skip the workspace. A board route under a new prefix has to be
added to that file's list.

**The underlying requirement is reporting.** The owner wants the board to
_replace status emails_. So the parts that matter most are a weekly update per
project, a health signal, slipped dates made visible, and reminders and
escalation the app sends itself (section 5). Everything else is a convenience
on top of that, and section 6 orders the build accordingly.

---

## 1. Decisions

Settled with the owner on 2026-12-14 unless marked as this plan's choice.

### 1.1 Columns are a tenant-defined product line list, not free-form lists

Trello's lists are containers with no meaning. We do not copy that:

- **`product_lines`** is a real table: one row per line, per tenant, with
  name, order and a colour (a named tone or one of the workspace's own),
  edited on a settings page.
- **A project has a `productLineId`.** The board groups projects by it, so a
  column _is_ a product line. Moving a card to another column changes that
  field.

Why a table rather than board-local lists:

- **Other features will use it.** Tagging parts or vault files by product line
  ("everything for MEGA") is the obvious next request.
- **Other tenants customize by editing a list**, with no code change.
- **Reporting works**: "projects per line, per stage" is a GROUP BY.

PACE has no product line today. `parts.category` is MANUFACTURED/PURCHASED,
and nothing else carries one.

**Rejected:** product line as a `metadata_fields` SELECT. Its options live in a
jsonb array with no stable ids, so a rename can't be told apart from a delete,
and nothing can hold a foreign key to an option.

A line that is no longer active is **archived** (`archivedAt`), never deleted.

### 1.2 Progress is a separate "stage", and health is separate from both

Product line does not change as a project progresses: a MEGA project sits in
Cutting from kickoff to the end. So the columns do not show progress, and the
card carries it instead.

- **`project_stages`** is a second tenant-defined list. Defaults: Concept →
  Design → Prototype → Testing → Launched (`isDone = true` on the last). Each
  stage has an optional **exit criteria** text, shown in the drawer.
- **The last stage is "Launched", not "Released"** (this plan's choice; the
  owner approved the list with "Released"). PACE already has release records
  and a Released file state, and a project stage with the same name would
  make "is it released?" ambiguous. It's an editable name, so the owner can
  change it back on the settings page.
- **Health is separate from stage**: On track / At risk / Blocked, set by the
  lead from the card or with the weekly update. "On hold" is a health
  problem, not a stage.

**What every card must show** (owner's reporting requirement):

- **Required:** project name, product family (its column), lead,
  contributors, stage, health, target date, and the weekly update (5.1).
- **Target date:** changing it requires a **one-line reason**. The original
  date stays visible on the card ("was Mar 1", from `baselineTargetDate`).
- **Optional:** attached files or drawings, customer name, and the "Sourced"
  and "Accessory" tags (1.6).
- **Design rule: a card must take under five minutes a week to update.** Don't
  add required fields beyond this list. A new required field is an owner
  decision, not a build choice.
- **Enforced at creation:** name, product line, stage, lead and target date.
  Health defaults to On track. Contributors may be none.

**Correcting a date before reporting starts** (this plan's choice): until a
card has its first weekly update, its target date can be corrected with no
reason and no alert, and the baseline moves with it. From the first update on,
the baseline is fixed and every change needs a reason. Without this, a typo at
creation shows "was …" forever, and launch week sends the owner an alert for
every correction.

On the board the card shows name, stage, health, target date (and the
original date if it moved), lead and contributor avatars, customer name if
set, tags, and "updated N days ago" (amber when the update is overdue).
Everything else lives in the drawer.

**Stage is not a state machine.** Any stage can move to any other and nothing
is gated, so it does _not_ go in `src/lib/status-flows.ts`, which AGENTS.md
reserves for BOM and ECO flows.

### 1.3 Stage sign-off is recorded, not enforced, and the approver is told

Owner's rule:

- The **VP of Engineering** approves every stage move.
- The **President** approves the move to the last stage, because that stage
  means sales can quote the product.

v1 **records** the approver and does not enforce the rule. Changing stage asks
"Approved by" (a person picker, required, defaulting to nobody) and writes a
`project_changes` row. Since 1.11 that is the rule of the project type the
stage belongs to: a type can ask for no approver, and a move within it is
then sent at once with nothing to ask. The rule itself is written in each stage's
`exitCriteria`, so people see it where they make the change.

**The named approver is notified** ("Ana recorded you as approving MEGA
cutting-arm → Testing"), unless they made the change themselves, and stage
moves with their approvers appear in the weekly digest. A record that says
"approved by" someone who never saw it is worse than no record. Telling them
is what makes the record trustworthy without enforcing anything.

Enforce the rule in the app only if people skip steps. That is a new decision,
not an extension of this one.

### 1.4 A project is a coordination record, not a controlled one

Same stance as the change log (migration 060): a project approves nothing,
releases nothing and locks nothing. It **points at** controlled records and
never contains them. In particular, **a project reaching its last stage is not
a PDM release.** Releases still come only from the ECO and release process.
Phase 2 links a card to its release record, so the two can be read together.

### 1.5 Two kinds of attachment

- **Loose files** (`project_files`): photos, a supplier quote, a sketch. They
  go in the vault bucket under a `projects/` prefix, are never rows in
  `files`, and copy `change_log_files`. An uncontrolled PDF must not be able to
  reach a release package.
- **Links to PDM records** (`project_links`, Phase 2): parts, BOMs, ECOs,
  releases, vault files. This is what lets the card say "2 open ECOs".

### 1.6 Built or sourced is a tag on the project, not a column

Columns are product families. Whether the work concerns something the company
builds or something it buys is `projects.sourcing` (`BUILT` / `SOURCED`,
nullable). It's shown as a "Sourced" tag on the card and as a toolbar filter.
The reasons:

- **Families are mixed.** In Mounting, the TP presses and the base TeraVAC are
  built, while TeraVAC Pro, TeraCOMP and TeraUV are bought. PICO-155 is built,
  PICO-200 is bought. Columns split by build/buy would split these families.
- **Engineering work follows the family**: same engineers, shared parts, same
  customers.
- **Sourcing changes.** ATTO moved from built to bought. As a column, that
  change would move a card across the board, which looks like a status
  change. As a tag, it just flips.
- **The filter still isolates sourced work**, for example everything that
  depends on one supplier.

It sits on the project because a line can hold both. It's nullable because not
every project is about one machine (a test procedure, a fixture). A second
tag, `isAccessory`, marks accessory work, which stays under its machine's
family because it involves the same engineer and parts.

### 1.7 No drag-and-drop and no manual card order in v1

A **"Move to…" menu** on each card (product line, stage) is enough, and it
keeps the build on schedule. Cards in a column sort by **stage order, then
target date**, then name, so there is no rank column and no reorder route. If
people later ask to reorder by hand, add `@dnd-kit` and a fractional-index
rank computed on the server.

### 1.8 Reuse the change-log thread, don't build a second comment system

`change_log_comments` (migration 065) and
`src/components/feed/comment-thread.tsx` already do replies, edit
marks, soft delete, @mentions through `comment_mentions` / `processMentions`,
and notifying thread participants. `project_comments` copies the table shape.
The thread component is hardwired to three `/api/change-log/…` calls, so it is
extracted to take its endpoints as props, and both features use it (4.3).

### 1.9 No live updates in v1: refetch on load and on window focus

The change log subscribes with `useRealtimeTable` to tables that have RLS on
and no SELECT policy (migrations 060 and 065). **The repo disagrees with
itself about whether that works.** Migration 058's comment says a deny-all
subscriber "is told a row changed, not what it holds". Supabase's
documentation says a subscriber receives only changes to rows it is allowed
to read, which would mean it receives nothing. Neither has been tested here.

v1 of the board does not depend on the answer. It refetches on load, on
`visibilitychange` to visible, and after its own mutations. Test the change
log with two browsers as a separate piece of work, and fix both together
(section 9).

### 1.10 Outside people are not on the board at launch

The owner wants an outside engineering consultant on the board, limited to
their own cards. **That can't be delivered safely yet, for reasons outside the
board:**

- **Most of PACE's read routes check only for a signed-in user, not a
  permission.** The parts list (`src/app/api/parts/route.ts`), the ECO list
  (`src/app/api/ecos/route.ts`), global search (`src/app/api/search/route.ts`),
  BOMs and vendors all return data to any session. The change log and lead
  times are open to any signed-in user by design.
- **`file.view` is enforced on about ten routes, mostly downloads.** Files
  follow folder access rules, which are open unless the tenant has set
  restrictions.
- **The dashboard home page** (`src/app/(dashboard)/page.tsx`) shows every
  signed-in user recent files, parts, BOMs, ECOs and audit activity, and the
  sidebar links to all of it.

So no role, however narrow, keeps an account out of PDM data today. An earlier
version of this plan claimed a "Board contributor" role would. It would not.

**At launch the consultant has no account.** The VP of Engineering leads those
cards and writes their updates, which the owner had already decided.

**Before any outside account exists**, three things are needed, none in
Phase 1:

1. Every read route and page enforces `file.view`. This belongs to the route
   conversion in [`codebase-hardening.md`](codebase-hardening.md). Every
   existing role holds `file.view`, so nobody else loses access.
2. "Only my cards" on the board, **as a permission, not a per-user setting**:
   a new, lesser `project.view_own` beside `project.view`. That is additive
   (no existing role changes) and safe by default (a role without
   `project.view` sees nothing it wasn't added to). It should come with
   commenting only, not `project.edit`.
3. `processMentions` only notifies people who can see the card (3).

Phase 1 prepares for this in one way: every project read goes through one
loader in `src/lib/project-store.ts` (4.3), so "only my cards" later is a change in
one place.

### 1.11 Project types, each with its own stages

Owner, 15 Dec: the board is for anything an engineer is working on (design
changes, quality improvements, documentation), not only new products, and
"some of the stages don't make sense for documentation". One list of stages
for the whole workspace forced every kind of work through the product's.

- **A project type is a kind of work with its own ordered stages.** A
  workspace names its own; each starts with "Product development", holding
  the stages it already had. Types are named, coloured, ordered and archived
  like the other two lists, and share their code.
- **A stage belongs to exactly one type**, and its name is unique within
  that type: two types can each have a "Review" or a "Done".
- **A project has no type column.** Its type is its stage's type, so the two
  cannot disagree, and changing a project's type is moving it to one of the
  other type's stages. That is one history row, like any stage move.
- **Whether a stage move names an approver is the type's choice**
  (`project_types.stageApproval`). 1.3 made every move name one, which suits
  a product's stage gates and is a nuisance for a manual's "Draft → Review".
  The type every workspace starts with keeps it; a type added later starts
  without it. Where it is off the move is still recorded, with no approver,
  and nobody is notified.
- **On the board** a card says its type only when the workspace has more
  than one. A column orders cards by type, then stage, then target date,
  then name: with one type that is the order it always had. A card's "Move
  to…" menu lists the stages of its own type, and the other types under
  "Change type".
- **Archiving a type** is refused while a live project is in one of its
  stages, and for the workspace's last type. It archives the type's stages
  with it, which frees their names.

**Migration 068** adds `project_types` (`name`, `tone`, `sortOrder`,
`stageApproval bool`, `archivedAt`; unique live name per workspace; RLS on,
no policies) and `project_stages.projectTypeId`, creates each workspace's
first type and puts its stages in it, and swaps the stage-name index for one
per type. It is safe to paste before the code that uses it, and that is the
order: the column is **nullable**, because the app deployed before it adds
and seeds stages without a type. `loadBoardLists` puts any stage it finds
without a type into the workspace's first type (creating that type if a
workspace made in between has none), so the two can be out of step for any
length of time. Make the column NOT NULL in a later migration, once no
deployed code writes a stage without one, and delete that repair with it.

---

## 2. Data model — migration 066

One migration, idempotent, leading comment block in the shape of
`migration-039-rls-lockdown.sql` / `migration-060-change-log.sql`. Ids are
`text`. Every new table has `tenantId` → `tenants` `ON DELETE CASCADE`.

**066 creates every table Phase 1 needs, including the ones for features built
after launch** (comments, attachments, pause). Migrations are pasted by hand
by the owner, so one paste before the holidays is better than three. An unused
table with RLS on costs nothing.

| Table                                      | Columns (beyond `id`, `tenantId`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Notes                                                                                                                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `product_lines`                            | `name`, `tone`, `sortOrder int`, `archivedAt`, `createdAt`, `updatedAt`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | unique (`tenantId`, lower(`name`)) where not archived                                                                                                                              |
| `project_stages`                           | `name`, `exitCriteria text`, `tone`, `sortOrder int`, `isDone bool`, `archivedAt`, `createdAt`, `updatedAt`                                                                                                                                                                                                                                                                                                                                                                                                                                                        | same uniqueness                                                                                                                                                                    |
| `projects`                                 | `name`, `description`, `productLineId` → product_lines NOT NULL, `stageId` → project_stages NOT NULL, `leadId` → tenant_users ON DELETE SET NULL, `health` CHECK in ('ON_TRACK','AT_RISK','BLOCKED') NOT NULL DEFAULT 'ON_TRACK', `sourcing` CHECK in ('BUILT','SOURCED') nullable, `isAccessory bool NOT NULL DEFAULT false`, `customerName text` nullable, `targetDate date NOT NULL`, `baselineTargetDate date NOT NULL`, `firstDueFor date`, `lastUpdateAt`, `createdById` → tenant_users SET NULL, `clientRequestKey`, `createdAt`, `updatedAt`, `archivedAt` | index (`tenantId`, `archivedAt`); unique (`tenantId`, `clientRequestKey`). The API requires a lead; `leadId` is null only after that user is removed (see below)                   |
| `project_members`                          | `projectId` → projects CASCADE, `tenantUserId` → tenant_users CASCADE, `createdAt`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | **contributors only**; the lead is `projects.leadId`. unique (`projectId`, `tenantUserId`)                                                                                         |
| `project_updates`                          | `projectId` → projects CASCADE, `authorId` → tenant_users SET NULL, `dueFor date` (the deadline this update counts toward, 5.2), `health` (snapshot when posted), `changed text NOT NULL`, `next text`, `blockedOrDecision text`, `noChange bool`, `createdAt`, `editedAt`                                                                                                                                                                                                                                                                                         | the weekly update. **No delete route, ever** (5.4). Several per week are allowed; the newest counts                                                                                |
| `project_changes`                          | `projectId` → projects CASCADE, `kind` CHECK in ('TARGET_DATE','HEALTH','STAGE'), `fromValue text`, `toValue text`, `reason text`, `approvedById` → tenant_users SET NULL, `changedById` → tenant_users SET NULL, `createdAt`                                                                                                                                                                                                                                                                                                                                      | append-only history. CHECK: a TARGET_DATE row has a `reason`. The route requires `approvedById` for a STAGE row                                                                    |
| `project_comments`                         | mirror `change_log_comments`, with `projectId`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `editedAt`, `deletedAt`. Built after launch                                                                                                                                        |
| `project_files`                            | mirror `change_log_files`, with `projectId` → projects CASCADE, plus `deletedAt`, `deletedById`                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | storage prefix `projects/`. Soft delete only (5.4). Built after launch                                                                                                             |
| `project_settings`                         | one row per tenant: `reportingEnabled bool NOT NULL DEFAULT false`, `timezone text` (IANA), `updateDueDow`, `updateDueTime`, `workdayStart`, `workdayEnd`, `leadReminderDow`/`Time`, `chaseDow`/`Time`, `digestDow`/`Time`, `newCardGraceDays int`, `missedWeeksToEscalate int`, `chaseUserIds text[]`, `escalateUserIds text[]`, `alertUserIds text[]`, `digestUserIds text[]`, `reportingSince timestamptz` (migration 067, see 5.2)                                                                                                                             | defaults: due Friday 12:00; work hours 08:00–17:00; reminder Monday 09:00; chase Tuesday 09:00; digest Monday 09:00; grace 2 days; escalate after 2 misses. **No row = no emails** |
| `project_notices_sent`                     | `kind` CHECK in ('REMINDER','CHASE','ESCALATION','DIGEST'), `forDate date` (the deadline or digest day it belongs to), `recipientId` → tenant_users CASCADE, `sentAt`                                                                                                                                                                                                                                                                                                                                                                                              | unique (`tenantId`, `kind`, `forDate`, `recipientId`). The cron inserts first and sends only if the insert won (5.2)                                                               |
| `project_links` _(Phase 2, own migration)_ | `projectId`, nullable `partId` / `bomId` / `ecoId` / `releaseId` / `fileId` FKs, `createdById`, `createdAt`                                                                                                                                                                                                                                                                                                                                                                                                                                                        | CHECK exactly one target non-null                                                                                                                                                  |

**Two new columns on `tenant_users`** (for 5.5, built after launch):
`remindersPausedUntil date` and `remindersCoverId text` → tenant_users
ON DELETE SET NULL.

**One history table, not three.** Target-date changes, health changes and
stage changes all go in `project_changes`. The drawer's history and the weekly
digest are then one query each, and "became Blocked on Tuesday" has a row to
point at. Each kind has **one server function that writes it**
(`changeTargetDate`, `setHealth`, `changeStage` in `src/lib/project-store.ts`).
Routes call those, and nothing else writes `targetDate`, `health` or `stageId`.

**What happens when a user is removed.** Since migration 091 a removed
member's row is kept, inactive ([`../decisions/member-removal.md`](../decisions/member-removal.md)),
so none of the SET NULL keys below fire on removal any more:

- Authors, approvers and "changed by" keep naming the person.
- The lead stays set to someone inactive. A card whose lead is deactivated
  shows "No lead" and is listed in the chase digest (5.2) until someone takes it.
- Contributors keep their membership row.

The SET NULL keys remain only for a pending invitation, which is still deleted
when revoked and has authored nothing.

**`tone` holds a named tone or a custom colour.** A named tone is a key into
the shared status tone map, which the theme draws correctly in light and
dark. Since 15 Dec (owner's request, for product lines) it may instead hold a
colour of the workspace's own, stored as `#` and six lower-case hex digits.
The column has no CHECK, so this needed no migration. Three rules keep it
safe and readable:

- The store writes only those two shapes (`storedTone`); anything else is a
  400 naming the field.
- Whatever draws a colour asks `customColourOf` first, so a value that is not
  exactly a six-digit hex never reaches a style attribute.
- The badge keeps the name in the theme's text colour and uses the custom
  colour only as a tint and a dot. `lifecycle_states.color` colours the text
  itself, which a dark colour does not survive in dark mode; do not copy it.

Stages take a custom colour too: one dialog and one badge serve both lists.

**Product line, stage, lead and target date are required** (1.2), so there is
no "Unassigned" column. Archiving a line or stage that active projects still
use returns **409** with the count, and the settings page offers "move them
to…" first.

**Also in 066:**

- RLS on, no policies, for every new table. Add them to `LOCKED_TABLES` in
  `scripts/rls-probe.mjs` and to `TENANT_SCOPED_TABLES` in
  `src/lib/tenant-db.ts` in the same PR.
- **No** `supabase_realtime` publication changes (1.9).
- Widen the `notifications.type` CHECK with `'project'` (061 is the shape).
- Seed the default stages for every existing tenant that has no stages at
  all, archived or not. The guard is not per name: a tenant that has renamed
  "Launched" must not get a second one back if the migration is pasted twice.
- Backfill the new permissions onto existing roles (section 3).

**No tenant-specific data in the migration.** No product lines, no people, no
settings row. This repo tried seeding one tenant from a migration three times:
059 silently did nothing, 062 needed a tenant name edited in by hand, and 063
gave up and seeded every tenant. Product lines and stage text are typed on the
settings page (six lines, two minutes), which is why that page is in the
launch minimum (section 6).

**New tenants get the default stages too.** `src/app/api/tenants/route.ts`
already seeds roles, metadata fields and a lifecycle at tenant creation. Add
the default stages there, from the `DEFAULT_PROJECT_STAGES` constant in
`src/lib/projects.ts` (a test keeps it identical to the migration's seed).
Without this a new tenant can't create a card, because stage is required.

**That one change must not ship before 066 is live.** Every step of tenant
creation is fatal by design, so a signup that tries to insert into a
`project_stages` table that doesn't exist yet fails, and takes signup down
with it. It is the first thing to do once the migration is confirmed.

Migrations are hand-applied. Introspect the live DB (PostgREST OpenAPI +
service role) before claiming 066 is live.

---

## 3. Permissions

| Permission          | Lets you                                                                                               | Default roles                     |
| ------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `project.view`      | see the board, read projects and updates, comment                                                      | Engineer, Manager (Admin via `*`) |
| `project.edit`      | create, edit, move and archive projects; set lead and contributors; post updates; change stage; attach | Engineer, Manager                 |
| `project.configure` | edit product lines, stages and reporting settings                                                      | Manager                           |

- **Who sees the board is the workspace's to set**: it is a role
  permission, ticked per role on the Roles page. Out of the box the built-in
  Viewer role does not hold `project.view`, and neither does a role made for
  sales, so unreleased work and early target dates start out inside
  engineering. A workspace that wants everyone to see the board adds the
  permission to those roles (section 8 has what this one chose). The built-in
  roles cannot be edited in the app, so giving Viewer the board is a
  statement in the SQL editor or a custom role. Later (Phase 3): a dateless
  Sales view of launched and near-launch cards.
- **That boundary has to hold for notifications too.** Only people who hold
  `project.view` can be a lead, a contributor or a named approver (the routes
  refuse anyone else), and an @mention in a project comment only notifies
  people who hold it. `processMentions` matches names against every active
  user and emails them the first 120 characters of the comment, so it gains
  an optional "eligible users" filter. Without it, mentioning a salesperson
  on a card emails them the text the permission was meant to keep from them.
  Callers that don't pass the filter (change log, approvals, check-ins)
  behave as before.
- **Any engineer can edit any card.** v1 has no per-card ownership: anyone
  with `project.edit` can change any card's fields, post its update or
  archive it. That is deliberate (a cover posts for an absent lead, a lead
  writes up a contributor's work) and every change is in the audit log and
  the card's history.
- `PERMISSION_INFO` entries for all three, plus Engineer/Manager entries in
  `DEFAULT_ROLES`, and a **backfill in 066**. Following 057: grant
  `project.view` and `project.edit` to every role holding `file.edit`, and
  `project.configure` to every role holding `eco.approve`. Never match on a
  role's name.
- `project.configure` is not `admin.settings`. Manager excludes the `admin.*`
  family by design.
- **Settings page placement:** `/admin/projects`, gated with
  `<AdminGate permission={PERMISSIONS.PROJECT_CONFIGURE}>` in its own
  `layout.tsx`. The same permission is declared on its routes and on its
  admin hub entry: three places, as `admin-gate.tsx` requires.
  The hub admits anyone who can open some hub entry, so a custom role
  holding only `project.configure` reaches it too.

---

## 4. Server and UI

### 4.1 Routes

All use `withTenant` and Zod bodies, throw `ApiFailure` for expected errors,
and call `logAudit` on every mutation.

**Launch minimum:**

| Route                                             | Methods                                                                                                                                                                               | Permission                           |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `/api/projects`                                   | GET (board payload), POST (idempotency-key, as `api/boms/route.ts`)                                                                                                                   | `project.view` / `project.edit`      |
| `/api/projects/[projectId]`                       | GET (drawer payload, with history), PATCH (name, description, product line, lead, health, tags, customer; a target date needs `reason`; `archived: false` restores), DELETE (archive) | `project.view` / `project.edit`      |
| `/api/projects/[projectId]/stage`                 | POST `{ stageId, approvedById }`; notifies the approver (1.3)                                                                                                                         | `project.edit`                       |
| `/api/projects/[projectId]/members`               | PUT (the full contributor set; each must hold `project.view`; notifies the added)                                                                                                     | `project.edit`                       |
| `/api/projects/[projectId]/updates`               | GET, POST (three fields, plus health and target date through their functions)                                                                                                         | `project.view` / `project.edit`      |
| `/api/projects/[projectId]/updates/[updateId]`    | PATCH (author only, until that update's deadline passes)                                                                                                                              | `project.edit`                       |
| `/api/projects/people`                            | GET active users who hold `project.view` (id, name), caller included                                                                                                                  | `project.view`                       |
| `/api/projects/options`                           | GET the live projects as id and name, for a picker outside the board. **Built 16 Dec** for Updates (below)                                                                            | `project.view`                       |
| `/api/product-lines`, `/api/product-lines/[id]`   | GET / POST, PATCH, DELETE (archive, 409 if in use)                                                                                                                                    | `project.view` / `project.configure` |
| `/api/project-stages`, `/api/project-stages/[id]` | same                                                                                                                                                                                  | same                                 |
| `/api/project-types`, `/api/project-types/[id]`   | same; DELETE archives the type's stages with it, 409 while a live project is in one, or for the last type                                                                             | same                                 |
| `/api/cron/project-reminders`                     | `withCron`, with an hourly entry beside `approval-reminders` in `vercel.json`; `?dryRun=1` (5.6)                                                                                      | cron                                 |

**After launch, in the order of section 6:**

| Route                                            | Methods                                                                      | Permission                      |
| ------------------------------------------------ | ---------------------------------------------------------------------------- | ------------------------------- |
| `/api/projects/[projectId]/comments`             | GET, POST                                                                    | `project.view`                  |
| `/api/projects/[projectId]/comments/[commentId]` | PATCH, DELETE (own only, soft)                                               | `project.view`                  |
| `/api/project-settings`                          | GET, PUT. **Built 15 Dec.** Sets `reportingSince` on off→on                  | `project.configure`             |
| `/api/profile/reminders`                         | GET, PUT `{ pausedUntil, coverId }`, own row only (5.5)                      | session                         |
| `/api/projects/[projectId]/attachments`          | POST (max 5 per request; the change log's `ATTACHMENT_TYPES` and size limit) | `project.edit`                  |
| `/api/projects/attachments/[attachmentId]`       | GET (signed URL), DELETE (soft: sets `deletedAt`; the blob stays)            | `project.view` / `project.edit` |

**An update can name a project, since 16 Dec** (migration 078,
`change_log_posts.projectId`; the detail is in
[`sales-visibility.md`](sales-visibility.md), section 2). The card's drawer
links to the Updates feed narrowed to the posts that name it. The board's
boundary holds there too: a project's name goes only to a reader who holds
`project.view`, through `projectRefs` and `linkableProject` in
`lib/project-store.ts`, which is where "only the cards I am on" will have to be
applied as well when outside people are let onto the board (1.10).

**Why a people route of its own.** The existing `/api/users/search` leaves
out the caller and caps its results, so a picker built on it can't make you
the lead of your own card, and it knows nothing about who holds
`project.view`. (`change-log/people.ts`, which an earlier version of this
plan pointed at, is only name-formatting helpers.)

The board GET returns projects with lead and contributor ids and
**`updateOverdue`** per card, worked out on the server by
`overdueProjectIds` with the same function the reminder uses
(`updateOverdue` in `src/lib/project-reminders.ts`), so the mark on a card
and the email about it cannot disagree. It is always false while reporting is
switched off. When comments and attachments ship it also returns **counts**
of them, not the lists.

### 4.2 Pages

- **`/projects`**: a server component that fetches lines and stages and
  `preload()`s `/api/projects`, plus a client board. `loading.tsx` (columns of
  card skeletons from `page-skeleton.tsx`), `error.tsx` (`route-error.tsx`,
  prop `retry`). Sidebar entry in the top group, gated on `project.view`.
  **A product line with no project in it gets no column** (owner, 15 Dec):
  `boardColumns` in `board-model.ts`. Every line is still offered in the
  new-project form and a card's "Move to…" menu, and a board with no
  projects at all says so and offers the first. Columns share the width
  there is (`min-w-64`, `max-w-md`) and scroll sideways only past that.
- **Card**: per 1.2. Avatars use `UserAvatar`, which shows a person's profile
  picture, or their initials when they have none
  ([`user-avatars.md`](../decisions/user-avatars.md)), max four then "+N". A **"Move to…"** menu
  for product line and stage. Changing stage opens the "Approved by" prompt.
  Moves and quick edits are optimistic, with row-scoped rollback and
  `errorMessage(err)` on failure.
- **Drawer**: the `Sheet` primitive, opened by `?project=<id>` written with
  `window.history.replaceState` (vault precedent), so notification links
  deep-link. Sections: fields; **weekly update form and past updates**;
  history (dates, health and stages, from `project_changes`); lead and
  contributors; then attachments and the comment thread when those ship.
  Wrapped in `<ErrorBoundary>`.
- **`/admin/projects`**: full width. Product lines beside stages, each a
  compact reorderable list (rename, colour, exit criteria, archive: one line
  a row unless it has exit criteria, which wrap and are never cut short), and
  below them the reporting settings form: the
  switch; the deadline, grace, timezone and working hours; then one row per
  message the board sends (what it is, when it goes, who gets it). Everyone
  chosen for a message is shown by name, so nobody on a list is out of sight,
  and someone who has since lost the board is still shown so they can be
  taken off (the server refuses the save while they are on a list). The
  preview under it is one list of moments and one button.
- **Toolbar** (`DataToolbar`, after launch): search, "My projects", stage,
  health, built / sourced, "show archived".
- **Profile page** (after launch): "Pause my board reminders until [date],
  and send them to [person]" (5.5).
- **Empty states**: no product lines → "Add product lines" for configurers,
  "Ask an admin" for everyone else.

### 4.3 Code location

- **UI beside its route**, as `docs/decisions/feature-folders.md` now says
  (`src/features/` was retired on 15 Dec, before any board UI existed):
  - `src/app/(dashboard)/projects/`: a thin server `page.tsx`,
    `projects-view.tsx`, `components/` (card, drawer, update form, the two
    dialogs), `board-model.ts` for the pure rules (card order, avatar row,
    one-card patch and put-back) and `initial-requests.ts` for the URLs the
    page preloads and the view fetches.
  - `src/app/(dashboard)/admin/projects/`: the settings page.
  - `src/components/projects/`: the one thing both pages draw, the tone
    badge. The two route folders never import from each other
    (`cross-route-import`).
- **Server logic in `src/lib/`**, as `docs/decisions/feature-folders.md`
  says and as `src/lib/change-log.ts` and `src/lib/lead-times.ts` already do:
  - `src/lib/projects.ts`: constants and small pure helpers
    (`DEFAULT_PROJECT_STAGES`, health, tones, limits). Client-safe, like
    `change-log.ts`, because the card and the forms read them too.
  - `src/lib/project-store.ts`: the loaders and the three write functions
    from section 2. Server only.
  - `src/lib/project-reminders.ts`: the schedule, as a pure function (5.2).

  Client components import only types from `project-store.ts`
  (`import type`), never values: it is server code.

- **One loader for every read**: `loadProject(db, tenantUser, id)` and
  `listProjects(db, tenantUser, filters)`. Every route and the cron's digest
  builder use them, the way file routes use `loadFile`. Today they only check
  the tenant. They are where "only my cards" goes later (1.10).

**Comment thread (after launch).** The extraction is done (2026-12-16, for
issues, in its own commit): the thread is `src/components/feed/comment-thread.tsx`,
handed the address replies go to (`commentsUrl`), and Updates and Issues both
use it. Its test moved with it. What is left for project comments: add
`"project_comment"` to the `entityType` union in `src/lib/mentions.ts`, with
the eligible-users filter from section 3.

### 4.4 Notifications

New type `project` in `src/lib/notification-types.ts` (email default on), plus
the CHECK in 066. Everything goes through `notify()`, wrapped in `sideEffect`.
`notify()` already leaves out the person who made the change.

**Sent as things happen** (immediately, like every other PACE notification):

- **Added to a card** as lead or contributor → that person.
- **Named as approver** of a stage move → that person (1.3).
- **Target date moved later, or health set to Blocked** → `alertUserIds`.
  The owner asked for these the same day, without waiting for Friday.
- **Comment** (after launch) → lead, contributors and earlier commenters.
  @mentions keep the `mention` type, filtered as in section 3.
- Moves between columns: no notification. They're in the audit log.

**Sent on a schedule by the cron** (5.2): the lead reminder, the chase digest,
the escalation and the weekly digest. Only these are held to work hours (5.3).

---

## 5. Reporting — the part that replaces status emails

### 5.1 The weekly update

- **Every active project, every week, even with no change.** Due at the
  tenant's deadline, **Friday 12:00 America/Phoenix** here, for everyone.
  Projects in an `isDone` stage, or archived, need no update.
- The **lead** is responsible, and is the one reminded. Anyone with
  `project.edit` may post it (section 3).
- **Three short fields:**
  1. **What changed this week** (required).
  2. **What happens next.**
  3. **What is blocking it, or what decision is needed.**
- Health and target date sit on the same form, prefilled with their current
  values. Changing the date asks for its one-line reason there.
- **"No change" is a valid update. A missing update is not.** A "No change"
  button fills in "No change" and lets the lead add a few words ("waiting on
  parts"). It counts as on time.
- Five minutes a week is the budget (1.2). If the form needs more than that,
  the form is wrong.

### 5.2 Reminders, chasing and escalation

Owner's decision. All times are the tenant's timezone. The hours shown for the
chase digest and the weekly digest are this plan's choice; the owner gave the
day, not the hour.

| When                                            | What                                                                                                                                                | To                                |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Friday 12:00                                    | the card shows "Update overdue" (no message)                                                                                                        | none                              |
| Monday 09:00                                    | **reminder**: one email listing that lead's cards with no update                                                                                    | each lead (or their cover, 5.5)   |
| Tuesday 09:00                                   | **chase digest**: cards still missing an update, with their leads; cards with no lead                                                               | `chaseUserIds` (Raul)             |
| When a card misses its second deadline in a row | **escalation**: one email listing the cards that just missed two in a row                                                                           | `escalateUserIds` (Marc)          |
| Monday 09:00                                    | **weekly digest**: updates posted, At risk / Blocked, dates moved and why, stage moves and who approved, cards with no update for two weeks or more | `digestUserIds` (Raul, Marc, Don) |
| As it happens                                   | **alert**: target date moved later, or health set to Blocked (4.4)                                                                                  | `alertUserIds` (Raul and Marc)    |

**The rules, exactly:**

- **Which deadline an update counts toward** (`dueFor`): the next deadline at
  or after the moment it's posted. A deadline is **met** if at least one
  update has that `dueFor`, and **missed** otherwise.
- **A new card gets a grace period.** Its first required deadline
  (`firstDueFor`) is the first one at least `newCardGraceDays` (2) after it
  was created. A card created by Wednesday noon is due that Friday; one
  created later is due the Friday after. A card that comes back to life
  (unarchived, or moved out of a done stage) gets a new `firstDueFor` the same
  way. Deadlines before `firstDueFor` are never missed.
- **A late update** (posted Monday after a missed Friday) counts toward the
  _next_ Friday. The card is current again, so it drops out of the Monday
  reminder and the Tuesday chase digest. The missed Friday stays missed.
- **Escalation** happens when a card misses two deadlines in a row, at the
  moment the second passes, and once per run of misses: a third and fourth
  miss don't escalate again. A card in a long run stays visible in the weekly
  digest under "no update for two weeks or more".
- **The owner is never told about a single missed week.** The weekly digest
  does not list single misses. Only the chase digest does.
- **Reminders go to leads only**, one email per lead, not one per card.
  Contributors are never reminded.
- **Misses are computed from `project_updates` and `firstDueFor`**, never from
  what was sent. `project_notices_sent` only stops a second send.

**How the cron works** (built 2026-12-14). `/api/cron/project-reminders`
runs at five past every hour. For each tenant with `reportingEnabled`:

1. Work out the tenant's local time. Outside work hours or at a weekend, stop
   before reading anything else.
2. Load the live cards, their recent updates and the people, and ask the
   planner (`planNotices` in `src/lib/project-reminders.ts`, a pure function
   handed "now") which notices are due and still true.
3. Drop the ones already in `project_notices_sent`.
4. For each one left, claim it by inserting into `project_notices_sent`, and
   send only if the insert won. This is the pattern the `approval-reminders`
   cron uses with its `approval_reminders` table, so two overlapping runs
   can't double-send.

**Catching up.** A notice whose time was missed goes out on the next run
inside work hours, if it's still true. A reminder, chase or escalation
belongs to one deadline and is dropped once the next deadline passes; a
digest belongs to its Monday and is dropped once the next one comes round.

**A send that fails after the claim is not retried.** `notify()` records the
email error on the notification row, and the in-app notification is still
there. That matches the existing cron and is the right trade: a missed
reminder is caught by the next day's chase digest, and a duplicate would not
be.

**Who is skipped.** Someone on the chase, escalation or digest list who is
inactive, or who doesn't hold `project.view`, is not sent anything, and the
run's response says so. The lists are typed in by a configurer; the cron does
not assume they were right (section 3).

**The digests.** Built from `project_updates`, `project_changes` and
`projects` for the week up to the digest's slot. The in-app notification is a
one-line summary linking to the board. The email carries the detail as titled
lists: `notify()` takes an optional `emailSections`, which goes to the email
template and never to the notification row. The weekly digest leads with what
each update said was blocking the card or needed a decision, because that is
the part a status email existed for. A digest with nothing to say (no active
cards, and nothing happened) is not sent.

**When the clock starts: `reportingSince`** (migration 067). A workspace fills
its board in before it switches reporting on, and a card created a week early
would otherwise be reminded on the first morning and escalated as "two in a
row" after one real deadline. `project_settings.reportingSince` is the moment
reporting was last switched on. A deadline before it never counts as missed
(every card gets a new card's grace from that moment), and a digest whose
slot fell before it is not sent. Null means no floor.

### 5.3 Work hours

**A company setting, nothing more.** Each tenant sets the hours when the board
may send its **scheduled** emails (`workdayStart`–`workdayEnd`, weekdays, in
`project_settings.timezone`). PACE's are 08:00–17:00 America/Phoenix. Why a
company wants that is its own business.

- **Held to work hours:** reminders, the chase digest, escalations and the
  weekly digest. The cron sends them, so holding them costs nothing.
- **Not held:** everything in 4.4 that is sent as it happens (added to a
  card, named as approver, comments, mentions, slip and Blocked alerts).
  `notify()` sends its email right after the action and has no way to hold
  one. Every other PACE notification (approvals, the change log, lead times)
  already works this way, and the owner asked for alerts right away.

An earlier version of this plan said every board email would be held. That
needed a queue for delayed email that doesn't exist, and it would still have
left the rest of PACE sending at any hour. If a tenant wants quiet hours for
_all_ email, that is a feature of the email layer (`src/lib/email/send.ts`),
for every notification type at once. It is not part of this plan.

There are **no per-person timezones**. `timezone` is required before reporting
can be switched on. `tenants` has no timezone of its own. (Proposed
2026-12-17: a workspace timezone replaces `project_settings.timezone`, and
people get their own for display; schedules stay on the workspace's clock.
See [`timezones.md`](timezones.md).)

### 5.4 Records are permanent

The owner requires that what was reported stays on record:

- **Projects** archive. **Updates** can't be deleted (an edit is marked).
  **History** (`project_changes`) is append-only. **Comments and attachments**
  soft-delete: the row stays with `deletedAt`, and an attachment's stored
  file stays too.
- **No auto-expiry** or retention job on these tables, in line with
  `docs/decisions/retention-and-formats.md`.
- Every mutation is written with `logAudit`.
- Removing a user never removes what they wrote (section 2).

### 5.5 Pausing reminders: each person's own job (after launch)

Decided by the owner. Anyone can **pause their own lead reminders until a date
they choose**, on their profile page. It is **their job** to do it. The board
doesn't know about leave or travel, and no admin manages it for them.

- **What pauses:** the Monday reminder for cards they lead. Nothing else.
- **What doesn't:** the chase digest, escalations, alerts and the weekly
  digest. Those go to people because of their role, and a manager's pause
  must not silently switch off the chasing for everyone. To stop receiving
  those, a configurer changes the recipient lists.
- **Their cards' deadlines don't move.** A pause stops the reminders, not the
  obligation. Missed weeks still count, still reach the chase digest, and
  still escalate after two in a row.
- **They can name a cover** (`remindersCoverId`), who gets the reminders for
  their cards instead and keeps those cards current. The cover must be
  active and hold `project.edit`. If the cover is paused or deactivated when
  a reminder is due, nobody is reminded, and the chase digest catches it.
- **The chase digest shows it**: "lead's reminders paused until …, cover …",
  and so does the card.
- **A date is required, at most 60 days out** (the limit is this plan's
  choice). Reminders resume the day after. Someone away for longer should
  hand the card to a new lead. Setting or clearing a pause is audited.
- **Email preferences still apply.** `project` is a notification type like any
  other, so a person can untick its email on their profile. That is a
  permanent opt-out of every board email, and their missed weeks still count.
  Say so next to the checkbox.

**What is built: all of it.** The reminder job honours
`remindersPausedUntil` and `remindersCoverId` and follows every rule above,
and since 16 Dec each person sets them on their profile page ("Project Board
Reminders", shown to anyone with `project.view`) through
`/api/profile/reminders`, which enforces the date window on the workspace's
clock, the cover rule and the audit row. The chase digest names the pause,
and so do the card and the drawer's Lead line: the board GET returns
`leadRemindersPaused` per card from `leadPausesOf`, which uses the job's own
`remindersPaused` rule on the workspace's clock. The card shows it only while
the pause belongs to its current lead, and not on a finished card.

### 5.6 Dry run, and switching reporting on

The first real run of the cron should not be the first time anyone sees what
it sends.

- **`?dryRun=1`** on the cron route (still behind `CRON_SECRET`) returns, as
  JSON, every notice it would send now: the kind, who it goes to by name, the
  title, the one-line message and the email's lists. It claims nothing and
  sends nothing. `&at=<ISO timestamp>` asks about another moment ("what goes
  out Monday at 09:00?"). `at` is refused on a real run, so the job can't be
  told what time it is and made to resend last week.
- **A dry run includes workspaces whose reporting is still off**, shown as if
  it were switched on at this moment. That is how the recipients are checked
  before reporting is turned on.
- **Reporting is off until someone switches it on.** A tenant with no
  `project_settings` row, or `reportingEnabled = false`, gets a board with no
  scheduled emails. This also keeps the E2E test workspace, which shares the
  database, from being emailed.
- **Settings are entered on `/admin/projects`** (built 15 Dec), not by SQL.
  The first save creates the workspace's row. Switching reporting on there
  stamps `reportingSince`; saving again while it is on leaves the stamp
  alone, and off-then-on restarts it. The route refuses to switch on without
  a timezone, and refuses a recipient who is not an active member holding
  `project.view`. The SQL templates at the bottom of migrations 066 and 067
  still work and are now only a fallback.

---

## 6. Phases

### Phase 1, part A: the launch minimum

Everything the reporting rule needs, and nothing else. In build order:

- [x] Migration 066 written (all Phase 1 tables), with the new tables in
      `rls-probe.mjs` and `tenant-db.ts`. Run twice against a throwaway local
      PostgreSQL 15 with stub tables: valid, idempotent, and every constraint
      behaves (2026-12-14)
- [x] Migration 066 pasted by the owner and verified against the live
      database (2026-12-14): all ten tables present with their columns, five
      stages in each workspace, the two new columns on `tenant_users`, and
      `npm run probe:rls` reports all 56 tables denied, none absent
- [x] Shared constants in `src/lib/projects.ts`, with a test that keeps them
      identical to the CHECKs and the seed in 066 (2026-12-14)
- [x] Permissions + `PERMISSION_INFO` + `DEFAULT_ROLES`, landed with the
      routes that enforce them. `lint:conventions` refuses a permission no
      server code reads, so the two cannot be split (2026-12-14)
- [x] Default stages seeded for new tenants in `tenants/route.ts`, after 066
      was confirmed live (2026-12-14)
- [x] `src/lib/project-store.ts`: loaders and the three write functions;
      `src/lib/project-reminders.ts`: which deadline an update counts toward,
      a new card's grace, in the workspace's timezone (2026-12-14)
- [x] Project routes: create, edit, archive and restore, stage (with approver
      and their notification), contributors, people (2026-12-14)
- [x] Product line and stage routes (2026-12-14)
- [x] Weekly update routes: post, list, and the author's correction before
      the deadline. No delete route exists (2026-12-14)
- [x] Slip and Blocked alerts, sent by the write functions (2026-12-14)
- [x] The two failure paths that only log (a lost history row, a stale
      contributor row) go through `log.error` with the tenant, user and
      project (2026-12-14)
- [x] The `/admin/projects` page for product lines and stages: add, rename,
      recolour, reorder, exit criteria, "finished" flag, archive. Sidebar
      entry under Admin, gated on `project.configure` (2026-12-15). The
      entry is called "Board Setup": as "Project Board" it read as
      the board itself, which is "Projects" at the top of the menu
- [x] A colour of the workspace's own for a product line or a stage, beside
      the named ones: a picker and a hex field in the dialog (2026-12-15)
- [x] Board page, card, drawer with history, "Move to…" with the "Approved
      by" prompt, create and edit, archive and restore, loading / error /
      empty states. Sidebar entry in the top group, gated on `project.view`
      (2026-12-15)
- [x] Weekly update form and past updates; "Update overdue" on the card,
      from the reminder's own rule (2026-12-15)
- [x] The cron: reminder, chase digest, escalation, weekly digest, dry run,
      with an hourly entry in `vercel.json`. Reads the reminder pause too
      (2026-12-14)
- [x] Migration 067 written (`reportingSince`), run twice against a throwaway
      local PostgreSQL 15 (2026-12-14)
- [x] Migration 067 pasted by the owner and verified against the live
      database (2026-12-15): `project_settings.reportingSince` is there,
      `timestamp with time zone`, nullable; the table has 22 columns and no
      rows yet

**The board is visible on `main` from 15 Dec** to everyone who holds
`project.view`, with reporting switched off: no reminders, no "Update
overdue", and the slip and Blocked alerts go to nobody until someone is put
on the same-day alert list on the settings page.

**Seen rendered, but not yet clicked through signed in.** The pages are
covered by rendered tests (columns and order, the overdue mark, a refused
move put back, the stage prompt, the deep link, the read-only view, the
settings lists, the reporting form). Since 15 Dec the board and the settings
page have also been looked at as screenshots, in light and dark, from a
local server fed fixture data (see "Looking at a page without signing in"
below). That shows layout; it does not exercise the real routes or a real
session. Nobody has clicked through the pages signed in. Do that before the
how-to session: create a card, move it, post an update, open it from a
notification link.

**Looking at a page without signing in.** The layout faults the owner
reported on 15 Dec (the settings page used half the width, time fields cut
off "AM/PM", each list of people hid half of them behind a scroll, avatars
covered each other's initials) were invisible to the rendered tests, which
have no layout. What found them: a throwaway worktree with a page under
`src/app/share/` (a path the proxy leaves public) that renders the client
view with fixture props, `next dev --webpack` (Turbopack refuses a
`node_modules` junction that leaves the project root), placeholder Supabase
settings so nothing can reach the live database, and a Playwright script
that answers the view's fetches and saves full-page screenshots. None of
that is committed. If it is needed often it should become a real, dev-only
route; until then, do not sign off a layout from tests alone.

**Known gaps in the launch minimum**, none of which block the rule:

- An archived card can be restored only from a link to it (a notification,
  or `/projects?project=<id>`). "Show archived" comes with the toolbar.

### Asked for on 15 Dec, after the owner first used the board

- [x] A product line with no project in it takes no room on the board
      (2026-12-15)
- [x] The settings page uses the full width, cuts nothing short and shows
      everyone on every reporting list at once (2026-12-15)
- [x] Migration 068, project types: written and run four times on a local
      PostgreSQL 15, then pasted by the owner and read back from the live
      database (2026-12-15): each of the three workspaces has one type,
      "Product development", holding its five stages; no stage is without a
      type; `npm run probe:rls` denies `project_types` to an anonymous
      caller.
- [x] Project types in the app (1.11): `/api/project-types` and
      `/api/project-types/[id]`, a stage added to a type, the approver asked
      for only where the type wants one, the settings page's "Project types"
      section, and on the board the type on a card, "Change type" in its
      menu and a type on the new-project form (2026-12-15). Went out only
      once 068 was live; `project_types` is in `scripts/rls-probe.mjs` and
      in `TENANT_SCOPED_TABLES`.
- [x] Everyone in the owner's workspace sees the board (section 8): the
      owner ran the statement, and the roles read back as expected
      (2026-12-15).

### Phase 1, part B: after launch, in this order

Each ships when ready. None of them blocks the reporting rule.

- [ ] Comments with @mentions (shared thread extracted first, in its own
      commit; the mentions filter)
- [x] `/api/project-settings` and the reporting settings form on
      `/admin/projects` (2026-12-15, brought forward once 067 was live)
- [x] "Correct this update" on your own update, before its deadline: a
      "Correct" button on the update in the drawer, offered where the card's
      GET marks it `correctable` (the PATCH route's own rule) (2026-12-15)
- [x] Reminder pause on the profile page (5.5), with `/api/profile/reminders`
      (2026-12-16), and the "reminders paused" mark on the card (2026-12-16)
- [ ] Attachments
- [ ] Toolbar filters

### Dates and the fallback

- Build starts Fri 18 Dec 2026. There are about ten working days before
  4 Jan, across Christmas and New Year, and the migration needs the owner to
  paste it.
- **Target:** part A live, with a dry run checked, by **Thu 31 Dec**.
- **Fallback (this plan's proposal, for the owner to confirm):** if part A
  isn't live and checked by 31 Dec, the rule starts **Mon 11 Jan** and
  every later date moves a week with it. Status emails simply continue
  until the board is real. Decide on 31 Dec, not on 4 Jan.

### Launch checklist (not code)

- Migrations 066 and 067 pasted and verified. (Done: 066 on 2026-12-14,
  067 on 2026-12-15.)
- `CRON_SECRET` is set in Vercel. Without it the reminder job refuses every
  call, its own included.
- Product lines and stage exit criteria entered on the settings page
  (section 8).
- Accounts exist for every lead and contributor.
- Reporting settings are saved on the settings page (timezone, schedule,
  the four lists), with reporting still off.
- The first cards are created (section 8).
- A dry run for "Monday 09:00" and "Tuesday 09:00" shows the right people:
  the "Preview" section under the reporting settings, which asks
  `/api/project-settings/preview` (built 16 Dec; no cron secret needed, and
  it works with reporting off).
- Reporting switched on from the settings page, which stamps
  `reportingSince`.
- The how-to session happens before Wed 6 Jan.
- Anas pauses their own reminders on their profile page and names Raul as cover
  (the pause shipped 16 Dec), rather than Raul being made the lead.
- **Li has no account** (1.10).

### Phase 2

- [ ] Outside access: the three prerequisites in 1.10
- [ ] Live updates done properly, for the change log and the board together (1.9)
- [ ] `project_links` (own migration), a "Linked records" drawer section, and
      open-ECO / pending-release counts on the card
- [ ] Group-by-stage toggle (query-string state via `replaceState`)
- [ ] Optional `productLineId` on parts / files, if asked for

### Phase 3 — only on request

Drag-and-drop with manual order (1.7), enforced stage sign-off (1.3), a
dateless Sales view, swimlanes, saved boards, project templates, custom
fields on projects, quiet hours for all email (5.3).

**Out of scope entirely:** checklists, labels, time tracking, Gantt charts,
dependencies.

---

## 7. Tests

- **Routes** (mocked Supabase, as `src/app/api/change-log/*.test.ts`): tenant
  scoping on every route; 403 without the permission; idempotent create
  (pre-check hit and the `23505` race); create rejects a missing name, line,
  stage, lead or target date; a lead, contributor or approver without
  `project.view` is refused; stage change requires `approvedById`, writes
  `project_changes` and notifies the approver unless they made the change;
  409 when archiving an in-use line or stage; no DELETE handler on updates.
- **Write functions** (`src/lib/project-store.ts`): a target-date change without a
  reason is refused from both the PATCH and the update form; before the first
  update a correction moves the baseline, needs no reason and alerts nobody;
  a later date after that alerts `alertUserIds` once and not the person who
  changed it; setting Blocked writes a history row and alerts; setting the
  same health twice writes nothing.
- **Schedule** (`src/lib/project-reminders.ts`, pure, given "now", settings,
  people, projects and updates):
  - `dueFor` at exactly the deadline and a minute after it;
  - a new card's grace period, and a reactivated card's;
  - one missed week reaches the lead's reminder and the chase digest, and
    never the escalation or the weekly digest;
  - two in a row escalate once, and a third and fourth don't;
  - a late Monday update removes the card from the reminder and the chase;
  - one reminder email per lead, listing all their cards;
  - a card with no lead, or a deactivated lead, appears in the chase digest;
  - done and archived projects are skipped;
  - nothing scheduled is sent outside work hours or at a weekend, and a
    missed slot is sent at the next run inside them;
  - a tenant with reporting off, or with no settings row, gets nothing;
  - Phoenix has no DST, so also test a tenant timezone that does.
- **Cron route**: two overlapping runs send once; `dryRun` claims and sends
  nothing; a failed send after the claim is not retried.
- **Mentions** (with comments): a mentioned user without `project.view` is
  not notified and gets no `comment_mentions` row; existing callers that
  pass no filter behave as before.
- **Pause** (when built): pauses the lead reminder only; the cover gets it;
  a paused cover means nobody does; misses still count and escalate; more
  than 60 days is refused; a person can set only their own.
- **Board**: a "Move to…" failure restores only that card; sorting by stage,
  then date, then name.
- **E2E** (`e2e/`): create a card → add a contributor → change stage with an
  approver → post a weekly update → move the target date with a reason → the
  alert recipient sees the notification.

---

## 8. This tenant's setup (approved by the owner, 2026-12-14)

Approved in pace-management (tasks #72, #115–#125) and in the owner's
reporting requirement of 14 Dec. All of this is entered on the settings page
or by the owner. None of it is in code or in the migration.

**Product lines (columns), in order:**

1. **Cutting**: MEGA, PICO, and their accessories (R-TANK, vises, QC clamps).
2. **Mounting**: TP presses, TeraVAC, TeraVAC Pro, TeraCOMP, TeraUV, and TP75
   dies.
3. **Grinding & Polishing**: NANO, FEMTO, GIGA, PENTA, ATTO, RC, ZETA.
4. **Instruments**: OMEGA hardness testers, microscopes and imaging.
5. **Consumables**: consumables only.
6. **All products**: work that spans families, such as the warranty
   factory-test list and the NetSuite equipment BOMs.

"Sourced" and "Accessory" are card tags, not columns. An accessory goes under
its machine's family with the Accessory tag.

**Built vs sourced.** Built: all MEGA, PICO-155P/S, TP-7100S/7500S/TANK, base
TeraVAC, NANO, FEMTO, GIGA, PENTA-5000A, ZETA, RC, R-TANK, TP75 dies, GS
bowls, QRC. Sourced: PICO-200/200S/200A, ATTO-1000S, TeraVAC Pro, TeraCOMP,
TeraUV, the Instruments line. Vises and QC clamps are probably bought in, not
confirmed. Legacy models: FEMTO-2500S and PENTA-5000 (replaced by the 5000A).

**Stages:** Concept → Design → Prototype → Testing → Launched. Exit criteria
carry the sign-off rule from 1.3: Raul approves every move, and Marc approves
the move to Launched. Launched means released to production, sales can quote
it, and its BOM is loaded in NetSuite.

**Reporting settings:** timezone America/Phoenix. Updates due Friday 12:00.
Work hours 08:00–17:00. Lead reminder Monday 09:00. Chase digest Tuesday 09:00
to Raul. Escalation after two missed deadlines in a row, to Marc. Slip and
Blocked alerts to Raul and Marc. Weekly digest Monday 09:00 to Raul, Marc and
Don.

**Who can see the board on the live workspace.** Owner, 15 Dec: everyone
in this workspace sees the board. As read from the database that day, Admin,
Manager, Engineer and the custom "PACE Engineer" role can see and edit it
(Manager and Admin can set it up), and the custom "Production Lead" role,
Sales, Sales Manager and the built-in Viewer cannot see it. Those four get
`project.view` (see, not edit) from one statement the owner runs in the SQL
editor, scoped to this workspace by its slug. It is a statement and not four
ticks on the Roles page because the app refuses edits to a built-in role.
**Run by the owner on 15 Dec** and read back from the database the same day:
every role in this workspace can see the board, those four see it without
being able to edit it, and no other workspace's roles changed. So anyone
here can now be named as a lead, a contributor or an approver, and can be
emailed about a card.

**People.** Accounts must exist before the how-to session.

| Person                                         | On the board                                                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Raul Graciano, VP of Engineering               | lead; approves every stage move; gets the chase digest, alerts and the weekly digest; leads the consultant's cards and writes their updates |
| Manuel Covarrubias, Director of Engineering MX | lead for Mexico-built work. For engineering he reports to Raul                                                                              |
| Anas Ba Shaaib, Mechanical Engineer            | lead; away in January, with Raul covering his cards (5.5)                                                                                   |
| Ramsay Reynolds, Engineering Technician        | lead                                                                                                                                        |
| Cristian Flores, Lead Technician               | contributor; leads test and inspection cards                                                                                                |
| Li, engineering consultant                     | **no account at launch** (1.10)                                                                                                             |
| Marc Salerno, President                        | approves the move to Launched; escalated to after two missed weeks on one card; gets alerts and the weekly digest                           |
| Don Zipperian, CTO                             | weekly digest only                                                                                                                          |

**First cards** (Raul and Manuel add the rest by Wed 6 Jan):

| Project                                                                                     | Column       | Lead     | With                  |
| ------------------------------------------------------------------------------------------- | ------------ | -------- | --------------------- |
| MEGA cutting-arm redesign and vibration fix                                                 | Cutting      | Manuel   |                       |
| T400 arm solution for the BlueOval T400S and All Part Products T400A orders                 | Cutting      | Manuel   | Raul                  |
| Timken T400S inspection and root cause after its return                                     | Cutting      | Cristian | Raul                  |
| Warranty factory-test list, per machine                                                     | All products | Raul     | Don (wrote the draft) |
| B&D MEGA T300A X-table, firm ship date 15 Mar                                               | Cutting      | Manuel   |                       |
| NetSuite equipment BOMs: 25 machines (the 23 on the list plus base TeraVAC and PENTA-5000A) | All products | Raul     |                       |

**Dates:** build starts Fri 18 Dec 2026 · rule starts Mon 4 Jan 2027 · all
projects on the board by Wed 6 Jan · status emails continue through 15 Jan
and stop Mon 18 Jan · fallback in section 6. After that, project status lives
only on the board. Urgent customer problems still come by phone or email, and
get logged on the card the same day. That's a working rule, not a feature.

**This plan's choices that the owner should confirm:**

1. The last stage is called "Launched" instead of "Released" (1.2).
2. A new card's first deadline is at least 2 days after it's created, and its
   target date can be corrected freely until its first update (1.2, 5.2).
3. The fallback: decide on 31 Dec whether the rule starts 4 Jan or 11 Jan
   (section 6).
4. A reminder pause lasts at most 60 days, and pauses lead reminders only
   (5.5).
5. Li has no account until the three prerequisites in 1.10 are met.

---

## 9. Technical questions still open

The 14 Dec review is folded in above. It verified these against the code, so
they don't need re-deriving: the read-route findings in 1.10; `notify()`
sending email right after the action; the claim-then-send pattern in
`approval-reminders`; hard deletion of users; `tenants` having no timezone;
`audit_logs.action` and `entityType` being free text; the admin gate
behaviour in section 3.

These are still open. Settle each one when the build reaches it, and write
the answer back into the section it belongs to:

**Reporting logic** (settled 2026-12-14, when the cron was built)

- **`dueFor`, `firstDueFor` and "two in a row"**: tested at the edges in
  `project-reminders.test.ts`. An update at exactly the deadline is on time.
  A reactivated card gets a new first deadline. A tenant that moves its
  deadline to another weekday keeps its earlier updates, because a deadline
  is met by any update counted toward the week that ends on it.
- **The cron**: hourly, a pure planner, claim before send, no retry after a
  failed send, catch-up within the week. The claim's key is (tenant, kind,
  date, recipient). Local times are worked out from calendar dates, so a
  clock change does not move a deadline; a tenant timezone with DST is
  covered by a test.
- **Digest emails**: no sibling sender was needed. `notify()` and
  `sendNotificationEmail` take optional sections, which only the email
  template renders.
- **Still open: `reportingSince` needs the settings route to set it.** Until
  the reporting settings form exists (part B), it is set by hand with the
  statement in migration 067. The form must set it on every false → true
  change, and must refuse recipients who don't hold `project.view`.

**Data model**

- **One `project_changes` table for three kinds of history**, with text
  `fromValue` / `toValue`, versus three typed tables.
- **`leadId` as a nullable column with SET NULL**, versus blocking the
  removal of a user who leads cards.
- **Every Phase 1 table in one migration**, including tables for features
  built after launch.
- **The permission backfill rule** (section 3) and the admin hub's
  edge for custom roles.

**Shared code this plan changes**

- **`processMentions` gains an eligible-users filter** (section 3). It is
  used by approvals, check-ins and the change log.
- **The comment thread extraction** (4.3).
- **`tenants/route.ts` seeds default stages** (section 2).

**Scope and schedule**

- **Does part A fit** in ten working days, and is anything in it that could
  move to part B? Is the fallback rule clear enough to act on?
- **1.10's prerequisites**: how much work is enforcing `file.view` on every
  read route and page, and is `project.view_own` the right shape for "only my
  cards"?
- **1.9, live updates.** Prove with two browsers whether the change log's
  subscription delivers anything under deny-all RLS. Track it separately, and
  don't fix it inside this build.
