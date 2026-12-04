import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { createRememberedSpotify } from "../server/rememberedSpotify";
import {
  MUSIC_GRANT_SCOPE,
  type MusicGrantState,
  type MusicRefreshClaim,
  type MusicRefreshRelease,
  type createMusicGrantStore,
} from "../server/musicGrantStore";
const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const GEN = "33333333-3333-4333-8333-333333333333";
const iso = (n: number) => new Date(n).toISOString();
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function fixture() {
  let time = 1000000;
  let state: MusicGrantState = {
    exists: true,
    remembered: true,
    connected: true,
    refreshBlocked: false,
    generation: GEN,
    revision: 1,
    authorizedAt: iso(time - 1000),
    authorizationExpiresAt: iso(time + 10000000),
    pending: false,
  };
  let active: MusicRefreshClaim | null = null;
  let token = "synthetic-refresh";
  const calls = { fetch: 0, commit: 0, release: 0, invalidate: 0, disconnect: 0, read: 0 };
  const matches = (owner: string, c: MusicRefreshRelease) =>
    owner === c.ownerId &&
    active?.ownerId === c.ownerId &&
    active.leaseId === c.leaseId &&
    active.generation === c.generation &&
    active.revision === c.revision &&
    state.generation === c.generation &&
    state.revision === c.revision;
  const store: Pick<
    ReturnType<typeof createMusicGrantStore>,
    | "readState"
    | "claimRefresh"
    | "commitRefresh"
    | "releaseRefresh"
    | "invalidateRefresh"
    | "disconnect"
  > = {
    async readState() {
      calls.read++;
      return {
        ...state,
        refreshBlocked:
          state.refreshBlocked || !!(active && Date.parse(active.leaseExpiresAt) <= time),
      };
    },
    async claimRefresh(ownerId) {
      if (active || !state.connected) return null;
      active = {
        ownerId,
        generation: state.generation!,
        revision: state.revision,
        leaseId: randomUUID(),
        leaseExpiresAt: iso(time + 30000),
        authorizedAt: state.authorizedAt!,
        authorizationExpiresAt: state.authorizationExpiresAt!,
        refreshToken: token,
      };
      return active;
    },
    async commitRefresh(owner, c, replacement) {
      calls.commit++;
      if (
        !matches(owner, c) ||
        time >= Date.parse(c.leaseExpiresAt) ||
        time >= Date.parse(c.authorizationExpiresAt)
      )
        return false;
      token = replacement;
      state = { ...state, revision: state.revision + 1 };
      active = null;
      return true;
    },
    async releaseRefresh(owner, c) {
      calls.release++;
      if (!matches(owner, c)) return false;
      active = null;
      return true;
    },
    async invalidateRefresh(owner, c) {
      calls.invalidate++;
      if (!matches(owner, c)) return false;
      state = { ...state, connected: false };
      active = null;
      return true;
    },
    async disconnect() {
      calls.disconnect++;
      state = { ...state, connected: false, remembered: false, pending: false };
      active = null;
      return true;
    },
  };
  const response = (
    body: unknown = {
      access_token: "synthetic-access",
      token_type: "Bearer",
      expires_in: 3600,
      scope: MUSIC_GRANT_SCOPE,
    },
    status = 200,
  ) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  let upstream: typeof fetch = async (_url, init) => {
    const form = new URLSearchParams(String(init?.body));
    assert.equal(form.get("client_id"), "synthetic-client");
    assert.equal(form.get("grant_type"), "refresh_token");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("authorization"), null);
    return response();
  };
  return {
    store,
    calls,
    response,
    now: () => time,
    advance: (n: number) => {
      time += n;
    },
    state: () => state,
    replace: (patch: Partial<MusicGrantState>) => {
      state = { ...state, ...patch };
      active = null;
    },
    token: () => token,
    setFetch: (f: typeof fetch) => {
      upstream = f;
    },
    options: {
      store,
      clientId: "synthetic-client",
      now: () => time,
      fetch: ((...a) => {
        calls.fetch++;
        return upstream(...a);
      }) as typeof fetch,
    },
  };
}
test("fresh access rejects an authoritative blocked successor after commit", async () => {
  const f = fixture();
  const nativeRead = f.store.readState;
  f.store.readState = async (owner) => {
    const state = await nativeRead(owner);
    return f.calls.commit > 0 ? { ...state, refreshBlocked: true } : state;
  };
  const broker = createRememberedSpotify(f.options);
  await assert.rejects(broker.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.commit, 1, "the final authoritative read follows a successful commit");
  assert.equal(f.calls.fetch, 1);
  await assert.rejects(broker.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.fetch, 1, "blocked issuance must not cache access or retry the exchange");
});

