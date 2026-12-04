// Opt-in only: npm run verify:music-grants:local -- --evidence-dir /absolute/path
// Every invocation creates and removes its own pinned, synthetic, tmpfs PostgreSQL.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createMusicGrantCipher } from "../server/musicGrantCrypto";
import {
  createMusicGrantStore,
  MUSIC_GRANT_SCOPE,
  MusicGrantStoreError,
} from "../server/musicGrantStore";
import { startMusicGrantFixture } from "./music-grant-local-fixture";
import { createRememberedSpotify } from "../server/rememberedSpotify";
import type { Pool, PoolClient } from "pg";

let db: Awaited<ReturnType<typeof startMusicGrantFixture>>;
let installed = false;
const cipher = createMusicGrantCipher({
  activeKey: { id: "synthetic-k1", key: Buffer.alloc(32, 37) },
});
before(async () => {
  db = await startMusicGrantFixture();
});
after(async () => {
  if (db) await db.close();
});
function authorization() {
  return {
    scope: MUSIC_GRANT_SCOPE,
    authorizedAt: new Date().toISOString(),
    authorizationExpiresAt: new Date(Date.now() + 86400000).toISOString(),
  };
}
function safeError(error: unknown) {
  assert.ok(error instanceof MusicGrantStoreError);
  assert.equal(error.message, "Remembered Spotify connection is unavailable; reconnect securely.");
  assert.equal(Object.hasOwn(error, "cause"), false);
  assert.doesNotMatch(JSON.stringify(error), /synthetic|SELECT|postgres|ciphertext|refreshToken/);
  return true;
}
async function fixture(
  run: (c: {
    admin: Pool;
    runtime: Pool;
    store: ReturnType<typeof createMusicGrantStore>;
    a: string;
    b: string;
  }) => Promise<void>,
) {
  assert.ok(installed, "migration must have succeeded");
  await db.guard(db.admin, "postgres");
  await db.guard(db.runtime, "studyroom_music_runtime");
  const a = randomUUID(),
    b = randomUUID();
  await db.admin.query("INSERT INTO auth.users(id) VALUES($1),($2)", [a, b]);
  try {
    await run({
      admin: db.admin,
      runtime: db.runtime,
      store: createMusicGrantStore({ pool: db.runtime, cipher }),
      a,
      b,
    });
  } finally {
    await db.admin.query("DELETE FROM auth.users WHERE id=ANY($1::uuid[])", [[a, b]]);
  }
}
async function saved(
  store: ReturnType<typeof createMusicGrantStore>,
  owner: string,
  token = "synthetic-R1",
) {
  const intent = await store.beginConnection(owner),
    auth = authorization();
  assert.equal(await store.commitGrant(owner, intent.intentId, token, auth), true);
  const state = await store.readState(owner);
  assert.equal(state.generation, intent.intentId);
  assert.equal(state.revision, 1);
  assert.equal(state.connected, true);
  return { intent, auth, state };
}
async function asBrowser<T>(
  role: "anon" | "authenticated",
  owner: string,
  run: (client: PoolClient) => Promise<T>,
) {
  await db.guard(db.browser, "fixture_browser");
  const c = await db.browser.connect();
  try {
    await c.query("BEGIN");
    await c.query(role === "anon" ? "SET LOCAL ROLE anon" : "SET LOCAL ROLE authenticated");
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [owner]);
    return await run(c);
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
}
const denied = (e: unknown) => (e as { code?: string }).code === "42501";

test("migration rejects an inherited role context before creating objects", async () => {
  await db.guard(db.admin, "postgres");
  const c = await db.admin.connect();
  try {
    await c.query("SET ROLE fixture_migrator");
    await assert.rejects(
      c.query(
        readFileSync(new URL("../docs/sql/spotify-music-grants.sql", import.meta.url), "utf8"),
      ),
      (error: unknown) =>
        (error as { code?: string }).code === "42501" &&
        (error as Error).message === "Music migration requires a direct role connection",
    );
    await c.query("ROLLBACK");
    const absent = (
      await db.admin.query(
        "SELECT to_regnamespace('studyroom_music_private') AS schema, EXISTS(SELECT FROM pg_roles WHERE rolname='studyroom_music_owner') AS owner",
      )
    ).rows[0];
    assert.deepEqual(absent, { schema: null, owner: false });
  } finally {
    await c.query("ROLLBACK");
    await c.query("RESET ROLE");
    c.release();
  }
});

test("migration succeeds transactionally as modeled NONSUPERUSER CREATEROLE principal", async () => {
  const sql = readFileSync(
    new URL("../docs/sql/spotify-music-grants.sql", import.meta.url),
    "utf8",
  );
  const c = await db.migration.connect();
  try {
    await db.guard(db.migration, "fixture_migrator");
    try {
      await c.query(sql);
    } catch (error) {
      const e = error as { code?: string; position?: string; message?: string; where?: string };
      await c.query("ROLLBACK");
      const rollback = (
        await db.admin.query(
          "SELECT to_regnamespace('studyroom_music_private') AS schema, to_regclass('public.studyroom_music_connection_status') AS status, EXISTS(SELECT FROM pg_roles WHERE rolname='studyroom_music_owner') AS owner",
        )
      ).rows[0];
      writeFileSync(
        join(db.evidence, "migration-failure.json"),
        JSON.stringify(
          { code: e.code, position: e.position, message: e.message, where: e.where, rollback },
          null,
          2,
        ),
      );
      assert.deepEqual(rollback, { schema: null, status: null, owner: false });
      throw error;
    }
    installed = true;
    await db.enableRuntime();
  } finally {
    c.release();
  }
});

