import { expect, test, type Page } from "@playwright/test";

/**
 * The paper-plane cursor. Automated browsers get the standard pointer by default, so these
 * tests opt in with the "on" preference (except the one that checks the default).
 */
async function resetStorage(page: Page, cursor: "on" | "off" | null) {
  await page.goto("/api/ai-status");
  await page.evaluate(async (pref) => {
    localStorage.clear();
    sessionStorage.clear();
    if (pref) localStorage.setItem("noticepilot.cursor", pref);
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase("noticepilot");
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  }, cursor);
}

const canvas = (page: Page) => page.locator("canvas[data-pilot-cursor]");

/** Moves the mouse until the plane is flying (the engine loads on demand). */
async function takeOff(page: Page, x = 400, y = 400) {
  let nudge = 0;
  await expect
    .poll(
      async () => {
        nudge = (nudge + 7) % 21;
        await page.mouse.move(x + nudge, y);
        return page.locator("html").getAttribute("data-pilot-cursor");
      },
      { timeout: 15_000 },
    )
    .toBe("on");
}

test.describe("Paper-plane cursor on a mouse", () => {
  test.skip(({ isMobile }) => isMobile, "Mouse and trackpad only");

  test("replaces the pointer, locks onto buttons and pulls them in", async ({ page }) => {
    test.setTimeout(60_000);
    await resetStorage(page, "on");
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await takeOff(page);

    await expect(canvas(page)).toHaveAttribute("data-mode", "playful");
    await expect(canvas(page)).toHaveAttribute("aria-hidden", "true");
    expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).toBe("none");

    // Over "Get Started": the plane lands, the brackets frame the button, the button leans in.
    const cta = page.locator('main a[href="/app/start"]').first();
    await cta.hover({ position: { x: 12, y: 10 } });
    await expect(canvas(page)).toHaveAttribute("data-state", "press");
    await expect
      .poll(() => page.locator(".np-reticle").evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBeGreaterThan(0.5);
    await expect
      .poll(() => cta.evaluate((el) => parseFloat((el as HTMLElement).style.translate || "0")))
      .toBeLessThan(-1);

    // Moving away lets go of the button, which springs back and drops the offset.
    await page.mouse.move(80, 300, { steps: 4 });
    await expect(canvas(page)).toHaveAttribute("data-state", "none");
    await expect
      .poll(() => cta.evaluate((el) => (el as HTMLElement).style.translate), { timeout: 10_000 })
      .toBe("");
  });

  test("steps aside for text fields and is calmer inside the app", async ({ page }) => {
    await resetStorage(page, "on");
    await page.goto("/app/settings");
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    await takeOff(page, 700, 120);
    await expect(canvas(page)).toHaveAttribute("data-mode", "calm");

    const name = page.getByPlaceholder("Your name");
    await name.hover();
    await expect(canvas(page)).toHaveAttribute("data-state", "text");
    await expect(page.locator(".np-cursor-dot")).toHaveAttribute("data-show", "0");
    expect(await name.evaluate((el) => getComputedStyle(el).cursor)).not.toBe("none");
  });

  test("can be switched off in Settings", async ({ page }) => {
    await resetStorage(page, "on");
    await page.goto("/app/settings");
    await takeOff(page, 700, 120);
    const toggle = page.getByRole("checkbox", { name: /Paper-plane cursor/ });
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await expect(canvas(page)).toHaveCount(0);
    await expect(page.locator("html")).not.toHaveAttribute("data-pilot-cursor", "on");
    expect(await page.evaluate(() => localStorage.getItem("noticepilot.cursor"))).toBe("off");
    await expect(page.getByText("You're using your system's standard pointer.")).toBeVisible();
  });

  test("celebrates a task ticked off in the plan", async ({ page }) => {
    test.setTimeout(60_000);
    await resetStorage(page, "on");
    await page.goto("/app/demo");
    await expect(page.getByText("This is a sample notice.")).toBeVisible({ timeout: 15_000 });
    await page.goto("/app/plan");
    await expect(page.getByRole("heading", { name: "My Plan" })).toBeVisible();
    await takeOff(page, 700, 120);
    await page.getByRole("button", { name: /Mark ".*" complete/ }).first().click();
    await expect(canvas(page)).toHaveAttribute("data-celebrations", "1");
  });

  test("automated browsers keep the standard pointer unless asked", async ({ page }) => {
    await resetStorage(page, null);
    await page.goto("/app/settings");
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    for (let i = 0; i < 4; i++) await page.mouse.move(300 + i * 20, 300);
    await page.waitForTimeout(400);
    await expect(canvas(page)).toHaveCount(0);
    await expect(page.getByText("It isn't shown in automated browsers.")).toBeVisible();
  });
});

test.describe("Paper-plane cursor on a touch screen", () => {
  test.skip(({ isMobile }) => !isMobile, "Touch devices only");

  test("never loads, even when switched on", async ({ page }) => {
    await resetStorage(page, "on");
    await page.goto("/app/settings");
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    await page.getByRole("heading", { name: "Settings", exact: true }).tap();
    await page.waitForTimeout(400);
    await expect(canvas(page)).toHaveCount(0);
    await expect(page.getByText("It appears when you use a mouse or trackpad.")).toBeVisible();
  });
});
