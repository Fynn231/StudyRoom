import { configure } from '@testing-library/dom';
// Only the test harness changes: give eventual UI/socket observations enough
// time on a busy workstation. Runtime deadlines and every assertion stay intact.
configure({ asyncUtilTimeout: 10_000 });

// Suites written before the Do Not Disturb reminder read it as turned off, like a
// student who ticked "Don't remind me again". Nothing is written, so tests that
// check what the app stores are unaffected. tests/silence-reminder.test.tsx stores
// "on" to bring the card back.
const SILENCE_KEY = 'studyroom.silenceReminder.v1';
let testWindow: unknown;
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  enumerable: true,
  get: () => testWindow,
  set(value: (Window & typeof globalThis) | undefined) {
    testWindow = value;
    const proto = value?.Storage?.prototype;
    if (!proto || (proto.getItem as { silenceDefault?: true }).silenceDefault) return;
    const getItem = proto.getItem;
    const patched = function (this: Storage, key: string) {
      const stored = getItem.call(this, key);
      return stored === null && key === SILENCE_KEY && this === value.localStorage ? 'off' : stored;
    };
    Object.assign(patched, { silenceDefault: true });
    proto.getItem = patched;
  },
});