test("failed overflow disconnect recovers on explicit retry after clear without reviving old leases", async () => {
  const f = fixture();
  let attempts = 0;
  f.store.disconnect = async (owner) => {
    assert.equal(owner, OTHER);
    return ++attempts > 1;
  };
  const b = createRememberedSpotify({ ...f.options, maxOwners: 1 });
  const old = await b.getAccess(OWNER);
  await assert.rejects(b.disconnect(OTHER), /unavailable/);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  await assert.rejects(b.assertCurrent(old), /unavailable/);
  b.clear();
  await b.disconnect(OTHER);
  const renewed = await b.getAccess(OWNER);
  await b.assertCurrent(renewed);
  await assert.rejects(b.assertCurrent(old), /unavailable/);
  assert.equal(attempts, 2);
});

for (const failure of ["false", "throw"] as const) {
  test(`existing-owner failed disconnect ${failure} already supports explicit retry`, async () => {
    const f = fixture();
    const nativeDisconnect = f.store.disconnect;
    let attempts = 0;
    f.store.disconnect = async (owner) => {
      if (++attempts === 1) {
        if (failure === "throw") throw new Error("synthetic-delete-failure");
        return false;
      }
      return nativeDisconnect(owner);
    };
    const b = createRememberedSpotify({ ...f.options, maxOwners: 1 });
    const old = await b.getAccess(OWNER);
    await assert.rejects(b.disconnect(OWNER), /unavailable/);
    b.clear();
    await assert.rejects(b.getAccess(OWNER), /unavailable/);
    await b.disconnect(OWNER);
    await assert.rejects(b.getAccess(OWNER), /unavailable/);
    // Synthetic new native binding, not real authentication/reconnect acceptance.
    f.replace({ remembered: true, connected: true, generation: OTHER, revision: 1 });
    const renewed = await b.getAccess(OWNER);
    await b.assertCurrent(renewed);
    await assert.rejects(b.assertCurrent(old), /unavailable/);
    assert.equal(attempts, 2);
  });

  test(`overflow disconnect ${failure} retry settles its original debt with ordinary capacity still full`, async () => {
    const f = fixture();
    let attempts = 0;
    f.store.disconnect = async (owner) => {
      assert.equal(owner, OTHER);
      if (++attempts === 1) {
        if (failure === "throw") throw new Error("synthetic-delete-failure");
        return false;
      }
      return true;
    };
    const b = createRememberedSpotify({ ...f.options, maxOwners: 1 });
    const unrelated = await b.getAccess(OWNER);
    await assert.rejects(b.disconnect(OTHER), /unavailable/);
    await assert.rejects(b.assertCurrent(unrelated), /unavailable/);
    await b.disconnect(OTHER);
    await b.assertCurrent(unrelated);
    assert.equal(await b.getAccess(OWNER), unrelated);
    assert.equal(attempts, 2);
  });
}

for (const overflow of [false, true]) {
  test(`same-owner ${overflow ? "overflow" : "ordinary"} deletes coalesce across clear and case variants`, async () => {
    const f = fixture();
    const target = overflow ? "abcdefab-cdef-4abc-8def-abcdefabcdef" : OWNER;
    const first = deferred<boolean>();
    const second = deferred<boolean>();
    const entered = [deferred<void>(), deferred<void>()];
    let calls = 0;
    f.store.disconnect = async (owner) => {
      assert.equal(owner, target);
      const i = calls++;
      assert.ok(i < 2, "duplicate caller must not start another native delete");
      entered[i].resolve();
      return (i === 0 ? first : second).promise;
    };
    const b = createRememberedSpotify({ ...f.options, maxOwners: 1 });
    const old = await b.getAccess(OWNER);
    const a = b.disconnect(target);
    const aRejected = assert.rejects(a, /unavailable/);
    await entered[0].promise;
    b.clear();
    const duplicate = assert.rejects(b.disconnect(target.toUpperCase()), /unavailable/);
    await assert.rejects(b.getAccess(OWNER), /unavailable/);
    first.resolve(false);
    await Promise.all([aRejected, duplicate]);
    assert.equal(calls, 1);
    const retry = b.disconnect(target);
    await entered[1].promise;
    const retryDuplicate = b.disconnect(target.toUpperCase());
    // The first native attempt is settled before retry starts; only the second
    // serialized attempt can settle this newer fence.
    b.clear();
    await assert.rejects(b.getAccess(OWNER), /unavailable/);
    second.resolve(true);
    await Promise.all([retry, retryDuplicate]);
    assert.equal(calls, 2);
    await b.getAccess(OWNER);
    await assert.rejects(b.assertCurrent(old), /unavailable/);
  });
}

