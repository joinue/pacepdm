# Timezones — a clock for each person, a clock for the workspace

**Started:** 2026-12-17 · **Last updated:** 2026-12-17 · **Status:** Stages 1–3 built; migration 090 to paste; Stage 4 waits for an email with a moment in it

<!-- plan-metrics
utc-today-reads: 0
timezone-module: 1-->

> These numbers are verified by `npm run lint:plans`, which recomputes them
> from the codebase and fails the build if this plan has drifted.

## Why

PACE has no idea what time it is for the person reading. Three different
answers are in use today:

| Where                                                                                                     | Whose clock                                      | What goes wrong                                                                                                                         |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Server code that needs "today" (`utc-today-reads`: Home's due projects, parts export and vault zip names) | **UTC**                                          | In Arizona, "today" turns into tomorrow at 5 pm. A project due today reads "1 day late" all evening.                                    |
| On-screen dates (`FormattedDate`, `feed-format.ts`, `local-date.ts`)                                      | **The browser's**                                | Correct zone, but the server cannot know it, so `FormattedDate` renders an empty span until the page hydrates: every date pops in late. |
| Project reporting (`project_settings.timezone`)                                                           | **One zone the admin picked, for projects only** | Right for that feature, but nothing else can use it, and `tenants` has no zone of its own (project-board.md 5.3).                       |

The owner's ask (2026-12-17): people set their timezone and PACE always uses
it; a workspace may have one too.

## The rules

1. **A moment is shown on the reader's clock.** `createdAt`, a checkout, a
   decision: the same moment, written in each reader's own zone. The day a
   moment falls on ("Today", "Yesterday" in a feed) is the reader's day.
2. **A calendar date has no timezone.** A target date, an effectivity date or
   a pause-until date is "20 December", not a moment. It is never converted
   and never passed through a zone-aware formatter.
3. **Whether a shared record's date is today, late or soon is decided on the
   workspace's today.** Everyone looking at a project, and every email about
   it, must agree. The code already works this way: the weekly digest takes
   today from the workspace's zone (`project-notices.ts`), and so does the
   reminder pause (`api/profile/reminders`). Judging it on each reader's own
   today would let Home say "due today" while the digest says "late".
4. **A schedule belongs to the workspace.** "Updates are due Friday 12:00" is
   the workspace's clock, the same for everyone in it.
5. **A date a person types that becomes a moment is that day on their own
   clock.** The audit log's date range and a folder-access expiry are the
   typist's day, turned into a moment with `zonedInstant`. Once stored it is a
   moment like any other (rule 1).
6. **The reader's zone is resolved once per request, on the server**, and the
   same answer is handed to the browser, so a date can render with the page.
   The one exception is the first page a brand-new browser ever loads, before
   the cookie exists.

## Whose timezone

**The reader's zone**, first one that is set and valid:

| #   | Source                                          | Set by                                                                   |
| --- | ----------------------------------------------- | ------------------------------------------------------------------------ |
| 1   | **The person's choice**, `preferences.timezone` | Settings → Profile → Timezone. "Automatic" (the default) stores nothing. |
| 2   | **This browser's zone**, the `pace-tz` cookie   | The app, silently (Stage 1).                                             |
| 3   | **The workspace's zone**                        | See below.                                                               |
| 4   | **UTC**                                         | Nothing else is known.                                                   |

**The workspace's zone**, first one that is set and valid:

| #   | Source                      | Notes                                                                                                                                        |
| --- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `tenants.settings.timezone` | The one place it is set from Stage 3 on.                                                                                                     |
| 2   | `project_settings.timezone` | Where it lives today. Read as a fallback until the copy migration is confirmed live, then dropped.                                           |
| 3   | none                        | "The workspace's today" then falls back to the reader's today. Reporting cannot be on without a zone, so there is no email to disagree with. |

**Where the person's choice lives.** `tenant_users.preferences` is per
membership, not per login. Someone in two workspaces sets it in each. It is
the store the profile page already writes (`PATCH /api/profile/preferences`)
and needs no migration. Revisit only if it annoys someone.

**One workspace zone, and no migration needed to start.** Two zones that can
disagree would be a bug waiting to happen, so the workspace zone replaces the
project-only one. Because the old column is read as a fallback, nothing
depends on when a migration is pasted: reporting keeps its schedule from the
first deploy to the last.

## Three traps, found on review

- **A workspace settings save replaces the whole settings object** and keeps
  only allow-listed keys (`SETTINGS_KEYS` and `KEPT_KEYS` in
  `api/settings/route.ts`; its comments record this wiping `emailReplyTo`).
  `timezone` must be in `KEPT_KEYS` **before anything writes it**, or the next
  unrelated save deletes the zone and reporting stops with "No timezone is
  set". That is Stage 1, not Stage 3.
- **Never validate a zone against `Intl.supportedValuesOf("timeZone")`.**
  Measured on Node 22 (ICU 78): that list lacks `Asia/Kolkata`, `Europe/Kyiv`,
  `Asia/Ho_Chi_Minh`, `America/Argentina/Buenos_Aires` and `UTC`, all of which
  `Intl.DateTimeFormat` accepts and some browsers report. The existing
  `isTimeZone` (construct a formatter, catch the throw) accepts them. The list
  is for filling the picker, nothing else.
- **A calendar date run through the moment formatter shows the day before**
  west of UTC. ECO effectivity is stored as UTC midnight and read back in UTC
  on purpose (`ecos/effectivity.ts`). Classify before converting; the table in
  Stage 2 does it for every date call there is today.

## What changes, in order

### Stage 1 — one toolkit, and the server knows both clocks

**Built 2026-12-17.** No settings page yet; after this stage "today" is right
everywhere. What landed, and where it differs from the bullets below:

- `src/lib/timezone.ts` holds the moved helpers and their tests
  (`timezone.test.ts`); `project-reminders.ts` imports them.
- The server helpers are in **`src/lib/timezone-server.ts`**, not `auth.ts`:
  `workspaceTimeZone()`, `readerTimeZone()`, and the two a caller usually
  wants, `workspaceToday()` and `readerToday()`.
- `preferences.timezone` is read (an unknown zone reads as Automatic); nothing
  writes it until Stage 3.
- The cookie writer is `components/providers/time-zone-cookie.tsx`.
- `loadNeedsYou` takes `{ now, today }`: the loader reads no clock of its own
  for dates. A route test that reaches `readerToday()` mocks
  `@/lib/timezone-server`, since `cookies()` needs a real request.

- **`src/lib/timezone.ts`, by moving what exists.** `isTimeZone`,
  `localMoment`, `addDays` and `zonedInstant` are already written and tested
  in `project-reminders.ts`, used by four other files. Move them and their
  tests; do not write a second copy. Add beside them:
  - `todayIn(zone, now?)`: `YYYY-MM-DD` on that zone's calendar.
  - `daysBetween(from, to)`: whole days between two calendar dates. No zone.
  - `resolveTimeZone({ preference, cookie, workspace })`: the reader's order
    above, returning the zone and which source it came from.
  - `formatInstant(iso, zone, locale, variant)`: the one moment formatter.

  Plain and client-safe: no server imports.

- **Two server helpers in `src/lib/auth.ts`**, each `cache()`-wrapped on top
  of the cached resolver, so they cost nothing extra and work in server
  components and route handlers alike (both resolvers share `loadTenantUser`):
  - `readerTimeZone()`: preference, cookie, workspace, UTC.
  - `workspaceTimeZone()`: `tenants.settings.timezone`, which arrives with the
    member row, else one small read of `project_settings.timezone`, else null.
- **`timezone` joins `KEPT_KEYS`** in `api/settings/route.ts`.
- **The cookie writer, in the root layout.** A client component that compares
  the browser's zone to `pace-tz` and writes the cookie when they differ (a
  year, `SameSite=Lax`, not `HttpOnly`: the browser is its source). It only
  writes; it never refreshes. In the root layout it runs on the login and
  sign-up pages, so the cookie exists before the first dashboard request. It
  does not make the static help pages dynamic, because nothing on the server
  reads the cookie there.
