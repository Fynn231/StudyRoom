import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { JSDOM } from 'jsdom';
import { NOTICE_KEY, noticeState, noticeText, useEndNotice, useNoticeChoice } from '../src/endNotice.js';

type Sent = { title: string; body?: string };

async function setup(t: import('node:test').TestContext, permission: NotificationPermission, answer: NotificationPermission = permission) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  const sent: Sent[] = [];
  let asked = 0;
  class FakeNotification {
    static permission = permission;
    static async requestPermission() { asked++; FakeNotification.permission = answer; return answer; }
    onclick: (() => void) | null = null;
    constructor(title: string, options?: { body?: string }) { sent.push({ title, body: options?.body }); }
    close() {}
  }
  Object.assign(dom.window, { Notification: FakeNotification });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Notification: FakeNotification, IS_REACT_ACT_ENVIRONMENT: true });
  let hidden = true;
  Object.defineProperty(dom.window.document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  const rtl = await import('@testing-library/react');
  t.after(() => { rtl.cleanup(); dom.window.close(); delete (globalThis as { Notification?: unknown }).Notification; });
  return { dom, rtl, sent, asks: () => asked, show: (h: boolean) => { hidden = h; } };
}

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

test('turning it on asks permission once and remembers only the choice', async t => {
  const { dom, rtl } = await setup(t, 'default', 'granted');
  const { result } = rtl.renderHook(() => useNoticeChoice());
  assert.equal(result.current.state, 'off');
  await rtl.act(() => result.current.choose(true));
  assert.equal(result.current.state, 'on');
  assert.equal(dom.window.localStorage.getItem(NOTICE_KEY), 'on');
  await rtl.act(() => result.current.choose(false));
  assert.equal(result.current.state, 'off');
  assert.equal(dom.window.localStorage.getItem(NOTICE_KEY), null);
});

test('a refused permission shows as blocked and stores nothing', async t => {
  const { dom, rtl, asks } = await setup(t, 'default', 'denied');
  const { result } = rtl.renderHook(() => useNoticeChoice());
  await rtl.act(() => result.current.choose(true));
  assert.equal(asks(), 1);
  assert.equal(result.current.state, 'blocked');
  assert.equal(dom.window.localStorage.getItem(NOTICE_KEY), null);
});

test('one notification when focus ends in a hidden tab', async t => {
  const { dom, rtl, sent } = await setup(t, 'granted');
  dom.window.localStorage.setItem(NOTICE_KEY, 'on');
  assert.equal(noticeState(), 'on');
  rtl.renderHook(() => useEndNotice(300, 'focus', 25, false));
  await wait(2600);
  assert.deepEqual(sent, [noticeText('focus', 25)]);
});

test('nothing is sent while the page is in view, when switched off, or on a pause near the end', async t => {
  const { dom, rtl, sent, show } = await setup(t, 'granted');
  show(false);
  dom.window.localStorage.setItem(NOTICE_KEY, 'on');
  const visible = rtl.renderHook(() => useEndNotice(200, 'break', null, false));
  await wait(1600);
  visible.unmount();
  show(true);
  dom.window.localStorage.removeItem(NOTICE_KEY);
  const off = rtl.renderHook(() => useEndNotice(200, 'break', null, false));
  await wait(1600);
  off.unmount();
  dom.window.localStorage.setItem(NOTICE_KEY, 'on');
  // A pause or a classmate's reset with half a second left is not the end.
  const paused = rtl.renderHook(({ left }) => useEndNotice(left, 'focus', 25, false), {
    initialProps: { left: 500 as number | null },
  });
  paused.rerender({ left: null });
  await wait(1200);
  assert.deepEqual(sent, []);
});

test('the app saying the countdown ended sends once, with the wording of what ended', async t => {
  const { dom, rtl, sent } = await setup(t, 'granted');
  dom.window.localStorage.setItem(NOTICE_KEY, 'on');
  // As in the app: once focus ends, the countdown stops and the kind turns to break.
  const view = rtl.renderHook(({ left, kind, ended }) => useEndNotice(left, kind, 25, ended), {
    initialProps: { left: 400 as number | null, kind: 'focus' as 'focus' | 'break', ended: false },
  });
  view.rerender({ left: null, kind: 'break', ended: true });
  await wait(1500);
  assert.deepEqual(sent, [noticeText('focus', 25)]);
});

test('an ended countdown from before the page opened sends nothing', async t => {
  const { dom, rtl, sent } = await setup(t, 'granted');
  dom.window.localStorage.setItem(NOTICE_KEY, 'on');
  rtl.renderHook(() => useEndNotice(null, 'break', null, true));
  await wait(50);
  assert.deepEqual(sent, []);
});

test('without browser support the switch is hidden', async t => {
  const before = (globalThis as { window?: unknown }).window;
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window });
  t.after(() => { Object.assign(globalThis, { window: before }); dom.window.close(); });
  assert.equal(noticeState(), 'unsupported');
});

test('the wording counts minutes properly', () => {
  assert.equal(noticeText('focus', 1).body, "1 minute done. Take a break when you're ready.");
  assert.equal(noticeText('focus', 25).body, "25 minutes done. Take a break when you're ready.");
});