test("different overflow owners retain independent debts through overlapping completions", async () => {
  const f = fixture();
  const target = "abcdefab-cdef-4abc-8def-abcdefabcdef";
  const gates = new Map([
    [GEN, deferred<boolean>()],
    [target, deferred<boolean>()],
  ]);
  const entered = new Map([
    [GEN, deferred<void>()],
    [target, deferred<void>()],
  ]);
  const attempts = new Map<string, number>();
  f.store.disconnect = async (owner) => {
    attempts.set(owner, (attempts.get(owner) ?? 0) + 1);
    entered.get(owner)!.resolve();
    return gates.get(owner)!.promise;
  };
  const b = createRememberedSpotify({ ...f.options, maxOwners: 2 });
  await b.getAccess(OWNER);
  const old = await b.getAccess(OTHER);
  const a = assert.rejects(b.disconnect(GEN), /unavailable/);
  const c = assert.rejects(b.disconnect(target), /unavailable/);
  await Promise.all([...entered.values()].map((d) => d.promise));
  gates.get(GEN)!.resolve(false);
  gates.get(target)!.resolve(false);
  await Promise.all([a, c]);
  b.clear();
  gates.set(GEN, deferred<boolean>());
  const retry = b.disconnect(GEN);
  gates.get(GEN)!.resolve(true);
  await retry;
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  await assert.rejects(b.assertCurrent(old), /unavailable/);
  gates.set(target, deferred<boolean>());
  const last = b.disconnect(target);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  gates.get(target)!.resolve(true);
  await last;
  const renewed = await b.getAccess(OWNER);
  await b.assertCurrent(renewed);
  await assert.rejects(b.assertCurrent(old), /unavailable/);
  assert.deepEqual([...attempts.values()], [2, 2]);
});

test("unretained deletion identity is terminally fail-closed but still reaches native storage", async () => {
  const f = fixture();
  const seen: string[] = [];
  f.store.disconnect = async (owner) => {
    seen.push(owner);
    return owner !== OTHER || seen.filter((id) => id === OTHER).length > 1;
  };
  const b = createRememberedSpotify({ ...f.options, maxOwners: 1 });
  const old = await b.getAccess(OWNER);
  await assert.rejects(b.disconnect(OTHER), /unavailable/);
  // Saturated debt identities cannot be retained in an unbounded fallback map.
  for (let i = 1; i <= 20; i++)
    await b.disconnect(`abcdefab-cdef-4abc-8def-${String(i).padStart(12, "0")}`);
  await b.disconnect(OTHER);
  assert.equal(seen.length, 22);
  b.clear();
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  await assert.rejects(b.assertCurrent(old), /unavailable/);
  b.close();
  await b.disconnect(GEN);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
});

test("close cannot be undone by a late successful overflow retry", async () => {
  const f = fixture();
  const gate = deferred<boolean>();
  const entered = deferred<void>();
  f.store.disconnect = async () => {
    entered.resolve();
    return gate.promise;
  };
  const b = createRememberedSpotify({ ...f.options, maxOwners: 1 });
  const old = await b.getAccess(OWNER);
  const deletion = b.disconnect(OTHER);
  await entered.promise;
  b.close();
  b.clear();
  gate.resolve(true);
  await deletion;
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  await assert.rejects(b.assertCurrent(old), /unavailable/);
});

test("private DB blocked flag prevents cached access and metadata projection", async () => {
  const f = fixture();
  const b = createRememberedSpotify(f.options);
  const lease = await b.getAccess(OWNER);
  f.replace({ refreshBlocked: true });
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  await assert.rejects(b.assertCurrent(lease), /unavailable/);
  assert.equal(f.calls.fetch, 1);
});

test("429 retains metadata-only capability across clear and cannot be evicted after backoff", async () => {
  const f = fixture();
  let capability: MusicRefreshRelease | undefined;
  const release = f.store.releaseRefresh;
  f.store.releaseRefresh = async (owner, c) => {
    capability = c;
    return release(owner, c);
  };
  f.setFetch(async () => new Response("", { status: 429, headers: { "Retry-After": "60" } }));
  const b = createRememberedSpotify({ ...f.options, maxOwners: 1 });
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.release, 0);
  f.advance(60000);
  b.clear();
  await assert.rejects(b.getAccess(OTHER), /unavailable/);
  assert.equal(f.calls.fetch, 1, "expired cooldown is not an eviction permission");
  f.setFetch(async () => f.response());
  await b.getAccess(OWNER);
  assert.ok(capability);
  assert.deepEqual(
    Object.keys(capability).sort(),
    ["generation", "leaseId", "ownerId", "revision"].sort(),
  );
  assert.equal(f.calls.fetch, 2);
});

