import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";
import { Appearance } from "../src/Appearance.js";
import { WelcomeScene } from "../src/WelcomeScene.js";
import { AuthProvider, type createSupabaseClient } from "../src/auth.js";
import {
  APPEARANCE_METADATA_KEY,
  DEFAULT_APPEARANCE,
  PRESETS,
  loadAccountAppearance,
  saveAccountAppearance,
  useSavedAppearance,
  validateAppearance,
  type AppearanceAccount,
} from "../src/appearancePreference.js";

const account: AppearanceAccount = {
  owner: "synthetic-owner-A",
  url: "https://synthetic.supabase.co",
  anonKey: "synthetic-public-key",
  token: "synthetic-token-A",
};
const moon = {
  ...DEFAULT_APPEARANCE,
  selected: "Moon Garden",
  colors: [...PRESETS.find((p) => p.name === "Moon Garden")!.colors],
  falling: true,
};
function stubFetch(t: { after: (fn: () => void) => void }, handler: typeof fetch) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  t.after(() => {
    globalThis.fetch = original;
  });
}

async function setup(t: { after: (fn: () => void) => void }) {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const rtl = await import("@testing-library/react");
  t.after(() => {
    rtl.cleanup();
    dom.window.close();
  });
  return rtl;
}

test("valid saved-theme reload clears stale HEX errors and re-enables Save", async (t) => {
  const { render, fireEvent, within, waitFor, act } = await setup(t);
  stubFetch(t, async (input) =>
    String(input) === "/api/config"
      ? Response.json({
          mode: "hosted",
          auth: { required: true, url: account.url, anonKey: account.anonKey },
        })
      : Response.json({ id: account.owner, user_metadata: { [APPEARANCE_METADATA_KEY]: moon } }),
  );
  const clientFactory: typeof createSupabaseClient = () =>
    ({
      auth: {
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        getSession: async () => ({
          data: {
            session: {
              user: { id: account.owner, user_metadata: {} },
              access_token: account.token,
            },
          },
          error: null,
        }),
        dispose: async () => {},
      },
    }) as unknown as ReturnType<typeof createSupabaseClient>;
  const view = render(
    <AuthProvider clientFactory={clientFactory}>
      <Appearance onChange={() => {}} onEffectChange={() => {}} />
    </AuthProvider>,
  );
  const q = within(view.container);
  fireEvent.click(q.getByText("Appearance", { selector: "summary" }));
  await waitFor(() =>
    assert.match(q.getByRole("status").textContent ?? "", /restored from your account/),
  );
  const input = q.getByLabelText("First custom HEX") as HTMLInputElement;
  // Let the restored theme finish rendering and settling before typing over it.
  await waitFor(() => assert.equal(input.value, moon.colors[0]));
  await act(async () => {});
  fireEvent.change(input, { target: { value: "#bad" } });
  assert.equal(input.getAttribute("aria-invalid"), "true");
  fireEvent.click(q.getByRole("button", { name: "Reload saved appearance" }));
  // The value, the cleared error and the Save button settle on separate renders.
  await waitFor(() => {
    assert.equal(input.value, moon.colors[0]);
    assert.equal(input.getAttribute("aria-invalid"), "false");
    assert.equal(q.queryByRole("alert"), null);
    assert.equal(
      (q.getByRole("button", { name: "Save appearance to my account" }) as HTMLButtonElement)
        .disabled,
      false,
    );
  });
});

test("pending account A loads cannot overwrite B, and token refresh does not reload an edited theme", async (t) => {
  const { renderHook, act, waitFor } = await setup(t);
  let finish!: (response: Response) => void,
    reads = 0;
  stubFetch(t, async (_url, init) => {
    reads++;
    return new Headers(init?.headers).get("Authorization") === "Bearer synthetic-token-A"
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : Response.json({ id: "synthetic-owner-B", user_metadata: {} });
  });
  const hook = renderHook(({ identity }) => useSavedAppearance(identity), {
    initialProps: { identity: account },
  });
  hook.rerender({ identity: { ...account, owner: "synthetic-owner-B", token: "B" } });
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  await act(async () =>
    finish(
      Response.json({ id: account.owner, user_metadata: { [APPEARANCE_METADATA_KEY]: moon } }),
    ),
  );
  assert.deepEqual(hook.result.current.draft, DEFAULT_APPEARANCE);
  act(() =>
    hook.result.current.edit((p) => ({ ...p, selected: "custom", colors: ["#112233", "#445566"] })),
  );
  hook.rerender({ identity: { ...account, owner: "synthetic-owner-B", token: "B-refreshed" } });
  assert.equal(reads, 2);
  assert.equal(hook.result.current.draft.selected, "custom");
});

