# Two-factor sign-in — a code from your phone as well as your password

**Started:** 2026-12-16 · **Last updated:** 2026-12-16 · **Status:** Proposal,
nothing built, nothing approved yet. Split out of
[`user-settings.md`](user-settings.md) section 4. Checked on 16 Dec against
the code and against Supabase's own documentation and server source. Section
9 lists what could not be checked from here and has to be confirmed while
building.

<!-- plan-metrics
two-factor-routes: 0
-->

> These numbers are verified by `npm run lint:plans`, which recomputes them
> from the codebase and fails the build if this plan has drifted. Stage 1 adds
> routes with `two-factor` in their path, so building it forces this plan to
> be updated. Three of them sit under `src/app/api/profile/`, so
> `user-settings.md` has to be updated in the same commit.

Today a password is the only thing between a guessed or stolen password and
a workspace's drawings, BOMs and approvals. Two-factor adds a six-digit code
from an authenticator app on the person's phone.

Supabase already does the hard part: it holds the secret and checks the
code. This plan is everything around that: where a session that has not
given its code is refused, how a person turns it on and off, what happens
when a phone is lost, and how a workspace makes it compulsory.

Three stages. Stage 1 is the feature. Stages 2 and 3 are each worth having
only once Stage 1 is live.

1. A person can turn it on for their own account.
2. A workspace can require it of everyone.
3. Recovery codes, so a lost phone does not need another person.

---

## 1. Where things stand

### In the app (verified in the code on 2026-12-16)

**Sign-in happens in the browser.** `src/app/(auth)/login/page.tsx` calls
Supabase directly. Nothing on the server sees a sign-in.

**One resolver decides who the caller is.** `src/lib/auth.ts`, cached per
request. Every dashboard page and every route, wrapped or not, gets the
caller from it. `POST /api/tenants` (creating a workspace) went through
`getSession()` on 2026-12-17, so the proxy is the one place that reads the
session itself: the proxy
(`src/lib/supabase/middleware.ts`) does so to decide redirects. The proxy
lets every `/api` path through; routes authorise themselves.

**The browser can read eleven tables without going through the app.** This
is the fact the summary in `user-settings.md` missed. For live updates,
migration 023 lets a signed-in browser read `files`, `folders`, `ecos`,
`parts`, `boms`, `approval_requests`, `file_versions`, `eco_items`,
`bom_items`, `approval_decisions`, and its own `notifications`. Those rules
key on two claims, `tenantId` and `tenantUserId`, that
`custom_access_token_hook` (migration 022) stamps into every token. So
whatever the app refuses can still be read straight from the database with
the same token, unless the token is refused there too. File contents are not
exposed this way: storage is private and the server signs every download.

**Emailed links make a session on the server.** Invite, password reset and
sign-up confirmation all go through `POST /api/auth/verify-otp`. The password
is then set by `POST /api/auth/set-password`, with `updateUser` on that
session.

**A factor belongs to the sign-in account, not the membership.** One account
can be inactive in one workspace and active in another, and carries its
factors with it.

**What already exists to build on:**

- `/settings/security`, with the password card.
- `checkPassword` in `src/lib/supabase/verify-password.ts`, which checks a
  password without disturbing the caller's session.
- `sendAccountEmail` in `src/lib/email/send.ts`: email that ignores
  notification preferences (invites, sign-up confirmation).
- Stored functions called with `db.rpc(...)`, for example the notification
  counts.

**Two traps:**

- `PUT /api/settings` rewrites the whole `tenants.settings` object from a
  list of allowed keys. A key outside the list is erased by the next save
  from the admin settings page, including a save from a tab opened before
  the key existed.
- Nothing on the client reacts to a 401 from the API. A session that stops
  being accepted shows errors until the next page load.

### In Supabase (docs and `supabase/auth` source, read 2026-12-16)

The installed client is `@supabase/auth-js` 2.102.1.

- **Authenticator codes are on for every project and free.** In the browser
  or on the server: `auth.mfa.enroll`, `challengeAndVerify`, `unenroll`,
  `listFactors`. With the service role: `auth.admin.mfa.listFactors` and
  `deleteFactor`.
