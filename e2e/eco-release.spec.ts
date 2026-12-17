import { test, expect } from "@playwright/test";

/**
 * ECO release smoke flow.
 *
 * Drives the ECO state machine as far as the test tenant's workflow
 * config allows. The full DRAFT → SUBMITTED → IN_REVIEW → APPROVED →
 * IMPLEMENTED chain depends on:
 *   - An approval workflow being configured (or not — DRAFT can submit
 *     to nothing if no workflow matches, but reviewers can't progress).
 *   - The current test user being a member of the right approval group.
 *   - At least one ECO item linked (the IMPLEMENTED transition is the
 *     one that actually freezes files; without items it's a no-op).
 *
 * Rather than seed all of that, this test exercises what we *can*
 * deterministically validate against any tenant configuration:
 *   1. Creating an ECO succeeds and the new ECO is selectable.
 *   2. The detail panel renders the correct status badge for DRAFT.
 *   3. The status-transition controls render at least one button
 *      (DRAFT always has "Submit for Review" per status-flows).
 *   4. Clicking submit on an ECO with no items is refused, with the
 *      reason and the way forward. An ECO that would change nothing is
 *      not submitted (docs/plans/product-review.md, C1); it used to be
 *      offered "Continue anyway" and could go all the way to Implemented.
 *
 * Freeze enforcement is not directly verified here — it requires an
 * implemented ECO with linked files, which can't be built up in a
 * single test run without a pre-seeded workflow. The unit/API tests in
 * src/app/api/files/[fileId]/metadata/route.test.ts cover the actual
 * "frozen file rejects edits" branch.
 */
test.describe("ECO release flow", () => {
  test("create an ECO and attempt to submit for review", async ({ page }) => {
    const title = `E2E Release Test ${Date.now()}`;

    await page.goto("/ecos");
    await expect(
      page.getByRole("heading", { name: /eco|engineering change/i }).first()
    ).toBeVisible({ timeout: 15000 });

    await page.getByRole("button", { name: /new eco/i }).click();
    await expect(page.getByRole("dialog").getByText(/new engineering change order/i)).toBeVisible({
      timeout: 5000,
    });

    // Inside the dialog: the page's search box is labelled by "title" too.
    const form = page.getByRole("dialog");
    await form.getByLabel("Title").fill(title);
    await form.getByLabel("Description").fill("E2E ECO release smoke test");

    await form.getByRole("button", { name: "Create ECO" }).click();
    await expect(page.getByText(/eco created/i)).toBeVisible({ timeout: 10000 });

    // After creation the ECOs view auto-selects the new ECO. The status
    // badge for a freshly-created ECO is "Draft".
    // A new ECO opens on its items with "Add Affected Item" already up, the
    // direct path to its first part. This test wants the empty ECO: close it.
    const addItem = page.getByRole("dialog", { name: "Add Affected Item" });
    await expect(addItem).toBeVisible({ timeout: 10000 });
    await page.keyboard.press("Escape");
    await expect(addItem).toBeHidden();

    // The open ECO's heading; its row in the list carries the title too.
    await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/draft/i).first()).toBeVisible({ timeout: 10000 });

    // The DRAFT state always offers "Submit for Review" per
    // VALID_TRANSITIONS in src/app/(dashboard)/ecos/constants.ts.
    const submit = page.getByRole("button", { name: /submit for review/i });
    await expect(submit).toBeVisible({ timeout: 5000 });
    await submit.click();

    // The ECO has zero items, so it is not submitted: the page says why and
    // offers the way forward. The ECO stays a Draft.
    const refusal = page.getByRole("alertdialog");
    await expect(refusal.getByText("This ECO has no items")).toBeVisible({ timeout: 10000 });
    await expect(refusal.getByRole("button", { name: "Add an item" })).toBeVisible();
    await refusal.getByRole("button", { name: "Close" }).click();
    await expect(page.getByText(/draft/i).first()).toBeVisible();
  });
});
