import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { visitWorkspace } from "./workspace-visit.js";

const step = (n: number, title: string, done: boolean) => ({
  id: `00000000-0000-4000-8000-00000000001${n}`,
  title,
  instructions: "",
  minutes: null,
  done,
});
const plan = (n: number, title: string, done: boolean) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  title,
  kind: "deterministic",
  objectives: [],
  steps: [step(1, "Sketch one cell", true), step(2, "Label the parts", done)],
  createdAt: n,
  updatedAt: n,
  keepUpdated: true,
});

for (const width of [1280, 390])
  test(`Plan starts with something to do and Music with something to play at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const statusCalls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/music/status")) statusCalls.push(r.url());
    });
    // The newer plan is finished, so the unfinished one is offered.
    await page.addInitScript(
      (plans) => {
        if (!localStorage.getItem("study-room.saved-study-plans.v1"))
          localStorage.setItem(
            "study-room.saved-study-plans.v1",
            JSON.stringify({ version: 1, plans }),
          );
      },
      [plan(1, "Biology review", false), plan(2, "Finished essay", true)],
    );
    await page.goto("/?view=plan");
    const fits = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
    const accessible = async () =>
      expect(
        (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze())
          .violations,
      ).toEqual([]);
    const create = page.getByRole("button", { name: "Break it into steps", exact: true });
    await expect(create).toBeDisabled();
    await accessible();
    expect(await fits()).toBe(true);
    await page.screenshot({ path: info.outputPath("plan.png"), fullPage: true });

    await page.getByRole("button", { name: "Continue “Biology review”" }).click();
    const next = page.getByRole("checkbox", { name: "Label the parts", exact: true });
    await expect(next).toBeVisible();
    await next.check();
    await expect(page.getByRole("region", { name: "Continue a saved plan" })).toHaveCount(0);

    await page.getByLabel("What do you want to get done?").fill("Synthetic chapter");
    await create.click();
    await expect(page.getByRole("region", { name: "Session planning", exact: true })).toBeVisible();
    await visitWorkspace(page, "Study");
    await expect(page.getByLabel("Your session intention", { exact: true })).toHaveValue(
      "Synthetic chapter",
    );

    expect(statusCalls, "Spotify is not checked before Music is visited").toEqual([]);
    await visitWorkspace(page, "Music");
    await expect(page.getByRole("button", { name: "Stop room audio", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect Spotify", exact: true })).toBeVisible();
    await expect.poll(() => statusCalls.length).toBeGreaterThan(0);
    await accessible();
    expect(await fits()).toBe(true);
    await page.screenshot({ path: info.outputPath("music.png"), fullPage: true });
    // A panel someone closes stays closed.
    await page.locator(".music-panel > summary").click();
    await visitWorkspace(page, "Study");
    await visitWorkspace(page, "Music");
    await expect(page.locator(".music-panel")).not.toHaveAttribute("open", "");
  });
