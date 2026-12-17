import { test, expect } from "@playwright/test";
import { uploadTextFile, vaultFile } from "./helpers";

/**
 * Share-link end-to-end.
 *
 * Validates the share-token flow added in commits 30 (storage) and 37
 * (access logging). The test:
 *
 *   1. Uploads a small text file.
 *   2. Opens the file's Share dialog and creates a link
 *      (no password, downloads allowed, never expires). The upload is
 *      WIP, and file links show the released version only, so the link
 *      opts into work in progress (migration 074).
 *   3. Captures the share URL from the link list (it's rendered in a
 *      <code> element).
 *   4. Opens that URL in a fresh anonymous browser context (no cookies,
 *      no storageState) — this is the "anonymous visitor" scenario the
 *      share API must support.
 *   5. Asserts the file name is rendered on the share page, stamped
 *      PRELIMINARY because it is not released.
 *   6. Returns to the share dialog and asserts the activity panel logs
 *      at least one access (the resolve + view-content from step 4).
 *
 * What this does NOT cover:
 *   - Password-gated links (the unlock form is rendered conditionally;
 *     would need a separate test with `password: "..."` on creation).
 *   - The 401 "wrong_password" failure log row.
 *   - Expired/revoked links (the activity panel renders these but they
 *     require time travel or a second create-then-revoke cycle that
 *     would double the runtime — covered by API-level tests if needed).
 */
test.describe("Share link", () => {
  test("anonymous visitor can open a share link and access is logged", async ({
    page,
    browser,
  }) => {
    // Upload, share, visit, then up to 30s for the view count to arrive: more
    // than the default 30s for the whole test.
    test.setTimeout(90_000);
    const fileName = `e2e-share-${Date.now()}.txt`;
    const fileBody = `Share test content ${Date.now()}`;

    await uploadTextFile(page, fileName, fileBody);

    // Open the file's detail panel and the Share dialog.
    await vaultFile(page, fileName).click();
    await expect(page.getByRole("tab", { name: /properties/i })).toBeVisible({
      timeout: 10000,
    });

    // Open the more-actions menu in the detail panel header.
    const moreButton = page.getByRole("button", { name: `Actions for ${fileName}` });
    await moreButton.click();
    await page.getByRole("menuitem", { name: /share link/i }).click();

    // Share dialog opens. Opt into work in progress — the upload has never
    // been released, and a released-only link would show "not released
    // yet" — then create with the other defaults (no password, never
    // expires, downloads allowed).
    await expect(page.getByRole("dialog").getByText(/create a new link/i)).toBeVisible({
      timeout: 5000,
    });
    // By role and name: the checkbox's id sits on Base UI's hidden input,
    // which is never clickable.
    const includeWip = page
      .getByRole("dialog")
      .getByRole("checkbox", { name: /include work in progress/i });
    await includeWip.click();
    await expect(includeWip).toBeChecked();
    await page.getByRole("button", { name: /create link/i }).click();
    await expect(page.getByText(/share link created/i)).toBeVisible({
      timeout: 10000,
    });

    // Pull the URL out of the active-links list. It's rendered in a
    // <code> element inside the dialog.
    const code = page.locator('[role="dialog"] code').first();
    await expect(code).toBeVisible({ timeout: 5000 });
    const shareUrl = (await code.textContent())?.trim();
    expect(shareUrl, "share URL must render in the link list").toBeTruthy();
    expect(shareUrl).toMatch(/\/share\//);

    // Open the link in a fresh, unauthenticated context. NOT using the
    // saved storageState — this is the "anonymous public visitor" path.
    const anon = await browser.newContext();
    const anonPage = await anon.newPage();
    try {
      await anonPage.goto(shareUrl!);
      // The share viewer renders the file name as the page heading.
      await expect(anonPage.getByText(fileName)).toBeVisible({ timeout: 15000 });
      // Not released, so it must say so before anything else.
      await expect(anonPage.getByText(/preliminary document/i)).toBeVisible();
      // Text files render with TextPreview component (a <pre>). Loose
      // assertion: confirm something file-content-y rendered.
      await expect(anonPage.locator("pre, object, img").first()).toBeVisible({
        timeout: 15000,
      });
    } finally {
      await anonPage.close();
      await anon.close();
    }

    // Back in the original tab. The dialog reads its links when it opens and
    // not again, so the count it is showing predates the visit: close it and
    // open it again. The count is written after the guest's response is sent,
    // so allow it a few tries to land.
    const dialog = page.getByRole("dialog");
    const viewsToggle = dialog.locator('button[title="View access activity"]').first();
    await expect(async () => {
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden({ timeout: 3000 });
      await moreButton.click();
      await page.getByRole("menuitem", { name: /share link/i }).click();
      // "1 view", "2 views": anything above zero.
      await expect(viewsToggle).toHaveText(/\b[1-9]\d*\s+views?/i, { timeout: 3000 });
    }).toPass({ timeout: 30000 });

    // And the visit itself is listed under the link.
    await viewsToggle.click();
    await expect(dialog.getByText("Opened link").first()).toBeVisible({ timeout: 10000 });
  });
});