test("an in-flight save keeps captured A credentials and cannot replace B status after an owner switch", async (t) => {
  const { renderHook, act, waitFor } = await setup(t);
  let finish!: (response: Response) => void;
  let putSignal: AbortSignal | null | undefined;
  const putTokens: string[] = [];
  stubFetch(t, async (_url, init) => {
    const token = new Headers(init?.headers).get("Authorization")!;
    if (init?.method === "PUT") {
      putTokens.push(token);
      putSignal = init.signal;
      return new Promise((resolve) => {
        finish = resolve;
      });
    }
    return Response.json({
      id: token === "Bearer synthetic-token-A" ? account.owner : "synthetic-owner-B",
      user_metadata: {},
    });
  });
  const hook = renderHook(({ identity }) => useSavedAppearance(identity), {
    initialProps: { identity: account },
  });
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  let save!: Promise<void>;
  act(() => {
    save = hook.result.current.save();
  });
  hook.rerender({ identity: { ...account, owner: "synthetic-owner-B", token: "B" } });
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  assert.equal(putSignal?.aborted, true);
  await act(async () => {
    finish(Response.json({ id: account.owner }));
    await save;
  });
  assert.deepEqual(putTokens, ["Bearer synthetic-token-A"]);
  assert.deepEqual(hook.result.current.draft, DEFAULT_APPEARANCE);
  assert.match(hook.result.current.message, /No saved appearance yet/);
});

test("appearance offers explicit account saving without silently persisting guest changes", async (t) => {
  const { render, fireEvent, within } = await setup(t);
  const view = render(<Appearance onChange={() => {}} onEffectChange={() => {}} />);
  const q = within(view.container);
  fireEvent.click(q.getByText("Appearance", { selector: "summary" }));
  fireEvent.click(q.getByRole("button", { name: "Moon Garden" }));
  const save = q.getByRole("button", {
    name: "Save appearance to my account",
  }) as HTMLButtonElement;
  assert.equal(save.disabled, true);
  assert.ok(q.getByText(/Sign in to keep a theme/));
  assert.equal(window.localStorage.length, 0);
});

test("Welcome retains the original flakes and layout while inheriting theme colors", async (t) => {
  const { render } = await setup(t);
  const view = render(<WelcomeScene leaving={false} onEnter={() => {}} themed />);
  assert.equal(view.container.querySelectorAll(".welcome-flake").length, 18);
  assert.equal(view.container.querySelectorAll(".natural-flowers, .water-ripples").length, 0);
  // Home is static colour; it must never add its own unsuspended motion producer.
  assert.equal(view.container.querySelectorAll(".normal-gradient").length, 0);
  assert.equal(view.container.querySelectorAll(".welcome-copy h1").length, 1);
});

test("account save sends only appearance metadata under captured credentials and confirms exact readback", async (t) => {
  const calls: string[] = [];
  stubFetch(t, async (url, init) => {
    assert.equal(String(url), "https://synthetic.supabase.co/auth/v1/user");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer synthetic-token-A");
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.redirect, "error");
    calls.push(init?.method ?? "GET");
    if (init?.method === "PUT")
      assert.deepEqual(JSON.parse(String(init.body)), {
        data: { [APPEARANCE_METADATA_KEY]: moon },
      });
    return Response.json({
      id: account.owner,
      user_metadata: { [APPEARANCE_METADATA_KEY]: moon, unrelated: "retained" },
    });
  });
  await saveAccountAppearance(account, moon, new AbortController().signal);
  assert.deepEqual(calls, ["PUT", "GET"]);
});

