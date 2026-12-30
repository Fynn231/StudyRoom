# CI and test notes

Problems that have come up more than once, and what fixed them.

## Tests that race the page settling

- **Symptom:** a browser test passes locally and fails in CI, often right after a page change or theme reload.
- **Cause:** the test types or presses a key before the page move, the heading focus or the restored theme has settled.
- **Fix:** wait for the settled state (the focused heading, the restored value) before acting. To reproduce CI slowness locally, use CPU throttling or put the machine under load.

## `localStorage` in unit tests

- **Symptom:** a value the app saves never appears in the jsdom window's storage.
- **Cause:** Node has its own global `localStorage`. App code that writes to bare `localStorage` reaches Node's storage in tests, not the page's.
- **Fix:** use `window.localStorage` in app code.

## The Do Not Disturb reminder in older suites

- Suites written before the reminder read it as turned off. Unit tests get this from `tests/setup.ts`, which changes what the storage reads without writing anything, so privacy tests that count stored keys still pass. Browser tests get it from `tests/e2e/silence-off.json`.
- `tests/silence-reminder.test.tsx` and `tests/e2e/silence-reminder.spec.ts` turn the reminder back on to test the card itself.
- `npm run test:integration` must import `tests/setup.ts` as well.

## Modal dialogs and focus

- While a modal `<dialog>` is open, the page behind it cannot take focus. Close the dialog before moving focus back to the button that opened it.
- Escape inside an open dialog should close only that dialog. Page-wide Escape handlers skip events coming from `dialog[open]`.

## Timer notifications

- A countdown that stops is not the same as one that ended. Pauses and resets also stop it, so the app passes an explicit `ended` signal.
- Keep the wording of the countdown that was running. When focus ends, the app switches to break wording in the same render.
- `tests/juliette.test.tsx` counts every `visibilitychange` listener on `document` to check the flower cleanup. App-wide features listen for window `focus` instead.

## Service worker never activates

- **Symptom:** the app registers its service worker, but it stays "installing" forever, so there is no offline shell and no Android notifications.
- **Cause:** the server sent `Cache-Control: no-store` for the files the worker downloads to precache (page, manifest, icons). Chrome leaves the install hanging when they come back no-store.
- **Fix:** `server/site.ts` sends `no-cache` for those public shell files. `tests/e2e/service-worker.spec.ts` fails if the worker does not activate.

## Keep-awake ping failing with 429

- **Symptom:** the "Keep site awake" workflow failed on most runs with `curl: (22) ... error: 429`; GitHub emailed each failure. The site itself was up.
- **Cause:** hosted mode never trusts forwarded headers, so every request reaches the server from Render's proxy address and shares one 240-requests-a-minute budget. The ping fell into that shared budget and was refused whenever real traffic (or Render's own checks) had spent it.
- **Fix:** `/healthz` GET/HEAD no longer counts toward, or is refused by, that budget (`server/app.ts`, test `tests/hosted-health.test.ts`).
- **Still true:** ordinary pages and files share that one budget across all visitors. If many people use the site at once they can be refused too; fixing that needs a decision on trusting Render's forwarded address, which is deliberately off today.
- **GitHub's schedule:** scheduled runs are best-effort and often arrive every few hours, not every 10 minutes, so the ping alone cannot guarantee the site never sleeps.

## Keep-awake ping still failing after the health-check fix

The app exempts `/healthz` from its rate limit (see above), yet scheduled runs kept
returning 429 (3 of 14 passed on 2026-12-26). The 429 is probably produced outside the
app. The ping now prints the status, headers and body of each failed attempt; read the
`server:` and `cf-*` headers in the next failed run to see who answered.

## `verify` cancelled at 30 minutes

- **Symptom:** on 2026-12-28 one `verify` run on the flashcards PRs ended as "cancelled" after exactly 30 minutes, and the PR showed `BLOCKED` although no test failed. The passing runs of the same commit took 28 to 29 minutes.
- **Cause:** the browser suite had grown to about 29 minutes, so any slow runner hit the job's `timeout-minutes: 30`. A cancelled run counts against the required `verify` check.
- **Fix:** the job limit is now 45 minutes. No test was skipped or loosened. Rerunning the cancelled job also worked (`gh run rerun <id>`).
- **Watch:** if a run nears 40 minutes, split the browser suite into shards instead of raising the limit again.

## Keep-awake workflow removed: Render and Cloudflare refuse GitHub's runners

- **Finding (2026-12-29):** the diagnostic logging showed the failures are not produced by the app. Failed pings got `HTTP 429` with `x-render-routing: hibernate-rate-limited` (Render's edge refusing to wake a sleeping service for that caller) and, on a later attempt, `cf-mitigated: challenge` (a Cloudflare bot challenge). Only 2 of the last 7 scheduled runs passed.
- **Decision:** `.github/workflows/keep-awake.yml` was deleted, because it cannot succeed and only emailed failures. The app's `/healthz` rate-limit exemption stays; Render's own checks use it.
- **Do not re-add a GitHub Actions ping.** Use a pinger on another network (for example UptimeRobot or cron-job.org, every 5 minutes against `/healthz`) and check its first results for the same challenge, or move the service to a paid Render plan that does not sleep.
- **Until then:** the first visitor after 15 idle minutes waits about a minute for the site to wake.

## Completion tests timed out on slow runners

- **Symptom:** on 2026-12-29 two browser tests (`header-profile.spec.ts` "reopening profile…" and `release.spec.ts` "completion: saved before feedback…") hit the 90-second test limit waiting for the session-complete dialog. They passed locally and on rerun.
- **Cause:** they advanced the fake clock with `page.clock.runFor(60100)`, which replays every animation frame in 60 seconds of fake time. The room scenes animate, so that took about 20 seconds on a fast Mac and over 90 on a slow runner. (`fastForward` took 7 ms; reduced motion took 1 s.)
- **Fix:** tests that only need a one-minute session to finish use `page.clock.fastForward(...)`. Use `runFor` only for a short span where the test checks what happens tick by tick.