- **Replace the UTC "today"s** (`utc-today-reads` goes to 0):
  - Home's due projects: late and due-soon from
    `daysBetween(workspaceToday, targetDate)` (rule 3).
  - The parts export and vault zip file names: the reader's today.

  Leave `projects.ts` (a date-validity round trip) and `addDays` (calendar
  arithmetic) alone; neither reads a clock.

- **Tests name their zones.** The suite does not pin one: this machine runs
  in Phoenix and CI in UTC, so a zone bug can pass in one and fail in the
  other. Every timezone test passes the zone and `now` explicitly. Cover a
  zone on the day its clocks change, one ahead of UTC (Auckland) and two
  behind (Phoenix, Honolulu), 23:30 local on the day UTC has already rolled
  over, an alias (`Asia/Kolkata`), and a stored zone that is not valid falling
  through to the next source.

### Stage 2 — dates render with the page

**Built 2026-12-17.** `components/providers/time-zone-provider.tsx` (the
provider and `useClock()`); the locale is `requestLocale()` in
`timezone-server.ts`. Beyond the bullets below, the notifications page's
"Today / Yesterday / this week / month" groups moved to the reader's clock
too (`dateBucket`). `local-date.ts` and `feed-format.ts` take a zone and fall
back to the machine's when none is given, so pages outside the dashboard and
existing tests are unchanged. Still to check by hand: Safari and Firefox.