for (const action of ["clear", "close", "disconnect"] as const) {
  test(`429 lazy release rechecks current entry after ${action} during native await`, async () => {
    const f = fixture();
    f.setFetch(async () => new Response("", { status: 429, headers: { "Retry-After": "1" } }));
    const b = createRememberedSpotify(f.options);
    await assert.rejects(b.getAccess(OWNER), /unavailable/);
    const entered = deferred<void>(),
      gate = deferred<boolean>();
    const release = f.store.releaseRefresh;
    f.store.releaseRefresh = async (owner, c) => {
      entered.resolve();
      await gate.promise;
      return release(owner, c);
    };
    f.advance(1000);
    const pending = b.getAccess(OWNER);
    await entered.promise;
    if (action === "disconnect") await b.disconnect(OWNER);
    else b[action]();
    gate.resolve(true);
    await assert.rejects(pending, /unavailable/);
    assert.equal(f.calls.fetch, 1);
  });
}

test("429 release is followed by authoritative reread before a new claim", async () => {
  const f = fixture();
  f.setFetch(async () => new Response("", { status: 429, headers: { "Retry-After": "1" } }));
  const b = createRememberedSpotify(f.options);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  f.store.releaseRefresh = async () => {
    f.replace({ generation: OTHER });
    return true;
  };
  f.advance(1000);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.fetch, 1);
  f.setFetch(async () => f.response());
  assert.equal((await b.getAccess(OWNER)).generation, OTHER);
});

test("429 slot may be evicted only after the original authorization deadline", async () => {
  const f = fixture();
  f.replace({ authorizationExpiresAt: iso(f.now() + 2000) });
  f.setFetch(async () => new Response("", { status: 429, headers: { "Retry-After": "1" } }));
  const b = createRememberedSpotify({ ...f.options, maxOwners: 1 });
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  f.advance(2000);
  f.replace({
    generation: OTHER,
    authorizedAt: iso(f.now()),
    authorizationExpiresAt: iso(f.now() + 100000),
  });
  f.setFetch(async () => f.response());
  assert.equal((await b.getAccess(OTHER)).ownerId, OTHER);
  assert.equal(f.calls.release, 0);
});

test("429 capability does not survive original authorization deadline as retry permission", async () => {
  const f = fixture();
  f.replace({ authorizationExpiresAt: iso(f.now() + 2000) });
  f.setFetch(async () => new Response("", { status: 429, headers: { "Retry-After": "1000000" } }));
  const b = createRememberedSpotify(f.options);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  f.advance(2000);
  b.clear();
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.release, 0);
  assert.equal(f.calls.fetch, 1);
});

test("fixture enforces compound metadata release capability including stale lease id", async () => {
  const f = fixture();
  const claim = await f.store.claimRefresh(OWNER);
  assert.ok(claim);
  const c = {
    ownerId: claim.ownerId,
    generation: claim.generation,
    revision: claim.revision,
    leaseId: claim.leaseId,
  };
  for (const stale of [
    { ...c, ownerId: OTHER },
    { ...c, generation: OTHER },
    { ...c, revision: 2 },
    { ...c, leaseId: OTHER },
  ])
    assert.equal(await f.store.releaseRefresh(OWNER, stale), false);
  assert.equal(await f.store.releaseRefresh(OTHER, c), false);
  assert.equal(await f.store.releaseRefresh(OWNER, c), true);
  const next = await f.store.claimRefresh(OWNER);
  assert.ok(next);
  assert.notEqual(next.leaseId, claim.leaseId);
  assert.equal(await f.store.releaseRefresh(OWNER, c), false);
});

test("large valid Retry-After cannot fall back to an earlier exchange", async () => {
  const f = fixture();
  f.setFetch(
    async () => new Response("", { status: 429, headers: { "Retry-After": "100000000" } }),
  );
  const broker = createRememberedSpotify(f.options);
  await assert.rejects(broker.getAccess(OWNER));
  f.advance(2000);
  await assert.rejects(broker.getAccess(OWNER));
  assert.equal(
    f.calls.fetch,
    1,
    "valid long backoff must remain bounded by grant expiry, not a 1-second fallback",
  );
});

