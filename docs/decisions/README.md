# Standing decisions

One file per decision that constrains future work. Each explains the context, the choice, the alternatives rejected, and the consequence for every change that comes after.

| Decision                                                   | In one line                                                                                                                               |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| [`api-route-contract.md`](api-route-contract.md)           | Every route handler is wrapped in `withTenant`; auth, scoping, validation and error mapping are never hand-rolled.                        |
| [`tenant-isolation.md`](tenant-isolation.md)               | The tenant comes from the session and is applied by the data client, not by each query.                                                   |
| [`rls-new-tables.md`](rls-new-tables.md)                   | Every new table gets RLS in the migration that creates it. Deny-all is the default.                                                       |
| [`hand-applied-migrations.md`](hand-applied-migrations.md) | Migrations are raw SQL pasted into the Supabase dashboard, must be idempotent, and are not a ledger of what is live.                      |
| [`data-fetching.md`](data-fetching.md)                     | Three sanctioned patterns (server component, `useFetch`, `fetchJson`). Raw `fetch` in a client component is a lint error.                 |
| [`design-tokens.md`](design-tokens.md)                     | Semantic tokens only. No raw palette classes, no arbitrary pixel values. Enforced by a linter.                                            |
| [`ios-design.md`](ios-design.md)                           | One iOS-style design shared with the Management Portal: frame and panel, few lines, tinted not striped; where each part of it lives.      |
| [`commit-to-main.md`](commit-to-main.md)                   | Work is committed and pushed straight to `main`; how to do that safely when several sessions share one folder.                            |
| [`testing-strategy.md`](testing-strategy.md)               | What must be tested, what must not, and why route handlers are tested with a mocked Supabase client rather than a live database.          |
| [`feature-folders.md`](feature-folders.md)                 | A feature's UI lives beside its route. A route folder's contents are private to it; what two routes share moves out. Linted.              |
| [`bom-structure.md`](bom-structure.md)                     | BOM hierarchy is derived from `linkedBomId` and never stored; "is this a product" is declared on `parts.isEndItem` and never inferred.    |
| [`perceived-performance.md`](perceived-performance.md)     | Cache the session per request, mutate optimistically, suppress your own realtime echo, and shape skeletons like the page they replace.    |
| [`session-check.md`](session-check.md)                     | The sign-in is verified from the session token in-process, not asked of the Auth server; access is the tenant row, checked every request. |
| [`system-roles.md`](system-roles.md)                       | Four seeded roles, what Manager must never hold, and why a change to `DEFAULT_ROLES` needs a backfill migration.                          |
| [`supplier-access.md`](supplier-access.md)                 | Part shares resolve live and default to released files; release shares are frozen. The two must never converge.                           |
| [`erp-ownership.md`](erp-ownership.md)                     | One owner per fact, chosen per tenant. Systems join on `externalId`, never on part number. PACE cost never flows outward.                 |
| [`self-approval.md`](self-approval.md)                     | An approver may approve their own request by default; a tenant admin can turn it off with one setting.                                    |
| [`retention-and-formats.md`](retention-and-formats.md)     | Nothing in the trash is destroyed on a timer, neutral-format exports are prompted not required, and production is the dev database.       |
| [`user-avatars.md`](user-avatars.md)                       | A profile picture is a private object served at a stable address; one list says who has one, and `UserAvatar` draws a person.             |
| [`postgrest-row-cap.md`](postgrest-row-cap.md)             | A read has a bound, is a count, or pages: PostgREST stops at 1,000 rows silently. Linted, never baselined.                                |
| [`search.md`](search.md)                                   | The database ranks search once, on one 0–100 scale; words match apart, codes match stripped; the palette shows why a row matched.         |
| [`record-history.md`](record-history.md)                   | A file, part, ECO or BOM shows its own history, read from the audit log, to anyone who can see the record: not behind `audit.view`.       |
| [`released-file-reopen.md`](released-file-reopen.md)       | Reopening or obsoleting a released file states its consequence, needs a reason, tells everyone who can see it, on all three paths.        |
| [`revisions.md`](revisions.md)                             | A file's letter moves at the first check-in after a release, never at the reopen; a part's first release keeps its revision.              |
| [`eco-items.md`](eco-items.md)                             | An ECO item's Remove makes it obsolete; a part item carries the design fields it changes; a submitted ECO is decided where it stands.     |
| [`help-center.md`](help-center.md)                         | Help articles are typed data, public at one address, dated by fingerprint, pictured by a script, and checked by tests.                    |
| [`member-removal.md`](member-removal.md)                   | Removing someone keeps their member row, hidden and inactive, so the audit log and every signature still name them.                       |
