import { test, expect } from "@playwright/test";
import { visitWorkspace } from "./workspace-visit.js";

test.use({ storageState: { cookies: [], origins: [] } });

for (const width of [320, 1280]) {
  test(`the Do Not Disturb reminder flips in before focus at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.getByRole("button", { name: "Continue to Study Room", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await visitWorkspace(page, "Study");
    await page.getByRole("button", { name: "Start focus", exact: true }).click();
    const card = page.getByRole("dialog", { name: "Give your phone the next 25 minutes off" });
    await expect(card).toBeVisible();
    await expect(card.getByRole("button", { name: "I'm set, start focus" })).toBeFocused();
    await expect(card).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Start focus", exact: true })).toBeFocused();
    await page.getByRole("button", { name: "Start focus", exact: true }).click();
    await page.getByRole("button", { name: "I'm set, start focus" }).click();
    await expect(page.getByRole("button", { name: "Pause focus", exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
  });
}

test("Escape on the reminder keeps a student in Locked In", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("studyroom.studiedMinutes.v1", "5000"));
  await page.goto("/");
  await page.getByRole("button", { name: "Continue to Study Room", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator(".modes-menu > summary").click();
  await page.getByRole("button", { name: "Enter Locked In", exact: true }).click();
  await expect(page.locator(".lock-in-mode")).toHaveCount(1);
  await visitWorkspace(page, "Study");
  await page.locator('[data-action="start"]').click();
  await expect(page.getByRole("dialog", { name: /Give your phone/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: /Give your phone/ })).toHaveCount(0);
  await expect(page.locator(".lock-in-mode")).toHaveCount(1);
});

test("the reminder scrolls on a phone held sideways", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto("/");
  await page.getByRole("button", { name: "Continue to Study Room", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await visitWorkspace(page, "Study");
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  const start = page.getByRole("button", { name: "Start anyway" });
  await start.scrollIntoViewIfNeeded();
  await expect(start).toBeInViewport();
  await start.click();
  await expect(page.getByRole("button", { name: "Pause focus", exact: true })).toBeVisible();
});
