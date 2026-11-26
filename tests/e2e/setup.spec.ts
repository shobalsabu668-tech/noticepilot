import { expect, test, type Page } from "@playwright/test";
import { HOSTEL_NOTICE_TXT } from "../unit/fixtures/offlineSamples";

async function resetStorage(page: Page) {
  // A lightweight same-origin page (the landing page renders a WebGL scene).
  await page.goto("/api/ai-status");
  await page.evaluate(async () => {
    localStorage.clear();
    sessionStorage.clear();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase("noticepilot");
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });
}

/** Pages must fit the screen: no sideways scrolling on phones. */
async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "page is wider than the screen").toBeLessThanOrEqual(1);
}

test.describe("Get Started: guided setup", () => {
  test.beforeEach(async ({ page }) => {
    await resetStorage(page);
  });

  test("walks from an empty account to a dated plan", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/app/start");

    // 1. About you
    await expect(page.getByRole("heading", { name: /turn your notices into a plan/i })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await page.getByPlaceholder("Your first name (optional)").fill("Asha");
    await page.getByText("Day first").click();
    await page.getByRole("button", { name: "Continue" }).click();

    // 2. Add documents
    await expect(page.getByRole("heading", { name: "Add what's on your plate" })).toBeVisible();
    const review = page.getByRole("button", { name: /Review what we found/ });
    await expect(review).toBeDisabled();
    await page.getByRole("button", { name: /Paste the text of a notice/ }).click();
    await page.getByPlaceholder("e.g. Hostel renewal notice").fill("Hostel renewal notice");
    await page.getByLabel("Notice text").fill(HOSTEL_NOTICE_TXT);
    await page.getByRole("button", { name: "Analyse text" }).click();
    await expect(page.getByText(/\d+ dates · \d+ tasks · \d+ fees found/)).toBeVisible({ timeout: 20_000 });
    await expectNoSidewaysScroll(page);
    await expect(review).toBeEnabled();
    await review.click();

    // 3. Review: conditional instructions start unticked.
    await expect(page.getByRole("heading", { name: "Here's what we found" })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expect(page.getByRole("checkbox", { name: /Pay hostel fee at the accounts office/ })).toBeChecked();
    const conditional = page.getByRole("checkbox", { name: /Fill in the renewal form/ });
    await expect(conditional).not.toBeChecked();
    await conditional.check();
    await page.getByRole("button", { name: /Add 2 tasks and build my plan/ }).click();

    // 4. The plan
    await expect(page.getByRole("heading", { name: /Here's your plan, Asha/ })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expect(page.getByText(/^2 tasks from 1 document\./)).toBeVisible();
    await expect(page.getByText("Pay hostel fee at the accounts office (₹45,000)")).toBeVisible();
    await expect(page.getByText(/Fill in the renewal form/).first()).toBeVisible();
    await expect(page.getByText(/^Start /).first()).toBeVisible();

    await page.getByRole("button", { name: /Go to my dashboard/ }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("heading", { name: /Asha/ })).toBeVisible();

    // The plan lives on in My Plan.
    await page.goto("/app/plan");
    await expect(page.getByRole("heading", { name: "My Plan" })).toBeVisible();
    await expect(page.getByText("Pay hostel fee at the accounts office (₹45,000)")).toBeVisible();
  });

  test("progress survives a reload", async ({ page }) => {
    await page.goto("/app/start");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Add what's on your plate" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Add what's on your plate" })).toBeVisible();
  });
});

test.describe("Explore Demo", () => {
  test.beforeEach(async ({ page }) => {
    await resetStorage(page);
  });

  test("opens the analysed sample, with a way into setup", async ({ page }) => {
    await page.goto("/app/demo");
    await expect(page).toHaveURL(/\/app\/documents\/demo_dca_internal_assessment/);
    await expect(page.getByText("This is a sample notice.")).toBeVisible();
    await expect(page.getByText("At a glance")).toBeVisible();
    await expectNoSidewaysScroll(page);

    await page.getByRole("link", { name: "See its plan" }).click();
    await expect(page.getByRole("heading", { name: "My Plan" })).toBeVisible();
    await expect(page.getByText("Submit Machine Learning Assignment 3")).toBeVisible();
    await expectNoSidewaysScroll(page);

    await page.goto("/app/documents/demo_dca_internal_assessment");
    await page.getByRole("link", { name: "Get started with my documents" }).click();
    await expect(page).toHaveURL(/\/app\/start/);
    await expect(page.getByRole("heading", { name: /turn your notices into a plan/i })).toBeVisible();
  });
});