- **Every token says how the session signed in.** `aal` is `aal1` after a
  password or an emailed link and `aal2` after a code. `amr` lists the
  methods used; company sign-on appears as `sso/saml`.
- **`auth.getUser()` returns the account's factors**, each `verified` or
  `unverified`. The resolver already makes this call, so knowing whether an
  account has two-factor costs nothing.
- **Once an account has a verified factor, changing its password or email
  needs `aal2`.** So does removing the factor, or adding another.
- **Each successful code check invalidates the account's other sessions that
  are below `aal2`.**
- **The token hook is given `aal` and `amr`**, and runs every time a token
  is made, refreshes included. A database hook has two seconds. An error in
  it comes back to the app as a failed sign-in or a failed refresh.
- **Code attempts are limited to 15 a minute per IP address**, bursts to 30,
  not adjustable. A lockout per account needs the "MFA verification attempt"
  hook, which is on the Teams plan and up.
- **No recovery codes** in the docs or in the installed client. The server
  source on master has the start of them.
- **Nothing stops an SSO account enrolling a factor.** The earlier summary
  said SSO users could not; the source has no such check.
- **A session lasts until sign-out** by default. Time limits and inactivity
  limits need the Pro plan.

---

## 2. The rule

One rule. It is written here once and implemented twice, in TypeScript for
the app and in SQL for the database, and both are tested against this table.

| The account           | This session                           | Result                     |
| --------------------- | -------------------------------------- | -------------------------- |
| has a verified factor | has given a code (`aal2`)              | in                         |
| has a verified factor | has not (`aal1`)                       | **code needed**            |
| has no factor         | workspace does not require one         | in                         |
| has no factor         | workspace requires one; came via SSO   | in                         |
| has no factor         | workspace requires one; password login | **setup needed** (Stage 2) |

- "Has a verified factor" is always Supabase's own record, never a copy in
  our tables. A copy can drift, and this is the one fact that must not.
- A token whose `aal` is missing or unreadable counts as `aal1`.
- The second row has no exception for SSO. An SSO user is not offered
  two-factor here, but if their account has a factor, it is asked for.

---

## 3. Decisions

Proposed. None is approved yet.

**3.1 Authenticator app only.** No text messages, no emailed codes. See
section 7.

**3.2 One authenticator per account.** Moving to a new phone is turning it
off and on again.

**3.3 We store nothing secret, and we do not mirror the state.** Supabase
holds the secret and checks the code. Whether a person has two-factor on is
read from Supabase each time it is needed.

**3.4 Three places enforce the rule, each with one job.**

- **The resolver** is the boundary for the app. Pages and routes both go
  through it, so one check covers both.
- **The token hook** is the boundary for the database. A token that has not
  met the rule is issued without the tenant claims, so all eleven read rules
  and the live updates fail closed. One function changes; no rule on any
  table does, and a table opened to the browser later is covered without
  anyone remembering to.
- **The proxy** only sends people to the right page, carrying where they
  were going. It is a convenience. Nothing relies on it.

**3.5 The resolver refuses by default.** `getSession()`, `requireAuth()`,
`getCurrentTenantUser()` and `getApiTenantUser()` all treat "code needed" as
not signed in. No existing page or route has to opt in. A route that must
work before the code is given has to ask for that by name. Stage 1 has none.

**3.6 Turning it on or off goes through our routes**, asks for the current
password, is audited, and emails the person. As with the password change,
this guards the route and not the account: a signed-in browser can still
call Supabase directly and skip the password prompt and the audit row. That
is why the rule reads the state from Supabase and never from the audit log.

**3.7 The sign-in code is checked in the browser**, like the password.
Routing it through the server would gain nothing: Supabase accepts attempts
sent straight to it, so the server could not count or limit them.

**3.8 In Stage 1, recovery is a person.** An admin resets a member. For a
workspace's only admin, the operator does, with a script. Recovery codes are
Stage 3.

**3.9 A password reset does not get around it.** This is Supabase's rule,
not ours: the new password is refused until the code is given. The reset
page asks for the code first. Someone who has lost the phone and forgotten
the password needs a reset from an admin, then the emailed link.

**3.10 The workspace requirement is its own column**, not a key in
`tenants.settings`, because of the first trap in section 1: a stale admin
tab would switch a security rule off without anyone choosing to.

