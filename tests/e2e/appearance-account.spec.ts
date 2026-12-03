import { test, expect, type Page } from "@playwright/test";

const key = "studyroom_appearance_v1";
const owner = "11111111-1111-4111-8111-111111111111";
async function settleHome(page: Page) {
  const copy = page.locator(".welcome-copy");
  await copy.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {})));
  });
  await expect(copy).toHaveCSS("opacity", "1");
  await expect(page.locator(".welcome-scene")).toHaveCSS("opacity", "1");
}
const initial = {
  version: 1,
  selected: "Moon Garden",
  colors: ["#b9c8da", "#283e50"],
  falling: true,
  motionOn: false,
};

test("explicit account save survives a fresh browser context; Home retains flakes, theme and stable timer", async ({
  page,
  browser,
}, info) => {
  let preference = initial,
    writes = 0;
  async function signedIn(target: Page) {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = [
      Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
      Buffer.from(JSON.stringify({ sub: owner, exp, session_id: "appearance-fixture" })).toString(
        "base64url",
      ),
      "synthetic",
    ].join(".");
    await target.addInitScript(
      ({ token, exp, owner }) =>
        localStorage.setItem(
          "sb-synthetic-auth-token",
          JSON.stringify({
            access_token: token,
            refresh_token: "synthetic-refresh",
            expires_at: exp,
            expires_in: 3600,
            token_type: "bearer",
            user: {
              id: owner,
              email: "synthetic@example.invalid",
              aud: "authenticated",
              app_metadata: {},
              user_metadata: {},
              created_at: "2026-01-01T00:00:00Z",
            },
          }),
        ),
      { token, exp, owner },
    );
    await target.route("**/api/config", (r) =>
      r.fulfill({
        json: {
          mode: "hosted",
          auth: {
            required: true,
            url: "https://synthetic.supabase.co",
            anonKey: "sb_publishable_synthetic",
            publicOrigin: info.project.use.baseURL,
          },
        },
      }),
    );
    await target.route("**/api/session", (r) => r.fulfill({ json: { ok: true } }));
    await target.route("https://synthetic.supabase.co/auth/v1/user", (r) => {
      if (r.request().method() === "PUT") {
        const data = r.request().postDataJSON();
        expect(Object.keys(data.data)).toEqual([key]);
        preference = data.data[key];
        writes++;
      }
      return r.fulfill({ json: { id: owner, user_metadata: { [key]: preference } } });
    });
  }
  await signedIn(page);
  await page.goto("/");
  await expect(page.locator(".welcome-scene")).toHaveAttribute("data-themed", "true");
  await expect(page.locator(".welcome-flake")).toHaveCount(18);
  expect(
    await page.locator(".welcome-scene").evaluate((el) => getComputedStyle(el).backgroundImage),
  ).toContain("185, 200, 218");
  await page.getByRole("button", { name: /^Continue (?:to Study Room|last session)$/ }).click();
  await expect(page.locator(".welcome-scene")).toHaveCount(0);
  await page
    .getByLabel("Your session intention", { exact: true })
    .fill("Synthetic persistent theme draft");
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await page.evaluate(() => {
    (window as any).appearanceTimer = document.querySelector('[role="timer"]');
  });
  await page.locator(".appearance > summary").click();
  await page.getByRole("button", { name: "Peach Glow", exact: true }).click();
  expect(writes).toBe(0);
  await page.getByRole("button", { name: "Save appearance to my account", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Appearance saved to your account" }),
  ).toBeVisible();
  expect(writes).toBe(1);
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page.locator(".welcome-flake")).toHaveCount(18);
  expect(
    await page.locator(".welcome-scene").evaluate((el) => getComputedStyle(el).backgroundImage),
  ).toContain("255, 223, 182");
  await settleHome(page);
  await page.screenshot({ path: info.outputPath("saved-peach-home.png") });
  expect(
    await page.evaluate(
      () => (window as any).appearanceTimer === document.querySelector('[role="timer"]'),
    ),
  ).toBe(true);
  await expect(page.getByLabel("Your session intention", { exact: true })).toHaveValue(
    "Synthetic persistent theme draft",
  );
  await expect(page.locator('.timer-buttons [data-action="pause"]')).toHaveCount(1);
  const context = await browser.newContext({ baseURL: info.project.use.baseURL });
  try {
    const fresh = await context.newPage();
    await signedIn(fresh);
    await fresh.goto("/");
    await expect(fresh.locator(".welcome-scene")).toHaveAttribute("data-themed", "true");
    expect(
      await fresh.locator(".welcome-scene").evaluate((el) => getComputedStyle(el).backgroundImage),
    ).toContain("255, 223, 182");
    await expect(fresh.locator(".welcome-flake")).toHaveCount(18);
    await settleHome(fresh);
    await fresh.screenshot({ path: info.outputPath("fresh-context-saved-home.png") });
    expect(writes).toBe(1);
  } finally {
    await context.close();
  }
});

for (const [width, height] of [
  [1440, 900],
  [1366, 768],
  [1200, 800],
  [768, 1024],
  [390, 844],
  [325, 844],
]) {
  test(`Home color-only preference preserves Welcome composition at ${width}x${height}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height });
    await page.goto("/?view=study");
    await page.locator(".appearance > summary").click();
    await page.getByRole("button", { name: "Moon Garden", exact: true }).click();
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(page.locator(".welcome-flake")).toHaveCount(18);
    await expect(
      page.locator(".welcome-scene .natural-flowers, .welcome-scene .water-ripples"),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Welcome back to your study room." }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(
      await page.locator(".welcome-scene").evaluate((el) => getComputedStyle(el).backgroundImage),
    ).toContain("185, 200, 218");
    await settleHome(page);
    const enter = page.getByRole("button", { name: /^Continue (?:to Study Room|last session)$/ });
    const bounds = await enter.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(height);
    await page.screenshot({ path: info.outputPath(`home-${width}.png`) });
  });
}
