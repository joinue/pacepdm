# Timezones — one zone per person, one per workspace, used everywhere

**Started:** 2026-12-17 · **Last updated:** 2026-12-17 · **Status:** proposal, checked against the code; nothing built

<!-- plan-metrics
utc-today-reads: 4
timezone-module: 0
-->

> These numbers are verified by `npm run lint:plans`, which recomputes them
> from the codebase and fails the build if this plan has drifted.

## Why

PACE has no idea what time it is for the person reading. Three different
answers are in use today:

| Where                                                                                                     | Whose clock                                      | What goes wrong                                                                                                                         |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Server code that needs "today" (`utc-today-reads`: Home's due projects, parts export and vault zip names) | **UTC**                                          | In Arizona, "today" turns into tomorrow at 5 pm. A project due today reads "1 day late" all evening.                                    |
| On-screen dates (`FormattedDate`, `feed-format.ts`, `local-date.ts`)                                      | **The browser's**                                | Correct zone, but the server cannot know it, so `FormattedDate` renders an empty span until the page hydrates: every date pops in late. |
| Project reporting's scheduled emails (`project_settings.timezone`)                                        | **One zone the admin picked, for projects only** | Right for that feature, but nothing else can use it, and `tenants` has no zone of its own (project-board.md 5.3).                       |

The owner's ask (2026-12-17): people set their timezone and PACE always uses
it; a workspace may have one too.

## The rules

1. **An instant is shown in the reader's timezone.** `createdAt`, a checkout,
   a decision: the same moment, written in each reader's own clock.
2. **A calendar date has no timezone.** A target date or an effectivity date
   is "20 December", not a moment. It is never converted. Whether it is today,
   past or soon is decided against **the reader's today**.
3. **A schedule belongs to the workspace.** "Updates are due Friday 12:00" and
   "send the digest Monday 09:00" are the workspace's clock, the same for
   everyone in it, whatever their own zone.
4. **The reader's timezone is resolved once per request, on the server**, and
   the same answer is given to the browser. Server and browser never disagree,
   so nothing has to wait for hydration to render a date.

## Whose timezone, in order

| #   | Source                                                | Set by                                                                                                                                                |
| --- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **The person's choice**, `preferences.timezone`       | Settings → Profile → Timezone. "Automatic" (the default) stores nothing.                                                                              |
| 2   | **This browser's zone**, a `pace-tz` cookie           | The app, silently: a small client component compares `Intl.DateTimeFormat().resolvedOptions().timeZone` to the cookie and writes it when they differ. |
| 3   | **The workspace's zone**, `tenants.settings.timezone` | Admin → Settings → Workspace → Timezone.                                                                                                              |
| 4   | **UTC**                                               | Nothing else is known: the first request from a new browser, before the cookie exists, in a workspace with no zone.                                   |

So "always use what the person set" holds, and a person who never opens
settings still gets their own clock from request two on. A traveller who wants
their home office's clock everywhere sets it once.

**Where the person's choice lives.** `tenant_users.preferences` is per
membership, not per login. Someone in two workspaces sets it in each. That is
the store the profile page already writes (`PATCH /api/profile/preferences`),
it needs no migration, and two-workspace people are rare. Revisit only if it
annoys someone.

**The workspace zone replaces `project_settings.timezone`.** Two zones that
can disagree would be a bug waiting to happen. Reporting reads the workspace
zone; its own field becomes the workspace field on the reporting settings
page. A migration copies each tenant's `project_settings.timezone` into
`tenants.settings.timezone` where the latter is empty, so no workspace's
schedule moves. The old column stays, unread, until a later cleanup.

## What changes, in order

### Stage 1 — the resolver and the clock (no visible change but correct dates)

- **`src/lib/timezone.ts`**, plain and client-safe:
  - `isTimeZone(value)`: a name `Intl` accepts (`Intl.supportedValuesOf("timeZone")`, plus `UTC`).
  - `resolveTimeZone({ preference, cookie, workspace })`: the order above, skipping anything invalid.
  - `todayIn(zone, now?)`: `YYYY-MM-DD` on that zone's wall calendar.
  - `daysUntil(date, zone, now?)`: whole days from the zone's today to a calendar date. Negative is past.
  - `formatInstant(iso, zone, locale, variant)`: `Intl.DateTimeFormat` with `timeZone` set. The one formatter.
- **The caller's zone on the server.** `getCurrentTenantUser()` (already
  `cache()`-wrapped) gains `timeZone`, resolved from the preference, the
  cookie and the workspace. No new database read: the member row and the
  tenant are already selected.
