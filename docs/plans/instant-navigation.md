# Instant navigation: sign-in checked locally, then Cache Components

**Started:** 2026-12-18 · **Status:** proposal, checked against the code and the
Next 16.5 docs in `node_modules/next/dist/docs/`; nothing built.

<!-- plan-metrics
-->

> No metrics yet: nothing here is started. Stage 1 adds one (segments still
> opted out with `instant = false`) so progress through Stage 3 is counted
> rather than claimed.

## What is slow, and why

Clicking from one dashboard page to another shows the page's skeleton at once
(the `loading.tsx` work in [`perceived-performance.md`](../decisions/perceived-performance.md)
§4), then waits. That wait is mostly not the page's data. Before the page
starts reading anything, each request pays:

1. **The proxy checks the sign-in with Supabase Auth.**
   [`src/lib/supabase/middleware.ts`](../../src/lib/supabase/middleware.ts)
   calls `auth.getUser()`, which is a network call to the Auth server. The
   proxy's matcher covers every page and every `/api/*` request.
2. **The page checks it again.** `getCurrentTenantUser()` in
   [`src/lib/auth.ts`](../../src/lib/auth.ts) calls `auth.getUser()` a second
   time. `cache()` stops a third call within one render, but the proxy's call
   is a different request context, so it is not shared.
3. **Then the tenant lookup** (`tenant_users` joined to `tenants` and `roles`).

So every navigation, and every API call through `withTenant`, waits on two
Auth round trips and one database round trip before it does its own work.
Then, because the dashboard layout reads the session, every dashboard route is
fully dynamic: a prefetch can carry nothing past the nearest `loading.tsx`.

## What changes for the person using it

- **Stage 0:** every page and every action gets faster by one Auth round trip
  at least, probably two. Nothing looks different.