// A lock-only waiter does not necessarily re-evaluate UPDATE predicates after waiting.
// Use real runtime connections and the DB's exact text timestamp, never a rounded JS Date.
async function afterLockedDeadline<T>(
  admin: Pool,
  runtime: Pool,
  owner: string,
  column: "lease_until" | "pending_until" | "authorization_expires_at",
  operation: (store: ReturnType<typeof createMusicGrantStore>) => Promise<T>,
): Promise<T> {
  const locker = await admin.connect(),
    worker = await runtime.connect();
  let pending: Promise<{ value: T } | { error: unknown }> | undefined;
  try {
    const deadline = (
      await admin.query(
        `UPDATE studyroom_music_private.grants SET ${column}=clock_timestamp()+interval '800 milliseconds' WHERE owner_id=$1 RETURNING ${column}::text AS deadline`,
        [owner],
      )
    ).rows[0].deadline;
    const lockPid = (await locker.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    const workerPid = (await worker.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    await locker.query("BEGIN");
    await locker.query(
      "SELECT owner_id FROM studyroom_music_private.grants WHERE owner_id=$1 FOR UPDATE",
      [owner],
    );
    assert.equal(
      (await admin.query("SELECT clock_timestamp()<$1::timestamptz AS timely", [deadline])).rows[0]
        .timely,
      true,
    );
    const bound = createMusicGrantStore({
      cipher,
      pool: {
        query: (sql: string, values: unknown[]) => worker.query(sql, values),
      } as unknown as Pool,
    });
    pending = operation(bound).then(
      (value) => ({ value }),
      (error) => ({ error }),
    );
    let blocked = false;
    for (let i = 0; i < 500; i++)
      if (
        (
          await admin.query("SELECT $1::int=ANY(pg_blocking_pids($2::int)) AS blocked", [
            lockPid,
            workerPid,
          ])
        ).rows[0].blocked
      ) {
        blocked = true;
        break;
      }
    assert.equal(blocked, true, "operation reached actual lock contention before deadline");
    let expired = false;
    for (let i = 0; i < 5000; i++)
      if (
        (await admin.query("SELECT clock_timestamp()>$1::timestamptz AS expired", [deadline]))
          .rows[0].expired
      ) {
        expired = true;
        break;
      }
    assert.equal(expired, true, "exact stored deadline crossed before releasing unchanged row");
    await locker.query("COMMIT");
    const result = await pending;
    if ("error" in result) throw result.error;
    return result.value;
  } finally {
    await locker.query("ROLLBACK");
    if (pending) await pending;
    locker.release();
    worker.release();
  }
}

test("expired refresh cannot commit after a lock-only wait", async () =>
  fixture(async ({ admin, runtime, store, a }) => {
    await saved(store, a);
    const claim = await store.claimRefresh(a);
    assert.ok(claim);
    assert.equal(
      await afterLockedDeadline(admin, runtime, a, "lease_until", (bound) =>
        bound.commitRefresh(a, claim, "synthetic-too-late"),
      ),
      false,
    );
  }));

test("expired authorization cannot issue a refresh after a lock-only wait", async () =>
  fixture(async ({ admin, runtime, store, a }) => {
    await saved(store, a);
    assert.equal(
      await afterLockedDeadline(admin, runtime, a, "authorization_expires_at", (bound) =>
        bound.claimRefresh(a),
      ),
      null,
    );
  }));

test("expired consent cannot finalize a grant after a lock-only wait", async () =>
  fixture(async ({ admin, runtime, store, a }) => {
    const pending = await store.beginConnection(a);
    assert.equal(
      await afterLockedDeadline(admin, runtime, a, "pending_until", (bound) =>
        bound.commitGrant(a, pending.intentId, "synthetic-too-late", authorization()),
      ),
      false,
    );
  }));

test("expired capability cannot invalidate a grant after a lock-only wait", async () =>
  fixture(async ({ admin, runtime, store, a }) => {
    await saved(store, a);
    const claim = await store.claimRefresh(a);
    assert.ok(claim);
    assert.equal(
      await afterLockedDeadline(admin, runtime, a, "lease_until", (bound) =>
        bound.invalidateRefresh(a, claim),
      ),
      false,
    );
    assert.equal((await store.readState(a)).remembered, true);
  }));

test("issued refresh crosses pending reconnect and cancellation without losing synthetic rotated R2", async () =>
  fixture(async ({ store, a }) => {
    const { state } = await saved(store, a);
    const claim = await store.claimRefresh(a);
    assert.ok(claim);
    assert.equal(claim.refreshToken, "synthetic-R1");
    // Deterministic synthetic upstream barrier: R1 is consumed before begin, R2 delivered after it.
    // This models rotation; it makes no assertion about Spotify invalidating R1.
    const pending = await store.beginConnection(a);
    assert.equal(
      await store.claimRefresh(a),
      null,
      "new claims remain fenced while consent is pending",
    );
    assert.equal(
      await store.commitRefresh(a, claim, "synthetic-rotated-R2"),
      true,
      "issued lease survives begin reconnect",
    );
    assert.equal(await store.cancelConnection(a, pending.intentId), true);
    const next = await store.claimRefresh(a);
    assert.ok(next);
    assert.equal(next.refreshToken, "synthetic-rotated-R2");
    assert.equal(next.revision, 2);
    assert.equal(next.generation, state.generation);
  }));

test("conditional invalidation cannot erase a newer reconnect after a delayed old invalid_grant", async () =>
  fixture(async ({ runtime, store, a }) => {
    await saved(store, a);
    const old = await store.claimRefresh(a);
    assert.ok(old);
    const pending = await store.beginConnection(a);
    assert.equal(
      await store.commitGrant(a, pending.intentId, "synthetic-new-generation", authorization()),
      true,
    );
    const failed = await runtime.query(
      "SELECT studyroom_music_private.invalidate_refresh($1::uuid,$2::uuid,$3::bigint,$4::uuid) AS value",
      [a, old.generation, old.revision, old.leaseId],
    );
    assert.equal(failed.rows[0].value, false);
    const current = await store.claimRefresh(a);
    assert.ok(current);
    assert.equal(current.generation, pending.intentId);
    assert.equal(current.refreshToken, "synthetic-new-generation");
  }));

test("store exposes conditional invalidation of a current claim without cancelling pending consent", async () =>
  fixture(async ({ store, a }) => {
    await saved(store, a);
    const old = await store.claimRefresh(a);
    assert.ok(old);
    const pending = await store.beginConnection(a);
    const api = store as typeof store & {
      invalidateRefresh?: (owner: string, claim: NonNullable<typeof old>) => Promise<boolean>;
    };
    assert.equal(
      typeof api.invalidateRefresh,
      "function",
      "automatic failure requires a conditional store capability, not disconnect",
    );
    assert.equal(await api.invalidateRefresh!(a, old), true);
    const state = await store.readState(a);
    assert.equal(state.remembered, false);
    assert.equal(state.pending, true);
    assert.equal(
      await store.commitGrant(a, pending.intentId, "synthetic-recovered", authorization()),
      true,
    );
    assert.equal(await api.invalidateRefresh!(a, old), false);
    assert.equal((await store.readState(a)).remembered, true);
  }));

test("database rejects privileged NULL authorization expiry on an active row", async () =>
  fixture(async ({ admin, store, a }) => {
    await saved(store, a);
    await assert.rejects(
      admin.query(
        "UPDATE studyroom_music_private.grants SET authorization_expires_at=NULL WHERE owner_id=$1",
        [a],
      ),
      (e: unknown) => (e as { code?: string }).code === "23514",
    );
  }));

test("restricted runtime cannot SELECT secret rows", async () => {
  await assert.rejects(db.runtime.query("SELECT * FROM studyroom_music_private.grants"), denied);
});
test("begin consent durably creates a pending intent", async () =>
  fixture(async ({ admin, store, a }) => {
    const intent = await store.beginConnection(a);
    const row = (
      await admin.query(
        "SELECT pending_intent,envelope FROM studyroom_music_private.grants WHERE owner_id=$1",
        [a],
      )
    ).rows[0];
    assert.equal(row.pending_intent, intent.intentId);
    assert.equal(row.envelope, null);
  }));

test("wrong fixture marker refuses the mutation callback before any write", async () => {
  let wrote = false;
  await assert.rejects(
    db.guard(db.admin, "postgres", randomUUID()).then(async () => {
      wrote = true;
      await db.admin.query("DELETE FROM public.fixture_marker");
    }),
    /wrong fixture marker/,
  );
  assert.equal(wrote, false);
  assert.equal(
    (await db.admin.query("SELECT value FROM public.fixture_marker")).rows[0].value,
    db.marker,
  );
});

test("definer owner remains isolated and all private functions have explicit ACLs", async () => {
  const role = (
    await db.admin.query(
      "SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreaterole FROM pg_roles WHERE rolname='studyroom_music_owner'",
    )
  ).rows[0];
  assert.deepEqual(role, {
    rolcanlogin: false,
    rolsuper: false,
    rolbypassrls: false,
    rolcreaterole: false,
  });
  const isolation = (
    await db.admin.query(`SELECT
    (SELECT count(*)::int FROM pg_auth_members WHERE member='studyroom_music_owner'::regrole) memberships,
    (SELECT count(*)::int FROM pg_namespace WHERE nspowner='studyroom_music_owner'::regrole) schemas,
    (SELECT count(*)::int FROM pg_class WHERE relowner='studyroom_music_owner'::regrole) relations,
    has_schema_privilege('studyroom_music_owner','studyroom_music_private','CREATE') AS can_create,
    pg_has_role('studyroom_music_runtime','studyroom_music_owner','SET') AS runtime_set,
    pg_has_role('fixture_migrator','studyroom_music_owner','SET') AS migrator_set`)
  ).rows[0];
  const memberships = (
    await db.admin.query(
      "SELECT roleid::regrole::text AS role,member::regrole::text AS member,grantor::regrole::text AS grantor,admin_option,inherit_option,set_option FROM pg_auth_members WHERE member='studyroom_music_owner'::regrole OR roleid='studyroom_music_owner'::regrole",
    )
  ).rows;
  writeFileSync(join(db.evidence, "owner-memberships.json"), JSON.stringify(memberships, null, 2));
  // PG17 retains the bootstrap-granted creator ADMIN edge; no SET or INHERIT.
  // This is NOT absence of incoming administrative membership or target acceptance.
  assert.deepEqual(memberships, [
    {
      role: "studyroom_music_owner",
      member: "fixture_migrator",
      grantor: "postgres",
      admin_option: true,
      inherit_option: false,
      set_option: false,
    },
  ]);
  assert.deepEqual(isolation, {
    memberships: 0,
    schemas: 0,
    relations: 0,
    can_create: false,
    runtime_set: false,
    migrator_set: false,
  });
  const funcs = (
    await db.admin.query(`SELECT p.proname,p.prosecdef,p.proconfig,r.rolname,
    has_function_privilege('studyroom_music_runtime',p.oid,'EXECUTE') runtime,
    has_function_privilege('anon',p.oid,'EXECUTE') anon,
    has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
    WHERE n.nspname='studyroom_music_private' ORDER BY p.proname`)
  ).rows;
  assert.equal(funcs.length, 9);
  for (const f of funcs) {
    assert.equal(f.prosecdef, true);
    assert.equal(f.rolname, "studyroom_music_owner");
    assert.deepEqual(f.proconfig, ['search_path=""']);
    assert.equal(f.runtime, true);
    assert.equal(f.anon, false);
    assert.equal(f.authenticated, false);
  }
  const tables = (
    await db.admin.query(
      "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid IN ('studyroom_music_private.grants'::regclass,'public.studyroom_music_connection_status'::regclass)",
    )
  ).rows;
  assert.equal(tables.length, 2);
  for (const t of tables) assert.deepEqual(t, { relrowsecurity: true, relforcerowsecurity: true });
  writeFileSync(
    join(db.evidence, "privileges.json"),
    JSON.stringify({ role, isolation, funcs, tables }, null, 2),
  );
});

test("migration collision fails atomically without changing existing owner ACLs", async () => {
  const before = (
    await db.admin.query(
      "SELECT proacl::text FROM pg_proc WHERE pronamespace='studyroom_music_private'::regnamespace ORDER BY proname",
    )
  ).rows;
  const c = await db.migration.connect();
  try {
    await assert.rejects(
      c.query(
        readFileSync(new URL("../docs/sql/spotify-music-grants.sql", import.meta.url), "utf8"),
      ),
      (e: unknown) => (e as { code?: string }).code === "42710",
    );
    await c.query("ROLLBACK");
  } finally {
    c.release();
  }
  assert.deepEqual(
    (
      await db.admin.query(
        "SELECT proacl::text FROM pg_proc WHERE pronamespace='studyroom_music_private'::regnamespace ORDER BY proname",
      )
    ).rows,
    before,
  );
});

test("runtime direct DML DDL status writes and role escalation are denied", async () =>
  fixture(async ({ runtime, a }) => {
    for (const sql of [
      "SELECT * FROM studyroom_music_private.grants",
      `INSERT INTO studyroom_music_private.grants(owner_id) VALUES('${a}')`,
      "UPDATE studyroom_music_private.grants SET envelope=NULL",
      "DELETE FROM studyroom_music_private.grants",
      "TRUNCATE studyroom_music_private.grants",
      "CREATE TABLE studyroom_music_private.forbidden(id int)",
      "ALTER TABLE studyroom_music_private.grants ADD COLUMN forbidden int",
      "UPDATE public.studyroom_music_connection_status SET remembered=false",
      "DELETE FROM public.studyroom_music_connection_status",
      "SET ROLE studyroom_music_owner",
      "SET ROLE fixture_migrator",
      "SELECT public.fixture_admin_only()",
    ])
      await assert.rejects(runtime.query(sql), denied, sql);
  }));

test("simulated browser roles cannot access private capabilities or write owner status", async () =>
  fixture(async ({ store, a, b }) => {
    await saved(store, a);
    await saved(store, b);
    for (const role of ["anon", "authenticated"] as const) {
      for (const sql of [
        "SELECT * FROM studyroom_music_private.grants",
        `SELECT studyroom_music_private.read_state('${a}'::uuid)`,
        "CREATE TABLE studyroom_music_private.forbidden(id int)",
        `INSERT INTO public.studyroom_music_connection_status(owner_id,remembered,updated_at) VALUES('${a}',false,now())`,
        "UPDATE public.studyroom_music_connection_status SET remembered=false",
        "DELETE FROM public.studyroom_music_connection_status",
        "SET ROLE studyroom_music_runtime",
        "SET ROLE studyroom_music_owner",
      ])
        await assert.rejects(
          asBrowser(role, a, (c) => c.query(sql)),
          denied,
          `${role}: ${sql}`,
        );
    }
    await assert.rejects(
      asBrowser("anon", a, (c) =>
        c.query("SELECT * FROM public.studyroom_music_connection_status"),
      ),
      denied,
    );
    const rows = await asBrowser(
      "authenticated",
      a,
      async (c) => (await c.query("SELECT * FROM public.studyroom_music_connection_status")).rows,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].owner_id, a);
    assert.equal(rows[0].remembered, true);
    assert.deepEqual(Object.keys(rows[0]).sort(), [
      "owner_id",
      "provider",
      "remembered",
      "updated_at",
    ]);
    const none = await asBrowser(
      "authenticated",
      randomUUID(),
      async (c) => (await c.query("SELECT * FROM public.studyroom_music_connection_status")).rows,
    );
    assert.deepEqual(none, []);
  }));

test("issued refresh remains usable after pending consent expires", async () =>
  fixture(async ({ admin, store, a }) => {
    await saved(store, a);
    const old = await store.claimRefresh(a);
    assert.ok(old);
    await store.beginConnection(a);
    assert.equal(await store.commitRefresh(a, old, "synthetic-R2"), true);
    await admin.query(
      "UPDATE studyroom_music_private.grants SET pending_until=clock_timestamp()-interval '1 second' WHERE owner_id=$1",
      [a],
    );
    const next = await store.claimRefresh(a);
    assert.ok(next);
    assert.equal(next.refreshToken, "synthetic-R2");
    assert.equal(next.revision, 2);
  }));

test("successful reconnect supersedes old refresh commit release and invalidation", async () =>
  fixture(async ({ store, a }) => {
    await saved(store, a);
    const old = await store.claimRefresh(a);
    assert.ok(old);
    const pending = await store.beginConnection(a);
    assert.equal(
      await store.commitGrant(a, pending.intentId, "synthetic-new", authorization()),
      true,
    );
    assert.equal(await store.commitRefresh(a, old, "synthetic-stale"), false);
    assert.equal(await store.releaseRefresh(a, old), false);
    assert.equal(await store.invalidateRefresh(a, old), false);
    const next = await store.claimRefresh(a);
    assert.ok(next);
    assert.equal(next.refreshToken, "synthetic-new");
  }));

test("explicit disconnect clears both pending and active and prevents stale resurrection", async () =>
  fixture(async ({ store, a }) => {
    await saved(store, a);
    const old = await store.claimRefresh(a);
    assert.ok(old);
    const pending = await store.beginConnection(a);
    assert.equal(await store.disconnect(a), true);
    assert.equal(
      await store.commitGrant(a, pending.intentId, "synthetic-late", authorization()),
      false,
    );
    assert.equal(await store.commitRefresh(a, old, "synthetic-stale"), false);
    assert.equal(await store.releaseRefresh(a, old), false);
    assert.equal(await store.invalidateRefresh(a, old), false);
    const state = await store.readState(a);
    assert.equal(state.remembered, false);
    assert.equal(state.pending, false);
    assert.equal(state.connected, false);
    assert.equal(await store.claimRefresh(a), null);
  }));

test("auth deletion cascades secret and status rows and fences stale capabilities", async () =>
  fixture(async ({ admin, store, a }) => {
    await saved(store, a);
    const old = await store.claimRefresh(a);
    assert.ok(old);
    const pending = await store.beginConnection(a);
    await admin.query("DELETE FROM auth.users WHERE id=$1", [a]);
    assert.equal(
      await store.commitGrant(a, pending.intentId, "synthetic-late", authorization()),
      false,
    );
    assert.equal(await store.commitRefresh(a, old, "synthetic-stale"), false);
    assert.equal(await store.releaseRefresh(a, old), false);
    assert.equal(await store.invalidateRefresh(a, old), false);
    assert.equal((await store.readState(a)).exists, false);
    assert.equal(
      (
        await admin.query(
          "SELECT count(*)::int AS count FROM public.studyroom_music_connection_status WHERE owner_id=$1",
          [a],
        )
      ).rows[0].count,
      0,
    );
    await assert.rejects(store.disconnect(a), safeError);
    assert.equal((await store.readState(a)).exists, false);
  }));

test("two real runtime connections contend for one refresh claim", async () =>
  fixture(async ({ admin, runtime, store, a }) => {
    await saved(store, a);
    const c1 = await runtime.connect(),
      c2 = await runtime.connect();
    let competing: Promise<import("pg").QueryResult> | undefined;
    try {
      const pid1 = (await c1.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const pid2 = (await c2.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      assert.notEqual(pid1, pid2);
      await c1.query("BEGIN");
      const first = (
        await c1.query(
          "SELECT studyroom_music_private.claim_refresh($1::uuid,$2::uuid,30) AS value",
          [a, randomUUID()],
        )
      ).rows[0].value;
      assert.ok(first);
      competing = c2.query(
        "SELECT studyroom_music_private.claim_refresh($1::uuid,$2::uuid,30) AS value",
        [a, randomUUID()],
      );
      let blocked = false;
      for (let i = 0; i < 200; i++) {
        const waiting = (
          await admin.query("SELECT $1::int=ANY(pg_blocking_pids($2::int)) AS blocked", [
            pid1,
            pid2,
          ])
        ).rows[0].blocked;
        if (waiting) {
          blocked = true;
          break;
        }
      }
      assert.equal(blocked, true, "second connection actually reached row-lock contention");
      await c1.query("COMMIT");
      assert.equal((await competing).rows[0].value, null);
      writeFileSync(
        join(db.evidence, "claim-concurrency.json"),
        JSON.stringify({ pid1, pid2, blocked, oneWinner: true }),
      );
    } finally {
      await c1.query("ROLLBACK");
      if (competing) await competing;
      c1.release();
      c2.release();
    }
  }));

test("expired lease cannot commit invalidate or release a newer issued claim", async () =>
  fixture(async ({ admin, store, a }) => {
    await saved(store, a);
    const old = await store.claimRefresh(a);
    assert.ok(old);
    await admin.query(
      "UPDATE studyroom_music_private.grants SET lease_until=clock_timestamp()-interval '1 second' WHERE owner_id=$1",
      [a],
    );
    assert.equal(await store.commitRefresh(a, old, "synthetic-too-late"), false);
    assert.equal(await store.invalidateRefresh(a, old), false);
    assert.equal(await store.claimRefresh(a), null);
    assert.equal((await store.readState(a)).refreshBlocked, true);
    // Known pre-POST release, not lease expiry, permits a new capability.
    assert.equal(await store.releaseRefresh(a, old), true);
    const current = await store.claimRefresh(a);
    assert.ok(current);
    assert.notEqual(current.leaseId, old.leaseId);
    assert.equal(await store.releaseRefresh(a, old), false);
    assert.equal(await store.claimRefresh(a), null);
    assert.equal(await store.commitRefresh(a, current, "synthetic-R2"), true);
    assert.equal(await store.invalidateRefresh(a, old), false);
    assert.equal((await store.readState(a)).revision, 2);
  }));

test("cancelled superseded and expired intents cannot finalize", async () =>
  fixture(async ({ admin, store, a }) => {
    const first = await store.beginConnection(a),
      second = await store.beginConnection(a);
    assert.equal(
      await store.commitGrant(a, first.intentId, "synthetic-old", authorization()),
      false,
    );
    assert.equal(await store.cancelConnection(a, first.intentId), false);
    assert.equal(await store.cancelConnection(a, second.intentId), true);
    assert.equal(
      await store.commitGrant(a, second.intentId, "synthetic-cancelled", authorization()),
      false,
    );
    const expired = await store.beginConnection(a);
    await admin.query(
      "UPDATE studyroom_music_private.grants SET pending_until=clock_timestamp()-interval '1 second' WHERE owner_id=$1",
      [a],
    );
    assert.equal(
      await store.commitGrant(a, expired.intentId, "synthetic-expired", authorization()),
      false,
    );
    assert.equal((await store.readState(a)).remembered, false);
  }));

test("authorization expiry during a claimed refresh prevents save without extending lifetime", async () =>
  fixture(async ({ admin, store, a }) => {
    await saved(store, a);
    const old = await store.claimRefresh(a);
    assert.ok(old);
    await admin.query(
      "UPDATE studyroom_music_private.grants SET authorized_at=clock_timestamp()-interval '2 days',authorization_expires_at=clock_timestamp()-interval '1 day' WHERE owner_id=$1",
      [a],
    );
    assert.equal(await store.commitRefresh(a, old, "synthetic-expired"), false);
    assert.equal(await store.claimRefresh(a), null);
    const state = await store.readState(a);
    assert.equal(state.connected, false);
    assert.equal(state.remembered, true);
  }));

test("encrypted lifecycle retains original authorization and rotates envelope binding revision", async () =>
  fixture(async ({ admin, store, a }) => {
    const { auth, state } = await saved(store, a);
    const before = (
      await admin.query("SELECT envelope FROM studyroom_music_private.grants WHERE owner_id=$1", [
        a,
      ])
    ).rows[0].envelope;
    assert.doesNotMatch(JSON.stringify(before), /synthetic-R1/);
    const claim = await store.claimRefresh(a);
    assert.ok(claim);
    assert.equal(claim.refreshToken, "synthetic-R1");
    assert.equal(await store.commitRefresh(a, claim, "synthetic-R2"), true);
    const row = (
      await admin.query("SELECT envelope FROM studyroom_music_private.grants WHERE owner_id=$1", [
        a,
      ])
    ).rows[0];
    assert.notDeepEqual(row.envelope, before);
    assert.doesNotMatch(JSON.stringify(row), /synthetic-R[12]/);
    const next = await store.claimRefresh(a);
    assert.ok(next);
    assert.equal(next.refreshToken, "synthetic-R2");
    assert.equal(next.revision, 2);
    assert.equal(next.generation, state.generation);
    assert.equal(Date.parse(next.authorizedAt), Date.parse(auth.authorizedAt));
    assert.equal(Date.parse(next.authorizationExpiresAt), Date.parse(auth.authorizationExpiresAt));
    assert.equal(await store.commitRefresh(a, claim, "synthetic-stale"), false);
  }));

test("cross-owner ciphertext substitution fails closed and releases only failed claim", async () =>
  fixture(async ({ admin, store, a, b }) => {
    await saved(store, a);
    await saved(store, b);
    const bClaim = await store.claimRefresh(b);
    assert.ok(bClaim);
    await admin.query(
      "UPDATE studyroom_music_private.grants SET envelope=(SELECT envelope FROM studyroom_music_private.grants WHERE owner_id=$2) WHERE owner_id=$1",
      [a, b],
    );
    await assert.rejects(store.claimRefresh(a), safeError);
    const rows = (
      await admin.query(
        "SELECT owner_id,lease_id FROM studyroom_music_private.grants WHERE owner_id=ANY($1::uuid[])",
        [[a, b]],
      )
    ).rows;
    assert.equal(rows.find((r) => r.owner_id === a).lease_id, null);
    assert.equal(rows.find((r) => r.owner_id === b).lease_id, bClaim.leaseId);
    await assert.rejects(store.commitRefresh(a, bClaim, "synthetic-wrong-owner"), safeError);
  }));

test("retained key decrypts old grant and refresh writes active key", async () =>
  fixture(async ({ admin, store, a, runtime }) => {
    await saved(store, a);
    const rotated = createMusicGrantCipher({
      activeKey: { id: "synthetic-k2", key: Buffer.alloc(32, 41) },
      previousKeys: [{ id: "synthetic-k1", key: Buffer.alloc(32, 37) }],
    });
    const newerStore = createMusicGrantStore({ pool: runtime, cipher: rotated });
    const claim = await newerStore.claimRefresh(a);
    assert.ok(claim);
    assert.equal(claim.refreshToken, "synthetic-R1");
    assert.equal(await newerStore.commitRefresh(a, claim, "synthetic-R2"), true);
    assert.equal(
      (
        await admin.query("SELECT envelope FROM studyroom_music_private.grants WHERE owner_id=$1", [
          a,
        ])
      ).rows[0].envelope.keyId,
      "synthetic-k2",
    );
    await assert.rejects(store.claimRefresh(a), safeError);
    const next = await newerStore.claimRefresh(a);
    assert.ok(next);
    assert.equal(next.refreshToken, "synthetic-R2");
  }));

test("same-owner generation revision and authentic-shape tag tampering fail closed", async () =>
  fixture(async ({ admin, store, a }) => {
    for (const mutation of [
      "generation=gen_random_uuid()",
      "revision=revision+1",
      `envelope=jsonb_set(envelope,'{tag}',to_jsonb('${Buffer.alloc(16).toString("base64url")}'::text))`,
    ]) {
      await saved(store, a);
      await admin.query(`UPDATE studyroom_music_private.grants SET ${mutation} WHERE owner_id=$1`, [
        a,
      ]);
      await assert.rejects(store.claimRefresh(a), safeError);
      assert.equal(
        (
          await admin.query(
            "SELECT lease_id FROM studyroom_music_private.grants WHERE owner_id=$1",
            [a],
          )
        ).rows[0].lease_id,
        null,
      );
    }
  }));

test("unknown grant commit result is generic unavailability and durable state can be reconciled", async () =>
  fixture(async ({ runtime, store, a }) => {
    const pending = await store.beginConnection(a);
    const lost = createMusicGrantStore({
      cipher,
      pool: {
        query: async (sql: string, values: unknown[]) => {
          const result = await runtime.query(sql, values);
          if (sql.includes(".commit_grant("))
            throw new Error("synthetic response lost after DB commit");
          return result;
        },
      } as unknown as Pool,
    });
    await assert.rejects(
      lost.commitGrant(a, pending.intentId, "synthetic-durable", authorization()),
      safeError,
    );
    const state = await store.readState(a);
    assert.equal(state.generation, pending.intentId);
    assert.equal(state.connected, true);
    const claim = await store.claimRefresh(a);
    assert.ok(claim);
    assert.equal(claim.refreshToken, "synthetic-durable");
  }));

test("decrypt failure stays generic if best-effort lease release also fails", async () =>
  fixture(async ({ admin, runtime, store, a }) => {
    await saved(store, a);
    await admin.query(
      "UPDATE studyroom_music_private.grants SET envelope=jsonb_set(envelope,'{keyId}','\"synthetic-absent-key\"'::jsonb) WHERE owner_id=$1",
      [a],
    );
    const failed = createMusicGrantStore({
      cipher,
      pool: {
        query: async (sql: string, values: unknown[]) => {
          if (sql.includes(".release_refresh("))
            throw new Error("synthetic release SQL password error");
          return runtime.query(sql, values);
        },
      } as unknown as Pool,
    });
    await assert.rejects(failed.claimRefresh(a), safeError);
    const lease = (
      await admin.query(
        "SELECT lease_id,lease_until>clock_timestamp() AS bounded FROM studyroom_music_private.grants WHERE owner_id=$1",
        [a],
      )
    ).rows[0];
    assert.ok(lease.lease_id);
    assert.equal(lease.bounded, true);
    await expireNativeLease(admin, a);
    assert.equal((await store.readState(a)).refreshBlocked, true);
    assert.equal(
      await store.claimRefresh(a),
      null,
      "unknown pre-POST release leaves a persistent fence",
    );
  }));

test("native ambiguous POST remains fenced after lease expiry and broker restart", async () =>
  fixture(async ({ admin, runtime, store, a }) => {
    await saved(store, a);
    let posts = 0;
    const first = createRememberedSpotify({
      store,
      clientId: "synthetic-client",
      now: Date.now,
      fetch: async (_url, init) => {
        assert.equal(init?.method, "POST");
        assert.equal(new URLSearchParams(String(init?.body)).get("refresh_token"), "synthetic-R1");
        posts++;
        throw new Error("synthetic unknown provider outcome after POST");
      },
    });
    await assert.rejects(first.getAccess(a), /unavailable/);
    assert.equal(posts, 1);
    first.close();
    await db.guard(admin, "postgres");
    await admin.query(
      "UPDATE studyroom_music_private.grants SET lease_until=clock_timestamp()-interval '1 second' WHERE owner_id=$1",
      [a],
    );
    const snapshot = async () =>
      (
        await admin.query(
          "SELECT generation,revision,envelope,lease_id,lease_until::text,authorization_expires_at::text FROM studyroom_music_private.grants WHERE owner_id=$1",
          [a],
        )
      ).rows[0];
    const before = await snapshot();
    assert.ok(before.lease_id);
    const second = createRememberedSpotify({
      store: createMusicGrantStore({ pool: runtime, cipher }),
      clientId: "synthetic-client",
      now: Date.now,
      fetch: async () => {
        posts++;
        return new Response(
          JSON.stringify({
            access_token: "synthetic-access",
            token_type: "Bearer",
            expires_in: 3600,
            refresh_token: "synthetic-R2",
          }),
        );
      },
    });
    let unavailable = false;
    try {
      await second.getAccess(a);
    } catch (error) {
      unavailable = /unavailable/.test(String(error));
    }
    second.close();
    const after = await snapshot();
    const observation = {
      kind: "SourceHashBoundNativeError",
      sourceHashes: JSON.parse(readFileSync(join(db.evidence, "source-hashes.json"), "utf8")),
      posts,
      unavailable,
      before,
      after,
    };
    writeFileSync(
      join(db.evidence, "restart-fence-observation.json"),
      JSON.stringify(observation, null, 2),
    );
    assert.equal(posts, 1, "restart must not replay an unresolved issued credential");
    assert.equal(unavailable, true);
    assert.deepEqual(after, before);
  }));

async function expireNativeLease(admin: Pool, owner: string) {
  await db.guard(admin, "postgres");
  await admin.query(
    "UPDATE studyroom_music_private.grants SET lease_until=clock_timestamp()-interval '1 second' WHERE owner_id=$1",
    [owner],
  );
}
async function nativeRow(admin: Pool, owner: string) {
  return (
    await admin.query(
      "SELECT generation,revision,envelope,lease_id,lease_until::text,authorized_at::text,authorization_expires_at::text FROM studyroom_music_private.grants WHERE owner_id=$1",
      [owner],
    )
  ).rows[0];
}
function nativeBroker(
  store: ReturnType<typeof createMusicGrantStore>,
  upstream: typeof fetch,
  now = Date.now,
) {
  return createRememberedSpotify({ store, fetch: upstream, clientId: "synthetic-client", now });
}
const nativeSuccess = (replacement?: string) =>
  new Response(
    JSON.stringify({
      access_token: "synthetic-access",
      token_type: "Bearer",
      expires_in: 3600,
      ...(replacement === undefined ? {} : { refresh_token: replacement }),
    }),
  );

for (const applied of [false, true])
  for (const rotated of [false, true]) {
    test(`native lost refresh commit applied=${applied} rotated=${rotated} reconciles only committed successor`, async () =>
      fixture(async ({ admin, runtime, store, a }) => {
        await saved(store, a);
        const original = await nativeRow(admin, a);
        let posts = 0;
        const lost = createMusicGrantStore({
          cipher,
          pool: {
            query: async (sql: string, values: unknown[]) => {
              if (sql.includes(".commit_refresh(")) {
                if (applied) await runtime.query(sql, values);
                throw new Error("synthetic lost commit acknowledgement");
              }
              return runtime.query(sql, values);
            },
          } as unknown as Pool,
        });
        const first = nativeBroker(lost, async () => {
          posts++;
          return nativeSuccess(rotated ? "synthetic-R2" : undefined);
        });
        await assert.rejects(first.getAccess(a), /unavailable/);
        await assert.rejects(first.getAccess(a), /unavailable/);
        first.clear();
        await assert.rejects(first.getAccess(a), /unavailable/);
        assert.equal(posts, 1, "same-instance revision+1 quarantine remains strict");
        first.close();
        if (!applied) await expireNativeLease(admin, a);
        const second = nativeBroker(
          createMusicGrantStore({ pool: runtime, cipher }),
          async (_url, init) => {
            posts++;
            assert.equal(
              new URLSearchParams(String(init?.body)).get("refresh_token"),
              rotated ? "synthetic-R2" : "synthetic-R1",
            );
            return nativeSuccess();
          },
        );
        if (applied) {
          const successor = await nativeRow(admin, a);
          assert.equal(Number(successor.revision), 2);
          assert.equal(successor.lease_id, null);
          assert.notDeepEqual(successor.envelope, original.envelope);
          assert.equal((await second.getAccess(a)).revision, 3);
          assert.equal(posts, 2);
        } else {
          await assert.rejects(second.getAccess(a), /unavailable/);
          assert.equal(posts, 1);
          const unresolved = await nativeRow(admin, a);
          assert.equal(Number(unresolved.revision), 1);
          assert.deepEqual(unresolved.envelope, original.envelope);
          assert.ok(unresolved.lease_id);
        }
        const final = await nativeRow(admin, a);
        assert.equal(final.authorized_at, original.authorized_at);
        assert.equal(final.authorization_expires_at, original.authorization_expires_at);
        second.close();
      }));
  }

test("native unresolved lease survives pending cancel and expiry; fresh validated generation supersedes", async () =>
  fixture(async ({ admin, runtime, store, a }) => {
    await saved(store, a);
    const claim = await store.claimRefresh(a);
    assert.ok(claim);
    await expireNativeLease(admin, a);
    const unresolved = await nativeRow(admin, a);
    const pending = await store.beginConnection(a);
    assert.equal(await store.cancelConnection(a, pending.intentId), true);
    assert.equal(await store.claimRefresh(a), null);
    await store.beginConnection(a);
    await db.guard(admin, "postgres");
    await admin.query(
      "UPDATE studyroom_music_private.grants SET pending_until=clock_timestamp()-interval '1 second' WHERE owner_id=$1",
      [a],
    );
    assert.equal(await store.claimRefresh(a), null);
    assert.deepEqual(await nativeRow(admin, a), unresolved);
    assert.equal((await store.readState(a)).refreshBlocked, true);
    assert.equal(
      (await store.readState(a)).connected,
      true,
      "candidate, not provider authentication",
    );
    await saved(store, a, "synthetic-fresh-auth");
    assert.equal((await store.readState(a)).refreshBlocked, false);
    assert.equal(await store.releaseRefresh(a, claim), false);
    const b = nativeBroker(createMusicGrantStore({ pool: runtime, cipher }), async (_url, init) => {
      assert.equal(
        new URLSearchParams(String(init?.body)).get("refresh_token"),
        "synthetic-fresh-auth",
      );
      return nativeSuccess();
    });
    await b.getAccess(a);
    b.close();
  }));

test("native known 429 keeps claim across clear and lease expiry until explicit lazy release", async () =>
  fixture(async ({ admin, runtime, store, a }) => {
    await saved(store, a);
    const original = await nativeRow(admin, a);
    let time = Date.now(),
      posts = 0,
      releases = 0;
    const wrapped = {
      ...store,
      async releaseRefresh(owner: string, c: Parameters<typeof store.releaseRefresh>[1]) {
        releases++;
        assert.deepEqual(
          Object.keys(c).sort(),
          ["generation", "leaseId", "ownerId", "revision"].sort(),
        );
        return store.releaseRefresh(owner, c);
      },
    };
    const b = nativeBroker(
      wrapped,
      async () => {
        posts++;
        return posts === 1
          ? new Response("", { status: 429, headers: { "Retry-After": "1" } })
          : nativeSuccess();
      },
      () => time,
    );
    await assert.rejects(b.getAccess(a), /unavailable/);
    const claimed = await nativeRow(admin, a);
    assert.ok(claimed.lease_id);
    assert.equal((await store.readState(a)).refreshBlocked, false);
    assert.equal(releases, 0);
    b.clear();
    const restarted = nativeBroker(
      createMusicGrantStore({ pool: runtime, cipher }),
      async () => {
        posts++;
        return nativeSuccess();
      },
      () => time,
    );
    await assert.rejects(restarted.getAccess(a), /unavailable/);
    await expireNativeLease(admin, a);
    assert.equal((await store.readState(a)).refreshBlocked, true);
    await assert.rejects(restarted.getAccess(a), /unavailable/);
    time += 999;
    await assert.rejects(b.getAccess(a), /unavailable/);
    assert.equal(releases, 0);
    assert.equal(posts, 1);
    time++;
    await assert.rejects(restarted.getAccess(a), /unavailable/);
    restarted.close();
    await b.getAccess(a);
    assert.equal(releases, 1);
    assert.equal(posts, 2);
    const final = await nativeRow(admin, a);
    assert.equal(final.lease_id, null);
    assert.equal(final.authorization_expires_at, original.authorization_expires_at);
    assert.equal(final.authorized_at, original.authorized_at);
    b.close();
  }));

for (const expired of [false, true])
  for (const mode of ["false", "unknown-unapplied", "unknown-applied"] as const) {
    test(`native 429 lazy release ${mode} expired=${expired} requires authoritative fresh claim`, async () =>
      fixture(async ({ admin, runtime, store, a }) => {
        await saved(store, a);
        let time = Date.now(),
          posts = 0,
          releases = 0;
        const wrapped = {
          ...store,
          async releaseRefresh(owner: string, c: Parameters<typeof store.releaseRefresh>[1]) {
            releases++;
            if (mode === "false") return false;
            if (mode === "unknown-applied") await store.releaseRefresh(owner, c);
            throw new Error("synthetic unknown release");
          },
        };
        const b = nativeBroker(
          wrapped,
          async () => {
            posts++;
            return posts === 1
              ? new Response("", { status: 429, headers: { "Retry-After": "1" } })
              : nativeSuccess();
          },
          () => time,
        );
        await assert.rejects(b.getAccess(a), /unavailable/);
        if (expired) await expireNativeLease(admin, a);
        const blocked = await nativeRow(admin, a);
        time += 1000;
        if (mode === "unknown-applied") {
          await b.getAccess(a);
          assert.equal(posts, 2);
          assert.equal((await nativeRow(admin, a)).lease_id, null);
        } else {
          await assert.rejects(b.getAccess(a), /unavailable/);
          assert.equal(posts, 1);
          assert.deepEqual(await nativeRow(admin, a), blocked);
          const restarted = nativeBroker(
            createMusicGrantStore({ pool: runtime, cipher }),
            async () => {
              posts++;
              return nativeSuccess();
            },
          );
          await assert.rejects(restarted.getAccess(a), /unavailable/);
          restarted.close();
        }
        assert.equal(releases, 1);
        b.close();
      }));
  }

test("native stale 429 release cannot clear a newer lease of the same binding", async () =>
  fixture(async ({ admin, store, a }) => {
    await saved(store, a);
    let time = Date.now(),
      posts = 0;
    let newer: Awaited<ReturnType<typeof store.claimRefresh>>;
    const wrapped = {
      ...store,
      async releaseRefresh(owner: string, c: Parameters<typeof store.releaseRefresh>[1]) {
        assert.equal(await store.releaseRefresh(owner, c), true);
        newer = await store.claimRefresh(owner);
        assert.ok(newer);
        assert.notEqual(newer.leaseId, c.leaseId);
        assert.equal(await store.releaseRefresh(owner, c), false);
        return false;
      },
    };
    const b = nativeBroker(
      wrapped,
      async () => {
        posts++;
        return new Response("", { status: 429, headers: { "Retry-After": "1" } });
      },
      () => time,
    );
    await assert.rejects(b.getAccess(a), /unavailable/);
    time += 1000;
    await assert.rejects(b.getAccess(a), /unavailable/);
    assert.equal(posts, 1);
    assert.equal((await nativeRow(admin, a)).lease_id, newer!.leaseId);
    b.close();
  }));

test("native fresh generation discards stale 429 capability without releasing new owner lease", async () =>
  fixture(async ({ admin, store, a }) => {
    await saved(store, a);
    let posts = 0,
      releases = 0;
    const wrapped = {
      ...store,
      async releaseRefresh(owner: string, c: Parameters<typeof store.releaseRefresh>[1]) {
        releases++;
        return store.releaseRefresh(owner, c);
      },
    };
    const b = nativeBroker(wrapped, async () => {
      posts++;
      return posts === 1
        ? new Response("", { status: 429, headers: { "Retry-After": "60" } })
        : nativeSuccess();
    });
    await assert.rejects(b.getAccess(a), /unavailable/);
    await saved(store, a, "synthetic-new-generation");
    const current = await store.claimRefresh(a);
    assert.ok(current);
    await assert.rejects(b.getAccess(a), /unavailable/);
    assert.equal((await nativeRow(admin, a)).lease_id, current.leaseId);
    assert.equal(posts, 1);
    assert.equal(releases, 0);
    assert.equal(await store.releaseRefresh(a, current), true);
    await b.getAccess(a);
    assert.equal(posts, 2);
    b.close();
  }));

test("runtime cannot direct-write the privileged NULL-expiry invariant test", async () =>
  fixture(async ({ runtime, store, a }) => {
    await saved(store, a);
    await assert.rejects(
      runtime.query(
        "UPDATE studyroom_music_private.grants SET authorization_expires_at=NULL WHERE owner_id=$1",
        [a],
      ),
      denied,
    );
  }));
