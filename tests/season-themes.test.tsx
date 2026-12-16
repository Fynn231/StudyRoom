import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { JSDOM } from "jsdom";
import { App } from "../src/App.js";
import { PRESETS, validateAppearance } from "../src/appearancePreference.js";
import { DAHLIAS, dahliaPetals } from "../src/dahlia.js";

test("every season is a saveable theme", () => {
  for (const name of ["Winter Window", "Spring Blossom", "Summer Meadow", "Autumn Letters"]) {
    const preset = PRESETS.find((p) => p.name === name)!;
    assert.ok(
      validateAppearance({
        version: 1,
        selected: name,
        colors: [...preset.colors],
        falling: true,
        motionOn: false,
      }),
      name,
    );
  }
});

test("a dahlia is layered rings of petals, from bud to full bloom", () => {
  const full = dahliaPetals(DAHLIAS[0], 0);
  assert.equal(full.length, 51);
  assert.notEqual(full[0].d, dahliaPetals(DAHLIAS[0], 0, 0.2)[0].d);
});

test("a chosen theme paints the timer card, and reset returns the study-method room", async (t) => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost" });
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { render, fireEvent, within, cleanup } = await import("@testing-library/react");
  t.after(() => {
    cleanup();
    dom.window.close();
  });
  const view = render(<App />),
    q = within(view.container);
  const stage = () => view.container.querySelector<HTMLElement>(".focus-surface .stage-scene")!;
  assert.ok(stage().dataset.stage, "the method room is the default");
  fireEvent.click(q.getByText("Appearance", { selector: "summary" }));
  for (const [theme, scene] of [
    ["Juliette", "dahlias"],
    ["Moon Garden", "moonrise"],
    ["Autumn Letters", "maples"],
    ["Winter Window", "snow"],
    ["Spring Blossom", "blossom"],
    ["Summer Meadow", "meadow"],
  ]) {
    fireEvent.click(q.getByRole("button", { name: theme }));
    assert.equal(
      view.container.querySelector<HTMLElement>(".focus-surface .stage-tint")?.dataset.scene,
      scene,
      theme,
    );
    assert.ok(stage().dataset.stage, `${theme} keeps the method room`);
  }
  fireEvent.click(q.getByRole("button", { name: "Reset appearance to white and sage" }));
  assert.ok(stage().dataset.stage);
  assert.equal(view.container.querySelector(".focus-surface .stage-tint"), null);
});
