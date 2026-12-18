<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:pace-conventions -->

# PACE PDM engineering conventions

Multi-tenant PDM (product data management) for small and medium hardware teams: a file vault with check-in/check-out and lifecycle states, BOMs, ECOs with approval workflows, releases, and an audit trail.

New here? Read [`docs/ENGINEERING.md`](docs/ENGINEERING.md) first (the engineering tour). This file is the concise rulebook, for people and AI alike. The full rationale behind each standing decision lives in [`docs/decisions/`](docs/decisions/).

## Architecture

- Next 16 App Router on React 19. Reads happen in server components where possible; everything mutating goes through a **route handler under `src/app/api/`**. This app does not use Server Actions — do not introduce them without a decision doc.
- `src/app/(dashboard)/` is the signed-in app, `src/app/(auth)/` is login/signup, `src/app/share/[token]/` is the public share viewer, `src/app/marketing/` is the public site.
- A feature's UI lives beside its route, in `src/app/(dashboard)/<feature>/`: a thin server `page.tsx`, a `<feature>-view.tsx`, and the feature's own `components/`, hooks and types. **A route folder's contents are private to it.** Nothing imports from another route's folder; `lint:conventions` enforces it (`cross-route-import`). What two routes share moves to `src/components/<domain>/`, `src/hooks/` or `src/lib/`. The vault's components and hooks are in `src/components/vault/` and `src/hooks/vault/` for that reason: the share viewer renders them too. Shared primitives live in `src/components/ui/`. Cross-cutting helpers in `src/lib/`. App chrome in `src/components/layout/`. See [`docs/decisions/feature-folders.md`](docs/decisions/feature-folders.md).
- Compose screens from primitives. Never re-roll a primitive's class recipe inside a feature, and never restyle a primitive from its call site beyond layout (margin/width) utilities.

## Every API route is wrapped (this is the single most important rule)

**Never hand-roll auth, tenant scoping, permission checks, or the try/catch in a route handler.** Use `withTenant` from [`src/lib/api-route.ts`](src/lib/api-route.ts):

```ts
export const POST = withTenant(
  { permission: PERMISSIONS.FILE_EDIT, body: CreateBomSchema },
  async ({ db, tenantUser, body }) => {
    const bom = await db.insert("boms", { name: body.name, revision: "A" });
    return NextResponse.json(bom);
  }
);
```