- **Stages 1 to 3:** a link that was in view or hovered opens with its frame
  already filled in (header, toolbar, the person's own navigation), not a grey
  skeleton. Going back to a page shows it as it was left, including scroll
  position and expanded rows, because Next keeps recent pages mounted but
  hidden.

## Stage 0: check the sign-in locally (small, do first, independent)

The Supabase project signs sessions with an asymmetric key: its JWKS endpoint
(`/auth/v1/.well-known/jwks.json`) publishes an ES256 key, checked 2026-12-18.
With that, `auth.getClaims()` verifies the token in-process against the cached
public key, with no call to the Auth server. If a token turns out to be signed
with the legacy shared secret, `getClaims()` falls back to the network on its
own, so the change is safe either way. Installed `@supabase/auth-js` is
2.102.1, which has it.

1. **Proxy:** replace `getUser()` with `getClaims()` in `updateSession`. It
   only needs to know whether someone is signed in. Token refresh still
   happens there, because the Supabase client refreshes before verifying.
2. **`loadAuthUser` in `auth.ts`:** the same swap. `resolveTenantUser` needs
   the user id, email, `user_metadata` and the provider list; all four are
   claims (`sub`, `email`, `user_metadata`, `app_metadata.providers`). Map them
   in one function with a test.
3. **Measure** before and after on a production build (`next build && next
start`, not `next dev`): the time to first byte of `/vault`, and of
   `GET /api/boms`. Write both numbers here.

**The trade-off, decided:** `getUser()` notices a session revoked on the Auth
server (signed out everywhere, user deleted) at once; a verified token is
trusted until it expires, an hour by default. That is acceptable here because
the tenant lookup still runs on every request: someone removed from the
workspace is refused by the database at once, whatever their token says. Note
it in `docs/decisions/` when this lands.

**Not included:** changing the token lifetime, or caching the tenant lookup
across requests (Stage 2 does that the supported way).

## Stage 1: turn on Cache Components with every route opted out

Next's own recommendation for an existing app: turn the mode on, opt every
route out of the new validation, get it building, then convert routes one at a
time. Read `guides/migrating-to-cache-components.md` and
`guides/preserving-ui-state.md` in the installed docs first.

1. In [`next.config.ts`](../../next.config.ts): `cacheComponents: true` and
   `partialPrefetching: true`. Set both; since 16.5, leaving out the second one
   logs a warning.
2. Run the codemod that adds `export const instant = false` to every `page`,
   `layout` and `default`:
   `npx @next/codemod@canary cache-components-instant-false ./src/app`. Check
   the file count it reports; a wrong path reports `0 ok` instead of failing.
3. **Fix what stops the build.** Known from the code today:
   - Route segment configs, which error under the new mode:
     `dynamic`/`runtime` on both cron routes, `force-static` on the two help
     API routes, `dynamicParams = false` on two help pages and one help API
     route, `runtime = "nodejs"` on the vendor logo route. The migration guide
     has the replacement for each (`use cache` plus `cacheLife` for the static
     help ones; drop `runtime` entirely, Node is the only runtime allowed).
   - Server components that read the clock with no request data above them:
     the site footer in `src/components/marketing/` and
     `src/app/platform/help/page.tsx`. `instant = false` does not clear these.
     Fix with `<Suspense>` and `await io()` before the read, or cache the
     value (a footer year can be cached). The five Home sections also call
     `new Date()` before their first await, but the Home page reads the
     session above them, so they never prerender; Stage 3 must keep it that
     way when it moves the Home page's awaits down.
4. **Check every GET route handler still runs per request.** Under the new
   mode a `GET` handler that reads no request data is prerendered at build.
   Most go through `withTenant`, which reads cookies, so they stay dynamic.
   Watch the public ones (`/api/health` above all) in the build output: any
   `/api/*` marked static that should not be is a bug.
5. **Hidden routes stay mounted.** Next now hides the page you left with
   React's `<Activity>` instead of unmounting it. Effects are cleaned up and
   re-run, so realtime channels close and reopen, and `useFetch` refetches on
   return. State is kept: an open dialog, dropdown or half-filled form is still
   there when you come back. Walk the main flows (vault upload, check-in, BOM
   edit, ECO submit and approve, the file panel, the CAD viewer) and close
   whatever should not survive, the way the guide shows. The CAD viewer needs
   a specific look: make sure a hidden one releases its WebGL context.
6. Run the full gate and the Playwright journeys; check signed-in pages on a
   production build.

**Acceptance:** the app builds and behaves as before, apart from state being
kept on back and forward. Add a `plan-metrics` entry counting segments that
still say `instant = false` (a metric in `scripts/lint-plans.mjs`).

## Stage 2: the dashboard shell

The dashboard layout awaits the tenant user, the platform-admin check, the
reader's time zone and locale at the top, so nothing renders until all four
are back. Under the new mode:

1. **Resolve the caller with `'use cache: private'`** in place of React's
   `cache()` in `auth.ts`, as the guide
   `guides/authentication-with-cache-components.md` shows. A private cache can
   read cookies, and its result lives only in that person's browser, never on
   the server, so no tenant's data can reach another tenant's cache. Next then
   prefetches the shell per session. `readerTimeZone` and `requestLocale`
   (`timezone-server.ts`) read cookies and headers and go the same way.
   - The Supabase server client tries to write refreshed cookies, which a
     cached scope cannot do. It already swallows that failure, and the proxy is
     where refresh actually lands, so this should hold. Confirm with a token
     about to expire.
   - Keep the `ok` / `unauthenticated` / `no-tenant` union; `redirect()` throws
     and is not cached, which is what we want.
2. **Push the awaits down.** The frame (sidebar, header, page container) should
   render with no session data; the parts that need the person (their name,
   avatar, the navigation their permissions allow, the notification badge)
   stream into it behind `<Suspense>`. The providers can take promises and
   unwrap them with `use()` instead of awaiting in the layout.
3. Remove `instant = false` from `(dashboard)/layout.tsx` and resolve what
   validation reports.

**Acceptance:** with the network throttled, a dashboard link shows the real
frame and navigation instantly, not the skeleton, on a production build.

## Stage 3: the routes, one at a time

Remove `instant = false` from a route, follow the dev overlay until it is
clean, ship it. In order of use:

| Route                                   | What it needs                                                                                                                                                                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| parts, approvals, releases, lead times  | Little: the page only preloads and renders a client view. Probably passes as is.                                                                                                      |
| BOMs, ECOs                              | The view lives in the layout and the `[id]` page only preloads; `params` must be awaited inside `<Suspense>`.                                                                         |
| vault                                   | Reads the root folder, metadata fields and the breadcrumb trail on the server; those go behind `<Suspense>`, or become `use cache` functions keyed by tenant id (see the rule below). |
| Home                                    | Already streams each section behind its own `<Suspense>`; mostly the top-level `searchParams` and session awaits move down.                                                           |
| issues, search, notifications, projects | Read `searchParams` or the session at the top; same treatment.                                                                                                                        |
| release page, admin pages               | Server reads by id; behind `<Suspense>`. Admin is lowest priority.                                                                                                                    |

For links into a page whose content depends on the URL (`/boms/<id>`,
`/releases/<id>`), `<Link prefetch={true}>` resolves that content ahead of the
click too. Each such prefetch costs a server call, so use it where the wait is
worth it (a record opened from Home or a notification), not on every row of a
long list; the hover prefetch already covers lists.

**The tenant rule for `use cache`.** A plain `'use cache'` function is shared
across everyone who calls it with the same arguments, and its arguments are
stored in plain text as the cache key. So: never `'use cache'` a function that
reads the session. Resolve the caller outside, and pass the tenant id into an
unexported cached function, the same shape as the guide's `getNotesByUserId`.
Anything per person uses `'use cache: private'`. Add a `lint:conventions`
check for `'use cache'` in a file that imports from `@/lib/auth` before the
first one lands. On Vercel a plain `use cache` entry lives in one instance's
memory and is evicted freely; do not rely on it for anything but speed.

## Stage 4: finish

- Rewrite `perceived-performance.md` §4 and its "Not done" section, and the
  perceived-performance lines in `AGENTS.md`: the skeleton rule changes once
  the shell is prefetched.
- Decide which `loading.tsx` files are still needed; a route whose shell
  prerenders may not need one.
- Delete this plan.

## Checking it worked

Measure on a production build, never `next dev` (dev double-mounts and does not
prerender), signed in to a test workspace. For each stage, write down here: time to first byte of `/vault`, time
from click to a filled BOM page, both with "Fast 4G" throttling.

## Risks

- **Stale shell after a permission change.** A private cache defaults to five
  minutes `stale`. Someone whose role just changed could see their old
  navigation for that long. The server still checks every request, so it is
  cosmetic, but tag and expire it on role and section changes if it confuses
  anyone.
- **Kept state surprises.** Stage 1, step 5 is the part most likely to cause
  bug reports. Do it carefully rather than quickly.
- **A static `/api/*` route.** Covered in Stage 1, step 4; check the build
  output every time a public route is added.
