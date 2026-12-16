# Personal settings — what each person controls about their own account

**Started:** 2026-12-16 · **Last updated:** 2026-12-16 · **Status:** Stage 1
nearly done: the password change (3.1), the settings area (3.2) and name
editing (3.3) are live. **In-app muting (3.4) is built but not on `main`**: it
waits on migration 076 being pasted into Supabase, and is parked on a local
ref until then. Do not rebuild it; section 3.4 says how to land it. Reviewed
against the code on 16 Dec, which found the first version wrong in five places
and two of its designs unsafe; this version folds in the fixes. Section 6
records what was cut and why, so nobody re-proposes it without new
information.

<!-- plan-metrics
profile-routes: 5-->

> These numbers are verified by `npm run lint:plans`, which recomputes them
> from the codebase and fails the build if this plan has drifted. Stage 1 adds
> two routes under `src/app/api/profile/`, so building it forces this plan to
> be updated.

Admins have `/admin/settings` for the workspace. A person has only `/profile`:
one long page that mixes identity, notifications and security, and leaves out
things people expect to control. This plan turns it into a personal settings
area, fixes a live gap in how passwords are changed, and orders the rest.

---

## 1. Where things stand (verified against the code on 2026-12-16)

**The page.** `src/app/(dashboard)/settings/`, since 3.2: a layout with the
title and a section nav, and one segment each for Profile, Notifications and
Security. The account menu links to it as "Settings"; `/profile` and
`/settings` redirect to `/settings/profile`. Notification emails end with a
link to `/settings/notifications`.

**Identity.** The avatar card works. A person can change their own name
(3.3); email, role and workspace are shown read-only. **An admin still cannot
change someone else's name**: `PATCH /api/users/[userId]` accepts only
`isActive` and `roleId`. SSO sign-up infers the name once, at creation, and
never overwrites it afterwards.

**Notifications.** `tenant_users.emailPrefs` holds one boolean per type in
`NOTIFICATION_TYPES`, read by `src/lib/email/send.ts` as a plain truthiness
test (`if (!prefs[type])`). It governs email only; there is no way to quieten
a type in the app. Two facts any change here has to respect:

- **The email is sent off the in-app row.** `notify()` inserts the rows, then
  emails each one by its id, and `sendNotificationEmail` writes
  `emailSentAt`/`emailError` back onto that row. No row, no email.
- **The bell is driven by unread rows.** The badge, the per-type counts, the
  sidebar section counts and the per-record dots all count `isRead = false`.
  The approvals badge is separate: it counts `approval_decisions`, not
  notifications.

The workspace can turn all email off (`emailNotifications` in tenant
settings). `GET /api/settings` is readable by any member, so a personal page
can show that truthfully.

**Reminder pause.** `remindersPausedUntil` and `remindersCoverId` on
`tenant_users`, through `api/profile/reminders`. Project board only, shown to
people with `PROJECT_VIEW`.

**Password.** Changed through `POST /api/profile/password` since 3.1: the
current password is asked for, other devices are signed out, and there is an
audit row. `POST /api/auth/set-password` (reset and accept-invite) is
server-side and audits invite acceptance only, so a password set from an
emailed link is still not audited. The minimum length is one constant in
`src/lib/password.ts`.

**SSO.** There is no "SSO required" workspace rule. Login routes a person to
their identity provider when their email domain is mapped. The per-person
signal is `tenant_users.ssoProvisioned`. A password user who first signs in
through SSO gets a new auth identity and their member row is re-pointed at it,
so their old password no longer reaches the workspace.

**Sign-in.** Happens in the browser, straight to Supabase. The app records
nothing about it; there is no sign-in audit action.

**Approvals.** Assigned to **groups**, not people. Any current member of the
step's group can take any pending seat (membership is checked when deciding,
in `src/lib/approvals/decide.ts`). Most ECOs skip the workflow and take the
direct status path, where anyone holding the approve permission can sign. One
absent person blocks a step only if the group has one member or the step
needs everyone.

