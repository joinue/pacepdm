# Help center: what is left

**Started:** 2026-12-16 · **Last updated:** 2026-12-17 · **Status:** Stages 1
to 3 built (16 and 17 Dec): public pages and search, help inside the app,
dated articles and pictures. 43 articles in ten topics. **Next: Stage 4.**

<!-- plan-metrics
help-category-files: 10-->

> These numbers are verified by `npm run lint:plans`. `help-category-files`
> counts the article files under `src/lib/help/categories/`, so a new topic
> forces this plan to be updated.

How the help center works, and the rules for writing an article, a date or a
picture, are in [`docs/decisions/help-center.md`](../decisions/help-center.md).
This plan keeps only what is not done.

## Stage 3, as built (17 Dec)

- `npm run help:stamp` dates articles from a fingerprint of their words
  (`src/lib/help/updated.json`); the article page shows "Updated". The first
  stamps were set to 16 Dec, the day every topic file last changed.
- `npm run help:shots` photographs the deployed app as the E2E workspace.
  Three pictures so far: the file menu in "Check out and check in", a BOM in
  "Build a BOM", and the Approval tab in "Approving your own change".
- Candidates for the next pictures: the Check In dialog, the Add Item dialog's
  three tabs, Admin Workflows, and the folder access dialog. The BOM picture
  shows a line named "E2E Housing ...", because the review BOM uses a part the
  E2E suite made; a cleaner review BOM would make a better picture.

## Stage 4: hearing from readers

1. Migration: a `help_signals` table (kind, article ref, search text, note,
   created at). **No tenant id and no user id**: it records which article
   failed, not who read it. RLS on, deny-all, added to `probe:rls`.
2. A rate-limited `withPublicRoute` POST to write it. "Was this helpful?"
   under each article, and a record of searches that found nothing.
3. A page in the admin console that only the PACE operator can see. Not a
   tenant's admin page: these are signals about our docs, not about
   anyone's workspace.

## Found while writing, not yet acted on

- Some UI strings use em dashes, so the articles describe rather than quote
  them: "Checked — clear the flag" (lead times), "Step 1 — Verify DNS" and
  "Verified — awaiting IdP metadata" (SSO), "PRELIMINARY — NOT FOR
  PRODUCTION", "Image too large — 10 MB max", and a check-in refusal.
- Metadata fields show a "Required" column that the create dialog cannot
  set.
- A permission refusal shows its raw code ("Forbidden: requires
  file.upload"); `troubleshooting/permission-refused` maps the codes to
  labels until the message says the label itself.
- An upload over 5 GB is refused with "Validation failed", not the size.

Not done from Stage 2's list: links on check-out conflicts (they are toasts,
which take no link) and an optional help link on `EmptyState`. Add either
when an article would answer a question those screens raise.

## Open questions for the owner

1. ~~Address~~: decided 16 Dec, `pacepdm.com/help`. No `help.` subdomain.
2. Where should "Still need a hand?" go: the `mailto:` that exists today, or
   a support address you would rather publish?
3. Should Projects be in the public help while its reporting is switched
   off?
