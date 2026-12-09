import { test, expect } from "@playwright/test";

for (const width of [320, 1280]) {
  test(`a new student sees the rooms and what opens them at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.getByRole("button", { name: "Continue to Study Room", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.locator(".modes-menu > summary").click();
    await expect(page.getByText("Opens at 3 h · 3 h to go")).toBeInViewport();
    await expect(page.getByRole("button", { name: "Enter Café" })).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    await page.evaluate(() => localStorage.setItem("studyroom.studiedMinutes.v1", "500"));
    await page.reload();
    await page.getByRole("button", { name: /^Continue/ }).click();
    await page.locator(".modes-menu > summary").click();
    await expect(page.getByRole("button", { name: "Enter Night Train" })).toBeEnabled();
    await expect(page.getByText("Opens at 15 h · 6 h 40 min to go")).toBeVisible();
    await page.getByRole("button", { name: "Enter Night Train" }).click();
    await expect(page.locator('.lock-in-mode[data-mode="night-train"]')).toHaveCount(1);
    await expect(page).toHaveTitle(/Night Train/);
  });
}
