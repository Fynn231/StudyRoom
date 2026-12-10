import { test, expect } from "@playwright/test";
import { visitWorkspace } from "./workspace-visit.js";

test("students can turn on the focus-over notification from Music and the pre-focus card", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["notifications"]);
  await page.goto("/");
  await page.getByRole("button", { name: "Continue to Study Room", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await visitWorkspace(page, "Music");
  const toggle = page.getByLabel("Notify me when focus or a break ends while I'm in another tab");
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(toggle).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem("studyroom.endNotice.v1"))).toBe("on");
  await toggle.uncheck();
  expect(await page.evaluate(() => localStorage.getItem("studyroom.endNotice.v1"))).toBeNull();
  await page.evaluate(() => localStorage.setItem("studyroom.silenceReminder.v1", "on"));
  await visitWorkspace(page, "Study");
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  const card = page.getByRole("dialog", { name: /Give your phone/ });
  await card.getByLabel("Notify me when time's up").check();
  await card.getByRole("button", { name: "I'm set, start focus" }).click();
  await expect(page.getByRole("button", { name: "Pause focus", exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("studyroom.endNotice.v1"))).toBe("on");
});
