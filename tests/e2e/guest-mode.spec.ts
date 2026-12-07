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
  // "Sign in" opens the Profile & account panel on its sign-in form.
  await planning.getByRole("button", { name: "Sign in", exact: true }).click();
  const account = page.getByRole("dialog", { name: "Profile and account" });
  await expect(account.getByRole("heading", { name: "Sign in, if you like" })).toBeVisible();
  await expect(account.getByRole("textbox", { name: "Email" })).toBeFocused();
  await expect(account.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(account).toBeHidden();

  // Planning by hand builds an editable checklist with no server involved.
  await planning.getByRole("button", { name: "Steps", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "Choose one small outcome for this intention" }),
  ).toBeVisible();

  await visitWorkspace(page, "Music");
  await expect(
    page.getByText("Sign in to show friends in your room", { exact: false }),
  ).toBeAttached();

  expect(apiCalls, "guests never call account-only APIs").toEqual([]);
});
