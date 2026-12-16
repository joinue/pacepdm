# Safety rules adopted from joinue

**Started:** 2026-12-16 · **Last updated:** 2026-12-16 · **Status:** item 1 done; items 3 and 8 started; the rest not started

<!-- plan-metrics
paged-read-files: 50
raw-500-passthrough: 1
gate-tests: 1
agents-md-bytes: 16890
baselined-swallowed-error: 6
-->

Joinue (`~/Documents/projects/joinue-2.0`) runs on the same stack (Next 16,
Supabase, hand-applied migrations) and has about 2,200 commits of rules behind
it. Most of its rulebook is specific to a social app. Eight of its rules close
gaps that pacepdm also has, and we are adopting all eight. Each one names
joinue's source so you can read the original before porting it. **Port the
idea, not the file:** joinue uses Server Actions and `ActionResult`, and
pacepdm uses `withTenant` route handlers.

Ordered by risk. Item 1 is a cliff nobody has reached yet (see below), but it
is the one that would corrupt data rather than just look wrong.

When an item is done, move its rule into `AGENTS.md` (one line) and its
rationale into `docs/decisions/`, then strike it here. Delete this plan when
all eight are done.

---

## ~~1. PostgREST caps every response silently~~ Done (2026-12-16)

Every server read is bounded, a count, or paged; the parts and BOM lists say
how much they show; and `unpaged-read` in `lint:conventions` fails the build
on a new unbounded read, with no baseline. The rule and its reasons are in
[`../decisions/postgrest-row-cap.md`](../decisions/postgrest-row-cap.md) and
one line of `AGENTS.md`. Commits: 4ff1acc, 66fb051, 3cf5f41, aef88f6 and the
one that adds the rule.

## 2. No database or raw error text reaches a user

**Joinue source:** the "Data and errors" section of `AGENTS.md`,
`src/lib/db-error.ts` (`dbErr`, `dbMessage`), `scripts/lint-raw-db-errors.mjs`.

**The bug.** `withTenant` returns `err.message` on any unexpected 500
([`api-route.ts`](../../src/lib/api-route.ts), the final catch), and about 88
routes do `throw new Error(error.message)` with a Supabase error. A Postgres
message names tables, columns and constraints, and it reaches every customer's
toast.

**This reverses a standing decision.** `docs/decisions/api-route-contract.md`
says the wrapper "returns 500 with the real message". The reason for that
choice (a generic "Something went wrong" hides the cause) still holds, but
the right home for the real message is the log, not the client.

**Steps.**

1. `ApiFailure` messages pass through unchanged. They are written for a
   person.
2. Anything else: `log.error` with the full error and route context (already
   done), then return a fixed sentence plus a short reference id that also
   appears in the log line, so a support request can be matched to it.
