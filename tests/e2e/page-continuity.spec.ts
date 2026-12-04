import { test, expect } from "@playwright/test";

type MotionProof = {
  samples: { t: number; y: number; opacity: number; nav: number; heading: number | null }[];
  update?: number;
  finished?: number;
  timer: Element | null;
  draft: Element | null;
};
declare global {
  interface Window {
    continuity: MotionProof;
  }
}

test("native content snapshots have intermediate opacity, stable navigation, and retained owners", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?view=study");
  expect(
    await page.evaluate(
      () =>
        !!document.startViewTransition &&
        CSS.supports("selector(:active-view-transition-type(workspace))"),
    ),
    "Native typed view transitions required",
  ).toBe(true);
  await page.evaluate(() => {
    window.continuity = {
      samples: [],
      timer: document.querySelector('[role="timer"]'),
      draft: document.querySelector(".intention-surface textarea"),
    };
    const native = document.startViewTransition.bind(document);
    document.startViewTransition = ((options: { update: () => void; types: string[] }) => {
      const transition = native({
        ...options,
        update: () => {
          options.update();
          window.continuity.update = performance.now();
          function frame(now: number) {
            const opacity = Number(
              getComputedStyle(document.documentElement, "::view-transition-new(workspace-page)")
                .opacity,
            );
            window.continuity.samples.push({
              t: now,
              y: scrollY,
              opacity,
              nav: document.querySelector(".workspace-navigation")!.getBoundingClientRect().top,
              heading:
                document.querySelector('[data-page-heading="plan"]')?.getBoundingClientRect().top ??
                null,
            });
            if (!window.continuity.finished) requestAnimationFrame(frame);
          }
          requestAnimationFrame(frame);
        },
      });
      void transition.finished.then(() => {
        window.continuity.finished = performance.now();
      });
      return transition;
    }) as typeof document.startViewTransition;
  });
  await page
    .getByRole("navigation", { name: "Workspace", exact: true })
    .getByRole("link", { name: "Plan", exact: true })
    .click();
  await page.waitForTimeout(1000);
  const proof = await page.evaluate(() => {
    const { samples, timer, draft } = window.continuity;
    return {
      samples,
      retained:
        timer === document.querySelector('[role="timer"]') &&
        draft === document.querySelector(".intention-surface textarea"),
    };
  });
  await test.info().attach("native-frame-timing", {
    body: JSON.stringify(await page.evaluate(() => window.continuity), (_, value) =>
      value instanceof Object && "nodeType" in value ? undefined : value,
    ),
    contentType: "application/json",
  });
  expect(proof.retained).toBe(true);
  expect(proof.samples.length).toBeGreaterThan(2);
  expect(
    Math.max(...proof.samples.map((s) => s.nav)) - Math.min(...proof.samples.map((s) => s.nav)),
  ).toBeLessThan(1);
  expect(proof.samples.every((s) => s.heading !== null)).toBe(true);
  expect(
    Math.max(...proof.samples.map((s) => s.heading!)) -
      Math.min(...proof.samples.map((s) => s.heading!)),
  ).toBeLessThan(1);
  expect(proof.samples.every((s) => s.y === 0)).toBe(true);
  expect(proof.samples.some((s) => s.opacity > 0.05 && s.opacity < 0.95)).toBe(true);
});