**3.11 The personal routes go under `src/app/api/profile/two-factor/`**,
beside the rest of a person's own account (`user-settings.md` 2.3).

---

## 4. Stage 1 — a person turns it on for their own account

Six steps, in the order to ship them. The order matters: nothing a person
can reach should exist before the thing that protects or rescues it.

### 4.1 The migration, first

Next free number at the time of writing is 080. Check again before writing
it; 076 was taken once.

It changes nothing while no account has a factor, so it is safe to paste
before any code ships.

- **Before anything else, prove the function can read `auth.mfa_factors`.**
  A one-line check at the top, so a paste that cannot read it fails before
  replacing anything.
- **Replace `custom_access_token_hook`.** Same as migration 022, with one
  addition before the claims are attached: if the account has a verified
  factor and the token's `aal` is not `aal2`, return the token unchanged,
  without the tenant claims.
- **Wrap the new part so that any error returns the token unchanged.** A
  hook that raises stops every sign-in and every refresh for everyone. One
  that returns the token without claims only stops live updates, and the
  app still works, because the server never relies on those claims.
- **Add `two_factor_member_ids(p_tenant_id)`**: the active members of one
  workspace who have a verified factor. `SECURITY DEFINER`, empty
  `search_path`, executable by the service role only. Step 4.4 reads it.

Test it on the local PostgreSQL 15 with a stub `auth` schema, against the
table in section 2, and run it twice. Keep migration 022 to hand: pasting it
again is the rollback.

After the paste, confirm sign-in still works, a fresh token still carries
`app_metadata.tenantId`, live updates still arrive, and `npm run probe:rls`
still passes.

### 4.2 The rule in the app

- `src/lib/two-factor.ts`: one pure function that takes the account's
  factors and the access token and returns `in` or `code-needed`. It is the
  only place that decodes `aal`. Client-safe.
- **Resolver.** `loadAuthUser` already calls `getUser()`. It then reads the
  session's token, which is local and adds no network call, and applies the
  rule. Decoding that token is sound because `getUser()` has just had
  Supabase validate the same string. The four public functions refuse as
  3.5 says; the two that redirect go to `/two-factor`.
- ~~**`POST /api/tenants`** stops calling `getUser()` itself and uses
  `getSession()`, so the one remaining side door closes.~~ Done 2026-12-17.
- **Proxy.** A signed-in person who needs a code is sent to
  `/two-factor?next=…` from every app page except `/two-factor`, `/auth/…`,
  `/api/…` and `/share/…`. That includes `/reset-password` and
  `/accept-invite`, which is what makes 3.9 work. Someone on `/two-factor`
  who does not need a code is sent on to `next`. This rule has to come
  before the existing "signed in, so leave `/login`" rule, or the two
  redirect to each other forever.

### 4.3 The code page

`src/app/(auth)/two-factor/page.tsx`, in the same shell as the login page.

- One field for the six digits (`autoComplete="one-time-code"`, numeric
  keyboard), a button, and "Sign out".
- It finds the account's factor with `auth.mfa.listFactors()` and checks the
  code with `challengeAndVerify`, in the browser (3.7). Then it goes to
  `next`.
- A wrong code says so, and that codes change every 30 seconds. Too many
  attempts says to wait a minute.
- "Lost your phone?" says who can help: a workspace admin.

4.2 and 4.3 ship together. From that commit on, an account that somehow has
a factor is handled correctly, even though the app does not yet offer one.

### 4.4 The two ways back in

These ship before the switch in 4.5, so nobody can turn two-factor on in a
build that has no way to rescue them.

**An admin resets a member.**
`POST /api/users/[userId]/two-factor/reset`, `withTenant` with
`PERMISSIONS.ADMIN_USERS`. It refuses when:

- the target is the caller. Their own settings are the place for that.
- the target is not an **active** member of this workspace. An inactive
  member here may be active somewhere else, and the factor is theirs, not
  the workspace's. Without this check an admin could weaken an account in
  someone else's workspace.
- the target's role holds a permission the caller lacks
  (`permissionsExceedingActor`), so a user manager cannot strip an admin's
  second factor.

It then removes the account's factors with the service role
(`db.unscoped(reason)`, as the invite code does), writes
`user.two_factor_reset` to the audit log, and emails the person.

