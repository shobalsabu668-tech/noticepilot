import { expect, test, type Page } from "@playwright/test";

/**
 * A real PDF through the browser pipeline: pdf.js text extraction (its worker
 * is served from /pdfjs), the offline reader, the stored original shown in the
 * Source tab, and removing the document with its tasks.
 */

async function resetStorage(page: Page) {
  await page.goto("/api/ai-status");
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase("noticepilot");
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });
}

/** Print a small notice to PDF with Chromium, so the test needs no fixture file. */
async function noticePdf(page: Page): Promise<Buffer> {
  const printer = await page.context().newPage();
  await printer.setContent(`<!doctype html><html><body style="font:15px serif">
    <h1>Library Clearance Notice</h1>
    <p>All final-year students must return borrowed library books on or before 14 March 2027.</p>
    <p>A fine of Rs. 200 will be charged for every book returned after the deadline.</p>
    <p>Students must collect the no-dues certificate from the library counter.</p>
  </body></html>`);
  const pdf = await printer.pdf({ format: "A4" });
  await printer.close();
  return pdf;
}

test.describe("PDF upload", () => {
  test.beforeEach(async ({ page }) => {
    await resetStorage(page);
  });

  test("extracts text, keeps the original, and confirms before deleting", async ({ page }) => {
    test.setTimeout(90_000);
    const pdf = await noticePdf(page);

    await page.goto("/app/documents");
    await page.locator("input[type=file]").first().setInputFiles({
      name: "library-clearance.pdf",
      mimeType: "application/pdf",
      buffer: pdf,
    });

    const link = page.getByRole("link", { name: "library-clearance.pdf" }).first();
    await expect(link).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Ready").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Failed")).toHaveCount(0);

    await link.click();
    await expect(page).toHaveURL(/\/app\/documents\/doc_/, { timeout: 15_000 });
    await page.getByRole("tab", { name: /Deadlines/ }).click();
    await expect(page.getByText(/14 March 2027|14\/03\/2027/).first()).toBeVisible();

    // The stored original, drawn by pdf.js.
    await page.getByRole("tab", { name: /Source Document/ }).click();
    await page.getByRole("tab", { name: "Original file" }).click();
    await expect(page.getByText("Page 1 of 1")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("link", { name: /Download the original/ })).toBeVisible();

    // Approve a task, then remove the document: the dialog says the task goes too.
    await page.getByRole("tab", { name: /Action Checklist/ }).click();
    await page.getByRole("button", { name: "Approve", exact: true }).first().click();
    await expect(page.getByText("Task added to your dashboard.")).toBeVisible();

    await page.goto("/app/documents");
    await page.getByRole("button", { name: "Remove document" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Remove this document?" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/1 task was created from it/)).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("link", { name: "library-clearance.pdf" }).first()).toBeVisible();

    await page.getByRole("button", { name: "Remove document" }).first().click();
    await dialog.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByRole("link", { name: "library-clearance.pdf" })).toHaveCount(0);
    await page.goto("/app/tasks");
    await expect(page.getByText(/return borrowed library books/i)).toHaveCount(0);
  });
});