- **`TimeZoneProvider` in the dashboard layout**, with the zone, its source
  and the locale. The locale is the first usable tag of `Accept-Language`,
  resolved once beside the zone.
- **One refresh, and never a loop.** After mount the provider refreshes the
  route once only if all three hold: the source is not the person's choice;
  the `pace-tz` cookie now holds the browser's zone; and that zone differs
  from the one the server used. Someone who chose Phoenix and is sitting in
  New York never matches the first test, so they are never refreshed. (The
  first draft compared the browser to the server's zone and would have
  refreshed that person on every page.)
- **`FormattedDate`** formats with the provider's zone and locale and renders
  on the server. **With no provider it behaves as today** (empty until
  mounted, then the browser's zone): that covers the platform admin area and
  the public share viewer, whose reader is anonymous and whose browser zone
  is the right answer.
- **Put `suppressHydrationWarning` on the date's span.** Node and each
  browser carry their own formatting data, so the same zone and locale can
  differ by a character. Check Safari and Firefox before calling the stage
  done.
- **`feed-format.ts` and `local-date.ts` take a zone** instead of reading the
  machine's. Their callers get it from the provider.
- **Typed dates become moments with `zonedInstant`, in the reader's zone**
  (rule 5): the audit log's two range inputs and the folder-access expiry.
  Today they use the browser's zone, which is wrong only for someone whose
  chosen zone differs from it.
- **Every date call outside `FormattedDate`, classified.** (The first draft
  said eleven; six of those format numbers.)

  | Call                                          | It is                         | Do                                     |
  | --------------------------------------------- | ----------------------------- | -------------------------------------- |
  | `notifications-view.tsx` month headings       | a moment                      | `formatInstant` with the reader's zone |
  | `folder-access-dialog.tsx` expiry             | a moment                      | `formatInstant` with the reader's zone |
  | `ecos/effectivity.ts` "From 20 Dec"           | a calendar date, UTC midnight | leave                                  |
  | `reminder-pause-card.tsx` pause date          | a calendar date               | leave                                  |
  | `reporting-preview.tsx` preview date and time | the workspace's wall clock    | leave                                  |

### Stage 3 — the settings

**Built 2026-12-17.** As below, with these specifics:

- The shared field is `components/timezone/time-zone-input.tsx`; the profile
  card is `settings/profile/components/time-zone-card.tsx`.
- `onWorkspaceClock(row, tenantSettings)` in `timezone.ts` puts a reporting
  row on the workspace's zone. The board settings, the preview route and the
  reminder job all go through it. It gives a workspace with a zone and no
  reporting row a clock too: without that, the first "switch on" in such a
  workspace was refused (caught by the route tests).
- The reporting form never saves a zone of its own; the zone it shows is the
  effective one (workspace, else reporting's old one). Someone with
  `admin.settings` gets the picker there, and Save writes the workspace zone
  first through `PUT /api/settings/timezone` (which changes that key alone;
  `PUT /api/settings` replaces the whole object). Everyone else sees it
  read-only with a link to Admin → Settings.
- Admin → Settings shows the effective zone, so saving that page once also
  moves an old reporting zone across.
- **Migration 090** (`migration-090-workspace-timezone.sql`) copies
  reporting's zone into the workspace settings where they have none.
  Test-run on local Postgres 15, twice. Not needed for anything to work.
  After it is pasted and the live schema shows every reporting zone copied,
  remove the `project_settings.timezone` fallback in `workspaceTimeZone()` and
  `onWorkspaceClock`.
- The open question about `project.configure` without `admin.settings` was
  settled as leaned: the reporting page says an admin sets the zone.

- **Profile → Timezone.** "Automatic (currently America/Phoenix)" or a zone
  from a searchable list, with the current time beside each. The list is
  `Intl.supportedValuesOf("timeZone")` plus the browser's own zone when it is
  not in it. Saved to `preferences.timezone`; the route checks it with
  `isTimeZone`.
- **Admin → Settings → Timezone**, behind `admin.settings`. `timezone` moves
  from `KEPT_KEYS` to `SETTINGS_KEYS`, checked with `isTimeZone`, with a label
  in `settings-changes.ts` so the audit row says what changed. Its help text
  says what it is for: schedules, what counts as late, and the default for
  anyone whose browser has not told us.
- **A new workspace takes its creator's browser zone** from the cookie when it
  is created (`api/tenants/route.ts`), so new workspaces never lack one.
- **Project reporting reads the workspace zone.** Its page shows the zone and
  links to workspace settings; its own field goes. Reporting still cannot be
  switched on without one.
- **The copy migration**, idempotent: for each tenant whose
  `settings.timezone` is empty, set it from `project_settings.timezone`.
  Remove the fallback read only after the live schema is introspected and
  shows the copy landed (AGENTS.md, migrations are hand-applied). The old
  column stays, unread, for a later cleanup.
- **Help:** a "Timezones" article under Your account; update the project
  reporting article, which says to choose a timezone on the reporting page.

### Stage 4 — email

Project notices already carry calendar dates ("Fri 8 Jan", "15 Mar 2027").
Those are right as they are (rule 2). No email carries a moment today. When
one does, it is written in the **recipient's** zone without the cookie, since
an email has no browser: their choice, then the workspace's, then UTC with
the zone named. When a scheduled email is _sent_ stays the workspace's
business (rule 4).

## Decided

- **A person's choice always wins**, including over the browser.
- **"Automatic" is the default and stores nothing**, so a person who moves
  gets their new clock without touching settings.
- **One workspace zone**, replacing the project-only one.
- **"Late" is the workspace's call, not the reader's** (rule 3).
- **Exports keep UTC.** The audit log CSV writes ISO timestamps ending in `Z`.
  That is unambiguous and sorts correctly; a reader's local time in a file
  that gets forwarded is neither. File _names_ use the reader's today.
- **ECO effectivity is correct today** and is not touched.
- **No per-person schedules.** Quiet hours and per-person digest times belong
  to the email layer (project-board.md 5.3), not here.

## Open questions

- **Date format.** `Accept-Language` decides `12/17/2026` or `17/12/2026`. A
  person may want to choose that too (user-settings.md 6.3 parked it). Add it
  to Stage 3 only if asked.