- **The cookie writer.** A client component in the dashboard layout, plus the
  share viewer. It writes `pace-tz` (a year, `SameSite=Lax`, not
  `HttpOnly`: the browser is its source) and calls `router.refresh()` only when
  the server rendered with a different zone, which happens once per new
  browser.
- **Replace the UTC "today"s.** Home's due projects use
  `daysUntil(targetDate, caller.timeZone)`. The parts export and the vault zip
  name use the caller's today. `utc-today-reads` goes to 0. Leave
  `project-reminders.ts` (it does date arithmetic on dates that are already in
  the workspace's zone) and `projects.ts` (a date-validity round trip) alone.
- **Tests** for `timezone.ts`: a zone with DST on the day it changes, a zone
  ahead of UTC (Auckland) and one behind (Phoenix, Honolulu), the 23:30
  local / next-day UTC case, an invalid stored zone falling through.

### Stage 2 — dates render on the server

- **`TimeZoneProvider`** in the dashboard layout and the share viewer, with
  the resolved zone and the locale. The locale comes from the request's
  `Accept-Language`, resolved once beside the zone, so server and browser
  format identically.
- **`FormattedDate`** formats with the provider's zone and locale and renders
  on the server. The empty span and `useHasMounted` go: dates are in the first
  paint, and the layout no longer shifts when they arrive.
- **`feed-format.ts`** (Updates and Issues: "Today", "Yesterday", the time on
  a post) and **`local-date.ts`** take the zone instead of using the
  browser's. Their callers read it from the provider.
- The other eleven `toLocale…String` calls in `src/app/(dashboard)` and
  `src/components` (audit log, parts, notifications, the data toolbar, folder
  access, …) move to `formatInstant`. Each one rendered on the server in UTC and then again in
  the browser; any of them could mismatch on hydration.

### Stage 3 — the settings

- **Profile → Timezone.** "Automatic (currently America/Phoenix)" or a zone
  picked from a searchable list grouped by region, with the current time in
  each, so "Arizona" finds Phoenix. Saved to `preferences.timezone`.
- **Admin → Settings → Workspace → Timezone.** The same picker. Its help text
  says what it is for: the workspace's schedules and emails, and the default
  for anyone whose browser has not told us. Saved to
  `tenants.settings.timezone`, behind `admin.settings` like the rest of that
  page.
- **Project reporting** shows the workspace zone, read-only, with a link to
  change it in workspace settings, plus the copying migration. Reporting
  stays switched off until a zone is set, as today.
- **Help:** a "Timezones" article under Your account (what each setting does,
  the order above); update the reporting article, which says the timezone is
  chosen on the reporting page.

### Stage 4 — email

Emails carry no dates today (`src/lib/email/templates.ts`). When one does, it
is written in the **recipient's** zone, by the same resolver, without the
cookie (an email has no browser): their choice, then the workspace's, then
UTC with the zone named. A scheduled email's _sending time_ stays the
workspace's (rule 3).

## Decided

- **A person's choice always wins**, including over the browser. That is the
  owner's ask.
- **"Automatic" is the default and stores nothing**, so a person who moves
  gets their new clock without touching settings.
- **One workspace zone**, replacing the project-only one. No per-feature
  zones.
- **Calendar dates are never converted.** Only "is it today, past or soon"
  depends on a zone, and it is the reader's.
- **No per-person schedules.** Quiet hours and per-person digest times are a
  feature of the email layer (project-board.md 5.3), not of this plan.

## Open questions

- **Locale vs timezone.** `Accept-Language` decides `12/17/2026` vs
  `17/12/2026`. A person may want to choose that too; user-settings.md 6.3
  parked "date format" with the timezone. Add it to Stage 3 only if asked.
- **The audit log and CSV exports** write timestamps. On screen they follow
  the reader. Should an export say its zone in a header, or write UTC with a
  `Z`? Lean: write the reader's zone and name it in the file.
- **`ecos/effectivity.ts`** turns a stored date back into `YYYY-MM-DD` through
  `toISOString`. Check in Stage 1 whether that value is a calendar date
  stored as midnight UTC (fine) or a local midnight (shifts a day west of
  UTC).