On the Users page, a member with two-factor on shows a small marker, and the
row menu offers "Reset two-factor…" behind a confirmation. The page learns
who has it from `two_factor_member_ids`, in one query.

**The operator resets an only admin.** `scripts/reset-two-factor.mjs
<email>`, run with the service role from `.env.local`. It shows the account
and its workspace, asks for confirmation, removes the factors, and writes an
audit row marked as done by the operator. Until Stage 3, a workspace whose
only admin loses their phone has to write to us. That should be said on the
code page and where two-factor is turned on.

### 4.5 The card, which makes it live

A "Two-factor sign-in" card on `/settings/security`, under the password
card. The page already resolves the caller, so it passes down whether
two-factor is on; the card fetches nothing on mount.

Three routes, all `withTenant` with no permission, all refusing an account
that signs in through its company:

- **`POST /api/profile/two-factor/start`** `{ currentPassword }`. Checks the
  password with `checkPassword`, clears any half-finished attempt, and
  starts an enrolment on the caller's own session. Returns the QR code
  (Supabase supplies it as an image) and the secret as text for typing in by
  hand, with `Cache-Control: no-store`. Not audited: nothing has changed
  yet.
- **`POST /api/profile/two-factor/confirm`** `{ factorId, code }`. Checks
  the first code. On success the session becomes `aal2`, Supabase signs the
  account's other devices out, the route writes `user.two_factor_enable`,
  and the person is emailed. The card then does a full page load, not a
  `router.refresh()`, so the browser's own Supabase client starts again from
  the new session.
- **`POST /api/profile/two-factor/turn-off`** `{ currentPassword }`. Checks
  the password, removes the factor, writes `user.two_factor_disable`, emails
  the person.

The card has three states: off, with a "Turn on" button; setting up
(password, then the QR code and a code field); and on, with the date and
"Turn off…". An SSO account sees one line saying its company handles this.

**The emails.** One new `sendSecurityNoticeEmail` on top of
`sendAccountEmail`, with three wordings: turned on, turned off, reset by an
admin (naming the admin). Sent in a `sideEffect`. They ignore notification
preferences and the workspace's email switch, as invitations do. They are
the only signal a person gets when someone else changes how their account
signs in.

### 4.6 Tests

- The rule: one table-driven unit test, the same cases as section 2.
- The hook: the same cases, run as SQL on the local database.
- Resolver, proxy and each route: unit tests with a mocked Supabase client.
  The reset route's three refusals each get a test.
- One Playwright journey: turn on, sign out, sign in with a code, turn off.
  It needs its own throwaway member and a code generator. The algorithm is
  about twenty lines on `node:crypto`, so no new dependency. **Never turn
  two-factor on for the shared E2E user**: every other journey signs in as
  that user with a password only.

---

## 5. Stage 2 — a workspace can require it

Only after Stage 1 has been live long enough to trust.

- **One column**: `tenants."twoFactorRequiredFrom" timestamptz`, empty by
  default. Empty means not required. A date means required from then. The
  resolver already loads the workspace row, so reading it costs nothing.
- **The setting.** `PUT /api/settings/two-factor`, with
  `PERMISSIONS.ADMIN_SETTINGS`, in its own card on the admin settings page.
  The admin picks the date; the default is two weeks out. It refuses an
  admin who has not turned two-factor on for their own account, unless they
  sign in through SSO. Audited as its own action, with the old and new date.
  The card shows how many members have it on, from a count, not a list.
- **Before the date**, members without two-factor see a banner with the
  date and a link to set it up.
- **From the date**, the rule's last row applies. The resolver sends such a
  member to `/two-factor/setup`, which is the same card outside the
  dashboard. The API refuses them, except the `start` and `confirm` routes,
  which declare that they work before setup. The card moves to
  `src/components/`, because two routes now render it.
- **The hook gets the same row**, so the database refuses the same people.
  The SSO exception reads `amr` from the token.
- **Nobody is locked out by the switch.** Setup is self-service at the gate.
  The date exists so people are not stopped in the middle of work without
  their phone to hand.
- **Turning your own off stays allowed.** The gate simply asks again, which
  is also how someone moves to a new phone. A special "replace" flow is not
  needed.
