import { test, expect, type Page } from "@playwright/test";
import { visitWorkspace } from "./workspace-visit.js";

const owner = "11111111-1111-4111-8111-111111111111";
const prefix = `studyroom.account.${owner}.`;
const plan = {
  id: "00000000-0000-4000-8000-000000000001",
  title: "Synthetic biology review",
  kind: "deterministic",
  objectives: [],
  steps: [
    {
      id: "00000000-0000-4000-8000-000000000002",
      title: "Sketch one cell",
      instructions: "",
      minutes: null,
      done: false,
    },
  ],
  createdAt: 1,
  updatedAt: 1,
  keepUpdated: true,
};
const session = {
  id: "synthetic-session",
  completedAt: "2026-12-01T10:00:00.000Z",
  focusedMs: 1_500_000,
  plannedMs: 1_500_000,
  stepsDone: 0,
  stepsTotal: 1,
  rating: null,
  focusRating: null,
};

test("two signed-in devices share progress only after each turns sync on", async ({
  page,
  browser,
}, info) => {
  let row: { copy_id: string; revision: number; data: any } | null = null;
  let installed = true;
  const uploads: string[] = [];
  async function open(target: Page, seed: Record<string, string>) {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const auth = JSON.stringify({
      access_token: `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: owner, exp, session_id: "sync-fixture" })}.synthetic`,
      refresh_token: "synthetic-refresh",
      expires_at: exp,
      expires_in: 3600,
      token_type: "bearer",
      user: { id: owner, email: "synthetic@example.invalid", user_metadata: {} },
    });
    await target.addInitScript(
      ({ auth, seed }) => {
        if (localStorage.getItem("sb-synthetic-auth-token")) return;
        localStorage.setItem("sb-synthetic-auth-token", auth);
        for (const [key, value] of Object.entries(seed)) localStorage.setItem(key, value);
      },
      { auth, seed },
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
    await target.route("https://synthetic.supabase.co/auth/v1/user", (r) =>
      r.fulfill({ json: { id: owner, user_metadata: {} } }),
    );
    await target.route("https://synthetic.supabase.co/rest/v1/studyroom_progress?*", (r) => {
      const method = r.request().method();
      const query = new URL(r.request().url()).searchParams;
      if (!installed) return r.fulfill({ status: 404, json: {} });
      let result = row;
      if (method === "POST" || method === "PATCH") {
        uploads.push(r.request().postData()!);
        const { data } = r.request().postDataJSON();
        if (method === "POST") {
          if (row) return r.fulfill({ status: 409, json: {} });
          result = row = { copy_id: "copy-1", revision: 1, data };
        } else if (query.get("revision") === `eq.${row?.revision}`)
          result = row = { ...row!, revision: row!.revision + 1, data };
        else result = null;
      } else if (method === "DELETE") row = null;
      return r.fulfill({ json: result ? [result] : [] });
    });
    await target.goto("/?view=study");
  }
  const offer = (target: Page) => target.getByRole("region", { name: "Sync your progress?" });
  const profile = async (target: Page) => {
    await target.getByRole("button", { name: "Profile and account", exact: true }).click();
    return target.getByRole("dialog", { name: "Profile and account" });
  };
  const plans = async (target: Page) => {
    await visitWorkspace(target, "Plan");
    const panel = target.locator(".saved-study-plans");
    if (!(await panel.evaluate((el: HTMLDetailsElement) => el.open)))
      await panel.locator(":scope > summary").click();
    return panel;
  };

  await open(page, {
    [`${prefix}study-room.saved-study-plans.v1`]: JSON.stringify({ version: 1, plans: [plan] }),
    [`${prefix}studyroom.completedSessions.v1`]: JSON.stringify([session]),
    [`${prefix}studyroom.private-history.v1`]: "SYNTHETIC PRIVATE REFLECTION",
  });
  await expect(offer(page)).toBeVisible();
  await page.screenshot({ path: info.outputPath("offer.png") });
  expect(uploads, "nothing is uploaded before a yes").toEqual([]);
  await offer(page).getByRole("button", { name: "Turn on sync" }).click();
  await expect(offer(page)).toHaveCount(0);
  await expect.poll(() => row?.data.plans.length).toBe(1);

  const context = await browser.newContext({
    baseURL: info.project.use.baseURL,
    viewport: { width: 390, height: 844 },
  });
  try {
    const phone = await context.newPage();
    await open(phone, {});
    await expect(offer(phone)).toBeVisible();
    await phone.screenshot({ path: info.outputPath("offer-phone.png") });
    await offer(phone).getByRole("button", { name: "Not now" }).click();
    await expect(offer(phone)).toHaveCount(0);
    // Opened before syncing, so this also proves an open library refreshes in place.
    const library = await plans(phone);
    await expect(library.getByText("No saved study plans yet.")).toBeVisible();
    await (await profile(phone)).getByRole("button", { name: "Turn on sync" }).click();
    await expect(phone.getByText("Progress synced.")).toBeVisible();
    await phone.screenshot({ path: info.outputPath("controls-phone.png") });
    await phone.keyboard.press("Escape");
    await expect(library.getByRole("heading", { name: plan.title })).toBeVisible();
    await library.getByRole("button", { name: "Resume plan" }).click();
    await library.getByRole("checkbox", { name: "Sketch one cell" }).check();
    await expect.poll(() => row?.data.plans[0].steps[0].done).toBe(true);

    // The first device has the plan open; the tick arrives without closing it.
    const desktop = await plans(page);
    await desktop.getByRole("button", { name: "Resume plan" }).click();
    const step = desktop.getByRole("checkbox", { name: "Sketch one cell" });
    await expect(step).not.toBeChecked();
    const panel = await profile(page);
    await panel.getByRole("button", { name: "Sync now" }).click();
    await expect(panel.getByText("Progress synced.")).toBeVisible();
    await panel.getByRole("button", { name: "Sync now" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("controls.png") });
    await page.keyboard.press("Escape");
    await expect(step).toBeChecked();

    // Deleting the synced copy leaves both devices' progress alone.
    page.on("dialog", (d) => void d.accept());
    await (await profile(page)).getByRole("button", { name: "Delete synced copy" }).click();
    await expect(page.getByText("Synced copy deleted.", { exact: false })).toBeVisible();
    expect(row).toBeNull();
    await phone.reload();
    await expect((await plans(phone)).getByRole("heading", { name: plan.title })).toBeVisible();
    await expect(
      (await profile(phone)).getByText("The synced copy was deleted on another device", {
        exact: false,
      }),
    ).toBeVisible();
    expect(row).toBeNull();
  } finally {
    await context.close();
  }
  expect(uploads.join()).not.toContain("REFLECTION");

  // Without the table, the site behaves as before and never offers sync.
  installed = false;
  await page.reload();
  const panel = await profile(page);
  await expect(
    panel.getByText("Session history and study plans stay", { exact: false }),
  ).toBeVisible();
  await expect(panel.getByRole("button", { name: "Turn on sync" })).toHaveCount(0);
});
