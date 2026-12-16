import { test, expect } from "@playwright/test";

// The offline app shell only works if the worker actually installs. A server
// header once left it installing forever, with no test noticing.
test("the offline app shell service worker installs and activates", async ({ page }) => {
  await page.goto("/");
  const state = await page.evaluate(async () => {
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 30000)),
    ]);
    return registration?.active?.state ?? null;
  });
  expect(["activating", "activated"]).toContain(state);
  const cached = await page.evaluate(async () =>
    (await caches.keys()).filter((key) => /^studyroom-v\d+-/.test(key)),
  );
  expect(cached.length).toBeGreaterThan(0);
});
