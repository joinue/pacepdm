# Help center: what is left

**Started:** 2026-12-16 · **Last updated:** 2026-12-17 · **Status:** All
four stages built and live. What is left is two optional extras and two
open questions for the owner.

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
  Seven pictures (17 Dec): the file menu and the Check In dialog in "Check out
  and check in", the folder access dialog, a BOM and the Add item dialog in
  "Build a BOM", Approval Workflows, and the Approval tab in "Approving your
  own change". The BOM picture shows a line named "E2E Housing ...", because
  the review BOM uses a part the E2E suite made; a cleaner review BOM would
  make a better picture.

## Stage 4: hearing from readers (built 17 Dec)

"Was this helpful?" under each article, searches that found nothing, and
"Help feedback" in the platform admin portal to read them. How it works is in the decision doc.

Migration 087 and `PACE_OPERATOR_EMAILS` are both live (17 Dec): the page
is at `/platform/help` and is a 404 for anyone not on the operator list.

"Was this helpful?" is under every article on the public page and in the
in-app help panel (17 Dec). Not built: any alert when a No arrives. Add one if
the Help feedback page turns out to be read rarely.

## Found while writing

All acted on (17 Dec): the em-dash UI strings were reworded so articles can
quote them, the unenforced metadata "Required" column is gone, a permission
refusal names the permission's label, and an upload over 5 GB says its size
and the limit. Check-out conflicts still show as toasts, which take no help
link.

## Open questions for the owner

1. ~~Address~~: decided 16 Dec, `pacepdm.com/help`. No `help.` subdomain.
2. Where should "Still need a hand?" go: the `mailto:` that exists today, or
   a support address you would rather publish?
3. Should Projects be in the public help while its reporting is switched
   off?
