import { test } from "node:test";
import assert from "node:assert/strict";
import { keepScreenAwake, setPlaybackSession } from "../src/phone.js";

test("the screen is held only while wanted, and taken again after returning to the page", async () => {
  let requests = 0,
    releases = 0;
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const stop = keepScreenAwake(
    {
      wakeLock: {
        request: async () => {
          requests++;
          return { release: async () => void releases++ };
        },
      },
    },
    page as unknown as Document,
  );
  await Promise.resolve();
  page.visibilityState = "hidden";
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(requests, 1);
  page.visibilityState = "visible";
  page.dispatchEvent(new Event("visibilitychange"));
  await Promise.resolve();
  assert.equal(requests, 2);
  stop();
  page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(requests, 2);
  assert.equal(releases, 1);
});

test("browsers without these features are left alone", () => {
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  keepScreenAwake({}, page as unknown as Document)();
  setPlaybackSession(true, {});
  const nav = { audioSession: { type: "auto" } };
  setPlaybackSession(true, nav);
  assert.equal(nav.audioSession.type, "playback");
  setPlaybackSession(false, nav);
  assert.equal(nav.audioSession.type, "auto");
});
