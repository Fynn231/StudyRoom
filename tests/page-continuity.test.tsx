import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";
import { useWorkspaceNavigation, WorkspaceSection } from "../src/WorkspaceNavigation.js";
import { Walkthrough } from "../src/Walkthrough.js";

for (const scenario of ["focus", "replacement", "repeat", "unmount", "hidden"] as const) {
  test(`page transition ${scenario} preserves latest intent and releases pending work`, async (t) => {
    const dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "http://localhost/?view=study",
      pretendToBeVisual: true,
    });
    Object.assign(globalThis, {
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    Object.defineProperty(window, "CSS", { value: { supports: () => true }, configurable: true });
    const resets: number[] = [];
    window.scrollTo = (options) => {
      resets.push(typeof options === "object" ? (options.top ?? -1) : -1);
    };
    const pending: { run: () => void; skipped: boolean }[] = [];
    document.startViewTransition = ((options: { update: () => void }) => {
      let finish!: () => void;
      const finished = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const item = {
        skipped: false,
        run: () => {
          options.update();
          finish();
        },
      };
      pending.push(item);
      return {
        ready: Promise.resolve(),
        finished,
        skipTransition: () => {
          item.skipped = true;
        },
      };
    }) as typeof document.startViewTransition;
    const { render, fireEvent, within, cleanup, act } = await import("@testing-library/react");
    function Harness() {
      const { view, navigate } = useWorkspaceNavigation();
      return (
        <>
          <input aria-label="Later input" />
          <button onClick={() => navigate("plan")}>Plan</button>
          <button onClick={() => navigate("music")}>Music</button>
          <h1 tabIndex={-1} data-page-heading={view}>
            {view}
          </h1>
        </>
      );
    }
    t.after(() => {
      cleanup();
      dom.window.close();
    });
    const rendered = render(<Harness />),
      q = within(rendered.container);
    if (scenario === "hidden")
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
    fireEvent.click(q.getByRole("button", { name: "Plan" }));
    if (scenario === "hidden") {
      assert.equal(pending.length, 0, "hidden documents never start native snapshots");
      assert.equal(q.getByRole("heading").textContent, "plan");
      assert.deepEqual(resets, [0]);
      return;
    }
    assert.equal(pending.length, 1);
    if (scenario === "focus") {
      const input = q.getByRole("textbox");
      input.focus();
      await act(async () => pending[0].run());
      assert.equal(
        document.activeElement,
        input,
        "a later focus intent wins over snapshot completion",
      );
      assert.equal(q.getByRole("heading").textContent, "plan");
    } else if (scenario === "repeat") {
      fireEvent.click(q.getByRole("button", { name: "Plan" }));
      assert.equal(pending[0].skipped, true);
      await act(async () => {
        pending[0].run();
        pending[1].run();
      });
      assert.equal(q.getByRole("heading").textContent, "plan");
      await act(async () => {
        await new Promise<void>((resolve) => {
          window.addEventListener("popstate", () => resolve(), { once: true });
          window.history.back();
        });
      });
      await act(async () => pending[2].run());
      assert.equal(window.location.search, "?view=study", "one Back skips no duplicate Plan entry");
      assert.equal(q.getByRole("heading").textContent, "study");
      assert.equal(window.history.length, 2, "repeated pending destination adds history only once");
    } else if (scenario === "replacement") {
      fireEvent.click(q.getByRole("button", { name: "Music" }));
      assert.equal(pending[0].skipped, true);
      await act(async () => {
        pending[0].run();
        pending[1].run();
      });
      assert.equal(q.getByRole("heading").textContent, "music");
      assert.equal(document.activeElement, q.getByRole("heading"));
      assert.deepEqual(resets, [0], "superseded callback never resets the viewport");
    } else {
      rendered.unmount();
      assert.equal(pending[0].skipped, true);
      await act(async () => pending[0].run());
      assert.deepEqual(resets, [], "unmounted callback has no side effects");
    }
  });
}

for (const dismissal of ["Skip walkthrough", "Close walkthrough", "Escape"] as const) {
  test(`deferred native walkthrough ${dismissal} keeps accepted route and visible focus`, async (t) => {
    const dom = new JSDOM("<!doctype html><html><body></body></html>", {
      url: "http://localhost/?view=guide&raw=AB%43DEF#keep",
      pretendToBeVisual: true,
    });
    Object.assign(globalThis, {
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    Object.defineProperty(window, "CSS", { value: { supports: () => true }, configurable: true });
    let resets = 0;
    window.scrollTo = () => {
      resets++;
    };
    const pending: { run: () => void; skipped: boolean }[] = [];
    document.startViewTransition = ((options: { update: () => void }) => {
      let finish!: () => void;
      const finished = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const item = {
        skipped: false,
        run: () => {
          options.update();
          finish();
        },
      };
      pending.push(item);
      return {
        ready: Promise.resolve(),
        finished,
        skipTransition: () => {
          item.skipped = true;
        },
      };
    }) as typeof document.startViewTransition;
    const { render, fireEvent, within, cleanup, act } = await import("@testing-library/react");
    function Harness() {
      const { view, navigate } = useWorkspaceNavigation();
      return (
        <>
          <input aria-label="Independent later input" />
          <Walkthrough navigate={navigate} />
          <WorkspaceSection active={view} view="guide">
            <h1 data-page-heading="guide">Guide</h1>
          </WorkspaceSection>
          <WorkspaceSection active={view} view="study">
            <h1 data-page-heading="study">Study</h1>
          </WorkspaceSection>
        </>
      );
    }
    t.after(() => {
      cleanup();
      dom.window.close();
    });
    const q = within(render(<Harness />).container);
    const launch = q.getByRole("button", { name: "Start walkthrough" });
    launch.focus();
    fireEvent.click(launch);
    assert.equal(pending.length, 1);
    assert.equal(q.getByRole("heading", { level: 1 }).textContent, "Guide");
    const close = q.getByRole("button", {
      name: dismissal === "Escape" ? "Close walkthrough" : dismissal,
    });
    close.focus();
    if (dismissal === "Escape") fireEvent.keyDown(close, { key: "Escape" });
    else fireEvent.click(close, { detail: 0 });
    assert.equal(q.queryByRole("complementary", { name: "Site walkthrough" }), null);
    assert.equal(
      q.getByRole("heading", { level: 1 }).textContent,
      "Study",
      "dismissal settles before returning focus",
    );
    await act(async () => pending[0].run()); // skipTransition still invokes the native update.
    assert.equal(resets, 1, "skipped native callback cannot apply the destination twice");
    const active = document.activeElement as HTMLElement;
    assert.equal(active.isConnected, true);
    assert.ok(
      !active.closest("[hidden],[inert]"),
      "dismissal must not leave focus in hidden Guide",
    );
    assert.equal(q.getByRole("heading", { level: 1 }).textContent, "Study");
    assert.equal(active, q.getByRole("heading", { level: 1 }));
    assert.equal(window.location.search, "?raw=AB%43DEF&view=study");
    assert.equal(window.location.hash, "#keep");
    const input = q.getByRole("textbox");
    input.focus();
    await act(async () => pending[0].run());
    assert.equal(
      document.activeElement,
      input,
      "stale completion cannot steal independently later focus",
    );
    assert.equal(pending[0].skipped, true);
    assert.equal(resets, 1, "obsolete callback has no scroll side effects");
  });
}
