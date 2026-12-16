import { test, expect } from "@playwright/test";
import { visitWorkspace } from "./workspace-visit.js";

test("finishing the session that opens a room offers its theme song without playing it", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "Continue to Study Room", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await visitWorkspace(page, "Music");
  const locked = page.getByRole("button", { name: "Café theme" });
  await expect(locked).toBeDisabled();
  await expect(locked).toContainText("Opens at 3 h");
  await visitWorkspace(page, "Study");
  await page.getByLabel("Focus length").fill("180");
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await page.clock.fastForward(181 * 60_000);
  await page
    .getByRole("button", { name: /Close|Done|Continue/ })
    .first()
    .click();
  const toast = page.locator(".track-toast");
  await expect(toast).toContainText("New track unlocked");
  await expect(toast).toContainText("A Cloud Dog named Sky");
  expect(
    await page.evaluate(() => localStorage.getItem("studyroom.ambience.v2") ?? ""),
  ).not.toContain("cafe-cloud-dog");
  await toast.getByRole("button", { name: "Maybe later" }).click();
  await expect(toast).toHaveCount(0);
  await visitWorkspace(page, "Music");
  await expect(page.getByRole("button", { name: /A Cloud Dog named Sky/ })).toBeEnabled();
});