**One workspace per person.** Deliberate, and enforced in three places:
invite (by email and by account id), reactivation, and SSO sign-up ("an
existing row always wins"). A person can have inactive memberships elsewhere.

**Dates.** Every date on screen goes through the client-only `FormattedDate`
(27 files) or one of about a dozen direct calls, all in the browser's own
zone and locale. The server formats dates for a person only in emails, which
use the workspace clock.

**Theme.** `next-themes`, provided in the root layout (shared with login,
marketing and the share viewer, where there is no user) and applied from
`localStorage` before first paint.

---

## 2. Decisions

This plan's choices. The owner has approved the direction, not each line.

**2.1 New personal preferences go in one `tenant_users.preferences jsonb`
column.** One active workspace per person is a rule (section 1), so storing
per membership costs nothing. The resolver in `src/lib/auth.ts` selects `*`,
so this column rides along on every request for free. That is also the limit:
**only small scalar choices go in it.** Anything that grows (starred items,
saved views) gets its own table.

**2.2 `emailPrefs` is not touched.** Not its shape, not its column. Its
reader treats each value as true or false; changing a value to an object
would read as "on" and re-send email to people who opted out.

**2.3 New routes go beside the existing ones, under `src/app/api/profile/`.**
No move to `api/me`: the only callers are the profile page and its tests, so
a rename is churn. All are `withTenant` with no permission and no id in the
URL or body; the only row they can touch is the caller's own.

**2.4 The page becomes `/settings` with three sections**, each a route
segment under a shared layout that carries the `PageHeader` and a section
nav: `/settings/profile`, `/settings/notifications`, `/settings/security`.
Each is a thin server `page.tsx` with a view beside it, its own `loading.tsx`
shaped like the section, and a `preload` of what its view fetches on mount.
`/settings` and `/profile` redirect to `/settings/profile`. A fourth section
is added when there is something to put in it, not before.

**2.5 A change to your own account that others can see, or that affects
security, is audited**: name and password now; two-factor, email and away
status when they exist. Notification choices are not audited.

**2.6 A workspace rule is shown, never silently applied.** When the
workspace has email turned off, the email column says so and is disabled.

---

## 3. Stage 1 — build this

Four pieces. The first is independent and goes first.

### ~~3.1 Password change, done properly~~ Done 2026-12-16

`POST /api/profile/password` and the password card. The profile page is now a
thin server page with a view, and preloads what the view fetches.

What turned out differently from the proposal, and what is left:

- **The current password is checked by the app, not by a Supabase setting.**
  `checkPassword` in `src/lib/supabase/verify-password.ts` signs in on a
  throwaway client that keeps no session, then ends the session it opened. It
  must never use the cookie-bound server client: that would replace the
  caller's own session. The update then goes through the caller's session, so
  their browser stays signed in while every other device is signed out.
- **This guards the route, not the account.** A signed-in browser can still
  call Supabase directly and skip the check. Only the project's own "require
  current password when updating" setting refuses that. The route already
  sends `current_password`, so it works with the setting on or off. **Before
  turning it on, test reset-password and accept-invite on a preview**: those
  set a password for someone who has no current one, and how Supabase treats
  them under that setting is not verified. See section 7.
- **The minimum is 8** for a new password, in `src/lib/password.ts`
  (client-safe; `validation.ts` is server-only, so it could not live there).
  The Supabase project's own minimum should be raised to match, for the same
  reason as above.
- The card is replaced by one line for anyone with `ssoProvisioned`, and the
  route refuses them.

### ~~3.2 The settings area~~ Done 2026-12-16

Built as 2.4 describes. Worth knowing before touching it:

- **The section nav is the `Tabs` primitive with each tab rendered as a
  link** (`nativeButton={false}` and `render={<Link />}`), so it looks like
  every other segmented control and each section still has an address. The
  selected tab is read from the URL with `useSelectedLayoutSegment`; there is
  no state to keep in step.
- **The redirects are in `next.config.ts` and are temporary (307) on
  purpose.** A permanent one is cached by browsers for good.
- **A new section is a folder**: `page.tsx`, a `loading.tsx` shaped like it,
  its own `components/`, and an entry in `SETTINGS_SECTIONS`. What two
  sections share goes in `settings/components/`.
- The email footer link is built from the app URL in `send.ts`; with no app
  URL configured the footer names the place without linking to it.
- To look at it without signing in, the preview recipe works, but open it on
  `localhost`, not `127.0.0.1`: Next's dev server refuses its scripts to the
  latter and the page never hydrates, with nothing in the console to say so.

### ~~3.3 Edit your own name~~ Done 2026-12-16

`PATCH /api/profile` and the Account Details card. The name is tidied to one
line with single spaces (`tidyName` in `src/lib/person-name.ts`, shared by the
card and the route) before it is measured or compared, audited as
`user.name_change` with the old and new value, and followed by a
`router.refresh()` because the header reads the name from the server-rendered
layout. A route file may only export its handlers, so shared constants live in
`src/lib/`, not in `route.ts`.

### 3.4 Mute a notification type in the app — built, parked, waiting on migration 076

**Where the code is.** One commit, "You can mute a notification type in the
app", on the local ref `refs/wip/user-settings-mute` in the owner's checkout
(`git log -1 refs/wip/user-settings-mute`). It is not pushed, because it reads
and writes a column that does not exist until migration 076 is pasted.

**To land it:**

1. The owner pastes `supabase/migrations/migration-076-user-preferences.sql`
   into the Supabase SQL editor. It was run twice on a local PostgreSQL 15.
2. Confirm the column is live, by asking the database and not the migration
   file: with the parked commit checked out, `npm run probe:schema` no longer
   reports `tenant_users.preferences` as missing. On 2026-12-16 it was not
   live.
3. Rebase the ref onto `main`, mark this section done, run
   `npm run lint:plans -- --update`, run the full gate, push.

**What it does, as built:**

- `tenant_users.preferences` (jsonb, default `{}`), read everywhere through
  `readPreferences` in `src/lib/user-preferences.ts` (client-safe, defaults
  merged on read, unknown values dropped). First key:
  `mutedInApp: NotificationType[]`.
- `GET`/`PATCH /api/profile/preferences`. The PATCH merges over what is
  stored, so a key this build does not know survives a save.
- **A muted type is still written, already marked read.** `notify()` sets
  `isRead: true` for recipients who muted that type. The row keeps the email
  working, keeps the history on the notifications page, and never raises a
  badge, with no change to any count endpoint. The preferences ride on the
  read `notify()` already made of the recipients' member rows, so a mute costs
  no query.
- Every type can be muted, approvals included: the approvals badge and queue
  do not depend on notifications.
- The Notifications section shows one row per type with two boxes, "In app"
  and "Email", saved together to their two routes. When the workspace has
  email turned off (2.6) the email column says so and is disabled.
- A disabled `Checkbox` now looks disabled. The primitive styled `:disabled`,
  which its element never matches; it is `data-disabled` now. This also fixes
  the roles page, where an ungrantable permission looked tickable.

---

## 4. Stage 2 — two-factor sign-in (write its own plan first)

The most valuable thing after Stage 1 for a product that sells on its audit
trail, and too large to be a line item here. What the review established, for
whoever writes that plan:

- Enrolment and the sign-in challenge are client-side (sign-in happens in the
  browser). **Enforcement is not**: it belongs in the cached resolver in
  `src/lib/auth.ts`, reading the assurance level from the session token,
  which is a local decode and not a second network call. Pages and wrapped
  routes both go through that resolver, so one check covers both.
- SSO users are exempt; their identity provider owns the second factor.
- Supabase offers no recovery codes. The recovery path is an admin removing
  the factor with the service role, audited.
- A workspace setting to require it comes last, with a grace period, or
  everyone is locked out the morning it is switched on.

## 5. Later, each when someone asks for it

- **Away status.** Generalise the reminder pause to "away until a date", shown
  wherever people are picked and on the approval timeline. Open question:
  whether overdue-approval reminders should skip away members, and what
  happens when the whole group is away.
- **Change your own email.** The stored email is also how SSO adoption and
  the invite checks match people, and the confirmation link lands on
  `/auth/confirm`, which would have to update the member row. Needs its own
  design; not offered to SSO users.
- **Timezone**, when a digest or quiet hours needs one. See 6.3.
- **Notification digest and quiet hours.** New work: nothing batches
  notifications today except the two reminder jobs.
- **Follow or unfollow** a file, BOM or ECO.
- **My items**: my checkouts, my share links (share links are listed per
  record only), my pending approvals. Counts from count endpoints.
- **Starred items and saved views**, in their own tables (2.1).
- **Personal API tokens**, once a CAD plugin needs one.
- **An admin editing a member's name.** Belongs to the admin users page, not
  here; noted because nobody can do it today.

## 6. Cut, and why

**6.1 Approval delegation.** The first version routed an absent approver's
steps to a delegate. Approvals are not assigned to people (section 1), so
there is nothing to route. The case it was meant to solve already has an
answer: an admin adds a second member to the group, and that member can take
the pending seat. Revisit only if a tenant running single-member groups or
everyone-must-approve steps reports being stuck.

**6.2 Recent sign-ins.** There is no record to show, because sign-in never
passes through the app. It would need sign-in recorded server-side first.

**6.3 Timezone and date format in Stage 1.** The browser already renders
every on-screen date in the person's own zone and locale. A stored timezone
only changes emails, so it waits for a feature that sends timed email.

**6.4 Theme synced across devices.** The theme is applied before the page
knows who is signed in, so a stored value can only arrive after first paint
and flash. Light or dark is also a reasonable per-device choice.

**6.5 Moving `api/profile` to `api/me`, and five sections.** See 2.3 and 2.4.

---

## 7. Open before building

1. **Turn on "require current password" in the Supabase project?** It is
   what stops a signed-in browser changing the password by calling Supabase
   directly (3.1). Not yet done, because its effect on reset-password and
   accept-invite has to be tested on a preview first. Raise the project's
   minimum password length to 8 at the same time.
2. **Does a muted row, written as read, still appear in the bell's recent
   list?** It will. If that reads as noise, filter the bell's list by the
   person's muted types; the notifications page keeps showing them.
3. **"Settings" twice.** Admins will have "Settings" in the account menu and
   "Settings" inside Admin. If that confuses, the personal one becomes "My
   settings". Decide when it is on screen.
