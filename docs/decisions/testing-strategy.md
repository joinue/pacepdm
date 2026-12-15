# Testing strategy

**Status:** active

## What must be tested

**1. Business logic and engines.** The parts of the system where a wrong answer is silent and expensive:

- `approval-engine.ts` — who is asked to approve what, in which order, and what happens on rejection.
- `bom-rollup.ts` — quantity and cost rollup through nested BOM levels.
- `folder-access.ts` — the ACL resolver. A bug here is a permission bug.
- `permissions.ts` — especially `permissionsExceedingActor`, which is the privilege-escalation guard.
- `status-flows.ts` — which transitions are legal from which state.

**2. Route handlers.** Every route that resolves a record by id, and every route that mutates. Test with a mocked Supabase client (see below). At minimum: the 401 path, the 403 path, the cross-tenant 404, and the happy path.

**3. Interactive components with real logic.** A component that computes, filters, validates, or manages a state machine. `vault-file-list` (selection and bulk actions), `part-form-dialog` (validation), `add-item-dialog` (quantity math), `approval-timeline` (state rendering), `mention-input` (parsing).

**4. Full journeys, in Playwright.** Upload → check out → check in. ECO draft → submit → approve → release. Share link create → open as anonymous → download.

## What must not be tested

Presentational primitives with no logic. A test that asserts `<Badge>` renders its children inside a `<span>` costs maintenance and catches nothing. If the component has no branch, no state, and no computation, skip it.

**Test behavior, not markup.** Query by role and label, not by class name. A test that breaks when you rename a CSS class is a test that will be deleted rather than fixed.

## Why route handlers use a mocked Supabase client

The alternative is a live test database, which buys real SQL semantics at the cost of a schema to keep in sync, seed data to maintain, cleanup between tests, and a CI service container. For a project where migrations are applied by hand ([`hand-applied-migrations.md`](hand-applied-migrations.md)), the "keep the test schema in sync" cost is the one we can least afford — the test database would drift from production and produce confident, wrong results.

The mock in [`src/app/api/tenant-isolation.test.ts`](../../src/app/api/tenant-isolation.test.ts) takes a sharper approach than a stub: it **records the filters the route applied** and lets the test assert on them. That is how it can verify that a list route actually called `.eq("tenantId", …)` rather than just that it returned an empty array. That property is the reason the mock earns its keep, and new route tests should use it the same way.

The tradeoff is explicit: these tests verify the handler's logic and its authorization decisions. They do not verify that the SQL is valid. Playwright covers that end of it.

## The two tenant-guard styles, and which to write

The existing tests distinguish:

1. **SQL-level guard** — the query carries `.eq("tenantId", …)`, so a cross-tenant row never comes back.
2. **Application-level guard** — the query fetches by id, then the handler compares `row.tenantId` in JavaScript.

New code produces style 1 automatically, because the scoped client from `withTenant` applies the filter ([`api-route-contract.md`](api-route-contract.md)). Style 2 exists in older routes and is tested so a refactor cannot silently drop it. Do not write new style-2 guards.

## Running

| Command                 | What                |
| ----------------------- | ------------------- |
| `npm test`              | Vitest, once        |
| `npm run test:watch`    | Vitest, watching    |
| `npm run test:coverage` | With V8 coverage    |
| `npm run e2e`           | Playwright journeys |
| `npm run check`         | Everything CI runs  |

Tests colocate with their source as `*.test.ts(x)`. A test far from its subject gets stale.

## The Playwright journeys run against production

There is one Supabase project, by decision, so the journeys in `e2e/` have nowhere else to run. Two things make that acceptable:

- **Everything a run creates belongs to the workspace of the account it signs in as.** That account must be the Admin of a workspace used for nothing else, never a member of a real one. Tenant isolation keeps what the suite creates out of everyone else's.
- **`e2e/global-setup.ts` refuses to start** unless `E2E_SUPABASE_PROJECT` names the Supabase project the run may write to and, for a local app, unless that app is configured for the same project.

Nothing cleans up after a run. Each one leaves a part, a BOM, two ECOs, three small files and a share link in the test workspace. That is why every name carries the run's timestamp, and why the workspace must be one nobody reads.

**Settings.** Four are required and one is optional:

| Variable                    | What                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `E2E_BASE_URL`              | The app to drive. Defaults to `http://localhost:3000`.                                                                   |
| `E2E_SUPABASE_PROJECT`      | The project ref: the `abcd1234` in `https://abcd1234.supabase.co`.                                                       |
| `E2E_EMAIL`, `E2E_PASSWORD` | The test workspace's Admin. Use a mailbox someone can read; whatever the app emails that account goes there.             |
| `E2E_INVITE_EMAIL_BASE`     | Optional. A mailbox someone reads. The invitation test sends a real email to an alias of it, and skips when it is unset. |

Locally they go in `.env.e2e.local`, which git ignores and `playwright.config.ts` reads. In CI they are repository secrets.

**When it runs.** [`.github/workflows/e2e.yml`](../../.github/workflows/e2e.yml) runs the suite nightly against the deployed app, and on demand from the Actions tab. It tests what is deployed, not what was just pushed, so it is not part of `npm run check` or of the push gate. Until the secrets exist the nightly run reports "not configured" and passes. The repository is public, so the job uploads no screenshots or traces.

**Writing a journey.**

- Scope locators to the open dialog, and match names exactly where a page has near-duplicates. A role name matches as a case-insensitive substring by default, and the login page has both "Sign In" and "Sign in with SSO": the loose form matched two buttons, Playwright refused to click either, and the suite could not sign in for as long as it existed.
- Give every record a name unique to the run.
- Reach fields by label. If `getByLabel` cannot find one, the label is not attached to its input, and the fix belongs in the component, not in the query.
- Three specs need a file of their own; `uploadTextFile` in `e2e/helpers.ts` is the one copy of those steps.

## What the coverage number counts

`vitest.config.mts` sets `coverage.include` to all of `src`. Without it, V8 reports only the files a test happened to import — an untested file is **absent from the report rather than scored as zero**, so the headline percentage describes the tested corner of the codebase and says nothing about the rest. It read 55.89% while covering 67 of 345 source files; the same run over the whole tree read 13.35%.

Excluded: test files, `__mocks__`, `src/types` (no runtime statements), and the `loading`/`error`/`not-found` segment shells, which are static markup or a one-line handoff to a covered primitive.

Thresholds are set a point or two under the current numbers, so coverage cannot slide backwards unnoticed. **Raise them when you clear real ground; never lower one to go green.** They are a ratchet, not a goal — the list at the top of this file is still the goal.

## Component tests: three things that bite

- **jsdom applies no CSS.** A component with both a `md:hidden` mobile view and a `hidden md:block` desktop view renders both, so every `getByText` is ambiguous. Scope with `within(...)`.
- **base-ui menus, dialogs and popovers portal asynchronously.** Use `findAllByRole` after opening one; the synchronous query finds nothing and reads like the component is broken.
- **Query by label — and fix the component when you can't.** A `<Label>` with no `htmlFor` labels nothing, for a screen reader as much as for a test. Add the `htmlFor`/`id` pair rather than falling back to a placeholder or test id.

## Consequences

- A PR touching `approval-engine`, `bom-rollup`, `folder-access`, or `permissions` without a test change should be questioned.
- A new route that resolves a record by id adds a case to the tenant-isolation suite. That file is the registry of what is proven safe.
- Coverage is not a target. The list at the top of this file is the target. The thresholds exist to stop regression, not to be chased.
