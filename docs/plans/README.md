# Plans

Forward-looking work, one file per effort. Distinct from [`../decisions/`](../decisions/), which records choices already made and is kept current forever.

When a plan is finished, delete it — the durable part belongs in a decision doc or in `AGENTS.md`, not here.

## The rule: work updates its plan, in the same commit

A stale plan is worse than no plan. It reads as current, so the next person trusts it — and either re-does something already finished or skips something that isn't.

So: **if your change alters what a plan describes, update that plan in the same commit.** Move the item, strike the finished part, and write down anything you learned that would have saved you an hour.

This is enforced rather than hoped for. Every plan declares the numbers it asserts in a machine-readable block:

```markdown
<!-- plan-metrics
routes-wrapped: 28
raw-fetch: 112
-->
```

`npm run lint:plans` (part of `npm run check`, and run in CI) recomputes each of those from the codebase. If a number has drifted, the build fails and prints the new value. Once the prose is fixed:

```bash
npm run lint:plans -- --update    # syncs the metrics block
```

A plan with no `plan-metrics` block fails too — if a plan genuinely makes no numeric claims, say so in an empty block rather than omitting it, so the omission is a decision rather than an oversight.

Available metrics live in `METRICS` at the top of [`../../scripts/lint-plans.mjs`](../../scripts/lint-plans.mjs). Add one there when a plan needs to assert something new; an undeclared metric name is an error, not a silent pass.

| Plan                                                 | Status                                                                             |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------- |
| [`codebase-hardening.md`](codebase-hardening.md)     | In progress — the route wrapper and `useFetch` adoption                            |
| [`cad-erp-integration.md`](cad-erp-integration.md)   | In progress — decisions settled; the item-master import gates the rest             |
| [`change-control.md`](change-control.md)             | In progress — one item: effectivity is stored and nothing reads it                 |
| [`sales-visibility.md`](sales-visibility.md)         | Lead times built; the change log designed, not built                               |
| [`functional-audit.md`](functional-audit.md)         | Third pass: Stages 1–2 done in code; Stage 3 in progress                           |
| [`production-readiness.md`](production-readiness.md) | In progress — most of it built; DB types wait on an access token                   |
| [`project-board.md`](project-board.md)               | Launch minimum built, with the reporting form; reporting off                       |
| [`issues.md`](issues.md)                             | All seven steps built and live; two settings forms and the open questions remain   |
| [`joinue-safety-rules.md`](joinue-safety-rules.md)   | Paused — items 1 and 2 done; 3 and 8 started; see Where this stopped               |
| [`user-settings.md`](user-settings.md)               | Stage 1 built and live; next is two-factor, which has its own plan                 |
| [`two-factor.md`](two-factor.md)                     | Proposal, checked against the code and Supabase; nothing built                     |
| [`help-center.md`](help-center.md)                   | All four stages built; Stage 4 waits on migration 087 and a Vercel variable        |
| [`file-viewing.md`](file-viewing.md)                 | Stages 0–5 live; next a 3D check on a real phone, then parked items                |
| [`home-page.md`](home-page.md)                       | Steps 1–2 built (Needs you, What's new, Your work); 3–5 next                       |
| [`timezones.md`](timezones.md)                       | Stages 1–3 built; Stage 4 waits on email                                           |
| [`process-products.md`](process-products.md)         | Proposal, reviewed against the code — categories, part fields, formula BOMs        |
| [`erp-export.md`](erp-export.md)                     | Proposal — items and released BOMs to the ERP, NetSuite first; nothing built       |
| [`solidworks-add-in.md`](solidworks-add-in.md)       | Proposal — minimum add-in: check-out/in from SolidWorks, files locked on disk      |
| [`mobile-native-feel.md`](mobile-native-feel.md)     | Shell, panels and dialogs done; device checks, then gestures                       |
| [`long-text.md`](long-text.md)                       | Shared components and MiddleTruncate done; four stages of call sites left          |
| [`mrp-netsuite.md`](mrp-netsuite.md)                 | Proposal — MRP against released BOMs, NetSuite as first data source; nothing built |
| [`share-packages.md`](share-packages.md)             | Steps 1–2 built (checks, notice, Shared page, supplier per link); packages next    |
| [`instant-navigation.md`](instant-navigation.md)     | Proposal: sign-in checked locally, then Cache Components; nothing built            |
