import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";
import { Flowers } from "../src/Flowers.js";

test("Moon bodies are five-petalled blooms drawn inside their box", () => {
  const dom = new JSDOM(renderToStaticMarkup(<Flowers effect="moon-static" />));
  try {
    const bodies = dom.window.document.querySelectorAll(".flower-layer > svg.flower");
    assert.equal(bodies.length, 48);
    for (const body of bodies) {
      const d = body.querySelector("path")!.getAttribute("d")!;
      assert.equal(d.match(/C/g)!.length, 10, "two curves to each of five petals");
      assert.ok(d.match(/-?[\d.]+/g)!.every((n) => Number(n) >= 0 && Number(n) <= 40));
    }
  } finally {
    dom.window.close();
  }
});

test("Moon material references stay local across sibling component instances", () => {
  const dom = new JSDOM(
    renderToStaticMarkup(
      <>
        <Flowers effect="moon-static" />
        <Flowers effect="moon-falling" />
      </>,
    ),
  );
  try {
    const doc = dom.window.document;
    const ids = [...doc.querySelectorAll("[id]")].map((e) => e.id);
    assert.equal(ids.length, 96);
    assert.equal(new Set(ids).size, ids.length);
    for (const body of doc.querySelectorAll("svg.flower")) {
      const paint = body.querySelector("path")!.getAttribute("fill")!;
      const id = paint.slice(5, -1);
      const gradient = doc.getElementById(id)!;
      assert.ok(body.contains(gradient), "each star resolves its own directional material");
      assert.equal(gradient.querySelectorAll("stop").length, 4);
      assert.equal(body.querySelectorAll("path").length, 3, "body, bevel and reflected edge");
      assert.equal(body.querySelectorAll("div, svg, image, filter").length, 0);
    }
    assert.equal(doc.querySelectorAll(".flower-layer > .moon-stars").length, 2);
    assert.equal(doc.querySelectorAll(".moon-stars > svg.star").length, 48);
  } finally {
    dom.window.close();
  }
});
