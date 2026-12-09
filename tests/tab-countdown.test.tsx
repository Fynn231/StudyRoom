import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";
import { tabTitle, useTabCountdown } from "../src/tabCountdown.js";

test("the tab title counts down in minutes and seconds", () => {
  assert.equal(tabTitle("Study Room", 24 * 60000 + 31000), "24:31 · Study Room");
  assert.equal(tabTitle("Study Room", 250), "00:01 · Study Room");
  assert.equal(tabTitle("Study Room", -5000, "Break"), "Break 00:00 · Study Room");
});

test("the title is set while a timer runs and put back when it stops", async (t) => {
  const dom = new JSDOM("<!doctype html><title>Study Room</title>", { url: "http://localhost" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const rtl = await import("@testing-library/react");
  t.after(() => {
    rtl.cleanup();
    dom.window.close();
  });
  function Probe({ left }: { left: number | null }) {
    useTabCountdown("Study Room", left);
    return null;
  }
  const view = rtl.render(<Probe left={90000} />);
  assert.equal(dom.window.document.title, "01:30 · Study Room");
  view.rerender(<Probe left={89000} />);
  assert.match(dom.window.document.title, /^01:(29|30) · Study Room$/);
  view.rerender(<Probe left={null} />);
  assert.equal(dom.window.document.title, "Study Room");
});
