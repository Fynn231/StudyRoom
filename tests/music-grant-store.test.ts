// Standard *.test.ts regression: no DB connection, Docker, or environment credentials.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { createMusicGrantCipher } from "../server/musicGrantCrypto";
import {
  createMusicGrantPool,
  createMusicGrantStore,
  MusicGrantStoreError,
  MUSIC_GRANT_SCOPE,
} from "../server/musicGrantStore";
const cipher = createMusicGrantCipher({
  activeKey: { id: "synthetic-unit", key: Buffer.alloc(32, 31) },
});
const a = randomUUID();
function safeError(error: unknown) {
  assert.ok(error instanceof MusicGrantStoreError);
  assert.equal(error.message, "Remembered Spotify connection is unavailable; reconnect securely.");
  assert.equal(Object.hasOwn(error, "cause"), false);
  assert.doesNotMatch(JSON.stringify(error), /synthetic|SELECT|password|ciphertext|upstream/);
  return true;
}
function injected(query: (...args: unknown[]) => Promise<unknown>) {
  return createMusicGrantStore({ pool: { query } as unknown as Pool, cipher });
}

test("music grant pool explicitly configures endpoint TLS verification, not a handshake proof", async () => {
  const pool = createMusicGrantPool({
    host: "localhost",
    port: 5433,
    database: "synthetic_fixture",
    user: "studyroom_music_runtime",
    password: "synthetic-password",
    ca: "synthetic-ca",
  });
  try {
    assert.equal(pool.options.host, "localhost");
    assert.equal(pool.options.port, 5433);
    assert.equal(pool.options.database, "synthetic_fixture");
    assert.equal(pool.options.user, "studyroom_music_runtime");
    assert.deepEqual(pool.options.ssl, { rejectUnauthorized: true, ca: "synthetic-ca" });
    assert.equal(pool.options.max, 3);
    assert.equal(pool.options.connectionTimeoutMillis, 3000);
    assert.equal(pool.options.statement_timeout, 5000);
    assert.equal(pool.options.query_timeout, 6000);
    assert.equal(pool.options.connectionString, undefined);
  } finally {
    await pool.end();
  }
});

test("music grant pool rejects URLs, broad logins, invalid ports and empty verification inputs", () => {
  const base = {
    host: "localhost",
    database: "synthetic_fixture",
    user: "studyroom_music_runtime",
    password: "synthetic-password",
  };
  for (const override of [
    { host: "postgres://localhost?sslmode=disable" },
    { host: "localhost/path" },
    { user: "postgres" },
    { user: "service_role" },
    { user: "studyroom_music_runtime?sslmode=disable" },
    { port: 0 },
    { port: 65536 },
    { port: 1.5 },
    { password: "" },
    { ca: " " },
    { database: "bad/name" },
  ])
    assert.throws(() => createMusicGrantPool({ ...base, ...override }), safeError);
});

test("music grant store hides thrown driver details and rejects absent query values", async () => {
  for (const query of [
    async () => {
      throw new Error("synthetic-password SELECT ciphertext upstream");
    },
    async () => ({ rows: [] }),
    async () => ({ rows: [{}] }),
    async () => ({ rows: [{ value: true }, { value: true }] }),
  ])
    await assert.rejects(injected(query).readState(a), safeError);
});

test("music grant store validates owner scope lease and authorization before querying", async () => {
  let queries = 0;
  const store = injected(async () => {
    queries++;
    return { rows: [{ value: true }] };
  });
  await assert.rejects(store.readState("not-a-uuid"), safeError);
  await assert.rejects(store.claimRefresh(a, 4), safeError);
  await assert.rejects(store.claimRefresh(a, 121), safeError);
  const auth = {
    scope: MUSIC_GRANT_SCOPE,
    authorizedAt: "2026-01-01T00:00:00Z",
    authorizationExpiresAt: "2026-01-02T00:00:00Z",
  };
  await assert.rejects(
    store.commitGrant(a, randomUUID(), "synthetic-token", {
      ...auth,
      scope: "user-modify-playback-state" as typeof MUSIC_GRANT_SCOPE,
    }),
    safeError,
  );
  await assert.rejects(
    store.commitGrant(a, randomUUID(), "synthetic-token", {
      ...auth,
      authorizationExpiresAt: auth.authorizedAt,
    }),
    safeError,
  );
  assert.equal(queries, 0);
});

test("music grant store parameterizes owner and returns a rejected CAS as false", async () => {
  let observed: unknown[] = [];
  const store = injected(async (...args) => {
    observed = args;
    return { rows: [{ value: false }] };
  });
  const intent = randomUUID();
  assert.equal(await store.cancelConnection(a, intent), false);
  assert.equal(
    observed[0],
    "SELECT studyroom_music_private.cancel_connection($1::uuid,$2::uuid) AS value",
  );
  assert.deepEqual(observed[1], [a, intent]);
});

test("music grant store cross-owner claim rejection never issues automatic failure SQL", async () => {
  let queries = 0;
  const store = injected(async () => {
    queries++;
    return { rows: [{ value: true }] };
  });
  const claim = {
    ownerId: randomUUID(),
    generation: randomUUID(),
    revision: 1,
    leaseId: randomUUID(),
    leaseExpiresAt: "2026-01-01",
    authorizedAt: "2026-01-01",
    authorizationExpiresAt: "2026-01-02",
    refreshToken: "synthetic-token",
  };
  await assert.rejects(store.invalidateRefresh(a, claim), safeError);
  await assert.rejects(store.releaseRefresh(a, claim), safeError);
  await assert.rejects(store.commitRefresh(a, claim, "synthetic-token"), safeError);
  assert.equal(queries, 0);
});