- Requiring it for some roles only is not in this stage. It fits the same
  rule later if a workspace asks.

---

## 6. Stage 3 — recovery codes

**First, check whether Supabase has shipped its own.** Its server source has
the start of them. If the docs and the client have caught up, use theirs and
delete the rest of this section.

If not, ours:

- Ten single-use codes, shown once when two-factor is turned on. Only hashes
  are stored, in a table with RLS on and no policies.
- One route, the first to work in the "code needed" state (3.5). A correct
  code removes the account's factor with the service role, is audited, and
  emails the person. It does not sign anyone in past the code; it turns
  two-factor off, and the person sets it up again.
- Wrong attempts are counted per account and locked out after a few. Unlike
  the six-digit code, this check is ours, so we can.

---

## 7. Cut, and why

**7.1 Codes by text message.** Supabase charges per message, and a phone
number can be taken over by talking to a phone company.

**7.2 Codes by email, or an emailed "turn two-factor off" link.** The
mailbox already resets the password. If it could also satisfy or remove the
second factor, the mailbox alone would be the whole account.

**7.3 Passkeys and security keys.** The client has the factor type. A second
kind of factor fits the same rule later, when someone asks.

**7.4 "Remember this device."** The session already lasts until sign-out, so
the code is asked once per device, not once per visit.

**7.5 Asking for a code again before approving or releasing.** A different
feature (signing an approval). It can reuse the code check, but it needs its
own design.

**7.6 A read rule on each of the eleven tables, instead of the hook.** The
same effect in eleven places, and every table opened later would need
someone to remember.

**7.7 A copy of "has two-factor" on the member row.** See section 2.

**7.8 Recording sign-ins.** Still cut, for the reason in `user-settings.md`
6.2.

---

## 8. Known limits

Things this design does not fix. Worth knowing before describing the feature
to a customer.

1. **Guessing the code.** Supabase's only limit is 15 attempts a minute per
   IP address, and the app cannot add a lockout (3.7). An attacker needs the
   password first. On the Teams plan or higher, the verification hook can
   lock an account after a few failures; add it if the project is ever on
   that plan.
2. **First come, first served.** Someone with a stolen password, on an
   account that has not turned two-factor on, can turn it on with their own
   phone. They need the password again to do it, the real owner gets the
   email, and an admin reset undoes it.
3. **The audit log shows what went through the app.** A change made by
   calling Supabase directly leaves no row (3.6). The state shown to admins
   is always the real one.
4. **A stolen live session is not stopped.** Two-factor protects sign-in.
   Turning it off asks for the password, so a hijacked session cannot remove
   it quietly.
5. **An only admin without their phone needs the operator** until Stage 3.

---

## 9. Not verified — check while building

Each of these is believed, and none could be confirmed from here.

1. **The token hook is switched on in the live project.** Decode a real
   token from the signed-in local check and look for
   `app_metadata.tenantId`. If the hook is off, live updates are already
   dead and step 4.1 has nothing to protect until it is switched on.
2. **A function owned by the SQL editor's role can read
   `auth.mfa_factors`.** The migration checks this before it changes
   anything.
3. **The token made by a code check already says `aal2` when the hook
   sees it.** The docs imply it. Confirm with a throwaway account: after the
   code, live updates must work.
4. **What "invalidates other sessions" does exactly.** If other devices
   stay signed in after `confirm`, the route calls
   `signOut({ scope: "others" })`, as the password route does.
5. **Restarting a half-finished setup.** Supabase may refuse a second
   enrolment while an unverified one exists. `start` clears leftovers first;
   confirm that is enough.
6. **The browser picks up the session the server just changed.** This is
   the reason for the full page load after `confirm`.
7. **What a SAML session's token carries.** Stage 2's exception reads
   `sso/saml` in `amr`. If it is not there, fall back to `ssoProvisioned` on
   the member row.
8. **Which Supabase plan the project is on.** It decides limit 1 in section
   8, and whether sessions can be given a time limit.

---

## 10. What has to be done by hand

- Paste migration 080 when step 4.1 asks for it, and a second one in
  Stage 2.
- Nothing needs switching on in the Supabase dashboard for authenticator
  codes.
- Until Stage 3: run the reset script when a workspace's only admin writes
  in without their phone.
