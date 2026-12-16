# Safety rules adopted from joinue

**Started:** 2026-12-16 · **Last updated:** 2026-12-16 · **Status:** paused 2026-12-16 — items 1 and 2 done; items 3 and 8 started; 4–7 not started. Read [Where this stopped](#where-this-stopped) first.

<!-- plan-metrics
paged-read-files: 64
raw-500-passthrough: 0
gate-tests: 1
agents-md-bytes: 18495
baselined-swallowed-error: 5-->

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

## Where this stopped

Paused on 2026-12-16 at the owner's request, with nothing in flight: every
change below is committed, and nothing of this plan's is staged or left in
the working tree.

**Commits, in order.** `4ff1acc` (paged the reads that copy, release, lock
or total a BOM), `66fb051` (notification counts in the database, migration
073; the last BOM reads), `3cf5f41` (parts "Load more", BOM list uncapped),
`aef88f6` (vault part searches read the new `{ parts, total }`; committed by
another session from these edits), `39d15d9` (the `unpaged-read` rule),
`722e57b` (no database text in error responses). All but `722e57b` were on
`origin/main` when this was written; `722e57b` was local and unpushed.

**Live database.** Migration 073 (`notification_unread_counts`,
`notification_unread_counts_by_ref`) is applied and was checked against a
direct row count for every user with unread notifications. Nothing else here
needs a paste.

**Pick up next, in this order.**

1. **Item 8, finish it.** Fix the 5 baselined `swallowed-error` entries, then
   add `swallowed-error` and the `unchecked-*` rules to `CORRECTNESS_RULES`
   in `scripts/lint-conventions.mjs`. Small and mechanical.
2. **Item 3, the rest of the gates.** Split each rule's matcher out of
   `lint-conventions`, `lint-tokens` and `lint-plans` the way
   `scripts/lib/unpaged-read.mjs` is split, and test it in `src/lib/gates/`.
3. **Item 5**, the `AGENTS.md` budget. Small.
4. **Item 7**, the `vault` bucket's limits. Needs a live introspection first.
5. **Item 6**, the migration ledger and the nightly check.
6. **Item 4** needs the owner's decision before any code: what removing a user
   and offboarding a tenant mean.

**Things that will trip the next person.**

- **Other sessions share this working tree.** Commit through a private index
  built from HEAD (`GIT_INDEX_FILE=... git read-tree HEAD`, add only your own
  paths, build a shared file's blob from HEAD plus only your hunks), and run
  `npm run check` on an export of that index (`git checkout-index -a
--prefix=...`, symlink `node_modules`), not on the shared tree. Measure plan
  metrics on that export.
- **Never run `lint-conventions --update` in the shared tree.** It rewrites
  the baseline from everyone's uncommitted work. Run it in the export.
- **A shape change to an API needs every caller found.** `3cf5f41` changed
  `GET /api/parts` to `{ parts, total }` and missed two vault searches that
  built the URL differently; search for the path in every form
  (`api/parts?`, `` `/api/parts ``, `"/api/parts"`) before committing.
- **Hand-written route mocks need a `.range()` that slices**, or `selectAll`
  loops forever. Changing a shared lib helper breaks every such test at once;
  run the whole suite, not the folder.
- **A plain `throw new Error("…")` meant for a person now shows the generic
  sentence.** Use `badRequest`, `conflict` or `serverError`.
- **The 18 routes the BOM work is converting** still answer through
  `errorResponse` until each is moved onto `withTenant`; that conversion was
  in progress in another session when this paused.

---

## ~~1. PostgREST caps every response silently~~ Done (2026-12-16)

Every server read is bounded, a count, or paged; the parts and BOM lists say
how much they show; and `unpaged-read` in `lint:conventions` fails the build
on a new unbounded read, with no baseline. The rule and its reasons are in
[`../decisions/postgrest-row-cap.md`](../decisions/postgrest-row-cap.md) and
one line of `AGENTS.md`. Commits: 4ff1acc, 66fb051, 3cf5f41, aef88f6 and the
one that adds the rule.

## ~~2. No database or raw error text reaches a user~~ Done (2026-12-16)

The wrapper answers an unexpected throw with a sentence and a reference and
logs the real error under it; maps the Postgres errors a request can cause to
a 409 or 400 with no names; and offers `serverError(sentence, cause)` for a
500 whose consequence a person must know. The routes not yet on the wrapper
answer through `errorResponse`, the same function, until they are converted.
The parts import's per-row report goes through the same mapping. The rule and
its reasons are in
[`../decisions/api-route-contract.md`](../decisions/api-route-contract.md#what-a-failure-tells-the-person)
and `AGENTS.md`.

Left for whoever touches it next: a plain `throw new Error("…")` with a
sentence meant for a person now shows the generic sentence. The known ones
were converted; a new one should be `badRequest`, `conflict` or `serverError`.
`auth/verify-otp` still returns Supabase Auth's message on a 400, which is
auth wording ("Token has expired"), not schema, and was left.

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
a bug wherever it sits. 5 `swallowed-error` violations are frozen today (the header's breadcrumb lookup was fixed 2026-12-16).

**Steps.** Fix the 6. Then mark rules in `lint-conventions.mjs` as `scope` or
`correctness`, and have the baseline refuse entries for a correctness rule.
Every new rule from this plan (items 1, 2 and 4) is a correctness rule and
ships with no baseline.

**Started (2026-12-16).** `CORRECTNESS_RULES` in `scripts/lint-conventions.mjs`
exists and holds `unpaged-read`: a violation of a rule in it fails even in a
baselined file, and `--update` refuses to write one. Still to do: fix the 6
`swallowed-error` entries, then add `swallowed-error` and the
`unchecked-*` rules to the set.