test("stored grant refreshes, commits then uses verified cache", async () => {
  const f = fixture();
  const broker = createRememberedSpotify(f.options);
  const lease = await broker.getAccess(OWNER);
  assert.equal(lease.accessToken, "synthetic-access");
  assert.equal(lease.revision, 2);
  assert.equal(lease.expiresAt, f.now() + 3600000);
  assert.equal((await broker.getAccess(OWNER)).accessToken, lease.accessToken);
  assert.equal(f.calls.fetch, 1);
  assert.equal(f.calls.commit, 1);
  assert.ok(f.calls.read >= 3);
});
test("rotated refresh token is durably committed before access and absent scope inherits original", async () => {
  const f = fixture();
  f.setFetch(async () =>
    f.response({
      access_token: "next",
      token_type: "Bearer",
      expires_in: 9000,
      refresh_token: "rotated",
    }),
  );
  const b = createRememberedSpotify(f.options);
  const lease = await b.getAccess(OWNER);
  assert.equal(f.token(), "rotated");
  assert.equal(lease.expiresAt, f.now() + 3600000);
});
test("invalid_grant conditionally invalidates owned claim, never disconnects", async () => {
  const f = fixture();
  f.setFetch(async () => f.response({ error: "invalid_grant" }, 400));
  const b = createRememberedSpotify(f.options);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.invalidate, 1);
  assert.equal(f.calls.disconnect, 0);
  assert.equal(f.state().connected, false);
});
test("old invalid_grant cannot erase newer authorization", async () => {
  const f = fixture();
  const d = deferred<Response>();
  const entered = deferred<void>();
  f.setFetch(async () => {
    entered.resolve();
    return d.promise;
  });
  const b = createRememberedSpotify(f.options);
  const pending = b.getAccess(OWNER);
  await entered.promise;
  f.replace({ generation: OTHER, revision: 1 });
  d.resolve(f.response({ error: "invalid_grant" }, 400));
  await assert.rejects(pending, /unavailable/);
  assert.equal(f.state().generation, OTHER);
  assert.equal(f.state().connected, true);
  f.setFetch(async () => f.response());
  assert.equal((await b.getAccess(OWNER)).generation, OTHER);
});
test("429 honors generation-bound Retry-After without automatic retries", async () => {
  const f = fixture();
  f.setFetch(
    async () => new Response("throttled", { status: 429, headers: { "Retry-After": "10" } }),
  );
  const b = createRememberedSpotify(f.options);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  for (let i = 0; i < 3; i++) await assert.rejects(b.getAccess(OWNER), /unavailable/);
  f.advance(9999);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.fetch, 1);
  f.advance(1);
  f.setFetch(async () => f.response());
  await b.getAccess(OWNER);
  assert.equal(f.calls.fetch, 2);
});
test("stale 429 cannot throttle a newer grant", async () => {
  const f = fixture();
  const d = deferred<Response>();
  const entered = deferred<void>();
  f.setFetch(async () => {
    entered.resolve();
    return d.promise;
  });
  const b = createRememberedSpotify(f.options);
  const pending = b.getAccess(OWNER);
  await entered.promise;
  f.replace({ generation: OTHER });
  d.resolve(new Response("", { status: 429, headers: { "Retry-After": "60" } }));
  await assert.rejects(pending, /unavailable/);
  f.setFetch(async () => f.response());
  assert.equal((await b.getAccess(OWNER)).generation, OTHER);
});
for (const [label, data] of Object.entries({
  widened: { scope: MUSIC_GRANT_SCOPE + " user-modify-playback-state" },
  nullscope: { scope: null },
  empty: { access_token: "" },
  badtype: { token_type: "mac" },
  zero: { expires_in: 0 },
  fraction: { expires_in: 0.5 },
  stringexpiry: { expires_in: "3600" },
  nullrotation: { refresh_token: null },
  emptyrotation: { refresh_token: "" },
  badaccess: { access_token: "token\nsecret" },
})) {
  test(`rejects ${label} without commit or credentials in error`, async () => {
    const f = fixture();
    f.setFetch(async () =>
      f.response({
        access_token: "synthetic-access",
        token_type: "Bearer",
        expires_in: 3600,
        scope: MUSIC_GRANT_SCOPE,
        ...data,
      }),
    );
    await assert.rejects(createRememberedSpotify(f.options).getAccess(OWNER), (e) => {
      assert.equal((e as Error).message, "Remembered Spotify connection is unavailable.");
      assert.equal((e as Error).cause, undefined);
      return true;
    });
    assert.equal(f.calls.commit, 0);
  });
}
for (const status of [401, 429, 500, 503])
  test(`HTTP ${status} remains unavailable without automatic POST retry`, async () => {
    const f = fixture();
    f.setFetch(async () => f.response({ error: "synthetic-provider-detail" }, status));
    await assert.rejects(createRememberedSpotify(f.options).getAccess(OWNER), /unavailable/);
    assert.equal(f.calls.fetch, 1);
    assert.equal(f.calls.commit, 0);
    assert.equal(f.calls.disconnect, 0);
  });
