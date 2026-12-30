import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const pick = (name: string) => new RegExp(`^${name}`);

test("notes become cards the student chooses, and a finished session offers to review them", async ({
  page,
}) => {
  await page.clock.install();
  await page.goto("/?view=study");
  await page.getByRole("button", { name: pick("Spaced Review") }).click();
  const maker = page.locator(".card-maker:visible");
  await maker.locator("summary").click();
  await expect(maker).toContainText("nothing is uploaded or sent to AI");
  await maker
    .getByLabel("Your notes")
    .fill(
      [
        "Synthetic biology",
        "- Mitosis: cell division that makes two identical cells",
        "- Osmosis: water moving across a membrane toward more solute",
        "Why do we sleep? | Synthetic answer",
      ].join("\n"),
    );
  await maker.getByRole("button", { name: "Find cards" }).click();
  await expect(maker.getByRole("status").first()).toContainText("Found 3 cards");
  await maker.getByRole("checkbox").nth(1).uncheck();
  const accessibility = await new AxeBuilder({ page }).include(".card-maker").analyze();
  expect(accessibility.violations).toEqual([]);
  await maker.getByRole("button", { name: "Save 2 cards" }).click();
  await expect(maker.getByRole("status")).toContainText("Saved 2 cards");
  await expect(page.getByText("2 due now")).toBeVisible();
  const stored = await page.evaluate(() => localStorage.getItem("studyroom.reviewDeck.v1") ?? "");
  expect(stored).toContain("What is Mitosis?");
  expect(stored).not.toContain("Osmosis");

  await page.getByRole("button", { name: pick("Pomodoro") }).click();
  await page.getByLabel("Focus length").fill("1");
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await page.clock.fastForward(61_000);
  await page.getByRole("button", { name: "Review 2 due cards" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  const review = page.getByRole("region", { name: "Card to review" });
  await expect(review).toBeVisible();
  await expect(review).toContainText("2 due now");
});

test("a finished session offers no review when no cards are due", async ({ page }) => {
  await page.clock.install();
  await page.goto("/?view=study");
  await page.getByLabel("Focus length").fill("1");
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await page.clock.fastForward(61_000);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("button", { name: /Review \d+ due/ })).toHaveCount(0);
});