3. Map the Postgres codes users can actually cause to `ApiFailure`s before
   the generic fallback: `23505` → `conflict`, `23503` → `conflict` ("still
   in use"), `23514` / `22P02` → `badRequest`. Cover each in the wrapper's
   tests.
4. Sweep the 3 call sites that return `error.message` directly.
5. Grep for routes that throw a plain `Error` because they mean its message
   for the user. Those become `ApiFailure`s first, or their message is lost.
6. Update `api-route-contract.md` and the error-handling line in `AGENTS.md`.

## 3. Every gate proves it fails

**Joinue source:** "A gate's passing result is worthless until its failing
result is shown" (the "Data and errors" section of `AGENTS.md`),
`scripts/fixtures/`, `src/lib/gates/`.

`lint-conventions`, `lint-tokens` and `lint-plans` have no tests. If a regex
breaks, the check passes everything, and the green build looks the same.

**Steps.** For each gate, add fixtures with one passing and one failing file
per rule, and a test that runs the gate on them and asserts the failures by
rule id. Decide where the tests live and make sure `npm test` runs them:
`run-vitest.mjs` covers `src/` today. New gates from this plan ship with their
fixtures in the same commit.

**Started (2026-12-16).** The pattern is set by `unpaged-read`: its matcher
lives in `scripts/lib/unpaged-read.mjs` (with a `.d.mts` for types), and
`src/lib/gates/unpaged-read.test.ts` asserts the shapes it must flag and the
shapes it must pass, and fails if the matcher is broken (checked by breaking
it). Gate tests live in `src/lib/gates/` because `npm test` covers `src/`
only. Still to do: the rest of `lint-conventions`, `lint-tokens` and
`lint-plans`, whose rules are inline in their scripts and need the same split.

## 4. Every foreign key declares its delete behavior

**Joinue source:** the "Account deletion" section of `AGENTS.md`,
`src/lib/supabase/schema-profile-fks.test.ts`,
`docs/decisions/account-deletion-policy.md`.

Many foreign keys to `tenant_users` declare no `on delete` (`boms`, `parts`,
`approval_requests`, `approval_decisions` and others), so they default to
`no action` and block the delete. For a PDM with an audit trail, blocking may
be right: users are deactivated, not deleted. But that is unwritten, and a
customer will eventually ask us to remove a user or offboard a tenant.

**Steps.**

1. Write `docs/decisions/user-and-tenant-deletion.md`. Decide what removing a
   user means (deactivate only?), what a tenant offboarding deletes, and
   which rows survive for audit.
2. Classify every foreign key against it: `cascade` for rows the parent owns,
   `set null` for shared records (and the column must be nullable, or the
   delete fails forever), `restrict` written out deliberately where history
   must survive.
3. Write one migration that makes every declaration explicit.
4. Add a schema test that fails on any foreign key without an explicit
   `on delete`, reading the schema dump the way joinue's test does.

## 5. AGENTS.md has a budget that only goes down

**Joinue source:** the "How this file works" section of `AGENTS.md`,
`scripts/lint-agents-docs.mjs`.

`AGENTS.md` is about 16 KB and loads on every AI session. Joinue caps its
rulebook with a token budget that only ratchets down. A new lesson goes in the
header comment of the code it guards or in a decision doc, and the rulebook
gets one line at most. The same gate checks that every `path` + heading
reference still lands.

**Steps.** Add the gate (budget = today's size), wire it into `npm run lint`,
and add the "how this file works" rules to the top of `AGENTS.md`. A first
trim is optional: the ratchet alone stops the growth.

## 6. Migrations record themselves; verify by artifact, nightly

**Joinue source:** the "Migrations" section of `AGENTS.md`,
`scripts/lint-migration-versions.mjs`, `scripts/check-migrations-applied.mjs`,
`.github/workflows/probes.yml`.

`hand-applied-migrations.md` already says to verify by introspection. What is
missing:

1. A `migration_ledger` table (with RLS, deny-all), and a lint rule that every
   new migration ends with its own idempotent insert into it. This is a
   record of what was pasted, not proof that it worked: a half-applied
   migration still records itself.
2. Each migration declares one cheap check that it took effect (a column,
   function or policy that exists). A nightly job runs those checks and
   `probe:rls` against production. Today the RLS probe runs only in CI on
   push, so drift between deploys goes unseen.

## 7. Storage buckets carry their own limits

**Joinue source:** the "Storage buckets" section of `AGENTS.md`,
`docs/decisions/storage-buckets.md`.

The `vault` bucket predates the migrations. Migration 024 notes "this
migration does NOT create the vault bucket", so its configuration is in no
migration.

**Steps.** Introspect `storage.buckets` and its policies, then write a
migration that records the bucket's configuration idempotently and sets
`file_size_limit`. `allowed_mime_types` is probably impractical for CAD
formats, so write that down as a decision instead of leaving it as an
omission. Writes go through the service role today, so confirm there are no
bucket-wide policies and that a client upload with `x-upsert` is refused.
Verify both ways, as a real session.

## 8. A correctness gate never inherits a scope decision

**Joinue source:** the "Calling a Server Action from the client" section of
`AGENTS.md`.

The conventions baseline freezes older code so a rule can be adopted without
fixing everything at once. That is right for scope rules (`unwrapped-route`,
`raw-console`, `raw-fetch`). It is wrong for a correctness rule, which flags
a bug wherever it sits. 6 `swallowed-error` violations are frozen today.

**Steps.** Fix the 6. Then mark rules in `lint-conventions.mjs` as `scope` or
`correctness`, and have the baseline refuse entries for a correctness rule.
Every new rule from this plan (items 1, 2 and 4) is a correctness rule and
ships with no baseline.

**Started (2026-12-16).** `CORRECTNESS_RULES` in `scripts/lint-conventions.mjs`
exists and holds `unpaged-read`: a violation of a rule in it fails even in a
baselined file, and `--update` refuses to write one. Still to do: fix the 6
`swallowed-error` entries, then add `swallowed-error` and the
`unchecked-*` rules to the set.