test("invalid, cross-owner, failed and silently ignored account settings never report confirmed saves", async (t) => {
  for (const value of [
    null,
    {},
    { ...moon, colors: ["red", "#ffffff"] },
    { ...moon, selected: "unknown" },
    { ...moon, token: "unexpected" },
    { ...moon, version: 2 },
    { ...moon, colors: ["#ffffff", "#000000"] },
  ])
    assert.equal(validateAppearance(value), null);
  assert.deepEqual(
    validateAppearance({ ...moon, selected: "custom", colors: ["#Ab12Cd", "#ffffff"] })?.colors,
    ["#Ab12Cd", "#ffffff"],
  );
  let mode = "ignored";
  stubFetch(t, async () =>
    mode === "failure"
      ? new Response(null, { status: 503 })
      : Response.json({
          id: mode === "wrong-owner" ? "B" : account.owner,
          user_metadata: { [APPEARANCE_METADATA_KEY]: DEFAULT_APPEARANCE },
        }),
  );
  for (mode of ["ignored", "wrong-owner", "failure"])
    await assert.rejects(saveAccountAppearance(account, moon, new AbortController().signal));
  await assert.rejects(
    loadAccountAppearance(
      { ...account, url: "http://unsafe.invalid" },
      new AbortController().signal,
    ),
  );
});

test("restoration survives remount, never autosaves edits, and explicit save confirms them", async (t) => {
  const { renderHook, act, waitFor } = await setup(t);
  let stored = moon,
    writes = 0;
  stubFetch(t, async (_url, init) => {
    if (init?.method === "PUT") {
      writes++;
      stored = JSON.parse(String(init.body)).data[APPEARANCE_METADATA_KEY];
    }
    return Response.json({
      id: account.owner,
      user_metadata: { [APPEARANCE_METADATA_KEY]: stored },
    });
  });
  const hook = renderHook(() => useSavedAppearance(account));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  assert.deepEqual(hook.result.current.draft, moon);
  act(() => hook.result.current.edit((p) => ({ ...p, motionOn: true })));
  assert.equal(writes, 0);
  await act(async () => hook.result.current.save());
  assert.equal(writes, 1);
  assert.match(hook.result.current.message, /saved to your account/);
  hook.unmount();
  const second = renderHook(() => useSavedAppearance(account));
  await waitFor(() => assert.equal(second.result.current.loading, false));
  assert.equal(second.result.current.draft.motionOn, true);
});

test("late load cannot replace a user's newer selection or cross an account boundary", async (t) => {
  const { renderHook, act, waitFor } = await setup(t);
  let finish!: (r: Response) => void;
  stubFetch(t, async (_url, init) =>
    new Headers(init?.headers).get("Authorization") === "Bearer synthetic-token-A"
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : Response.json({ id: "synthetic-owner-B", user_metadata: {} }),
  );
  const hook = renderHook(({ identity }) => useSavedAppearance(identity), {
    initialProps: { identity: account },
  });
  act(() =>
    hook.result.current.edit((p) => ({ ...p, selected: "custom", colors: ["#112233", "#445566"] })),
  );
  await act(async () =>
    finish(
      Response.json({ id: account.owner, user_metadata: { [APPEARANCE_METADATA_KEY]: moon } }),
    ),
  );
  assert.equal(hook.result.current.draft.selected, "custom");
  assert.match(hook.result.current.message, /Kept your current changes/);
  hook.rerender({ identity: { ...account, owner: "synthetic-owner-B", token: "B" } });
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  assert.deepEqual(hook.result.current.draft, DEFAULT_APPEARANCE);
});

test("save failure retains current draft, and late save confirmation never marks newer edits as saved", async (t) => {
  const { renderHook, act, waitFor } = await setup(t);
  let fail = true,
    confirm = false,
    finish!: (r: Response) => void;
  stubFetch(t, async (_url, init) => {
    if (init?.method === "PUT") {
      if (fail) return new Response(null, { status: 503 });
      confirm = true;
      return Response.json({ id: account.owner });
    }
    if (confirm)
      return new Promise((resolve) => {
        finish = resolve;
      });
    return Response.json({ id: account.owner, user_metadata: { [APPEARANCE_METADATA_KEY]: moon } });
  });
  const hook = renderHook(() => useSavedAppearance(account));
  await waitFor(() => assert.equal(hook.result.current.loading, false));
  await act(async () => hook.result.current.save());
  assert.deepEqual(hook.result.current.draft, moon);
  assert.match(hook.result.current.message, /could not be confirmed/);
  fail = false;
  let saving!: Promise<void>;
  await act(async () => {
    saving = hook.result.current.save();
    await Promise.resolve();
  });
  act(() => hook.result.current.edit((p) => ({ ...p, motionOn: true })));
  await act(async () => {
    finish(
      Response.json({ id: account.owner, user_metadata: { [APPEARANCE_METADATA_KEY]: moon } }),
    );
    await saving;
  });
  assert.equal(hook.result.current.draft.motionOn, true);
  assert.match(hook.result.current.message, /newer appearance changes are not saved/);
});