test("oversized streamed body is cancelled, never parsed or committed", async () => {
  const f = fixture();
  let cancelled = false;
  f.setFetch(
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(40000));
            c.enqueue(new Uint8Array(40000));
          },
          cancel() {
            cancelled = true;
          },
        }),
      ),
  );
  await assert.rejects(createRememberedSpotify(f.options).getAccess(OWNER), /unavailable/);
  assert.equal(cancelled, true);
  assert.equal(f.calls.commit, 0);
});
test("malformed JSON rejects and cannot blindly exchange same one-use claim again", async () => {
  const f = fixture();
  f.setFetch(async () => new Response("{bad synthetic-refresh"));
  const b = createRememberedSpotify(f.options);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.fetch, 1);
});
test("timeout bounds a hanging streamed response with synthetic timers and cancels reader", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture();
  let cancelled = false;
  const entered = deferred<void>();
  f.setFetch(
    async () =>
      new Response(
        new ReadableStream({
          pull() {
            entered.resolve();
          },
          cancel() {
            cancelled = true;
          },
        }),
      ),
  );
  const b = createRememberedSpotify({ ...f.options, timeoutMs: 50 });
  const p = b.getAccess(OWNER);
  await entered.promise;
  const rejected = assert.rejects(p, /unavailable/);
  t.mock.timers.tick(50);
  await rejected;
  assert.equal(cancelled, true);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.fetch, 1);
});
test("issued leases validate but forged and externally replaced bindings cannot project", async () => {
  const f = fixture();
  const b = createRememberedSpotify(f.options);
  const lease = await b.getAccess(OWNER);
  await b.assertCurrent(lease);
  await assert.rejects(b.assertCurrent({ ...lease }), /unavailable/);
  f.replace({ generation: OTHER, revision: 1 });
  await assert.rejects(b.assertCurrent(lease), /unavailable/);
});
test("disconnect invalidates cached lease before native await, blocks local new access", async () => {
  const f = fixture();
  const b = createRememberedSpotify(f.options);
  const lease = await b.getAccess(OWNER);
  const d = deferred<boolean>();
  f.store.disconnect = async () => {
    f.calls.disconnect++;
    return d.promise;
  };
  const pending = b.disconnect(OWNER);
  await assert.rejects(b.assertCurrent(lease), /unavailable/);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  d.resolve(true);
  await pending;
  assert.equal(f.calls.disconnect, 1);
});
test("disconnect during refresh cannot return or commit late access", async () => {
  const f = fixture();
  const d = deferred<Response>();
  const entered = deferred<void>();
  f.setFetch(async () => {
    entered.resolve();
    return d.promise;
  });
  const b = createRememberedSpotify(f.options);
  const p = b.getAccess(OWNER);
  await entered.promise;
  await b.disconnect(OWNER);
  d.resolve(f.response());
  await assert.rejects(p, /unavailable/);
  assert.equal(f.calls.commit, 0);
  assert.equal(f.calls.disconnect, 1);
});
test("failed strong disconnect is unavailable and remains locally fenced", async () => {
  const f = fixture();
  const b = createRememberedSpotify(f.options);
  const lease = await b.getAccess(OWNER);
  f.store.disconnect = async () => false;
  await assert.rejects(b.disconnect(OWNER), /unavailable/);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  await assert.rejects(b.assertCurrent(lease), /unavailable/);
});
test("clear and close discard local tokens without durable deletion", async () => {
  const f = fixture();
  const b = createRememberedSpotify(f.options);
  const lease = await b.getAccess(OWNER);
  b.clear();
  await assert.rejects(b.assertCurrent(lease), /unavailable/);
  const next = await b.getAccess(OWNER);
  b.close();
  await assert.rejects(b.assertCurrent(next), /unavailable/);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.disconnect, 0);
});
test("clear invalidates an in-flight native read before lease projection", async () => {
  const f = fixture();
  const b = createRememberedSpotify(f.options);
  const lease = await b.getAccess(OWNER);
  const d = deferred<MusicGrantState>();
  const entered = deferred<void>();
  f.store.readState = async () => {
    entered.resolve();
    return d.promise;
  };
  const p = b.assertCurrent(lease);
  await entered.promise;
  b.clear();
  d.resolve(f.state());
  await assert.rejects(p, /unavailable/);
});
test("original deadline bounds access, never extends on refresh", async () => {
  const f = fixture();
  const deadline = f.now() + 10000;
  f.replace({ authorizationExpiresAt: iso(deadline) });
  const b = createRememberedSpotify(f.options);
  const lease = await b.getAccess(OWNER);
  assert.equal(lease.expiresAt, deadline);
  f.advance(10000);
  await assert.rejects(b.assertCurrent(lease), /unavailable/);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.fetch, 1);
});
test("access expiry causes one fresh exchange with unchanged authorization deadline", async () => {
  const f = fixture();
  f.setFetch(async () =>
    f.response({ access_token: "short", token_type: "Bearer", expires_in: 1 }),
  );
  const b = createRememberedSpotify(f.options);
  const lease = await b.getAccess(OWNER);
  f.advance(1000);
  await assert.rejects(b.assertCurrent(lease), /unavailable/);
  const next = await b.getAccess(OWNER);
  assert.equal(next.revision, 3);
  assert.equal(f.calls.fetch, 2);
  assert.equal(f.token(), "synthetic-refresh");
});
for (const [label, jump] of [
  ["native lease", 30000],
  ["authorization", 10000000],
  ["access lifetime", 1000],
] as const)
  test(`expiry of ${label} during provider await rejects before commit`, async () => {
    const f = fixture();
    const d = deferred<Response>();
    const entered = deferred<void>();
    f.setFetch(async () => {
      entered.resolve();
      return d.promise;
    });
    const b = createRememberedSpotify(f.options);
    const p = b.getAccess(OWNER);
    await entered.promise;
    f.advance(jump);
    d.resolve(f.response({ access_token: "late", token_type: "Bearer", expires_in: 1 }));
    await assert.rejects(p, /unavailable/);
    assert.equal(f.calls.commit, 0);
  });
