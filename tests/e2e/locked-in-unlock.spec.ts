import { test, expect } from "@playwright/test";

for (const width of [320, 1280]) {
  test(`a new student sees what Locked In is and how to open it at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.getByRole("button", { name: "Continue to Study Room", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Switch to locked in mode" })).toHaveCount(0);
    await page.locator(".locked-in-teaser > summary").click();
    await expect(page.getByText("Study 50 min more to unlock it.")).toBeInViewport();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    ).toBeLessThanOrEqual(0);
    await page.evaluate(() => localStorage.setItem("studyroom.studiedMinutes.v1", "50"));
    await page.reload();
    await page.getByRole("button", { name: /^Continue/ }).click();
    await page.getByRole("button", { name: "Switch to locked in mode" }).click();
    await expect(page.locator(".lock-in-mode")).toHaveCount(1);
  });
}
