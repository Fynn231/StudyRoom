import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { generateKeyPairSync, sign } from "node:crypto";
import { createMusicHandler } from "../server/music.js";
const config = {
  supabaseUrl: "https://synthetic-music.invalid",
  anonKey: "sb_publishable_synthetic",
  publicOrigin: "https://study.example",
};
const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const enc = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 60;
const raw = `${enc({ alg: "ES256", kid: "s" })}.${enc({ sub: "one", aud: "authenticated", iss: config.supabaseUrl + "/auth/v1", exp, session_id: "session-one" })}`;
const token = `${raw}.${sign("sha256", Buffer.from(raw), { key: keys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
const user = { id: "one", sessionId: "session-one", expiresAt: exp * 1000, email: "", name: "" };
test("synthetic hosted music binds owner/session, callback cookie/state and original live token without bearer", async () => {
  const original = globalThis.fetch;
  let live = true;
  let exchanges = 0;
  globalThis.fetch = async (input) =>
    String(input).endsWith("jwks.json")
      ? Response.json({
          keys: [{ ...keys.publicKey.export({ format: "jwk" }), kid: "s", alg: "ES256" }],
        })
      : Response.json(live);
  const handler = createMusicHandler(
    { clientId: "a".repeat(32), origin: config.publicOrigin },
    {
      auth: config,
      fetch: async () => {
        exchanges++;
        return Response.json({
          access_token: "SYNTHETIC_SPOTIFY",
          token_type: "Bearer",
          expires_in: 60,
          scope: "streaming user-read-email user-read-private user-modify-playback-state",
        });
      },
    },
  );
  const invoke = (url: string, method = "GET", cookie = "", identity: unknown = { user, token }) =>
    new Promise<{ status: number; body: any; headers: Record<string, string> }>((resolve) => {
      const headers: Record<string, string> = {};
      let status = 200;
      const req = {
        url,
        method,
        headers: { host: "study.example", origin: config.publicOrigin, cookie },
      };
      const res = Object.assign(new EventEmitter(), {
        setHeader: (k: string, v: string) => (headers[k.toLowerCase()] = v),
        writeHead: (s: number, h?: Record<string, string>) => {
          status = s;
          Object.assign(headers, h);
        },
        end: (s = "") => resolve({ status, body: s ? JSON.parse(s) : null, headers }),
      });
      void handler(req as any, res as any, identity as any);
    });
  try {
    const begin = await invoke("/api/music/spotify/begin", "POST");
    assert.equal(begin.status, 200);
    assert.match(begin.headers["set-cookie"], /; Secure/);
    let cookie = begin.headers["set-cookie"].split(";")[0];
    const state = new URL(begin.body.url).searchParams.get("state");
    const callback = `/api/music/spotify/callback?state=${state}&code=synthetic`;
    assert.equal((await invoke(callback, "GET", "", null)).status, 400);
    assert.equal(exchanges, 0);
    const ok = await invoke(callback, "GET", cookie, null);
    assert.equal(ok.status, 303);
    assert.equal(exchanges, 1);
    cookie = ok.headers["set-cookie"].split(";")[0];
    assert.equal(
      (
        await invoke("/api/music/spotify/token", "POST", cookie, {
          user: { ...user, id: "two" },
          token,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await invoke("/api/music/disconnect", "POST", cookie, {
          user: { ...user, sessionId: "other" },
          token,
        })
      ).status,
      403,
    );
    assert.equal(
      (await invoke("/api/music/spotify/token", "POST", cookie)).body.access_token,
      "SYNTHETIC_SPOTIFY",
    );
    const foreign = { user: { ...user, id: "two" }, token };
    assert.equal(
      (await invoke("/api/music/status", "GET", cookie, foreign)).body.spotify.authorized,
      false,
    );
    assert.equal(
      (await invoke("/api/music/spotify/begin", "POST", cookie, foreign)).status,
      200,
      "the next account can begin its own music connection",
    );
    const pending = await invoke("/api/music/spotify/begin", "POST");
    live = false;
    assert.equal(
      (
        await invoke(
          `/api/music/spotify/callback?state=${new URL(pending.body.url).searchParams.get("state")}&code=synthetic`,
          "GET",
          pending.headers["set-cookie"].split(";")[0],
          null,
        )
      ).status,
      401,
    );
    assert.equal(exchanges, 1, "revoked original session never exchanges provider code");
  } finally {
    handler.close?.();
    globalThis.fetch = original;
  }
});

// Synthetic provider and live-session boundary; no real account acceptance.
test("capacity includes retained active credentials and pending replacements", async () => {
  const f = fixture();
  try {
    const cookies: string[] = [];
    for (let i = 0; i < 64; i++) cookies.push(await f.connect());
    for (const c of cookies) await f.begin(c);
    assert.equal(
      (await f.invoke("/api/music/spotify/begin", "POST")).status,
      429,
      "64 active plus 64 pending exhaust the 128-state budget",
    );
    assert.equal(
      (await f.invoke("/api/music/spotify/begin", "POST", cookies[0])).status,
      200,
      "repeated consent replaces its one pending slot",
    );
    assert.equal((await f.invoke("/api/music/disconnect", "POST", cookies[0])).status, 200);
    assert.equal((await f.invoke("/api/music/spotify/begin", "POST")).status, 200);
  } finally {
    f.close();
  }
});
test("cancelled pending expires without callback and never extends original A", async () => {
  const f = fixture();
  try {
    const c = await f.connect(),
      original = (await f.invoke("/api/music/status", "GET", c)).body.spotify.expiresAt;
    const b = await f.begin(c);
    f.advance(300001);
    const status = await f.invoke("/api/music/status", "GET", b.cookie);
    assert.equal(status.body.spotify.authorized, true);
    assert.equal(status.body.spotify.expiresAt, original);
    const stale = await f.callback(b);
    assert.equal(stale.status, 400);
    assert.equal(stale.headers["set-cookie"], undefined);
    assert.equal((await f.invoke("/api/music/spotify/listening", "GET", b.cookie)).status, 200);
    f.advance(original - f.clock);
    assert.equal(
      (await f.invoke("/api/music/status", "GET", b.cookie)).body.spotify.authorized,
      false,
    );
    assert.equal((await f.invoke("/api/music/spotify/listening", "GET", b.cookie)).status, 401);
    assert.equal(f.exchanges, 1);
  } finally {
    f.close();
  }
});
test("repeated begins and invalid stale replay or foreign-cookie callbacks cannot destroy current consent", async () => {
  const f = fixture();
  try {
    let c = await f.connect();
    const b = await f.begin(c),
      newer = await f.begin(b.cookie);
    const other = await f.connect();
    const cases = [
      { ...b, cookie: newer.cookie },
      { ...newer, state: "invalid" },
      { ...newer, cookie: other },
    ];
    for (const attempt of cases) {
      const r = await f.callback(attempt);
      assert.equal(r.status, 400);
      assert.equal(r.headers["set-cookie"], undefined);
    }
    assert.equal((await f.invoke("/api/music/status", "GET", other)).body.spotify.authorized, true);
    assert.equal(
      (await f.invoke("/api/music/status", "GET", newer.cookie)).body.spotify.authorized,
      true,
    );
    const ok = await f.callback(newer);
    assert.equal(ok.status, 303);
    c = f.cookie(ok);
    for (const attempt of [newer, { ...b, cookie: c }, { ...newer, cookie: c }]) {
      const r = await f.callback(attempt);
      assert.equal(r.status, 400);
      assert.equal(r.headers["set-cookie"], undefined);
    }
    assert.equal((await f.invoke("/api/music/status", "GET", c)).body.spotify.authorized, true);
    assert.equal(f.exchanges, 3);
    assert.equal((await f.invoke("/api/music/disconnect", "POST", c)).status, 200);
    assert.equal((await f.callback({ ...newer, cookie: c })).status, 400);
    assert.equal((await f.invoke("/api/music/status", "GET", c)).body.spotify.authorized, false);
    assert.equal((await f.invoke("/api/music/status", "GET", other)).body.spotify.authorized, true);
  } finally {
    f.close();
  }
});
test("successful reviewed replacement resets sharing without exposing provider credentials", async () => {
  const f = fixture();
  try {
    let c = await f.connect();
    const choice = { roomCode: "ABC123", participantId: "one", consentId: "synthetic_consent_1" };
    assert.equal(
      (
        await f.invoke("/api/music/spotify/share-listening", "POST", c, undefined, {
          ...choice,
          start: true,
        })
      ).status,
      200,
    );
    const b = await f.begin(c);
    assert.equal(
      new URL(b.response.body.url).searchParams.get("scope"),
      "user-read-currently-playing",
    );
    assert.doesNotMatch(JSON.stringify(b.response.body), /SYNTHETIC_|access_token|code_verifier/);
    assert.match(b.response.headers["set-cookie"], /HttpOnly; SameSite=Lax; Max-Age=1800; Secure/);
    const replaced = await f.callback(b);
    assert.equal(replaced.status, 303);
    c = f.cookie(replaced);
    assert.equal(replaced.body, null);
    assert.doesNotMatch(JSON.stringify(replaced.headers), /SYNTHETIC_/);
    const count = f.publications.length;
    assert.equal(
      (
        await f.invoke("/api/music/spotify/share-listening", "POST", c, undefined, {
          ...choice,
          start: false,
        })
      ).status,
      409,
    );
    assert.equal(f.publications.length, count, "old room sharing is not restored");
    const status = await f.invoke("/api/music/status", "GET", c);
    assert.equal(status.body.spotify.canListen, true);
    assert.equal(status.body.spotify.canPlay, false);
    assert.doesNotMatch(JSON.stringify(status.body), /SYNTHETIC_|access_token|refresh_token/);
    assert.equal((await f.invoke("/api/music/spotify/token", "POST", c)).status, 403);
    assert.equal(f.exchanges, 2);
  } finally {
    f.close();
  }
});
test("missing reviewed scopes preserve A and revoked sharing is not restored by denial", async () => {
  const f = fixture();
  try {
    const c = await f.connect(),
      choice = { roomCode: "ABC123", participantId: "one", consentId: "synthetic_consent_2" };
    assert.equal(
      (
        await f.invoke("/api/music/spotify/share-listening", "POST", c, undefined, {
          ...choice,
          start: true,
        })
      ).status,
      200,
    );
    const b = await f.begin(c);
    assert.equal(
      (await f.invoke("/api/music/spotify/hide-listening", "POST", b.cookie, undefined, choice))
        .status,
      200,
    );
    assert.equal((await f.callback(b, "error=access_denied")).status, 400);
    assert.equal(
      (
        await f.invoke("/api/music/spotify/share-listening", "POST", b.cookie, undefined, {
          ...choice,
          start: false,
        })
      ).status,
      409,
    );
    const next = await f.begin(b.cookie);
    f.scope("streaming");
    const rejected = await f.callback(next);
    assert.equal(rejected.status, 401);
    assert.equal(
      (await f.invoke("/api/music/status", "GET", f.cookie(rejected, next.cookie))).body.spotify
        .authorized,
      true,
    );
    assert.equal((await f.invoke("/api/music/spotify/listening", "GET", next.cookie)).status, 200);
    assert.equal(f.exchanges, 2);
  } finally {
    f.close();
  }
});
for (const action of ["newer", "deadline", "original-expiry", "revoked"] as const)
  test(`final auth fences ${action} without overwriting newer consent`, async () => {
    const f = fixture(),
      entered = deferred(),
      release = deferred();
    try {
      const c = await f.connect(),
        b = await f.begin(c);
      let reads = 0;
      f.authHook(async () => {
        if (++reads === 2) {
          entered.resolve();
          await release.promise;
          if (action === "revoked") throw Error("synthetic revoked");
        }
      });
      const late = f.callback(b);
      await entered.promise;
      let newer: Awaited<ReturnType<typeof f.begin>> | undefined;
      if (action === "newer") newer = await f.begin(b.cookie);
      else if (action === "deadline") f.advance(300000);
      else if (action === "original-expiry") f.advance(user.expiresAt - f.clock);
      release.resolve();
      const r = await late;
      assert.equal(r.status, 401);
      assert.equal(r.headers["set-cookie"], undefined);
      assert.equal(
        (await f.invoke("/api/music/status", "GET", b.cookie)).body.spotify.authorized,
        true,
      );
      if (newer) {
        const ok = await f.callback(newer);
        assert.equal(ok.status, 303);
      }
      assert.equal(f.exchanges, newer ? 3 : 2);
    } finally {
      release.resolve();
      f.close();
    }
  });
test("denied added listening scope retains playback-only A without widening its grant", async () => {
  const f = fixture();
  try {
    const c = await f.connect("playback"),
      b = await f.begin(c);
    assert.match(
      new URL(b.response.body.url).searchParams.get("scope")!,
      /streaming.*user-read-currently-playing/,
    );
    const denied = await f.callback(b, "error=access_denied"),
      current = f.cookie(denied, b.cookie);
    const status = (await f.invoke("/api/music/status", "GET", current)).body.spotify;
    assert.equal(status.canPlay, true);
    assert.equal(status.canListen, false);
    assert.equal(
      (await f.invoke("/api/music/spotify/token", "POST", current)).body.access_token,
      "SYNTHETIC_1",
    );
    assert.equal((await f.invoke("/api/music/spotify/listening", "GET", current)).status, 403);
    assert.equal(f.exchanges, 1);
  } finally {
    f.close();
  }
});
test("successful added listening scope replaces playback A only with reviewed union", async () => {
  const f = fixture();
  try {
    const c = await f.connect("playback"),
      b = await f.begin(c);
    const ok = await f.callback(b);
    assert.equal(ok.status, 303);
    const current = f.cookie(ok);
    assert.notEqual(current, c, "successful authorization rotates the session cookie");
    const status = (await f.invoke("/api/music/status", "GET", current)).body.spotify;
    assert.equal(status.canPlay, true);
    assert.equal(status.canListen, true);
    assert.equal(
      (await f.invoke("/api/music/spotify/token", "POST", current)).body.access_token,
      "SYNTHETIC_2",
    );
    assert.equal((await f.invoke("/api/music/status", "GET", c)).body.spotify.authorized, false);
    assert.equal(f.publications.length, 0, "authorization starts no room publication");
    assert.equal(f.exchanges, 2);
  } finally {
    f.close();
  }
});
for (const stage of [
  "initial authentication",
  "provider exchange",
  "provider body",
  "final authentication",
] as const) {
  test(`active expiry sweep preserves current replacement during ${stage}`, async () => {
    const f = fixture({ tokenSeconds: 1 }),
      entered = deferred(),
      release = deferred();
    try {
      const a = await f.connect();
      const originalExpiry = (await f.invoke("/api/music/status", "GET", a)).body.spotify.expiresAt;
      const b = await f.begin(a);
      assert.match(b.response.headers["set-cookie"], /Max-Age=300(?:;|$)/);
      const pause = async () => {
        entered.resolve();
        await release.promise;
      };
      if (stage === "provider exchange") f.providerHook(pause);
      else if (stage === "provider body") f.bodyHook(pause);
      else {
        let calls = 0;
        f.authHook(async () => {
          if (++calls === (stage === "initial authentication" ? 1 : 2)) await pause();
        });
      }
      const pending = f.callback(b);
      await entered.promise;
      f.advance(originalExpiry - f.clock);
      const expired = (await f.invoke("/api/music/status", "GET", b.cookie)).body.spotify;
      assert.equal(expired.authorized, false, "sweep must remove A at its original deadline");
      assert.equal(expired.expiresAt, null);
      assert.equal((await f.invoke("/api/music/spotify/listening", "GET", b.cookie)).status, 401);
      release.resolve();
      const completed = await pending;
      assert.equal(completed.status, 303, "unexpired current B must survive expiry of A");
      const next = f.cookie(completed);
      assert.notEqual(next, b.cookie);
      const restored = (await f.invoke("/api/music/status", "GET", next)).body.spotify;
      assert.equal(restored.authorized, true);
      assert.equal(restored.expiresAt, f.clock + 1000, "B has its own new access deadline");
      assert.equal((await f.callback(b)).status, 400, "B exchanges only once");
      assert.equal(f.exchanges, 2);
      assert.deepEqual(f.publications, [], "expiry and new consent cannot restore room sharing");
    } finally {
      release.resolve();
      f.close();
    }
  });
}

for (const invalidation of ["disconnect", "newer consent"] as const) {
  test(`expired A does not weaken ${invalidation} fencing of pending B`, async () => {
    const f = fixture({ tokenSeconds: 1 }),
      entered = deferred(),
      release = deferred();
    try {
      const a = await f.connect(),
        b = await f.begin(a);
      f.authHook(async () => {
        entered.resolve();
        await release.promise;
      });
      const late = f.callback(b);
      await entered.promise;
      f.advance(1000);
      assert.equal(
        (await f.invoke("/api/music/status", "GET", b.cookie)).body.spotify.authorized,
        false,
      );
      const newer = invalidation === "newer consent" ? await f.begin(b.cookie) : undefined;
      if (!newer)
        assert.equal((await f.invoke("/api/music/disconnect", "POST", b.cookie)).status, 200);
      release.resolve();
      const rejected = await late;
      assert.equal(rejected.status, 401);
      assert.equal(rejected.headers["set-cookie"], undefined);
      assert.equal(f.exchanges, 1, "invalidated B cannot POST after the initial auth await");
      if (newer) assert.equal((await f.callback(newer)).status, 303);
      // Explicit disconnect emits its existing hide; the late callback adds nothing.
      assert.deepEqual(f.publications, invalidation === "disconnect" ? [null] : []);
    } finally {
      release.resolve();
      f.close();
    }
  });
}

test("failed scope review after A expiry abandons the live pending container", async () => {
  const f = fixture({ tokenSeconds: 1 }),
    entered = deferred(),
    release = deferred();
  try {
    const a = await f.connect(),
      b = await f.begin(a);
    f.scope("streaming");
    f.bodyHook(async () => {
      entered.resolve();
      await release.promise;
    });
    const pending = f.callback(b);
    await entered.promise;
    f.advance(1000);
    assert.equal(
      (await f.invoke("/api/music/status", "GET", b.cookie)).body.spotify.authorized,
      false,
    );
    release.resolve();
    const rejected = await pending;
    assert.equal(rejected.status, 401);
    assert.match(rejected.headers["set-cookie"], /Max-Age=0(?:;|$)/);
    const fresh = await f.begin(b.cookie);
    assert.notEqual(fresh.cookie, b.cookie, "cleanup removes the actual expired/pending container");
    assert.equal(f.exchanges, 2);
    assert.deepEqual(f.publications, []);
  } finally {
    release.resolve();
    f.close();
  }
});

for (const crossing of ["reconnect", "expiry sweep", "newer consent"] as const) {
  test(
    `old playback 401 preserves pending replacement across ${crossing}`,
    { timeout: 5000 },
    async () => {
      const f = fixture({ tokenSeconds: 1 }),
        entered = deferred(),
        release = deferred();
      let playback: ReturnType<typeof f.invoke> | undefined;
      try {
        const a = await f.connect("playback");
        f.playbackHook(async () => {
          entered.resolve();
          await release.promise;
          return new Response(null, { status: 401 });
        });
        playback = f.invoke("/api/music/spotify/play", "POST", a, undefined, {
          deviceId: "synthetic_device",
          url: "https://open.spotify.com/track/" + "a".repeat(22),
        });
        await entered.promise;
        const b = await f.begin(a);
        const current = crossing === "newer consent" ? await f.begin(b.cookie) : b;
        if (crossing === "expiry sweep") {
          f.advance(1000);
          assert.equal(
            (await f.invoke("/api/music/status", "GET", current.cookie)).body.spotify.authorized,
            false,
          );
        }
        release.resolve();
        assert.equal((await playback).status, 502);
        const expiredA = (await f.invoke("/api/music/status", "GET", current.cookie)).body.spotify;
        assert.equal(expiredA.authorized, false, "401 retires only the old credential A");
        assert.equal(expiredA.expiresAt, null);
        const completed = await f.callback(current);
        assert.equal(completed.status, 303, "A failure cannot destroy current unexpired consent");
        assert.equal(
          (await f.invoke("/api/music/status", "GET", f.cookie(completed))).body.spotify.authorized,
          true,
        );
        assert.equal(f.exchanges, 2);
        assert.deepEqual(f.publications, []);
      } finally {
        release.resolve();
        if (playback) await playback;
        f.close();
      }
    },
  );
}

for (const crossing of ["successful replacement", "explicit disconnect"] as const) {
  test(`late playback 401 cannot undo ${crossing}`, { timeout: 5000 }, async () => {
    const f = fixture(),
      entered = deferred(),
      release = deferred();
    let playback: ReturnType<typeof f.invoke> | undefined;
    try {
      const a = await f.connect("playback");
      f.playbackHook(async () => {
        entered.resolve();
        await release.promise;
        return new Response(null, { status: 401 });
      });
      playback = f.invoke("/api/music/spotify/play", "POST", a, undefined, {
        deviceId: "synthetic_device",
        url: "https://open.spotify.com/track/" + "a".repeat(22),
      });
      await entered.promise;
      const b = await f.begin(a);
      let current = b.cookie;
      if (crossing === "successful replacement") {
        const completed = await f.callback(b);
        assert.equal(completed.status, 303);
        current = f.cookie(completed);
      } else assert.equal((await f.invoke("/api/music/disconnect", "POST", b.cookie)).status, 200);
      release.resolve();
      const failed = await playback;
      assert.equal(failed.status, 502);
      assert.equal(failed.headers["set-cookie"], undefined);
      assert.equal(
        (await f.invoke("/api/music/status", "GET", current)).body.spotify.authorized,
        crossing === "successful replacement",
      );
      assert.equal((await f.callback(b)).status, 400);
      assert.deepEqual(f.publications, crossing === "explicit disconnect" ? [null] : []);
    } finally {
      release.resolve();
      if (playback) await playback;
      f.close();
    }
  });
}

for (const invalidation of [
  "disconnect",
  "successful replacement",
  "credential retirement",
  "credential expiry",
  "app expiry",
] as const) {
  test(
    `delayed playback body cannot submit A after ${invalidation}`,
    { timeout: 5000 },
    async () => {
      const f = fixture({ tokenSeconds: invalidation === "credential expiry" ? 1 : 1800 });
      const entered = deferred(),
        release = deferred();
      let oldRequest: ReturnType<typeof f.invoke> | undefined;
      let puts = 0;
      try {
        const a = await f.connect("playback");
        let bodyReads = 0;
        f.requestBodyHook(async () => {
          if (++bodyReads === 1) {
            entered.resolve();
            await release.promise;
          }
        });
        f.playbackHook(async () => {
          puts++;
          return new Response(null, {
            status: invalidation === "credential retirement" ? 401 : 204,
          });
        });
        const playBody = {
          deviceId: "synthetic_device",
          url: "https://open.spotify.com/track/" + "a".repeat(22),
        };
        oldRequest = f.invoke(
          "/api/music/spotify/play",
          "POST",
          a,
          invalidation === "app expiry" ? { user, token } : undefined,
          playBody,
        );
        await entered.promise;
        let replacement: Awaited<ReturnType<typeof f.begin>> | undefined;
        let replacementCookie = "";
        if (invalidation === "disconnect")
          assert.equal((await f.invoke("/api/music/disconnect", "POST", a)).status, 200);
        else if (invalidation === "successful replacement") {
          replacement = await f.begin(a);
          const completed = await f.callback(replacement);
          assert.equal(completed.status, 303);
          replacementCookie = f.cookie(completed);
        } else if (invalidation === "credential retirement") {
          replacement = await f.begin(a);
          assert.equal(
            (await f.invoke("/api/music/spotify/play", "POST", a, undefined, playBody)).status,
            502,
          );
          assert.equal(puts, 1, "the independent request retires A before old body completes");
        } else if (invalidation === "credential expiry") f.advance(1000);
        else {
          assert.ok(user.expiresAt > f.clock);
          f.advance(user.expiresAt - f.clock);
        }
        release.resolve();
        const rejected = await oldRequest;
        assert.equal(
          puts,
          invalidation === "credential retirement" ? 1 : 0,
          "retired or expired authority must not submit another provider PUT",
        );
        assert.equal(rejected.status, 401);
        assert.equal(rejected.headers["set-cookie"], undefined);
        if (replacementCookie)
          assert.equal(
            (await f.invoke("/api/music/status", "GET", replacementCookie)).body.spotify.authorized,
            true,
          );
        if (invalidation === "credential retirement")
          assert.equal((await f.callback(replacement!)).status, 303);
        assert.deepEqual(f.publications, invalidation === "disconnect" ? [null] : []);
      } finally {
        release.resolve();
        if (oldRequest) await oldRequest;
        f.close();
      }
    },
  );
}

for (const change of ["none", "pending consent only"] as const) {
  test(`valid delayed playback still submits once with ${change}`, { timeout: 5000 }, async () => {
    const f = fixture(),
      entered = deferred(),
      release = deferred();
    let playback: ReturnType<typeof f.invoke> | undefined;
    let puts = 0;
    try {
      const a = await f.connect("playback");
      const originalExpiry = (await f.invoke("/api/music/status", "GET", a)).body.spotify.expiresAt;
      f.requestBodyHook(async () => {
        entered.resolve();
        await release.promise;
      });
      f.playbackHook(async () => {
        puts++;
        return new Response(null, { status: 204 });
      });
      playback = f.invoke("/api/music/spotify/play", "POST", a, undefined, {
        deviceId: "synthetic_device",
        url: "https://open.spotify.com/track/" + "a".repeat(22),
      });
      await entered.promise;
      if (change === "pending consent only") await f.begin(a);
      release.resolve();
      const response = await playback;
      assert.equal(response.status, 200);
      assert.equal(response.body.requested, true);
      assert.equal(puts, 1);
      assert.equal(f.exchanges, 1);
      const status = (await f.invoke("/api/music/status", "GET", a)).body.spotify;
      assert.equal(status.authorized, true);
      assert.equal(status.expiresAt, originalExpiry);
      assert.equal(status.canListen, false, "starting consent does not widen A's reviewed scopes");
      assert.deepEqual(f.publications, []);
    } finally {
      release.resolve();
      if (playback) await playback;
      f.close();
    }
  });
}

for (const stage of ["request body", "provider response", "streamed track body"] as const) {
  for (const expire of [true, false]) {
    test(
      `sharing ${expire ? "rejects expired" : "retains current"} app identity across ${stage}`,
      { timeout: 5000 },
      async () => {
        const f = fixture(),
          entered = deferred(),
          release = deferred();
        let sharing: ReturnType<typeof f.invoke> | undefined;
        let gets = 0;
        try {
          const a = await f.connect();
          const pause = async () => {
            entered.resolve();
            await release.promise;
          };
          if (stage === "request body") f.requestBodyHook(pause);
          f.listeningHook(async () => {
            gets++;
            if (stage === "provider response") await pause();
            if (stage !== "streamed track body") return new Response(null, { status: 204 });
            const value = {
              currently_playing_type: "track",
              progress_ms: 0,
              is_playing: false,
              item: {
                name: "Synthetic fixture",
                artists: [{ name: "Synthetic artist" }],
                duration_ms: 1000,
                external_urls: { spotify: "https://open.spotify.com/track/" + "a".repeat(22) },
              },
            };
            const stream = new ReadableStream<Uint8Array>(
              {
                async pull(controller) {
                  await pause();
                  controller.enqueue(new TextEncoder().encode(JSON.stringify(value)));
                  controller.close();
                },
              },
              { highWaterMark: 0 },
            );
            return new Response(stream, { headers: { "Content-Type": "application/json" } });
          });
          const choice = {
            roomCode: "ABC123",
            participantId: "one",
            consentId: "synthetic_expiry_consent",
            start: true,
          };
          sharing = f.invoke(
            "/api/music/spotify/share-listening",
            "POST",
            a,
            { user, token },
            choice,
          );
          await entered.promise;
          if (expire) {
            assert.ok(user.expiresAt > f.clock);
            f.advance(user.expiresAt - f.clock);
          }
          release.resolve();
          const response = await sharing;
          assert.equal(
            gets,
            expire && stage === "request body" ? 0 : 1,
            "expired request cannot start provider work after its body",
          );
          assert.equal(
            f.publications.length,
            expire ? 0 : 1,
            "only a still-authorized request may publish",
          );
          assert.equal(response.status, expire ? (stage === "request body" ? 401 : 409) : 200);
          assert.equal(response.headers["set-cookie"], undefined);
          if (!expire && stage === "streamed track body")
            assert.equal(response.body.track.title, "Synthetic fixture");
        } finally {
          release.resolve();
          if (sharing) await sharing;
          f.close();
        }
      },
    );
  }
}

test(
  "hide remains revocable after captured identity expiry during its body",
  { timeout: 5000 },
  async () => {
    const f = fixture(),
      entered = deferred(),
      release = deferred();
    let hiding: ReturnType<typeof f.invoke> | undefined;
    let gets = 0;
    try {
      const a = await f.connect();
      f.requestBodyHook(async () => {
        entered.resolve();
        await release.promise;
      });
      f.listeningHook(async () => {
        gets++;
        return new Response(null, { status: 204 });
      });
      const choice = {
        roomCode: "ABC123",
        participantId: "one",
        consentId: "synthetic_expiry_hide",
      };
      hiding = f.invoke("/api/music/spotify/hide-listening", "POST", a, { user, token }, choice);
      await entered.promise;
      assert.ok(user.expiresAt > f.clock);
      f.advance(user.expiresAt - f.clock);
      release.resolve();
      assert.equal((await hiding).status, 200);
      assert.equal(gets, 0);
      assert.deepEqual(f.publications, [null]);
      const lateStart = await f.invoke("/api/music/spotify/share-listening", "POST", a, undefined, {
        ...choice,
        start: true,
      });
      assert.equal(lateStart.status, 409, "acknowledged hide still fences the delayed start");
      assert.equal(gets, 0);
      assert.deepEqual(f.publications, [null]);
    } finally {
      release.resolve();
      if (hiding) await hiding;
      f.close();
    }
  },
);

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}
function fixture(options: { tokenSeconds?: number } = {}) {
  const original = globalThis.fetch;
  let clock = Date.now(),
    exchanges = 0;
  let providerScope =
    "streaming user-read-email user-read-private user-modify-playback-state user-read-currently-playing";
  let authHook: undefined | (() => Promise<void>);
  let providerHook: undefined | (() => Promise<void>);
  let bodyHook: undefined | (() => Promise<void>);
  let playbackHook: undefined | (() => Promise<Response>);
  let requestBodyHook: undefined | (() => Promise<void>);
  let listeningHook: undefined | (() => Promise<Response>);
  globalThis.fetch = async (input) => {
    if (String(input).endsWith("jwks.json"))
      return Response.json({
        keys: [{ ...keys.publicKey.export({ format: "jwk" }), kid: "s", alg: "ES256" }],
      });
    await authHook?.();
    return Response.json(true);
  };
  const publications: unknown[] = [];
  const handler = createMusicHandler(
    { clientId: "a".repeat(32), origin: config.publicOrigin },
    {
      auth: config,
      now: () => clock,
      onListening: (_owner, track) => publications.push(track),
      fetch: async (_url, init) => {
        if (init?.method === "POST") {
          exchanges++;
          await providerHook?.();
          const response = Response.json({
            access_token: `SYNTHETIC_${exchanges}`,
            token_type: "Bearer",
            expires_in: options.tokenSeconds ?? 1800,
            scope: providerScope,
          });
          const parse = response.json.bind(response);
          response.json = async () => {
            await bodyHook?.();
            return parse();
          };
          return response;
        }
        if (init?.method === "PUT" && playbackHook) return playbackHook();
        if ((!init?.method || init.method === "GET") && listeningHook) return listeningHook();
        return new Response(null, { status: 204 });
      },
    },
  );
  type Result = { status: number; body: any; headers: Record<string, string> };
  const invoke = (
    url: string,
    method = "GET",
    cookie = "",
    who: any = { user: { ...user, expiresAt: clock + 3600000 }, token },
    body?: unknown,
  ) =>
    new Promise<Result>((resolve) => {
      const headers: Record<string, string> = {};
      let status = 200;
      const req = Object.assign(new EventEmitter(), {
        url,
        method,
        headers: { host: "study.example", origin: config.publicOrigin, cookie },
        async *[Symbol.asyncIterator]() {
          if (body !== undefined) {
            await requestBodyHook?.();
            yield JSON.stringify(body);
          }
        },
      });
      const res = Object.assign(new EventEmitter(), {
        setHeader: (k: string, v: string) => (headers[k.toLowerCase()] = v),
        writeHead: (s: number, h?: Record<string, string>) => {
          status = s;
          Object.assign(headers, h);
        },
        end: (s = "") => resolve({ status, body: s ? JSON.parse(s) : null, headers }),
      });
      void handler(req as any, res as any, who);
    });
  const cookie = (r: Result, prior = "") => r.headers["set-cookie"]?.split(";")[0] ?? prior;
  const begin = async (c = "", purpose = "listening") => {
    const r = await invoke(`/api/music/spotify/begin?purpose=${purpose}`, "POST", c);
    assert.equal(r.status, 200);
    return {
      cookie: cookie(r, c),
      state: new URL(r.body.url).searchParams.get("state")!,
      response: r,
    };
  };
  const callback = (b: { cookie: string; state: string }, suffix = "code=synthetic") =>
    invoke(`/api/music/spotify/callback?state=${b.state}&${suffix}`, "GET", b.cookie, null);
  const connect = async (purpose = "listening") => {
    const b = await begin("", purpose);
    const r = await callback(b);
    assert.equal(r.status, 303);
    return cookie(r);
  };
  return {
    invoke,
    cookie,
    begin,
    callback,
    connect,
    publications,
    scope: (s: string) => (providerScope = s),
    get exchanges() {
      return exchanges;
    },
    get clock() {
      return clock;
    },
    advance: (ms: number) => (clock += ms),
    authHook: (fn: () => Promise<void>) => (authHook = fn),
    providerHook: (fn: () => Promise<void>) => (providerHook = fn),
    bodyHook: (fn: () => Promise<void>) => (bodyHook = fn),
    playbackHook: (fn: () => Promise<Response>) => (playbackHook = fn),
    requestBodyHook: (fn: () => Promise<void>) => (requestBodyHook = fn),
    listeningHook: (fn: () => Promise<Response>) => (listeningHook = fn),
    close: () => {
      handler.close();
      globalThis.fetch = original;
    },
  };
}
test("denied replacement preserves active A at its original expiry following real cookie changes", async () => {
  const f = fixture();
  try {
    let c = await f.connect();
    const before = (await f.invoke("/api/music/status", "GET", c)).body.spotify;
    const b = await f.begin(c);
    c = b.cookie;
    const denied = await f.callback(b, "error=access_denied");
    assert.equal(denied.status, 400);
    c = f.cookie(denied, c);
    const after = (await f.invoke("/api/music/status", "GET", c)).body.spotify;
    assert.equal(after.authorized, true, "denied B must preserve usable A");
    assert.equal(after.expiresAt, before.expiresAt);
    assert.equal((await f.invoke("/api/music/spotify/listening", "GET", c)).status, 200);
    assert.equal(f.exchanges, 1, "denial cannot exchange a replacement code");
  } finally {
    f.close();
  }
});

test("disconnect during final callback auth cannot issue a late connection", async () => {
  const f = fixture(),
    entered = deferred(),
    release = deferred();
  try {
    const c = await f.connect(),
      b = await f.begin(c);
    let reads = 0;
    f.authHook(async () => {
      if (++reads === 2) {
        entered.resolve();
        await release.promise;
      }
    });
    const late = f.callback(b);
    await entered.promise;
    assert.equal((await f.invoke("/api/music/disconnect", "POST", b.cookie)).status, 200);
    release.resolve();
    const r = await late;
    assert.equal(r.status, 401, "final-auth disconnect must fence issuance");
    assert.equal(
      r.headers["set-cookie"],
      undefined,
      "late callback cannot overwrite disconnected cookie",
    );
    assert.equal(
      (await f.invoke("/api/music/status", "GET", b.cookie)).body.spotify.authorized,
      false,
    );
    assert.equal(f.exchanges, 2);
  } finally {
    release.resolve();
    f.close();
  }
});