for (const jump of [30000, 10000000])
  test(`expiry during durable commit at ${jump} rejects delivered token`, async () => {
    const f = fixture();
    const commit = f.store.commitRefresh;
    f.store.commitRefresh = async (...a) => {
      const ok = await commit(...a);
      f.advance(jump);
      return ok;
    };
    await assert.rejects(createRememberedSpotify(f.options).getAccess(OWNER), /unavailable/);
  });
test("native CAS false never returns or caches access", async () => {
  const f = fixture();
  f.store.commitRefresh = async () => {
    f.calls.commit++;
    return false;
  };
  const b = createRememberedSpotify(f.options);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.fetch, 1);
});
for (const applied of [false, true])
  test(`unknown commit (${applied ? "applied" : "not applied"}) reconciles but never returns or blindly retries`, async () => {
    const f = fixture();
    const commit = f.store.commitRefresh;
    f.store.commitRefresh = async (...a) => {
      if (applied) await commit(...a);
      throw new Error("synthetic-secret-db-detail");
    };
    const b = createRememberedSpotify(f.options);
    await assert.rejects(b.getAccess(OWNER), /unavailable/);
    assert.ok(f.calls.read >= 3);
    await assert.rejects(b.getAccess(OWNER), /unavailable/);
    assert.equal(f.calls.fetch, 1);
    f.replace({ generation: OTHER, revision: 1 });
    f.store.commitRefresh = commit;
    assert.equal((await b.getAccess(OWNER)).generation, OTHER);
  });
test("a different process owns native lease so no duplicate provider exchange", async () => {
  const f = fixture();
  await f.store.claimRefresh(OWNER);
  const b = createRememberedSpotify(f.options);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.fetch, 0);
});
test("provider success from old grant cannot commit after replacement", async () => {
  const f = fixture();
  const d = deferred<Response>();
  const entered = deferred<void>();
  f.setFetch(async () => {
    entered.resolve();
    return d.promise;
  });
  const b = createRememberedSpotify(f.options);
  const p = b.getAccess(OWNER);
  await entered.promise;
  f.replace({ generation: OTHER, revision: 1 });
  d.resolve(f.response());
  await assert.rejects(p, /unavailable/);
  assert.equal(f.calls.commit, 0);
  f.setFetch(async () => f.response());
  assert.equal((await b.getAccess(OWNER)).generation, OTHER);
});
test("native recheck failure after commit does not disclose access", async () => {
  const f = fixture();
  const read = f.store.readState;
  f.store.readState = async (owner) => {
    if (f.calls.commit) throw new Error("synthetic-secret");
    return read(owner);
  };
  await assert.rejects(createRememberedSpotify(f.options).getAccess(OWNER), /unavailable/);
});
test("bounded owner capacity never evicts an unresolved one-use exchange", async () => {
  const f = fixture();
  f.setFetch(async () => {
    throw new Error("synthetic-secret");
  });
  const b = createRememberedSpotify({ ...f.options, maxOwners: 1 });
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  await assert.rejects(b.getAccess(OTHER), /unavailable/);
  assert.equal(f.calls.fetch, 1);
});
test("strong disconnect still reaches native Store at full capacity", async () => {
  const f = fixture();
  f.setFetch(async () => {
    throw new Error("synthetic-secret");
  });
  const b = createRememberedSpotify({ ...f.options, maxOwners: 1 });
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  await b.disconnect(OTHER);
  assert.equal(f.calls.disconnect, 1);
});
for (const header of ["10", new Date(1010000).toUTCString(), "nonsense", "99999999"])
  test(`Retry-After ${header} is validated and bounded by grant deadline`, async () => {
    const f = fixture();
    f.setFetch(async () => new Response("", { status: 429, headers: { "Retry-After": header } }));
    const b = createRememberedSpotify(f.options);
    await assert.rejects(b.getAccess(OWNER), /unavailable/);
    f.advance(header === "nonsense" ? 999 : 9999);
    await assert.rejects(b.getAccess(OWNER), /unavailable/);
    assert.equal(f.calls.fetch, 1);
  });
