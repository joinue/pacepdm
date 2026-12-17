import { expect, type Locator, type Page } from "@playwright/test";

/**
 * A file's name in the vault's list, as the person sees it.
 *
 * The vault renders its list twice, cards for a narrow screen and a table for
 * a wide one, and hides one with CSS. Both are in the page, so a plain text
 * locator finds the hidden copy first and then waits for it to appear.
 */
export function vaultFile(page: Page, name: string): Locator {
  return page.getByText(name, { exact: true }).filter({ visible: true }).first();
}

/**
 * Upload a small text file to the vault's root folder through the upload
 * dialog, and wait for the vault to confirm it.
 *
 * Shared because three specs need a file of their own to work on. Each used to
 * carry a copy of these steps, and all three copies waited for a
 * `data-testid` the toolbar no longer has.
 *
 * Pass a name that is unique to the run: file names are unique within a
 * folder, and a repeat is offered as a new version instead of uploaded.
 */
export async function uploadTextFile(page: Page, name: string, body: string) {
  await uploadFile(page, name, "text/plain", Buffer.from(body));
}

/** `uploadTextFile` for any kind of file. */
export async function uploadFile(page: Page, name: string, mimeType: string, buffer: Buffer) {
  await page.goto("/vault");

  // The toolbar's Upload button shows that the vault has loaded and that this
  // account may upload. Exact, so "Upload File" and the like do not match;
  // `.first()` in case an empty folder offers a second one.
  const upload = page.getByRole("button", { name: "Upload", exact: true }).first();
  await expect(upload).toBeVisible({ timeout: 15000 });
  await upload.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Upload File" })).toBeVisible();

  await dialog.locator('input[type="file"]').first().setInputFiles({ name, mimeType, buffer });
  await expect(dialog.getByText(name).first()).toBeVisible();
  await dialog.getByRole("button", { name: "Upload", exact: true }).click();

  await expect(page.getByText("File uploaded", { exact: true })).toBeVisible({ timeout: 15000 });
  // The closing dialog still shows the file's name. Until it is gone, a click
  // on that name can land in the dialog instead of on the vault's row.
  await expect(dialog).toBeHidden({ timeout: 10000 });
}
