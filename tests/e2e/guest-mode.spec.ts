import { test, expect } from "@playwright/test";
import { visitWorkspace } from "./workspace-visit.js";

// Hosted configuration with no stored session: signing in is optional.
test("hosted guests get the full workspace, account-only features ask to sign in, and nothing calls the API", async ({
  page,
}) => {
  await page.route("**/api/config", (r) =>
    r.fulfill({
      json: {
        mode: "hosted",
        auth: {
          required: true,
          url: "https://synthetic.supabase.co",
          anonKey: "sb_publishable_synthetic",
          publicOrigin: "http://127.0.0.1:4285",
        },
      },
    }),
  );
  const apiCalls: string[] = [];
  await page.route("**/api/**", (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/api/config") return r.fallback();
    apiCalls.push(path);
    return r.fulfill({ status: 401, json: { error: "Synthetic: guests have no session" } });
  });
  await page.route("https://synthetic.supabase.co/**", (r) => r.abort());

  await page.goto("/");
  await page
    .getByRole("button", { name: /^Continue (?:to Study Room|last session)$/, exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Guest mode ·", { exact: false })).toBeVisible();

  // Planning works by hand; AI asks to sign in instead of failing.
  await page.getByLabel("Your session intention", { exact: true }).fill("Review one chapter");
  await page.getByRole("button", { name: "Plan session", exact: true }).click();
  const planning = page.getByRole("region", { name: "Session planning", exact: true });
  await expect(planning.getByText("Sign in for free AI planning", { exact: false })).toBeVisible();
  await expect(planning.getByLabel("Use AI for planning choices")).toHaveCount(0);
  // Plan session offers a built-in plan that fits the kind of work and the focus length.
  const offer = page.getByRole("region", { name: "Review replacement plan", exact: true });
  await expect(offer.getByText("made on this device, not AI", { exact: false })).toBeVisible();
  await expect(offer.getByText("Skim the headings and write 3 questions")).toBeVisible();
  // "Sign in" opens the Profile & account panel on its sign-in form.
  await planning.getByRole("button", { name: "Sign in", exact: true }).click();
  const account = page.getByRole("dialog", { name: "Profile and account" });
  await expect(account.getByRole("heading", { name: "Sign in, if you like" })).toBeVisible();
  await expect(account.getByRole("textbox", { name: "Email" })).toBeFocused();
  await expect(account.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(account).toBeHidden();

  // Using it makes an editable checklist with no server involved.
  await offer.getByRole("button", { name: "Use reviewed plan" }).click();
  await expect(
    page.getByRole("checkbox", { name: "Skim the headings and write 3 questions" }),
  ).toBeVisible();

  await visitWorkspace(page, "Music");
  await expect(page.getByRole("heading", { name: "Choose your music" })).toBeVisible();

  expect(apiCalls, "guests never call account-only APIs").toEqual([]);
});
