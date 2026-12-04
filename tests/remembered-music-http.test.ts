// Controller HTTP seam with a synthetic trusted identity and synthetic Store.
// This does NOT establish real JWT verification, provider OAuth or database/TLS acceptance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request as httpRequest } from "node:http";
import { generateKeyPairSync, sign } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Pool } from "pg";
import { createMusicHandler } from "../server/music";
import { createMusicGrantStore } from "../server/musicGrantStore";
import { createMusicGrantCipher } from "../server/musicGrantCrypto";
import { createRememberedSpotify } from "../server/rememberedSpotify";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const GENERATION = "33333333-3333-4333-8333-333333333333";
const fixtureKeys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });

const NOW = Date.parse("2026-11-09T12:00:00Z");
const AUTH = {
  supabaseUrl: "https://synthetic-remembered.invalid",
  anonKey: "sb_publishable_synthetic",
  publicOrigin: "https://study.example",
};
const retained = () => ({
  exists: true,
  remembered: true,
  connected: true,
  generation: GENERATION,
  revision: 1,
  authorizedAt: new Date(NOW - 1000).toISOString(),
  authorizationExpiresAt: new Date(NOW + 86400000).toISOString(),
  pending: false,
  refreshBlocked: false,
});

// Loopback HTTP, trusted identity and parameterized-query double, never real JWT/DB/OAuth.
async function statusHarness(
  options: {
    state?: unknown;
    inspect?: () => Promise<unknown>;
    absentIdentity?: boolean;
    disabled?: boolean;
    unconfigured?: boolean;
    clock?: number;
    native?: (sql: string, values: unknown[]) => Promise<unknown>;
    listening?: () => Promise<Response>;
  } = {},
) {
  let clock = options.clock ?? NOW;
  const identity = {
    user: {
      id: OWNER,
      sessionId: "synthetic-session",
      email: "",
      name: "",
      expiresAt: clock + 3600000,
    },
    token: "synthetic-app-session",
  };
  const calls = { reads: [] as unknown[][], writes: 0, provider: 0, sharing: 0, broker: 0 };
  const store = createMusicGrantStore({
    cipher: createMusicGrantCipher({
      activeKey: { id: "synthetic-http", key: Buffer.alloc(32, 37) },
    }),
    pool: {
      query: async (sql: string, values: unknown[]) => {
        if (!/\.read_state\(/.test(sql)) {
          calls.writes++;
          if (options.native) return { rows: [{ value: await options.native(sql, values) }] };
          throw Error("native write forbidden");
        }
        calls.reads.push(values);
        return {
          rows: [
            { value: options.inspect ? await options.inspect() : (options.state ?? retained()) },
          ],
        };
      },
    } as unknown as Pool,
  });
  let setupExchange = false;
  let setupPurpose = "playback";
  const neverFetch: typeof fetch = async (input, init) => {
    if (setupExchange)
      return Response.json({
        access_token: "SYNTHETIC_STATUS_SPOTIFY",
        token_type: "Bearer",
        expires_in: 60,
        scope:
          setupPurpose === "listening"
            ? "user-read-currently-playing"
            : "streaming user-read-email user-read-private user-modify-playback-state",
      });
    calls.provider++;
    if (
      String(input) === "https://api.spotify.com/v1/me/player/currently-playing" &&
      (!init?.method || init.method === "GET") &&
      options.listening
    )
      return options.listening();
    throw Error("provider forbidden");
  };
  const broker = createRememberedSpotify({
    store,
    fetch: neverFetch,
    clientId: "a".repeat(32),
    now: () => clock,
  });
  // Fail closed if status ever starts using the broker rather than its metadata-only Store.
  const guardedBroker = new Proxy(broker, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      return typeof value === "function"
        ? () => {
            calls.broker++;
            throw Error("broker forbidden");
          }
        : value;
    },
  });
  const handler = createMusicHandler(
    { clientId: options.unconfigured ? undefined : "a".repeat(32), origin: AUTH.publicOrigin },
    {
      auth: AUTH,
      now: () => clock,
      fetch: neverFetch,
      ...(options.disabled ? {} : { remembered: { store, broker: guardedBroker } }),
      onListening: () => {
        calls.sharing++;
      },
    },
  );
  const server = createServer(
    (req, res) => void handler(req, res, options.absentIdentity ? undefined : identity),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const request = (
    path = `/api/music/status?ownerId=${OTHER}&userId=${OTHER}`,
    headers: Record<string, string> = {},
    method = "GET",
  ) =>
    new Promise<{ status: number; body: string; headers: import("node:http").IncomingHttpHeaders }>(
      (resolve, reject) => {
        const req = httpRequest(
          `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`,
          {
            method,
            headers: {
              Host: "study.example",
              Origin: AUTH.publicOrigin,
              Cookie: `studyroom_music=${OTHER}`,
              ...headers,
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
            res.on("end", () =>
              resolve({
                status: res.statusCode ?? 0,
                body: Buffer.concat(chunks).toString("utf8"),
                headers: res.headers,
              }),
            );
            res.on("error", reject);
          },
        );
        req.on("error", reject);
        req.end();
      },
    );
  return {
    identity,
    closeHandler: handler.close,
    calls,
    request,
    setNow: (value: number) => {
      clock = value;
    },
    connectTransient: async (purpose = "playback", priorCookie?: string) => {
      // Synthetic signing/JWKS/live-session response, not real account/provider acceptance.
      const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
      const raw = `${encode({ alg: "ES256", kid: "status-fixture" })}.${encode({ sub: OWNER, aud: "authenticated", iss: AUTH.supabaseUrl + "/auth/v1", exp: Math.floor(Date.now() / 1000) + 3600, session_id: identity.user.sessionId })}`;
      identity.token = `${raw}.${sign("sha256", Buffer.from(raw), { key: fixtureKeys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
      const original = globalThis.fetch;
      globalThis.fetch = async (input) => {
        assert.ok(String(input).startsWith(AUTH.supabaseUrl + "/"), "fixture auth URL only");
        return String(input).endsWith("jwks.json")
          ? Response.json({
              keys: [
                {
                  ...fixtureKeys.publicKey.export({ format: "jwk" }),
                  kid: "status-fixture",
                  alg: "ES256",
                },
              ],
            })
          : Response.json(true);
      };
      setupExchange = true;
      setupPurpose = purpose;
      try {
        const begin = await request(
          "/api/music/spotify/begin" + (purpose === "listening" ? "?purpose=listening" : ""),
          priorCookie ? { Cookie: priorCookie } : {},
          "POST",
        );
        assert.equal(begin.status, 200);
        const cookie = begin.headers["set-cookie"]![0].split(";")[0];
        const state = new URL(JSON.parse(begin.body).url).searchParams.get("state");
        const callback = await request(
          `/api/music/spotify/callback?code=synthetic&state=${state}`,
          { Cookie: cookie },
        );
        assert.equal(callback.status, 303);
        return callback.headers["set-cookie"]![0].split(";")[0];
      } finally {
        setupExchange = false;
        globalThis.fetch = original;
      }
    },
    close: async () => {
      broker.close();
      handler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
function privateStatus(
  response: Awaited<ReturnType<Awaited<ReturnType<typeof statusHarness>>["request"]>>,
) {
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(response.headers["set-cookie"], undefined);
  assert.equal(response.headers["referrer-policy"], "no-referrer");
  assert.equal(response.headers["x-content-type-options"], "nosniff");
  assert.match(response.headers["content-type"] ?? "", /application\/json/);
  assert.doesNotMatch(
    response.body,
    new RegExp(
      `${OWNER}|${OTHER}|${GENERATION}|access_token|refresh_token|ciphertext|synthetic-app-session|SYNTHETIC_STATUS_SPOTIFY|driver-secret|SELECT|binding-secret|leaseId|generation|revision|authorizedAt`,
    ),
  );
}

test("retained refresh-blocked grant is metadata only, not authorized or playable", async () => {
  const h = await statusHarness({
    state: { ...retained(), refreshBlocked: true, binding: "binding-secret" },
  });
  try {
    const response = await h.request();
    privateStatus(response);
    assert.equal(response.status, 200);
    const spotify = JSON.parse(response.body).spotify;
    assert.equal(spotify.rememberState, "blocked");
    assert.equal(spotify.rememberAvailable, true);
    assert.equal(spotify.remembered, true);
    assert.equal(spotify.authorizationExpiresAt, retained().authorizationExpiresAt);
    assert.equal(spotify.authorized, false);
    assert.equal(spotify.canPlay, false);
    assert.equal(spotify.canListen, false);
    assert.deepEqual(h.calls, { reads: [[OWNER]], writes: 0, provider: 0, sharing: 0, broker: 0 });
  } finally {
    await h.close();
  }
});

test("store inspection failure reports unknown presence without provider use", async () => {
  const h = await statusHarness({
    inspect: async () => {
      throw Error("driver-secret SELECT binding-secret");
    },
  });
  try {
    const response = await h.request();
    privateStatus(response);
    assert.equal(response.status, 200);
    const spotify = JSON.parse(response.body).spotify;
    assert.equal(spotify.rememberState, "unavailable");
    assert.equal(spotify.rememberAvailable, true);
    assert.equal(spotify.remembered, null);
    assert.equal(spotify.authorizationExpiresAt, null);
    assert.equal(spotify.authorized, false);
    assert.deepEqual(h.calls, { reads: [[OWNER]], writes: 0, provider: 0, sharing: 0, broker: 0 });
  } finally {
    await h.close();
  }
});

for (const [label, state, expected] of [
  ["stored", retained(), "stored"],
  [
    "none",
    { ...retained(), remembered: false, connected: false, authorizationExpiresAt: null },
    "none",
  ],
  [
    "expired",
    { ...retained(), connected: false, authorizationExpiresAt: new Date(NOW - 1).toISOString() },
    "expired",
  ],
  [
    "pending intent without retained grant",
    {
      ...retained(),
      remembered: false,
      connected: false,
      pending: true,
      authorizationExpiresAt: null,
    },
    "none",
  ],
] as const) {
  test(`read-only status projects ${label} without authorization`, async () => {
    const h = await statusHarness({ state });
    try {
      const response = await h.request();
      privateStatus(response);
      assert.equal(response.status, 200);
      const spotify = JSON.parse(response.body).spotify;
      assert.equal(spotify.rememberState, expected);
      assert.equal(spotify.remembered, state.remembered);
      assert.equal(spotify.authorized, false);
      assert.equal(spotify.canPlay, false);
      assert.equal(spotify.canListen, false);
      assert.deepEqual(h.calls, {
        reads: [[OWNER]],
        writes: 0,
        provider: 0,
        sharing: 0,
        broker: 0,
      });
    } finally {
      await h.close();
    }
  });
}

test("malformed optional metadata is unavailable rather than stored authorization", async () => {
  const h = await statusHarness({ state: { ...retained(), refreshBlocked: undefined } });
  try {
    const response = await h.request();
    privateStatus(response);
    assert.equal(response.status, 200);
    const spotify = JSON.parse(response.body).spotify;
    assert.equal(spotify.rememberState, "unavailable");
    assert.equal(spotify.remembered, null);
    assert.equal(spotify.authorizationExpiresAt, null);
  } finally {
    await h.close();
  }
});

test("expired application identity is rejected before optional metadata inspection", async () => {
  const h = await statusHarness();
  h.identity.user.expiresAt = NOW;
  try {
    const response = await h.request();
    privateStatus(response);
    assert.equal(response.status, 401);
    assert.deepEqual(h.calls, { reads: [], writes: 0, provider: 0, sharing: 0, broker: 0 });
  } finally {
    await h.close();
  }
});

test("application expiry during failed metadata inspection still returns 401", async () => {
  let h: Awaited<ReturnType<typeof statusHarness>>;
  h = await statusHarness({
    inspect: async () => {
      h.setNow(h.identity.user.expiresAt);
      throw Error("driver-secret");
    },
  });
  try {
    const response = await h.request();
    privateStatus(response);
    assert.equal(response.status, 401);
  } finally {
    await h.close();
  }
});

test("valid transient playback survives optional store failure without provider work", async () => {
  const h = await statusHarness({
    inspect: async () => {
      throw Error("driver-secret");
    },
  });
  try {
    const cookie = await h.connectTransient();
    const response = await h.request("/api/music/status", { Cookie: cookie });
    privateStatus(response);
    assert.equal(response.status, 200);
    const spotify = JSON.parse(response.body).spotify;
    assert.equal(spotify.rememberState, "unavailable");
    assert.equal(spotify.authorized, true);
    assert.equal(spotify.canPlay, true);
    assert.equal(spotify.canListen, false);
    assert.equal(spotify.expiresAt, NOW + 60_000);
    assert.deepEqual(h.calls, { reads: [[OWNER]], writes: 0, provider: 0, sharing: 0, broker: 0 });
  } finally {
    await h.close();
  }
});

test("transient expiry during metadata await cannot extend playback capability", async () => {
  let entered!: () => void, release!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const h = await statusHarness({
    inspect: async () => {
      entered();
      await barrier;
      return retained();
    },
  });
  try {
    const cookie = await h.connectTransient();
    const pending = h.request("/api/music/status", { Cookie: cookie });
    await started;
    h.setNow(NOW + 60_000);
    release();
    const response = await pending;
    privateStatus(response);
    assert.equal(response.status, 200);
    const spotify = JSON.parse(response.body).spotify;
    assert.equal(spotify.rememberState, "stored");
    assert.equal(spotify.authorized, false);
    assert.equal(spotify.canPlay, false);
    assert.equal(spotify.canListen, false);
    assert.equal(spotify.expiresAt, null);
    assert.deepEqual(h.calls, { reads: [[OWNER]], writes: 0, provider: 0, sharing: 0, broker: 0 });
  } finally {
    release();
    await h.close();
  }
});

test("disconnect during metadata await cannot resurrect a transient session", async () => {
  let entered!: () => void, release!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const h = await statusHarness({
    inspect: async () => {
      entered();
      await barrier;
      return retained();
    },
  });
  try {
    const cookie = await h.connectTransient();
    const pending = h.request("/api/music/status", { Cookie: cookie });
    await started;
    const disconnected = await h.request("/api/music/disconnect", { Cookie: cookie }, "POST");
    assert.equal(disconnected.status, 200);
    release();
    const response = await pending;
    privateStatus(response);
    const spotify = JSON.parse(response.body).spotify;
    assert.equal(spotify.authorized, false);
    assert.equal(spotify.canPlay, false);
    assert.equal(spotify.expiresAt, null);
    assert.deepEqual(h.calls, { reads: [[OWNER]], writes: 0, provider: 0, sharing: 1, broker: 0 });
  } finally {
    release();
    await h.close();
  }
});

for (const change of ["owner", "sign-in session"] as const) {
  test(`foreign ${change} cookie cannot restore transient authorization`, async () => {
    const h = await statusHarness();
    try {
      const cookie = await h.connectTransient();
      if (change === "owner") h.identity.user.id = OTHER;
      else h.identity.user.sessionId = "another-synthetic-session";
      const response = await h.request("/api/music/status", { Cookie: cookie });
      privateStatus(response);
      assert.equal(response.status, 200);
      const spotify = JSON.parse(response.body).spotify;
      assert.equal(spotify.authorized, false);
      assert.equal(spotify.canPlay, false);
      assert.equal(spotify.expiresAt, null);
      assert.deepEqual(h.calls.reads, [[h.identity.user.id]]);
      assert.equal(h.calls.provider + h.calls.writes + h.calls.broker + h.calls.sharing, 0);
    } finally {
      await h.close();
    }
  });
}

for (const [label, options, status] of [
  ["missing identity", { absentIdentity: true }, 401],
  ["disabled persistence", { disabled: true }, 200],
  ["unconfigured provider", { unconfigured: true }, 200],
] as const) {
  test(`${label} never inspects retained metadata`, async () => {
    const h = await statusHarness(options);
    try {
      const response = await h.request();
      privateStatus(response);
      assert.equal(response.status, status);
      assert.deepEqual(h.calls, { reads: [], writes: 0, provider: 0, sharing: 0, broker: 0 });
      if (status === 200)
        assert.equal(JSON.parse(response.body).spotify.rememberAvailable, undefined);
    } finally {
      await h.close();
    }
  });
}

for (const state of [
  null,
  {},
  { ...retained(), authorizationExpiresAt: "driver-secret" },
  { ...retained(), remembered: false, connected: true },
]) {
  test(`malformed metadata stays private and unknown: ${JSON.stringify(state)}`, async () => {
    const h = await statusHarness({ inspect: async () => state });
    try {
      const response = await h.request();
      privateStatus(response);
      const spotify = JSON.parse(response.body).spotify;
      assert.equal(response.status, 200);
      assert.equal(spotify.rememberState, "unavailable");
      assert.equal(spotify.remembered, null);
      assert.equal(spotify.authorizationExpiresAt, null);
    } finally {
      await h.close();
    }
  });
}

test("application expiry during successful inspection denies metadata", async () => {
  let h: Awaited<ReturnType<typeof statusHarness>>;
  h = await statusHarness({
    inspect: async () => {
      h.setNow(h.identity.user.expiresAt);
      return retained();
    },
  });
  try {
    const response = await h.request();
    privateStatus(response);
    assert.equal(response.status, 401);
  } finally {
    await h.close();
  }
});

test("wrong host and cross-origin POST never inspect metadata", async () => {
  const h = await statusHarness();
  try {
    assert.equal((await h.request("/api/music/status", { Host: "other.example" })).status, 403);
    assert.equal(
      (await h.request("/api/music/status", { Origin: "https://other.example" }, "POST")).status,
      403,
    );
    assert.deepEqual(h.calls, { reads: [], writes: 0, provider: 0, sharing: 0, broker: 0 });
  } finally {
    await h.close();
  }
});

test("remembered status uses only current trusted owner and exposes no credentials", async () => {
  const reads: unknown[][] = [];
  const now = Date.now();
  const state = {
    exists: true,
    remembered: true,
    connected: true,
    generation: GENERATION,
    revision: 1,
    authorizedAt: new Date(now - 1000).toISOString(),
    authorizationExpiresAt: new Date(now + 86400000).toISOString(),
    pending: false,
    refreshBlocked: false,
  };
  const store = createMusicGrantStore({
    cipher: createMusicGrantCipher({
      activeKey: { id: "synthetic-http", key: Buffer.alloc(32, 37) },
    }),
    pool: {
      query: async (sql: string, values: unknown[]) => {
        assert.match(
          sql,
          /\.read_state\(/,
          "status may inspect state but must not refresh or mutate",
        );
        reads.push(values);
        return { rows: [{ value: state }] };
      },
    } as unknown as Pool,
  });
  const neverFetch: typeof fetch = async () => {
    throw new Error("no provider request allowed for status");
  };
  const broker = createRememberedSpotify({
    store,
    fetch: neverFetch,
    clientId: "a".repeat(32),
    now: () => now,
  });
  const config = {
    supabaseUrl: "https://synthetic-remembered.invalid",
    anonKey: "sb_publishable_synthetic",
    publicOrigin: "https://study.example",
  };
  // Existing first-tracer regression; the controller already supports this dependency.
  const deps = { auth: config, now: () => now, fetch: neverFetch, remembered: { store, broker } };
  const handler = createMusicHandler(
    { clientId: "a".repeat(32), origin: config.publicOrigin },
    deps,
  );
  const identity = {
    user: {
      id: OWNER,
      sessionId: "synthetic-session",
      email: "",
      name: "",
      expiresAt: now + 3600000,
    },
    token: "synthetic-app-session",
  };
  const server = createServer((req, res) => void handler(req, res, identity));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const request = httpRequest(
        `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/music/status?ownerId=${OTHER}`,
        { headers: { Host: "study.example", Origin: config.publicOrigin } },
        (message) => {
          const chunks: Buffer[] = [];
          message.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
          message.on("end", () =>
            resolve({
              status: message.statusCode ?? 0,
              body: Buffer.concat(chunks).toString("utf8"),
            }),
          );
          message.on("error", reject);
        },
      );
      request.on("error", reject);
      request.end();
    });
    assert.equal(response.status, 200);
    const body = JSON.parse(response.body);
    assert.equal(body.spotify.rememberAvailable, true);
    assert.equal(body.spotify.remembered, true);
    assert.deepEqual(reads, [[OWNER]], "request-supplied owner must never select the grant");
    assert.doesNotMatch(
      JSON.stringify(body),
      new RegExp(
        `${OWNER}|${OTHER}|${GENERATION}|access_token|refresh_token|ciphertext|synthetic-app-session`,
      ),
    );
  } finally {
    broker.close();
    handler.close();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

for (const stage of ["provider", "stream"] as const) {
  for (const invalidation of [
    "disconnect",
    "close",
    "replacement",
    "credential-expiry",
    "app-expiry",
    "none",
  ] as const) {
    test(
      `private listening ${stage} response respects ${invalidation}`,
      { timeout: 5000 },
      async () => {
        const clock = Date.now(),
          entered = deferred(),
          release = deferred();
        const value = {
          currently_playing_type: "track",
          progress_ms: 0,
          is_playing: false,
          item: {
            name: "Private fixture track",
            artists: [{ name: "Synthetic artist" }],
            duration_ms: 1000,
            external_urls: { spotify: "https://open.spotify.com/track/" + "a".repeat(22) },
          },
        };
        const h = await statusHarness({
          clock,
          listening: async () => {
            if (stage === "provider") {
              entered.release();
              await release.promise;
              return Response.json(value);
            }
            const stream = new ReadableStream<Uint8Array>(
              {
                async pull(controller) {
                  entered.release();
                  await release.promise;
                  controller.enqueue(new TextEncoder().encode(JSON.stringify(value)));
                  controller.close();
                },
              },
              { highWaterMark: 0 },
            );
            return new Response(stream, { headers: { "Content-Type": "application/json" } });
          },
        });
        let pending: ReturnType<typeof h.request> | undefined;
        try {
          const cookie = await h.connectTransient("listening");
          if (invalidation === "app-expiry") h.identity.user.expiresAt = clock + 1000;
          pending = h.request("/api/music/spotify/listening", { Cookie: cookie });
          await entered.promise;
          if (invalidation === "disconnect")
            assert.equal(
              (await h.request("/api/music/disconnect", { Cookie: cookie }, "POST")).status,
              200,
            );
          else if (invalidation === "close") h.closeHandler();
          else if (invalidation === "replacement")
            assert.notEqual(await h.connectTransient("listening", cookie), cookie);
          else if (invalidation === "credential-expiry") h.setNow(clock + 60000);
          else if (invalidation === "app-expiry") h.setNow(clock + 1000);
          const publications = h.calls.sharing;
          release.release();
          const response = await pending;
          privateStatus(response);
          assert.equal(
            response.status,
            invalidation === "none" ? 200 : 409,
            "late private activity requires current connection and app authority",
          );
          if (invalidation === "none")
            assert.equal(JSON.parse(response.body).track.title, "Private fixture track");
          else assert.doesNotMatch(response.body, /Private fixture track|open\.spotify\.com/);
          assert.equal(h.calls.provider, 1);
          assert.equal(h.calls.sharing, publications);
          assert.equal(h.calls.writes + h.calls.broker, 0);
        } finally {
          release.release();
          if (pending) await pending;
          await h.close();
        }
      },
    );
  }
}

const REMEMBER_BEGIN = "/api/music/spotify/begin?purpose=listening&remember=1";
function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
// Actual signature verification and live-session RPC seam, all responses synthetic.
async function intentHarness(
  options: {
    begin?: (intent: { intentId: string; expiresAt: string }) => Promise<unknown>;
    cancel?: () => Promise<unknown>;
    disabled?: boolean;
    unconfigured?: boolean;
  } = {},
) {
  const clock = Date.now();
  const native = { begins: [] as unknown[][], cancels: [] as unknown[][], generation: GENERATION };
  const h = await statusHarness({
    clock,
    disabled: options.disabled,
    unconfigured: options.unconfigured,
    native: async (sql, values) => {
      if (sql.includes(".begin_connection(")) {
        native.begins.push(values);
        const intent = {
          intentId: String(values[1]),
          expiresAt: new Date(clock + 600000).toISOString(),
        };
        return options.begin ? options.begin(intent) : intent;
      }
      assert.ok(sql.includes(".cancel_connection("), "only metadata begin/cancel permitted");
      native.cancels.push(values);
      return options.cancel ? options.cancel() : true;
    },
  });
  const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const raw = `${encode({ alg: "ES256", kid: "intent-fixture" })}.${encode({ sub: OWNER, aud: "authenticated", iss: AUTH.supabaseUrl + "/auth/v1", exp: Math.floor(clock / 1000) + 3600, session_id: h.identity.user.sessionId })}`;
  h.identity.token = `${raw}.${sign("sha256", Buffer.from(raw), { key: fixtureKeys.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
  const original = globalThis.fetch;
  const auth = { live: true, wait: undefined as undefined | (() => Promise<void>), calls: 0 };
  const fixtureFetch: typeof fetch = async (input) => {
    assert.ok(String(input).startsWith(AUTH.supabaseUrl + "/"));
    if (String(input).endsWith("jwks.json"))
      return Response.json({
        keys: [
          {
            ...fixtureKeys.publicKey.export({ format: "jwk" }),
            kid: "intent-fixture",
            alg: "ES256",
          },
        ],
      });
    auth.calls++;
    await auth.wait?.();
    return Response.json(auth.live);
  };
  globalThis.fetch = fixtureFetch;
  return {
    ...h,
    native,
    auth,
    clock,
    connectA: async () => {
      const token = h.identity.token;
      const cookie = await h.connectTransient();
      h.identity.token = token;
      globalThis.fetch = fixtureFetch;
      return cookie;
    },
    close: async () => {
      try {
        await h.close();
      } finally {
        globalThis.fetch = original;
      }
    },
  };
}
function consent(
  response: Awaited<ReturnType<Awaited<ReturnType<typeof statusHarness>>["request"]>>,
) {
  assert.equal(response.status, 200, response.body);
  const url = new URL(JSON.parse(response.body).url);
  return {
    url,
    state: url.searchParams.get("state")!,
    cookie: response.headers["set-cookie"]![0].split(";")[0],
  };
}

test("explicit remembered begin reserves a trusted native read-only intent while preserving A and G", async () => {
  const h = await intentHarness();
  try {
    const cookie = await h.connectA();
    const before = JSON.parse(
      (await h.request("/api/music/status", { Cookie: cookie })).body,
    ).spotify;
    const b = consent(
      await h.request(REMEMBER_BEGIN + `&ownerId=${OTHER}`, { Cookie: cookie }, "POST"),
    );
    assert.equal(
      h.native.begins.length,
      1,
      "explicit remembered begin must reach native metadata begin",
    );
    assert.equal(h.native.begins[0][0], OWNER);
    assert.equal(b.url.searchParams.get("scope"), "user-read-currently-playing");
    assert.equal(b.cookie, cookie);
    const after = JSON.parse(
      (await h.request("/api/music/status", { Cookie: cookie })).body,
    ).spotify;
    assert.equal(after.expiresAt, before.expiresAt);
    assert.equal(after.canPlay, true);
    assert.equal(h.native.generation, GENERATION);
    assert.equal(h.calls.provider + h.calls.broker + h.calls.sharing, 0);
  } finally {
    await h.close();
  }
});

test("matching remembered denial authenticates then awaits exact intent cancellation, preserving A and G", async () => {
  const entered = deferred(),
    gate = deferred();
  const h = await intentHarness({
    cancel: async () => {
      entered.release();
      await gate.promise;
      return true;
    },
  });
  let callback: ReturnType<typeof h.request> | undefined;
  try {
    const cookie = await h.connectA();
    const b = consent(await h.request(REMEMBER_BEGIN, { Cookie: cookie }, "POST"));
    const authBefore = h.auth.calls;
    let done = false;
    callback = h
      .request(`/api/music/spotify/callback?state=${b.state}&error=access_denied`, {
        Cookie: cookie,
      })
      .then((r) => {
        done = true;
        return r;
      });
    // Do not wait indefinitely for a missing implementation: the real HTTP response is enough to expose RED.
    await Promise.race([entered.promise, callback]);
    assert.equal(
      h.native.cancels.length,
      1,
      "matching denial must conditionally cancel native intent",
    );
    assert.deepEqual(h.native.cancels[0], [OWNER, h.native.begins[0][1]]);
    assert.ok(h.auth.calls > authBefore);
    assert.equal(done, false, "native cancellation acknowledgement must be awaited");
    gate.release();
    const response = await callback;
    assert.equal(response.status, 400);
    assert.equal(JSON.parse(response.body).rememberIntent, "cancelled");
    assert.equal(response.headers["set-cookie"], undefined);
    const token = await h.request("/api/music/spotify/token", { Cookie: cookie }, "POST");
    assert.equal(JSON.parse(token.body).access_token, "SYNTHETIC_STATUS_SPOTIFY");
    assert.equal(JSON.parse(token.body).expiresAt, h.clock + 60000);
    assert.equal(h.native.generation, GENERATION);
    assert.equal(h.calls.provider + h.calls.broker + h.calls.sharing, 0);
    await h.request(`/api/music/spotify/callback?state=${b.state}&error=access_denied`, {
      Cookie: cookie,
    });
    assert.equal(h.native.cancels.length, 1);
  } finally {
    gate.release();
    await callback;
    await h.close();
  }
});

for (const query of [
  "purpose=listening",
  "",
  "purpose=playback",
  "purpose=listening&remember=0",
  "purpose=listening&remember=true",
  "purpose=listening&remember=1&remember=1",
  "purpose=listening&purpose=listening&remember=1",
  "purpose=Listening&remember=1",
  "remember=1",
]) {
  test(`no inferred/normalized opt-in from query: ${query}`, async () => {
    const h = await intentHarness();
    try {
      const r = await h.request("/api/music/spotify/begin?" + query, {}, "POST");
      assert.equal(r.status, query.includes("remember=") ? 400 : 200);
      assert.equal(h.native.begins.length + h.native.cancels.length, 0);
    } finally {
      await h.close();
    }
  });
}
for (const mode of ["disabled", "unconfigured", "foreign", "expired", "revoked"] as const) {
  test(`remembered begin lacks authority when ${mode}`, async () => {
    const h = await intentHarness({
      disabled: mode === "disabled",
      unconfigured: mode === "unconfigured",
    });
    try {
      if (mode === "foreign") h.identity.user.id = OTHER;
      if (mode === "expired") h.identity.user.expiresAt = h.clock;
      if (mode === "revoked") h.auth.live = false;
      const r = await h.request(REMEMBER_BEGIN, {}, "POST");
      assert.ok(r.status >= 400);
      assert.equal(r.headers["set-cookie"], undefined);
      assert.equal(h.native.begins.length + h.native.cancels.length, 0);
    } finally {
      await h.close();
    }
  });
}
for (const value of [
  null,
  {},
  { intentId: OWNER, expiresAt: "bad" },
  { intentId: " " + OWNER, expiresAt: "2099-01-01T00:00:00Z" },
  { intentId: OWNER, expiresAt: "2026-01-01T00:00:00Z" },
]) {
  test(`malformed native intent is unavailable: ${JSON.stringify(value)}`, async () => {
    const h = await intentHarness({ begin: async () => value });
    try {
      const cookie = await h.connectA();
      const r = await h.request(REMEMBER_BEGIN, { Cookie: cookie }, "POST");
      assert.equal(r.status, 503);
      assert.equal(r.headers["set-cookie"], undefined);
      assert.equal(h.native.cancels.length, 0);
      assert.equal(
        JSON.parse((await h.request("/api/music/spotify/token", { Cookie: cookie }, "POST")).body)
          .access_token,
        "SYNTHETIC_STATUS_SPOTIFY",
      );
    } finally {
      await h.close();
    }
  });
}
for (const mode of ["false", "reject", "applied-lost", "malformed"] as const) {
  test(`conditional cancellation acknowledgement is honest: ${mode}`, async () => {
    let applied = false;
    const h = await intentHarness({
      cancel: async () => {
        if (mode === "false") return false;
        if (mode === "malformed") return "true";
        applied = mode === "applied-lost";
        throw Error("synthetic driver secret");
      },
    });
    try {
      const b = consent(await h.request(REMEMBER_BEGIN, {}, "POST"));
      const r = await h.request(
        `/api/music/spotify/callback?state=${b.state}&error=access_denied&ownerId=${OTHER}`,
        { Cookie: b.cookie },
      );
      assert.equal(r.status, mode === "false" ? 400 : 503);
      assert.equal(
        JSON.parse(r.body).rememberIntent,
        mode === "false" ? "not-current" : "unavailable",
      );
      assert.deepEqual(h.native.cancels, [[OWNER, h.native.begins[0][1]]]);
      assert.equal(applied, mode === "applied-lost");
      assert.doesNotMatch(r.body, /driver secret|deleted|disconnected/);
      const message = JSON.parse(r.body).error;
      if (mode === "false") assert.match(message, /no longer current|not.current/i);
      else {
        assert.match(message, /could not be confirmed/i);
        assert.match(message, /pending metadata.*expiry/i);
        assert.doesNotMatch(message, /cancelled or denied/i);
      }
      assert.equal(h.calls.provider + h.calls.broker + h.calls.sharing, 0);
    } finally {
      await h.close();
    }
  });
}
for (const suffix of ["", "&code=synthetic"] as const) {
  test(`unknown cancellation is explicit in human message for ${suffix ? "success code" : "state-only cancellation"}`, async () => {
    const h = await intentHarness({
      cancel: async () => {
        throw Error("synthetic lost acknowledgement");
      },
    });
    try {
      const b = consent(await h.request(REMEMBER_BEGIN, {}, "POST"));
      const response = await h.request(`/api/music/spotify/callback?state=${b.state}${suffix}`, {
        Cookie: b.cookie,
      });
      assert.equal(response.status, suffix ? 501 : 503);
      const value = JSON.parse(response.body);
      assert.equal(value.rememberIntent, "unavailable");
      assert.match(value.error, /could not be confirmed/i);
      assert.match(value.error, /pending metadata.*expiry/i);
      assert.doesNotMatch(value.error, /cancelled or denied/i);
      assert.equal(h.calls.provider + h.calls.broker + h.calls.sharing, 0);
    } finally {
      await h.close();
    }
  });
}

test("remembered success code fails closed before provider exchange or transient replacement", async () => {
  const h = await intentHarness();
  try {
    const cookie = await h.connectA();
    const b = consent(await h.request(REMEMBER_BEGIN, { Cookie: cookie }, "POST"));
    const r = await h.request(`/api/music/spotify/callback?state=${b.state}&code=synthetic`, {
      Cookie: cookie,
    });
    assert.equal(r.status, 501);
    assert.equal(r.headers.location, undefined);
    assert.equal(r.headers["set-cookie"], undefined);
    assert.equal(h.calls.provider + h.calls.broker + h.calls.sharing, 0);
    assert.equal(
      JSON.parse((await h.request("/api/music/spotify/token", { Cookie: cookie }, "POST")).body)
        .expiresAt,
      h.clock + 60000,
    );
  } finally {
    await h.close();
  }
});
test("wrong duplicate and stale B callbacks cannot cancel newer C", async () => {
  const h = await intentHarness();
  try {
    const b = consent(await h.request(REMEMBER_BEGIN, {}, "POST"));
    const c = consent(await h.request(REMEMBER_BEGIN, { Cookie: b.cookie }, "POST"));
    for (const suffix of [
      `state=${b.state}&error=access_denied`,
      `state=wrong&error=access_denied`,
      `state=${c.state}&state=${c.state}&error=access_denied`,
      `state=${c.state}&error=access_denied&error=access_denied`,
      `state=${c.state}&code=x&code=y`,
    ]) {
      const r = await h.request("/api/music/spotify/callback?" + suffix, { Cookie: c.cookie });
      assert.equal(r.status, 400);
      assert.equal(r.headers["set-cookie"], undefined);
      assert.equal(h.native.cancels.length, 0);
    }
    await h.request(`/api/music/spotify/callback?state=${c.state}`, { Cookie: c.cookie });
    assert.deepEqual(h.native.cancels, [[OWNER, h.native.begins[1][1]]]);
  } finally {
    await h.close();
  }
});
for (const stage of ["auth", "begin", "cancel-auth", "cancel"] as const) {
  for (const change of ["newer", "disconnect", "app-expiry", "route-expiry", "close"] as const) {
    test(`${stage} await is fenced across ${change}`, async () => {
      const entered = deferred(),
        gate = deferred();
      let blockBegin = stage === "begin";
      const h = await intentHarness({
        begin: async (intent) => {
          if (blockBegin) {
            blockBegin = false;
            entered.release();
            await gate.promise;
          }
          return intent;
        },
        cancel: async () => {
          entered.release();
          await gate.promise;
          return true;
        },
      });
      let pending: ReturnType<typeof h.request> | undefined;
      try {
        const cookie = await h.connectA();
        if (change === "app-expiry") h.identity.user.expiresAt = h.clock + 1000;
        let b: ReturnType<typeof consent> | undefined;
        if (stage.startsWith("cancel"))
          b = consent(await h.request(REMEMBER_BEGIN, { Cookie: cookie }, "POST"));
        if (stage === "auth" || stage === "cancel-auth")
          h.auth.wait = async () => {
            entered.release();
            await gate.promise;
          };
        pending = stage.startsWith("cancel")
          ? h.request(`/api/music/spotify/callback?state=${b!.state}&error=access_denied`, {
              Cookie: cookie,
            })
          : h.request(REMEMBER_BEGIN, { Cookie: cookie }, "POST");
        await entered.promise;
        h.auth.wait = undefined;
        let newer: ReturnType<typeof consent> | undefined;
        if (change === "newer")
          newer = consent(await h.request(REMEMBER_BEGIN, { Cookie: cookie }, "POST"));
        if (change === "disconnect")
          await h.request("/api/music/disconnect", { Cookie: cookie }, "POST");
        if (change === "app-expiry") h.setNow(h.identity.user.expiresAt);
        if (change === "route-expiry") h.setNow(h.clock + 300000);
        if (change === "close") h.closeHandler();
        gate.release();
        const r = await pending;
        assert.ok(r.status >= 400);
        assert.equal(r.headers["set-cookie"], undefined, "late completion must not touch cookie");
        assert.notEqual(JSON.parse(r.body).rememberIntent, "cancelled");
        if (stage === "auth") assert.equal(h.native.begins.length, change === "newer" ? 1 : 0);
        if (stage === "cancel-auth") assert.equal(h.native.cancels.length, 0);
        if (newer) {
          const before = h.native.cancels.length;
          const r2 = await h.request(`/api/music/spotify/callback?state=${newer.state}`, {
            Cookie: cookie,
          });
          assert.equal(JSON.parse(r2.body).rememberIntent, "cancelled");
          assert.equal(h.native.cancels.length, before + 1);
          assert.deepEqual(h.native.cancels.at(-1), [OWNER, h.native.begins.at(-1)![1]]);
        }
        assert.equal(h.calls.provider + h.calls.broker, 0);
      } finally {
        gate.release();
        await pending;
        await h.close();
      }
    });
  }
}
for (const mode of ["revoked", "expired"] as const) {
  test(`remembered denial cannot gain cleanup authority with ${mode} app identity`, async () => {
    const h = await intentHarness();
    try {
      const b = consent(await h.request(REMEMBER_BEGIN, {}, "POST"));
      if (mode === "revoked") h.auth.live = false;
      else h.setNow(h.identity.user.expiresAt);
      const r = await h.request(
        `/api/music/spotify/callback?state=${b.state}&error=access_denied`,
        { Cookie: b.cookie },
      );
      assert.ok(r.status >= 400);
      assert.equal(h.native.cancels.length, 0);
      assert.notEqual(JSON.parse(r.body).rememberIntent, "cancelled");
    } finally {
      await h.close();
    }
  });
}
test("native expiry earlier than route deadline bounds exact cancellation", async () => {
  let deadline = Date.now() + 10000;
  const h = await intentHarness({
    begin: async (intent) => ({ ...intent, expiresAt: new Date(deadline).toISOString() }),
  });
  try {
    const b = consent(await h.request(REMEMBER_BEGIN, {}, "POST"));
    h.setNow(deadline);
    await h.request(`/api/music/spotify/callback?state=${b.state}&error=access_denied`, {
      Cookie: b.cookie,
    });
    assert.equal(h.native.cancels.length, 0);
  } finally {
    await h.close();
  }
});
test("unknown begin acknowledgement retains no exact cancellation capability", async () => {
  const h = await intentHarness({
    begin: async () => {
      throw Error("applied but reply lost");
    },
  });
  try {
    const r = await h.request(REMEMBER_BEGIN, {}, "POST");
    assert.equal(r.status, 503);
    assert.equal(r.headers["set-cookie"], undefined);
    assert.equal(h.native.begins.length, 1);
    assert.equal(h.native.cancels.length, 0);
    assert.match(r.body, /expire later/);
  } finally {
    await h.close();
  }
});

test("remembered pending survives active expiry sweep but never restores A or sharing", async () => {
  const h = await intentHarness();
  try {
    const cookie = await h.connectA();
    const b = consent(await h.request(REMEMBER_BEGIN, { Cookie: cookie }, "POST"));
    h.setNow(h.clock + 60000);
    assert.equal(
      JSON.parse((await h.request("/api/music/status", { Cookie: cookie })).body).spotify
        .authorized,
      false,
    );
    const r = await h.request(`/api/music/spotify/callback?state=${b.state}&error=access_denied`, {
      Cookie: cookie,
    });
    assert.equal(JSON.parse(r.body).rememberIntent, "cancelled");
    assert.deepEqual(h.native.cancels, [[OWNER, h.native.begins[0][1]]]);
    assert.equal(h.calls.provider + h.calls.broker + h.calls.sharing, 0);
  } finally {
    await h.close();
  }
});
test("duplicate callback during live auth cannot submit a second native cancellation", async () => {
  const entered = deferred(),
    gate = deferred();
  const h = await intentHarness();
  let pending: ReturnType<typeof h.request> | undefined;
  try {
    const b = consent(await h.request(REMEMBER_BEGIN, {}, "POST"));
    h.auth.wait = async () => {
      entered.release();
      await gate.promise;
    };
    const path = `/api/music/spotify/callback?state=${b.state}&error=access_denied`;
    pending = h.request(path, { Cookie: b.cookie });
    await entered.promise;
    assert.equal((await h.request(path, { Cookie: b.cookie })).status, 400);
    assert.equal(h.native.cancels.length, 0);
    gate.release();
    assert.equal(JSON.parse((await pending).body).rememberIntent, "cancelled");
    assert.equal(h.native.cancels.length, 1);
  } finally {
    gate.release();
    await pending;
    await h.close();
  }
});
test("remembered reservations share the existing 128 active plus pending budget", async () => {
  const h = await intentHarness();
  try {
    const cookie = await h.connectA();
    // A plus its independent pending operation consumes two of the same bounded slots.
    consent(await h.request(REMEMBER_BEGIN, { Cookie: cookie }, "POST"));
    for (let i = 0; i < 126; i++) consent(await h.request(REMEMBER_BEGIN, {}, "POST"));
    assert.equal(h.native.begins.length, 127);
    const full = await h.request(REMEMBER_BEGIN, {}, "POST");
    assert.equal(full.status, 429);
    assert.equal(h.native.begins.length, 127);
    // Replacing the one existing pending reservation adds no slot or chain.
    consent(await h.request(REMEMBER_BEGIN, { Cookie: cookie }, "POST"));
    assert.equal(h.native.begins.length, 128);
  } finally {
    await h.close();
  }
});
