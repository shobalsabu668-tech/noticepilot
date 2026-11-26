import { expect, test, type Page } from "@playwright/test";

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

async function loadSample(page: Page) {
  await page.goto("/app?demo=1");
  await expect(page.getByText("DCA-Internal-Assessment-Announcement.pdf").first()).toBeVisible();
}

test.describe("NoticePilot", () => {
  test.beforeEach(async ({ page }) => {
    await resetStorage(page);
  });

  test("landing page renders and links to the app", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: /Your academic documents/i }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Get Started" }).first().click();
    // Get Started is the guided setup, not the dashboard.
    // Client-side navigation; slower when the suite runs in parallel.
    await expect(page).toHaveURL(/\/app\/start/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { name: /turn your notices into a plan/i })).toBeVisible();
  });

  test("an empty dashboard points to setup and the sample; the sample is labelled", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByText("Total Documents")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Turn your documents into a plan" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Start setup/ })).toHaveAttribute("href", "/app/start");
    await expect(page.getByText("DCA-Internal-Assessment-Announcement.pdf")).toHaveCount(0);

    await loadSample(page);
    await expect(page.getByText(/exploring the sample notice/)).toBeVisible();
    await expect(page.getByText("Pending Tasks")).toBeVisible();
  });

  test("document workspace shows extracted deadlines and source", async ({ page }) => {
    await loadSample(page);
    await page.goto("/app/documents/demo_dca_internal_assessment");
    await expect(page.getByText("At a glance")).toBeVisible();
    await page.getByRole("tab", { name: /Deadlines/ }).click();
    await expect(page.getByText(/IA registration deadline/)).toBeVisible();
    await page.getByRole("tab", { name: /Source Document/ }).click();
    await expect(
      page.getByRole("heading", { name: /Department of Computer Applications/ }),
    ).toBeVisible();
  });

  test("tasks: complete a task and export a calendar event", async ({ page }) => {
    await loadSample(page);
    await page.goto("/app/tasks");
    await expect(page.getByRole("button", { name: "New task" })).toBeVisible();
    // Export the first task's calendar event.
    const downloadPromise = page.waitForEvent("download", { timeout: 10_000 });
    await page.getByRole("button", { name: "Export to calendar" }).first().click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain(".ics");

    // Complete a task via its toggle.
    const firstToggle = page.getByRole("button", { name: /Mark complete/ }).first();
    await firstToggle.click();
  });

  test("data persists after a page reload", async ({ page }) => {
    await loadSample(page);
    await page.goto("/app/documents/demo_dca_internal_assessment");
    await expect(page.getByText("At a glance")).toBeVisible();
    await page.reload();
    await expect(page.getByText("At a glance")).toBeVisible();
  });

  test("AI assistant page loads with document context", async ({ page }) => {
    await loadSample(page);
    await page.goto("/app/assistant");
    await expect(page.getByText("Chat context")).toBeVisible();
    await expect(page.getByText("Select all")).toBeVisible();
  });
});