for (const mode of ["native", "fallback", "reduced"] as const) {
  test(`${mode}: deep page navigation, rapid replacement and Back reset atomically without obsolete focus`, async ({
    page,
  }) => {
    if (mode === "fallback")
      await page.addInitScript(() => {
        Object.defineProperty(document, "startViewTransition", { value: undefined });
      });
    if (mode === "reduced") await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?view=study");
    if (mode === "native")
      expect(
        await page.evaluate(
          () =>
            !!document.startViewTransition &&
            CSS.supports("selector(:active-view-transition-type(workspace))"),
        ),
      ).toBe(true);
    await page.evaluate(() => scrollTo(0, 600));
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(100);
    // No automation pre-scroll of the offscreen nav: exercise the actual handler
    // while the viewport is deep in the outgoing page.
    await page
      .locator('.workspace-navigation a[href$="view=plan"]')
      .evaluate((el: HTMLAnchorElement) => el.click());
    await expect(page.locator('[data-page-heading="plan"]')).toBeFocused();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await page.evaluate(() => {
      document
        .querySelector<HTMLAnchorElement>('.workspace-navigation a[href$="view=music"]')!
        .click();
      document
        .querySelector<HTMLAnchorElement>('.workspace-navigation a[href$="view=progress"]')!
        .click();
    });
    await expect(page.locator('[data-page-heading="progress"]')).toBeFocused();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await page.goBack();
    await expect(page.locator('[data-page-heading="music"]')).toBeFocused();
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    expect(await page.locator("#main").evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(
      1,
    );
  });
}

test("Home inherits Moon colors while preserving Welcome flakes and pausing covered workspace art", async ({
  page,
}) => {
  await page.goto("/?view=study");
  await page.locator(".appearance > summary").click();
  await page.getByRole("button", { name: "Moon Garden", exact: true }).click();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page.locator(".welcome-scene .natural-flowers")).toHaveCount(0);
  await expect(page.locator(".welcome-scene .welcome-flake")).toHaveCount(18);
  await expect(page.locator(".room-backdrop > .natural-flowers")).toHaveAttribute(
    "data-running",
    "false",
  );
});

test("page navigation crossfades without scrolling the heading past the navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?view=study");
  const nav = page.getByRole("navigation", { name: "Workspace", exact: true });
  await nav.getByRole("link", { name: "Plan", exact: true }).click();
  await expect(page.locator('[data-page-heading="plan"]')).toBeFocused();
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect((await nav.boundingBox())!.y).toBeGreaterThanOrEqual(0);
});

test("Home follows presets, valid custom colors, invalid-input recovery and reset without persisting a theme", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?view=study");
  const defaultBackground = await page
    .locator(".room-backdrop")
    .evaluate((el) => getComputedStyle(el).backgroundImage);
  await page.locator(".appearance > summary").click();
  for (const name of [
    "Peach Glow",
    "Lavender Mist",
    "Ocean Haze",
    "Forest Study",
    "Rosewood",
    "Blue Hour",
    "Juliette",
    "Moon Garden",
    "Autumn Letters",
    "Sage",
  ]) {
    await page.getByRole("button", { name, exact: true }).click();
    const background = await page
      .locator(".room-backdrop")
      .evaluate((el) => getComputedStyle(el).backgroundImage);
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(page.locator(".welcome-scene")).toBeVisible();
    expect(
      await page.locator(".welcome-scene").evaluate((el) => getComputedStyle(el).backgroundImage),
    ).toBe(background);
    await page.keyboard.press("Escape");
  }
  await page.getByLabel("First custom HEX", { exact: true }).fill("#101020");
  const custom = await page
    .locator(".room-backdrop")
    .evaluate((el) => getComputedStyle(el).backgroundImage);
  await page.getByLabel("First custom HEX", { exact: true }).fill("#bad");
  await page.getByRole("button", { name: "Home", exact: true }).click();
  expect(
    await page.locator(".welcome-scene").evaluate((el) => getComputedStyle(el).backgroundImage),
  ).toBe(custom);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reset appearance to white and sage" }).click();
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page.locator(".welcome-flake")).toHaveCount(18);
  expect(
    await page.locator(".welcome-scene").evaluate((el) => getComputedStyle(el).backgroundImage),
  ).toContain("rgb(128, 168, 121)");
  await page.keyboard.press("Escape");
  await page.getByLabel("First custom HEX", { exact: true }).fill("#101020");
  const beforeReload = await page
    .locator(".room-backdrop")
    .evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(beforeReload).not.toBe(defaultBackground);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  expect(
    await page.locator(".welcome-scene").evaluate((el) => getComputedStyle(el).backgroundImage),
  ).toBe(beforeReload);
  await page.reload();
  expect(
    await page.locator(".room-backdrop").evaluate((el) => getComputedStyle(el).backgroundImage),
  ).toBe(defaultBackground);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  expect(
    await page.locator(".welcome-scene").evaluate((el) => getComputedStyle(el).backgroundImage),
  ).toBe(defaultBackground);
});

