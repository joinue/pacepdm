import { test, expect } from "@playwright/test";
import { uploadTextFile, vaultFile } from "./helpers";

/**
 * One pass through what a new workspace does first: make a part, put a file
 * in the vault, start a BOM, raise an ECO.
 *
 * Every run creates its own records and nothing removes them, so each name
 * carries the run's timestamp. A fixed name fails the second run: file names
 * and BOM names are unique within a workspace, and a part or an ECO that is
 * there twice makes `getByText` match two elements.
 *
 * Locators are scoped to the open dialog and matched exactly where the page
 * has a near-duplicate. The "New Part" button and the "New Part" dialog title
 * are both on screen at once, and a role name matches as a case-insensitive
 * substring unless told otherwise.
 */
const run = Date.now();

test.describe("Golden path", () => {
  test("dashboard loads", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
  });

  test("create a part", async ({ page }) => {
    const name = `E2E Housing ${run}`;

    await page.goto("/parts");
    await expect(page.getByRole("heading", { name: "Parts Library" })).toBeVisible({
      timeout: 10000,
    });

    await page.getByRole("button", { name: "New Part" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "New Part" })).toBeVisible();

    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByLabel("Description", { exact: true }).fill("Created by the E2E suite");
    await dialog.getByRole("button", { name: "Create Part" }).click();

    await expect(page.getByText("Part created", { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(name).first()).toBeVisible();
  });

  test("upload a file to the vault", async ({ page }) => {
    const fileName = `e2e-golden-${run}.txt`;

    await uploadTextFile(page, fileName, "E2E test file content");

    await expect(vaultFile(page, fileName)).toBeVisible();
  });

  test("create a BOM", async ({ page }) => {
    const name = `E2E Assembly ${run}`;

    await page.goto("/boms");
    await page.getByRole("button", { name: "New BOM" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "New Bill of Materials" })).toBeVisible();

    await dialog.getByLabel("Name", { exact: true }).fill(name);
    await dialog.getByRole("button", { name: "Create BOM" }).click();

    await expect(page.getByText("BOM created", { exact: true })).toBeVisible({ timeout: 10000 });
  });

  test("create an ECO", async ({ page }) => {
    const title = `E2E Change ${run}`;

    await page.goto("/ecos");
    await page.getByRole("button", { name: "New ECO" }).click();

    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "New Engineering Change Order" })
    ).toBeVisible();

    await dialog.getByLabel("Title", { exact: true }).fill(title);
    await dialog.getByLabel("Description", { exact: true }).fill("Created by the E2E suite");
    await dialog.getByRole("button", { name: "Create ECO" }).click();

    await expect(page.getByText("ECO created", { exact: true })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(title).first()).toBeVisible();
  });

  test("navigate all main sections", async ({ page }) => {
    // Every page's own <h1>. If a page crashes, its heading never appears.
    const sections = [
      { path: "/", heading: "Dashboard" },
      { path: "/vault", heading: /vault/i },
      { path: "/parts", heading: "Parts Library" },
      { path: "/boms", heading: "Bill of Materials" },
      { path: "/ecos", heading: "Engineering Change Orders" },
      { path: "/approvals", heading: "Approvals" },
    ];

    for (const { path, heading } of sections) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading, level: 1 }).first()).toBeVisible({
        timeout: 10000,
      });
    }
  });
});
