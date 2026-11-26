import { readFile } from "node:fs/promises";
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

/** Write a record straight into the app's IndexedDB (the app must have opened it once). */
async function putRecord(page: Page, store: string, value: unknown) {
  await page.evaluate(
    ({ store, value }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("noticepilot");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction(store, "readwrite");
          tx.objectStore(store).put(value);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { store, value },
  );
}

/** Load the sample notice via "Explore Demo" (the app no longer seeds it on its own). */
async function openSeededApp(page: Page, path: string) {
  await page.goto("/app?demo=1");
  await expect(page.getByText("DCA-Internal-Assessment-Announcement.pdf").first()).toBeVisible();
  if (path !== "/app") await page.goto(path);
}

test.describe("Data flows", () => {
  test.beforeEach(async ({ page }) => {
    await resetStorage(page);
  });

  test("backup: export, preview and replace-restore", async ({ page }) => {
    test.setTimeout(60_000);
    await openSeededApp(page, "/app/settings");

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export backup" }).click();
    const download = await downloadPromise;
    const exported = JSON.parse(await readFile((await download.path())!, "utf8"));
    expect(exported.documents).toHaveLength(1);
    expect(exported.tasks.length).toBeGreaterThan(0);

    // Restore a backup containing only the first task.
    const trimmed = { ...exported, tasks: exported.tasks.slice(0, 1) };
    await page.locator('input[type="file"][accept="application/json"]').setInputFiles({
      name: "backup.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(trimmed)),
    });

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Restore this backup?")).toBeVisible();
    await expect(dialog.getByText(/1 document · 1 task · 0 conversations/)).toBeVisible();
    await expect(dialog.getByLabel(/Merge with my current data/)).toBeChecked();

    await dialog.getByLabel(/Replace all current data/).check();
    await dialog.getByRole("button", { name: "Replace my data" }).click();
    await expect(page.getByText(/Restored 1 documents, 1 tasks/)).toBeVisible();
    await expect(page.getByText("1 documents · 1 tasks stored locally")).toBeVisible();
  });

  test("backup: a damaged file is rejected before anything changes", async ({ page }) => {
    await openSeededApp(page, "/app/settings");
    // The demo seed is one document with three tasks.
    const counts = page.getByText("1 documents · 3 tasks stored locally");
    await expect(counts).toBeVisible();

    await page.locator('input[type="file"][accept="application/json"]').setInputFiles({
      name: "broken.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({ app: "noticepilot", version: 1, exportedAt: "x", documents: [{}], tasks: [] }),
      ),
    });

    await expect(page.getByText(/damaged or incomplete/)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(counts).toBeVisible();
  });

  test("upload: a stuck processing document can be cancelled", async ({ page }) => {
    await openSeededApp(page, "/app/documents");
    // A document left mid-processing, e.g. by a page reload: no pipeline will finish it.
    await putRecord(page, "documents", {
      id: "doc_stuck",
      name: "stuck-notice.pdf",
      mimeType: "application/pdf",
      size: 1234,
      category: null,
      status: "extracting",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      isDemo: false,
      progress: 0.4,
      stageLabel: "Extracting page 2",
      chunks: [],
      pageCount: null,
      metadata: null,
      analysis: null,
      error: null,
    });
    await page.reload();

    await expect(page.getByText("Extracting page 2")).toBeVisible();
    await page.getByRole("button", { name: "Cancel processing" }).click();
    await expect(page.getByText(/Processing was cancelled\. Upload the file again/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancel processing" })).toHaveCount(0);
  });

  test("reminders: a task due today raises one in-app reminder", async ({ page }) => {
    await openSeededApp(page, "/app/tasks");
    const today = await page.evaluate(() =>
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()),
    );
    await putRecord(page, "tasks", {
      id: "task_e2e_today",
      title: "E2E reminder task",
      description: "",
      priority: "high",
      dueDate: today,
      status: "open",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      documentId: null,
      suggestionId: null,
      source: null,
      aiGenerated: false,
      requiresConfirmation: false,
    });

    await page.reload();
    await expect(page.getByText(/Reminder: "E2E reminder task" is due today/)).toBeVisible();

    // Delivered once: a reload does not repeat it.
    await page.reload();
    await expect(page.getByText("E2E reminder task").first()).toBeVisible();
    // Give the watcher time to run its check before asserting that nothing appeared.
    await page.waitForTimeout(1500);
    await expect(page.getByText(/Reminder: "E2E reminder task"/)).toHaveCount(0);
  });
});
