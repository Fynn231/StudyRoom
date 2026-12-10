import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { JSDOM } from 'jsdom';
import { App } from '../src/App.js';
import { deviceTip, SILENCE_KEY } from '../src/SilenceReminder.js';
import { visitWorkspace } from './workspace-navigation-helpers.js';

async function setup(t: import('node:test').TestContext) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  dom.window.localStorage.setItem(SILENCE_KEY, 'on');
  const rtl = await import('@testing-library/react');
  t.after(() => { rtl.cleanup(); dom.window.close(); });
  const view = rtl.render(<App endpoint="http://127.0.0.1:1" />);
  return { dom, ...rtl, q: rtl.within(view.container), body: rtl.within(dom.window.document.body) };
}

test('the reminder comes before focus, and closing it starts nothing', async t => {
  const { q, body, fireEvent } = await setup(t);
  visitWorkspace(q, 'study');
  fireEvent.click(q.getByRole('button', { name: 'Start focus' }));
  assert.ok(body.getByRole('heading', { name: 'Give your phone the next 25 minutes off' }));
  assert.equal(q.queryByRole('button', { name: 'Pause focus' }), null);
  fireEvent.click(body.getByRole('button', { name: 'Not yet, close' }));
  assert.equal(body.queryByRole('heading', { name: /Give your phone/ }), null);
  fireEvent.click(q.getByRole('button', { name: 'Start focus' }));
  assert.ok(body.getByRole('heading', { name: /Give your phone/ }), 'closing it is not the same as being reminded');
});

test('starting from the reminder runs the timer and back-to-back sessions are not asked again', async t => {
  const { q, body, fireEvent } = await setup(t);
  visitWorkspace(q, 'study');
  fireEvent.click(q.getByRole('button', { name: 'Start focus' }));
  fireEvent.click(body.getByRole('button', { name: "I'm set, start focus" }));
  assert.ok(q.getByRole('button', { name: 'Pause focus' }));
  fireEvent.click(q.getByRole('button', { name: 'Reset timer' }));
  fireEvent.click(q.getByRole('button', { name: 'Start focus' }));
  assert.equal(body.queryByRole('heading', { name: /Give your phone/ }), null);
  assert.ok(q.getByRole('button', { name: 'Pause focus' }));
});

test("don't remind me again is remembered", async t => {
  const { dom, q, body, fireEvent } = await setup(t);
  visitWorkspace(q, 'study');
  fireEvent.click(q.getByRole('button', { name: 'Start focus' }));
  fireEvent.click(body.getByRole('checkbox', { name: "Don't remind me again" }));
  fireEvent.click(body.getByRole('button', { name: 'Start anyway' }));
  assert.equal(dom.window.localStorage.getItem(SILENCE_KEY), 'off');
  assert.ok(q.getByRole('button', { name: 'Pause focus' }));
});

test('the tip matches the device', () => {
  assert.match(deviceTip('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5), /top-right corner/);
  assert.match(deviceTip('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), /top-right corner/);
  assert.match(deviceTip('Mozilla/5.0 (Linux; Android 15; Pixel 9)', 5), /Swipe down twice/);
  assert.match(deviceTip('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), /Control Center/);
  assert.match(deviceTip('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0), /Do not disturb/);
  assert.match(deviceTip('Mozilla/5.0 (X11; Linux x86_64)', 0), /face down/);
});

test('the card keeps the notification switch, disabled and explained, when the browser blocks it', async t => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost' });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const rtl = await import('@testing-library/react');
  t.after(() => { rtl.cleanup(); dom.window.close(); });
  const { SilenceReminder } = await import('../src/SilenceReminder.js');
  const body = rtl.within(dom.window.document.body);
  rtl.render(<SilenceReminder minutes={25} onStart={() => {}} onCancel={() => {}} notice={{ state: 'blocked', choose: async () => {} }} />);
  assert.equal((body.getByRole('checkbox', { name: "Notify me when time's up" }) as HTMLInputElement).disabled, true);
  assert.ok(body.getByText(/Notifications are blocked for this site/));
});