The wrapper resolves the session (401 if absent), checks the permission (403 if missing), validates the body with Zod (400 with a field-level error map), catches throws (logging the real error under a reference the person is shown, never the database's text), and — critically — hands you a **tenant-scoped database client**. `db.from("boms")` is already filtered to the caller's tenant on read and stamps `tenantId` on write. You cannot forget the filter, because you never write it.

- Reaching for the raw `getServiceClient()` inside a route means you are deliberately going cross-tenant. That requires `db.unscoped(reason)` with a reason string, and the conventions linter will fail the build on a bare import.
- **Older routes have not all been converted yet.** They resolve auth by hand and are frozen in `scripts/conventions.baseline.json`; `node scripts/lint-conventions.mjs --list unwrapped-route` shows what is left. Do not copy their shape when writing something new, and convert the domain you are touching rather than adding to it.
- Throw `ApiFailure` (`badRequest`, `notFound`, `forbidden`, `conflict`) for expected failures. The wrapper maps them to the right status. For a 500 whose consequence the person must know ("Nothing was deleted"), throw `serverError(sentence, cause)`. Throw anything else only for genuine bugs, and never append `error.message` to a sentence meant for a person. See [`docs/decisions/api-route-contract.md`](docs/decisions/api-route-contract.md).
- Routes that must run before a tenant exists (login, SSO resolve, health, cron, public share) use `withPublicRoute` and are listed explicitly in the wrapper's docs.

## Tenant isolation

- Every table with a `tenantId` column is tenant-scoped, and every query against it must be filtered. The wrapper does this for you. See [`docs/decisions/tenant-isolation.md`](docs/decisions/tenant-isolation.md).
- Never trust a tenant identifier that arrived from the client. The tenant is derived from the session, always.
- Reading a record by id is not enough. `.eq("id", id)` without `.eq("tenantId", …)` is a cross-tenant read, and this class of bug has already shipped here once (commit `fb6c1cc`).

## Reading rows

- **PostgREST stops at 1,000 rows and says nothing.** A server read either has a bound (`.single()`, `.limit()`), is a count (`head: true`), or pages with `selectAll`/`selectAllIn` from [`src/lib/paged-query.ts`](src/lib/paged-query.ts). `lint:conventions` enforces it (`unpaged-read`, never baselined). See [`docs/decisions/postgrest-row-cap.md`](docs/decisions/postgrest-row-cap.md).

## Row-level security

- RLS is the backstop against raw PostgREST access, not the app's primary authorization. The anon key ships in the JS bundle, so it is public by definition.
- **Every new table gets RLS enabled in the same migration that creates it.** Deny-all (RLS on, no policies) is the correct default for a table only ever reached through server code via the service role. Add a policy only when the browser genuinely needs direct access, and scope it to the tenant claim.
- Verify with `npm run probe:rls`, which hits the live PostgREST endpoint as `anon` and fails on any readable row or accepted write. Add new tables to its list. See [`docs/decisions/rls-new-tables.md`](docs/decisions/rls-new-tables.md).

## Migrations are hand-applied

- Migrations are raw SQL in `supabase/migrations/migration-NNN-*.sql`, applied by pasting into the Supabase SQL editor. Not `prisma migrate`, not `supabase db push`.
- They must be **idempotent and re-runnable** (`if not exists`, `drop policy if exists` before `create policy`), because the owner may paste one twice.
- The migration files are not a ledger of what is live. Verify by introspecting the database before assuming a migration has been applied. See [`docs/decisions/hand-applied-migrations.md`](docs/decisions/hand-applied-migrations.md).
- Lead every migration with a comment block explaining what it closes or enables and what was verified. `migration-039-rls-lockdown.sql` is the reference example.

## Data fetching from the client

Pick the pattern that matches the context. Full rationale in [`docs/decisions/data-fetching.md`](docs/decisions/data-fetching.md).

- **Server component** — fetch directly in the async page component and pass data down. Default for read-mostly pages. Add a `loading.tsx` beside the page.
- **Client component reads** — `useFetch` ([`src/hooks/use-fetch.ts`](src/hooks/use-fetch.ts)). It handles aborts, error surfacing, and refetch. Do not write `useState + useEffect + fetch` by hand.
- **Mutations** — `fetchJson` ([`src/lib/api-client.ts`](src/lib/api-client.ts)) in the event handler, then `refetch()`.
- **Never**: bare `fetch(url).then(r => r.json())`, `.catch(() => {})`, or `catch { toast.error("Failed") }`. Always surface the server's message via `errorMessage(err)`. The conventions linter enforces this.

## Perceived performance

The app's slowness was never query time. Full rationale in [`docs/decisions/perceived-performance.md`](docs/decisions/perceived-performance.md).

- **Resolving the caller is expensive** — `auth.getUser()` is a network call, not a local JWT decode. Anything that reads the session goes through the `cache()`-wrapped resolver in [`src/lib/auth.ts`](src/lib/auth.ts). Never add a second uncached path.
- **Mutations apply locally first.** A mutation that changes something already on screen patches it optimistically and rolls back on failure. Rollbacks are row-scoped, never whole-list snapshots — a refresh may have landed in between.
- **A component that subscribes to a table it also writes to needs `useRealtimeEchoGuard`**, or one user action costs two fetches.
- **If the UI renders a count, the endpoint returns a count.** Never fetch a list to call `.length` on it. `/api/approvals/count` is the reference, including how to keep a related-table filter countable with `!inner`.
- **Background tabs do not poll.** Guard any `setInterval` refresh on `document.visibilityState === "visible"`.
- **Every fetching segment gets a `loading.tsx` shaped like the page it replaces.** Compose from [`src/components/ui/page-skeleton.tsx`](src/components/ui/page-skeleton.tsx); do not fall back to the generic dashboard skeleton.
- **Heavy viewers load through `next/dynamic`.** Import `cad-viewer-lazy`, never `cad-viewer` — a static import from an eagerly-rendered component ships to everyone.
- **Query-string state a client component owns is written with `window.history.replaceState`, not `router.replace`.** Every dashboard page is dynamic, so a router navigation to the same page re-renders it on the server for props that did not change. The vault is the reference.
- **If the page knows what its client components fetch on mount, it preloads it.** `preload(url, { as: "fetch", crossOrigin: "anonymous" })` with the exact URL the hook fetches; `crossOrigin` is required or the browser will not pair the two. See `src/app/(dashboard)/vault/page.tsx`.
- **Prefetch on hover intent, never on `mouseenter`.** `useHoverIntent` waits for the pointer to rest; invalidate the cache on every mutation, not just the ones that touch the current view.

## Permissions

- The server is the boundary. Declare the permission in the `withTenant` options; never check it by hand inside the handler.
- Client-side gating with `usePermissions().can(...)` hides buttons the user cannot use. That is a UX affordance, not a security control.
- A route that authors roles **or assigns one to a user** must call `permissionsExceedingActor`, so nobody can mint or hand out a role more powerful than their own.
- Four system roles ship per tenant: Admin, Manager, Engineer, Viewer. Never branch on a role's _name_ — tenants create custom roles, so a name proves nothing. A new permission needs an entry in `PERMISSION_INFO`, and a change to `DEFAULT_ROLES` needs a backfill migration in the same commit, because the constant only runs at tenant creation. See [`docs/decisions/system-roles.md`](docs/decisions/system-roles.md).

## Styling and tokens

- Tailwind v4 with shadcn tokens in `src/app/globals.css`. Use semantic token utilities: `bg-background`, `text-muted-foreground`, `border-border`, `bg-card`, `text-destructive`.
- **No raw palette classes** (`text-gray-500`, `bg-red-100`) and **no arbitrary pixel values** (`h-[72px]`, `text-[13px]`). Use a token or the spacing scale. Status colors come from the shared status token map, not from ad-hoc `bg-green-100` on each call site.
- Icons come from `@/components/icons`, drawn in-house; never an icon library (`icon-library-import`).
- `npm run lint:tokens` fails the build on violations. The allowlist is a decision, not a default.

## Layout primitives

Compose these instead of re-deriving page chrome (see them all at `/platform/kitchen-sink`, in platform admin):

- `PageContainer` — the page's max width, padding, and vertical rhythm.
- `PageHeader` — title, description, and action slot. Every dashboard page uses it; no page hand-rolls an `<h1 className="text-2xl font-semibold">`.
- `SectionLabel`, `EmptyState`, `Skeleton`, `ErrorBoundary`, `StatusBadge`, `DataToolbar`.
- `MiddleTruncate` — an identifier whose end tells it apart (`…-LH.SLDPRT`, `…-ALT-03`); never end-`truncate` one. Text that is cut needs a way to read all of it.
- `Switch` — turns part of the workspace on or off, on a settings page; anything else is a `Checkbox`. See its header.
- `Field` — a form field: label, control, hint. Rows are `grid-cols-1 sm:grid-cols-2`; see its header.
- `UserAvatar` — a person: their profile picture, or their initials. Pass the `tenant_users` id and the name; never compose `Avatar` and initials by hand for a person, and never add a picture column to a query. See [`docs/decisions/user-avatars.md`](docs/decisions/user-avatars.md).

## Route segments

Every route segment provides what it needs to fail gracefully:

- `loading.tsx` wherever a server component fetches, shaped like the page it stands in for — compose from [`page-skeleton.tsx`](src/components/ui/page-skeleton.tsx).
- `error.tsx` for any segment that can throw — compose from [`route-error.tsx`](src/components/ui/route-error.tsx). The prop is **`retry`**, not `reset`; Next renamed it in 16.3.
- `not-found.tsx` for dynamic segments that resolve a record by id. Without one, `notFound()` lands outside the dashboard shell.

Wrap heavy feature subtrees (the file detail panel, the BOM editor) in `<ErrorBoundary>` so one crash does not blank the page. Do not wrap the whole app.

## Side effects

Non-critical async work that runs _after_ a mutation (notifications, mention processing, thumbnail regeneration) is wrapped in `sideEffect` from [`src/lib/notifications.ts`](src/lib/notifications.ts) so a failure is logged with context instead of failing the request or vanishing.

## Reporting failures

Server code reports a failure through `log.error` or `log.warn` from [`src/lib/log.ts`](src/lib/log.ts), passing the error and whatever is known about where it happened (`tenantId`, `userId`, `route`, the id of the record). Never bare `console.*`: the logger writes one structured line in production and is the single place an error tracker plugs in. `lint:conventions` enforces this for `src/lib/` and `src/app/api/` (`raw-console`).

Anything a wrapped route throws is reported for you, with the route and the caller. That is the _only_ report a wrapped route's bug gets, because the wrapper catches it before Next sees it. [`src/instrumentation.ts`](src/instrumentation.ts) covers the rest: server component renders and any route that lets an error escape.

## Environment variables

Read them through `publicEnv` and `serverEnv` from [`src/lib/env.ts`](src/lib/env.ts), never `process.env` directly (`process.env.NODE_ENV` is the one exception). A required variable throws by name when it is missing; optional ones return `undefined`. A new variable gets a getter there and an entry in `.env.example`. `lint:conventions` enforces this (`raw-env`).

## Help center

A change to what a help article says (`src/lib/help/categories/`) updates it in the same commit, written from the code; the pre-commit hook dates it. See [`docs/decisions/help-center.md`](docs/decisions/help-center.md).

## Audit logging

Every mutation that changes tenant-visible state calls `logAudit`. Audit rows are append-only and are what the compliance story rests on. Read access is gated behind `PERMISSIONS.AUDIT_VIEW`, not general admin. A file, part, ECO or BOM also shows its own history to anyone who can see it: [`docs/decisions/record-history.md`](docs/decisions/record-history.md).

## State machines

BOM and ECO status transitions live in [`src/lib/status-flows.ts`](src/lib/status-flows.ts). Both the UI and the routes import from there. Never inline a second copy of a flow.

## Idempotency

Creation routes that a client may retry accept an `idempotency-key` header and persist it as `clientRequestKey`. Handle both the pre-check hit and the `23505` unique-violation race. `src/app/api/boms/route.ts` is the reference implementation.

## Testing

- Vitest + React Testing Library. Tests colocate next to their source as `*.test.ts(x)`. Run `npm test`.
- **Always test**: route handlers (with a mocked Supabase client), business logic and engines (`approval-engine`, `bom-rollup`, `folder-access`, `permissions`), and interactive components with real logic.
- Test behavior, not markup. Skip trivial presentational primitives.
- Playwright E2E in `e2e/` for full journeys (upload → check out → check in, ECO submit → approve).

## Keep the plans current

[`docs/plans/`](docs/plans/) holds what is half-finished and what to do next. **Work that changes what a plan describes must update that plan in the same commit.** A plan that misstates where things stand is worse than no plan: it reads as current, so the next person trusts it and re-does finished work or skips unfinished work.

In practice, if you convert routes, burn down lint violations, or finish a queue item:

1. Update the prose — move the item, strike the done part, note anything you learned that would trip up the next person.
2. Run `npm run lint:plans -- --update` to sync the metrics block.

Each plan declares its numbers in a `<!-- plan-metrics -->` block, and `npm run lint:plans` recomputes them from the codebase. Drift fails the build, so a plan cannot silently rot. New plans need the block too; add a metric to `scripts/lint-plans.mjs` if a plan needs to assert something not yet covered.

A finished plan gets deleted, not archived. Anything durable in it belongs in [`docs/decisions/`](docs/decisions/) or in this file.

## Before you commit

`npm run check` (typecheck + lint + token lint + conventions lint + plan lint + tests) is the gate. The pre-commit hook runs a fast subset; CI runs the whole thing.

Never add AI attribution or `Co-Authored-By` trailers to commit messages. Keep them concise and human.

## Commit and push straight to main

Work goes directly to `main`: no feature branches, no pull requests. Other sessions share the working folder, so stage by explicit path, never stash, reset or switch its branch, run the full gate before every push (a push deploys), never force-push, and push in the same turn you commit. After every push, run `npm run ci:wait`; if CI failed, fix main first. How, including the scratch-worktree route: [`docs/decisions/commit-to-main.md`](docs/decisions/commit-to-main.md).

<!-- END:pace-conventions -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