test("long validated Retry-After is not shortened to an earlier retry", async () => {
  const f = fixture();
  f.setFetch(async () => new Response("", { status: 429, headers: { "Retry-After": "3600" } }));
  const b = createRememberedSpotify(f.options);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  f.advance(300001);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.fetch, 1);
});
test("clearing memory cannot bypass a validated provider cooldown", async () => {
  const f = fixture();
  f.setFetch(async () => new Response("", { status: 429, headers: { "Retry-After": "10" } }));
  const b = createRememberedSpotify(f.options);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  b.clear();
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.fetch, 1);
});
test("clearing memory cannot blindly retry an applied but unknown commit", async () => {
  const f = fixture();
  const commit = f.store.commitRefresh;
  f.store.commitRefresh = async (...a) => {
    await commit(...a);
    throw new Error("synthetic-secret");
  };
  const b = createRememberedSpotify(f.options);
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  b.clear();
  await assert.rejects(b.getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.fetch, 1);
});
test("owner caches remain isolated behind a shared typed Store", async () => {
  const a = fixture(),
    c = fixture();
  c.setFetch(async () =>
    c.response({ access_token: "second-owner-access", token_type: "Bearer", expires_in: 3600 }),
  );
  const store = Object.fromEntries(
    Object.keys(a.store).map((k) => [
      k,
      (owner: string, ...args: unknown[]) => {
        const target = owner === OWNER ? a.store : c.store;
        return (target[k as keyof typeof target] as (...args: unknown[]) => unknown)(
          owner,
          ...args,
        );
      },
    ]),
  ) as unknown as typeof a.store;
  let next: typeof fetch = a.options.fetch;
  const b = createRememberedSpotify({ ...a.options, store, fetch: (...args) => next(...args) });
  const first = await b.getAccess(OWNER);
  next = c.options.fetch;
  const second = await b.getAccess(OTHER);
  assert.equal(first.ownerId, OWNER);
  assert.equal(second.ownerId, OTHER);
  assert.equal(second.accessToken, "second-owner-access");
  assert.equal(await b.getAccess(OWNER), first);
  assert.equal(a.calls.fetch, 1);
  assert.equal(c.calls.fetch, 1);
  await b.disconnect(OTHER);
  await b.assertCurrent(first);
  await assert.rejects(b.assertCurrent(second), /unavailable/);
});
test("post-timeout late fetch completion is cancelled and cannot commit", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture();
  const d = deferred<Response>();
  const entered = deferred<void>();
  const cancelled = deferred<void>();
  f.setFetch(async () => {
    entered.resolve();
    return d.promise;
  });
  const b = createRememberedSpotify({ ...f.options, timeoutMs: 50 });
  const p = b.getAccess(OWNER);
  await entered.promise;
  const rejected = assert.rejects(p, /unavailable/);
  t.mock.timers.tick(50);
  await rejected;
  d.resolve(
    new Response(
      new ReadableStream({
        cancel() {
          cancelled.resolve();
        },
      }),
    ),
  );
  await cancelled.promise;
  assert.equal(f.calls.commit, 0);
});
test("response chunk count is bounded even for zero-byte chunks", async () => {
  const f = fixture();
  f.setFetch(
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            for (let i = 0; i < 1100; i++) c.enqueue(new Uint8Array(0));
            c.enqueue(
              new TextEncoder().encode(
                JSON.stringify({
                  access_token: "synthetic-access",
                  token_type: "Bearer",
                  expires_in: 3600,
                }),
              ),
            );
            c.close();
          },
        }),
      ),
  );
  await assert.rejects(createRememberedSpotify(f.options).getAccess(OWNER), /unavailable/);
  assert.equal(f.calls.commit, 0);
});
test("concurrent owner requests coalesce one provider exchange", async () => {
  const f = fixture();
  const d = deferred<Response>();
  const entered = deferred<void>();
  f.setFetch(async () => {
    entered.resolve();
    return d.promise;
  });
  const b = createRememberedSpotify(f.options);
  const a = b.getAccess(OWNER);
  await entered.promise;
  const c = b.getAccess(OWNER);
  d.resolve(f.response());
  const leases = await Promise.all([a, c]);
  assert.equal(leases[0], leases[1]);
  assert.equal(f.calls.fetch, 1);
});
