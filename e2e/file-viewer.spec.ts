import { test, expect } from "@playwright/test";
import { uploadFile, vaultFile } from "./helpers";

/**
 * A PDF in the vault, read in the app's own viewer (pdf.js), at a desk and
 * on a phone. Runs in both the "chromium" and the "phone" projects.
 *
 * At a desk every page is in the panel, with a page count. On a phone page 1
 * is a picture that scrolls with the page, and a tap opens the full window,
 * which shows every page. An iPhone's own viewer showed page 1 only.
 */

/** A two-page PDF, built by hand so the test carries no fixture file. */
function twoPagePdf(): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> >> >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>",
  ];
  const text = (s: string) => {
    const body = `BT /F1 24 Tf 72 700 Td (${s}) Tj ET`;
    return `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
  };
  objects.push(text("Sheet one"), text("Sheet two"));
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) pdf += `${String(at).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

test.describe("PDF viewer", () => {
  test("shows every page of a PDF", async ({ page, isMobile }) => {
    // An upload, a folder listing and pdf.js's first load.
    test.setTimeout(120_000);
    const fileName = `e2e-viewer-${Date.now()}.pdf`;
    await uploadFile(page, fileName, "application/pdf", twoPagePdf());
    await vaultFile(page, fileName).click();

    if (isMobile) {
      const firstPage = page.getByRole("button", { name: `Open ${fileName}` });
      await expect(firstPage).toBeVisible({ timeout: 20000 });
      await expect(firstPage.getByText("2 pages")).toBeVisible({ timeout: 20000 });
      await firstPage.tap();
      const viewer = page.getByRole("dialog", { name: fileName });
      await expect(viewer.getByText("1 / 2")).toBeVisible({ timeout: 20000 });
      await viewer.getByRole("button", { name: "Next page" }).tap();
      await expect(viewer.getByText("2 / 2")).toBeVisible();
      await viewer.getByRole("button", { name: "Close" }).tap();
      await expect(viewer).toBeHidden();
    } else {
      await expect(page.getByText("1 / 2")).toBeVisible({ timeout: 20000 });
      await expect(page.locator(".pdfViewer .page")).toHaveCount(2);
      await page.getByRole("searchbox", { name: "Search in the PDF" }).fill("Sheet two");
      await expect(page.getByText("1 of 1")).toBeVisible({ timeout: 10000 });
    }
  });
});
