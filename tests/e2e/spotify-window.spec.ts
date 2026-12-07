import { test, expect } from "@playwright/test";
import { visitWorkspace } from "./workspace-visit.js";

for (const isolated of [false, true])
  test(`Spotify consent closes itself and updates the original tab${isolated ? " when Spotify isolates its window" : ""}`, async ({
    page,
    context,
  }) => {
    let authorized = false;
    await context.route("**/api/music/status", (r) =>
      r.fulfill({
        json: {
          spotify: { ready: true, authorized, blocker: null },
          apple: { ready: false, blocker: "Synthetic" },
        },
      }),
    );
    await context.route("**/api/music/spotify/begin", (r) =>
      r.fulfill({ json: { url: "https://accounts.spotify.com/authorize?synthetic=1" } }),
    );
    // Stands in for Spotify's consent page, which sends the window back to our callback page.
    await context.route("https://accounts.spotify.com/**", (r) => {
      authorized = true;
      return r.fulfill({
        contentType: "text/html",
        headers: isolated ? { "Cross-Origin-Opener-Policy": "same-origin" } : {},
        body: `<script>setTimeout(() => location.replace("http://127.0.0.1:4285/spotify-connected.html"), 300)</script>`,
      });
    });
    await page.goto("/");
    await page.getByRole("button", { name: /^Continue (?:to Study Room|last session)$/ }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await visitWorkspace(page, "Music");
    await page.getByText("Music", { exact: true }).and(page.locator("summary")).click();
    await page.getByRole("radio", { name: "Spotify", exact: true }).check();
    const connect = page.getByRole("button", { name: "Connect Spotify", exact: true });
    if (!(await connect.isVisible()))
      await page.getByText("Account-connected playback", { exact: true }).click();
    const opened = context.waitForEvent("page");
    await connect.click();
    const consent = await opened;
    if (!consent.isClosed()) await consent.waitForEvent("close", { timeout: 10000 });
    expect(context.pages(), "no second Study Room is left open").toHaveLength(1);
    await expect(page.getByText("Spotify connected. Press Play", { exact: false })).toBeVisible();
  });
