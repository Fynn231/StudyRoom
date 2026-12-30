import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { visitWorkspace } from "./workspace-visit.js";

const pick = (name: string) => new RegExp(`^${name}`);

test("choosing a method sets an unstarted timer, is remembered, and leaves a running one alone", async ({
  page,
}) => {
  await page.goto("/?view=study");
  await page.getByRole("button", { name: pick("Deep Focus") }).click();
  await expect(page.getByRole("timer")).toHaveText("50:00");
  await page.reload();
  await expect(page.getByRole("timer")).toHaveText("50:00");
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await page.getByRole("button", { name: pick("Exam Practice") }).click();
  await expect(page.getByRole("heading", { name: "Exam Practice" })).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText(/^(50:00|49:\d\d)$/);
  await expect(page.getByLabel("Focus length")).toHaveValue("50");
});

test("a missed idea becomes a review card that survives a reload", async ({ page }) => {
  await page.goto("/?view=study");
  await page.getByRole("button", { name: pick("Recall") }).click();
  await page.getByLabel("Everything you remember, notes closed").fill("Synthetic memory");
  await page.getByRole("button", { name: "Check against my notes" }).click();
  const form = page.locator(".card-form:visible");
  await form.getByLabel("Question").fill("Synthetic question");
  await form.getByLabel("Answer").fill("Synthetic answer");
  await form.getByRole("button", { name: "Save card" }).click();
  await expect(form.getByRole("status")).toContainText("Saved");
  await page.reload();
  await page.getByRole("button", { name: pick("Spaced Review") }).click();
  const review = page.getByRole("region", { name: "Card to review" });
  await expect(review).toContainText("Synthetic question");
  await expect(review).not.toContainText("Synthetic answer");
  await review.getByRole("button", { name: "Show answer" }).click();
  await expect(review).toContainText("Synthetic answer");
  await review.getByRole("button", { name: "I knew it" }).click();
  await expect(page.getByText("You’re caught up.")).toBeVisible();
});

test("a finished session offers a break that never counts as focus", async ({ page }) => {
  await page.clock.install();
  await page.goto("/?view=study");
  await page.getByLabel("Focus length").fill("1");
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await page.clock.fastForward(61_000);
  await page.getByRole("button", { name: "Take a 5-minute break" }).click();
  await expect(page.getByText("On a break:")).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText("01:00");
  await page.clock.fastForward(301_000);
  await expect(page.getByText("Break’s over. Start when you’re ready.")).toBeVisible();
  await visitWorkspace(page, "Progress");
  await expect(page.locator(".progress-overview dd").first()).toHaveText("1 min");
});

test("a class link sets up a session only after the student agrees", async ({ page, context }) => {
  await page.goto("/?view=together");
  await page.getByLabel("Session title").fill("Synthetic midterm");
  await page.getByLabel("Method", { exact: true }).selectOption("mixed");
  await page.getByLabel("Minutes", { exact: true }).fill("40");
  await page.getByLabel("Topics, one per line (optional)").fill("Alpha\nBeta");
  await page.getByLabel("Review cards, one per line (optional)").fill("Front | Back");
  await page.getByRole("button", { name: "Copy class link" }).click();
  const link = await page.getByLabel("Class link", { exact: true }).inputValue();

  const student = await context.newPage();
  await student.goto(link);
  await expect(student.getByRole("heading", { name: "Synthetic midterm" })).toBeVisible();
  await expect(student.getByRole("timer")).toHaveText("25:00");
  await student.getByRole("button", { name: "Set up this session" }).click();
  await expect(student.getByRole("timer")).toHaveText("40:00");
  await expect(student.getByText("Now: Alpha")).toBeVisible();
  await expect(student.getByLabel("Your session intention")).toHaveValue("Synthetic midterm");
  expect(new URL(student.url()).hash).toBe("");
  await student.getByRole("button", { name: pick("Spaced Review") }).click();
  await expect(student.getByText("Front", { exact: true }).first()).toBeVisible();
});

test("every method is accessible and fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/?view=study");
  for (const name of [
    "Pomodoro",
    "Deep Focus",
    "Recall",
    "Spaced Review",
    "Explain It",
    "Problem Lab",
    "Mixed Practice",
    "Exam Practice",
  ]) {
    await page.getByRole("button", { name: pick(name) }).click();
    const { violations } = await new AxeBuilder({ page }).include("#main").analyze();
    expect(
      violations.map((v) => v.id),
      name,
    ).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      375,
    );
  }
});
