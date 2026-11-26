import { expect, test, type Page } from "@playwright/test";
import { CORRIGENDUM_TXT, HOSTEL_NOTICE_TXT } from "../unit/fixtures/offlineSamples";

/**
 * Runs against a server with no GEMINI_API_KEY: every result here comes from
 * the offline reader and must still be specific to the uploaded document.
 */

async function resetStorage(page: Page) {
  // A lightweight same-origin page: the landing page renders a WebGL scene,
  // which makes every test slow when the suite runs in parallel.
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

/** From an empty dashboard, open the quick upload dialog (the path that skips setup). */
async function openQuickUpload(page: Page) {
  await page.goto("/app");
  await page.getByRole("button", { name: "Just upload a file" }).click();
}

async function pasteNotice(page: Page, title: string, text: string) {
  await page.getByRole("button", { name: /Paste the text of a notice/ }).first().click();
  await page.getByPlaceholder("e.g. Hostel renewal notice").fill(title);
  await page.getByLabel("Notice text").fill(text);
  await page.getByRole("button", { name: "Analyse text" }).click();
}

test.describe("Offline analysis of your own documents", () => {
  test.beforeEach(async ({ page }) => {
    await resetStorage(page);
  });

  test("a pasted notice gets its own deadlines, fees and checklist", async ({ page }) => {
    test.setTimeout(60_000);
    await openQuickUpload(page);
    await pasteNotice(page, "Hostel renewal notice", HOSTEL_NOTICE_TXT);

    // Client navigation to the new document; slower when the suite runs in parallel.
    await expect(page).toHaveURL(/\/app\/documents\/doc_/, { timeout: 15_000 });
    await expect(page.getByText("Read offline by NoticePilot.")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Hostel Room Renewal for the Academic Year 2027-28" })).toBeVisible();
    await expect(page.getByText("Needs your attention")).toBeVisible();

    await page.getByRole("tab", { name: /Deadlines/ }).click();
    await expect(page.getByText("Hostel fee payment due")).toBeVisible();
    await expect(page.getByText("Renewal form deadline")).toBeVisible();

    await page.getByRole("tab", { name: /Important Information/ }).click();
    await expect(page.getByText("Fees & payments")).toBeVisible();
    await expect(page.getByText("₹45,000").first()).toBeVisible();
    await expect(page.getByText("Documents to bring")).toBeVisible();

    await page.getByRole("tab", { name: /Action Checklist/ }).click();
    // The conditional renewal-form task is flagged "needs confirmation", so there is
    // no bulk button for a single unflagged item: each one is approved on its own.
    await expect(page.getByRole("button", { name: /Approve (all|\d+ confirmed)/ })).toHaveCount(0);
    await expect(page.getByText("needs confirmation")).toHaveCount(1);
    const feeCard = page
      .getByText("Pay hostel fee at the accounts office (₹45,000)")
      .locator("xpath=ancestor::div[.//button[normalize-space()='Approve']][1]");
    await feeCard.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByText("Task added to your dashboard.")).toBeVisible();

    await page.goto("/app/tasks");
    await expect(page.getByText("Pay hostel fee at the accounts office (₹45,000)")).toBeVisible();
  });

  test("the assistant answers from the document without an API key", async ({ page }) => {
    await openQuickUpload(page);
    await pasteNotice(page, "Hostel renewal notice", HOSTEL_NOTICE_TXT);
    await expect(page.getByText("Read offline by NoticePilot.")).toBeVisible({ timeout: 15_000 });

    await page.getByRole("tab", { name: /Ask AI/ }).click();
    await page.getByRole("button", { name: "How much do I have to pay?" }).click();
    await expect(page.getByText(/Hostel fee: ₹45,000/)).toBeVisible();
    await expect(page.getByText("Offline answer · built from quoted passages")).toBeVisible();
  });

  test("comparing a corrigendum with the sample finds the changed deadline", async ({ page }) => {
    await page.goto("/app?demo=1");
    await expect(page.getByText("DCA-Internal-Assessment-Announcement.pdf").first()).toBeVisible();

    await page.goto("/app/documents");
    await pasteNotice(page, "Corrigendum", CORRIGENDUM_TXT);
    await expect(page.getByText("Corrigendum.txt")).toBeVisible();
    await expect(page.getByText("Offline", { exact: true })).toBeVisible();

    await page.goto("/app/assistant");
    await page.getByRole("button", { name: "Select all" }).click();
    await page.getByRole("button", { name: "Compare selected" }).click();
    await expect(page.getByText(/Different dates for/).first()).toBeVisible();
    await expect(page.getByText(/One document explicitly supersedes another/).first()).toBeVisible();
  });
});