for (const dismissal of ["Skip walkthrough", "Close walkthrough", "Escape"] as const) {
  test(`native deferred walkthrough ${dismissal} settles before restoring focus`, async ({
    page,
  }) => {
    await page.goto("/?view=guide&raw=AB%43DEF#keep");
    expect(
      await page.evaluate(
        () =>
          !!document.startViewTransition &&
          CSS.supports("selector(:active-view-transition-type(workspace))"),
      ),
    ).toBe(true);
    await page.evaluate(() => {
      const native = document.startViewTransition.bind(document);
      const state = ((window as any).deferred = {
        entered: false,
        enteredAt: 0,
        released: false,
        skipped: false,
        calls: 0,
        release: () => {},
      });
      document.startViewTransition = ((options: { update: () => void; types: string[] }) => {
        const active = native({
          ...options,
          update: async () => {
            state.entered = true;
            state.enteredAt = performance.now();
            await new Promise<void>((resolve) => {
              state.release = resolve;
            });
            options.update();
            state.calls++;
            state.released = true;
          },
        });
        const skip = active.skipTransition.bind(active);
        active.skipTransition = () => {
          state.skipped = true;
          skip();
        };
        return active;
      }) as typeof document.startViewTransition;
    });
    await page.getByRole("button", { name: "Start walkthrough", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => (window as any).deferred.entered, undefined, { polling: 10 });
    const dismissed = await page.evaluate((dismissal) => {
      const close = Array.from(
        document.querySelectorAll<HTMLButtonElement>(".walkthrough-actions button"),
      ).find(
        (el) => el.textContent === (dismissal === "Escape" ? "Close walkthrough" : dismissal),
      )!;
      close.focus();
      if (dismissal === "Escape")
        close.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      else close.click();
      const result = {
        activeHeading: (document.activeElement as HTMLElement)?.dataset.pageHeading,
        view: document
          .querySelector("[data-workspace-view]:not([hidden])")
          ?.getAttribute("data-workspace-view"),
        t: performance.now(),
        enteredAt: (window as any).deferred.enteredAt,
      };
      (window as any).deferred.release();
      return result;
    }, dismissal);
    expect(dismissed.view).toBe("study");
    expect(dismissed.activeHeading).toBe("study");
    expect(dismissed.t - dismissed.enteredAt).toBeLessThan(3000);
    await test.info().attach("dismissal-state", {
      body: JSON.stringify(dismissed),
      contentType: "application/json",
    });
    await page.waitForFunction(() => (window as any).deferred.released);
    await expect(page.locator('[data-page-heading="study"]')).toBeFocused();
    await expect(page.locator('[data-page-heading="study"]')).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          !!document.activeElement?.isConnected &&
          !document.activeElement.closest("[hidden],[inert]"),
      ),
    ).toBe(true);
    expect(await page.evaluate(() => (window as any).deferred.calls)).toBe(1);
    expect(await page.evaluate(() => (window as any).deferred.skipped)).toBe(true);
    await expect(page).toHaveURL(/raw=AB%43DEF&view=study#keep$/);
    await page.getByLabel("Your session intention", { exact: true }).focus();
    await page.waitForTimeout(500);
    await expect(page.getByLabel("Your session intention", { exact: true })).toBeFocused();
    await page.screenshot({
      path: test.info().outputPath("deferred-dismissal.png"),
      fullPage: true,
    });
    // Remove the hold before exercising real history with the same native API.
    await page.reload();
    await page.goBack();
    await expect(page.locator('[data-page-heading="guide"]')).toBeVisible();
  });
}
