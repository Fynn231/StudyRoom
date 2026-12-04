// Synthetic, disposable native fixture. Never accepts a DB URL, host, or credentials.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  IMAGE,
  docker as ownedDocker,
  validateIdentity,
  cleanupOwned,
} from "../scripts/music-grant-lifecycle.mjs";
import { isAbsolute, join } from "node:path";
import assert from "node:assert/strict";
import { Pool } from "pg";

const password = "synthetic-disposable-only";
export async function startMusicGrantFixture() {
  assert.equal(process.env.STUDYROOM_MUSIC_LOCAL_OPT_IN, "disposable-only");
  const evidence = process.env.STUDYROOM_MUSIC_LOCAL_EVIDENCE;
  assert.ok(evidence && isAbsolute(evidence), "explicit absolute evidence directory required");
  mkdirSync(evidence, { recursive: true });
  // Retained by the supervisor before spawning this worker or creating a container.
  const identity = validateIdentity(
    JSON.parse(readFileSync(join(evidence, "ownership.json"), "utf8")),
  );
  const { marker, context, endpoint } = identity;
  const database = `grant_${marker.replaceAll("-", "")}`;
  const label = identity.task;
  const docker = (...args: string[]) => ownedDocker(identity, ...args);
  const cleanup = () => {
    const result = cleanupOwned(identity);
    writeFileSync(join(evidence, "cleanup.json"), JSON.stringify(result, null, 2));
    assert.equal(result.verified, true, JSON.stringify(result));
  };
  let id: string;
  try {
    id = docker(
      "run",
      "--detach",
      "--pull=never",
      "--name",
      `grant-${marker}`,
      "--label",
      `avion.task=${label}`,
      "--label",
      `avion.fixture=${marker}`,
      "--memory=256m",
      "--cpus=1",
      "--pids-limit=128",
      "--tmpfs",
      "/var/lib/postgresql/data:rw,noexec,nosuid,size=128m",
      "--publish",
      "127.0.0.1::5432",
      "--env",
      `POSTGRES_DB=${database}`,
      "--env",
      `POSTGRES_PASSWORD=${password}`,
      IMAGE,
    );
  } catch (error) {
    cleanup();
    throw error;
  }
  function inspect() {
    const c = JSON.parse(docker("inspect", id))[0];
    assert.equal(c.Id, id);
    assert.equal(c.Image, IMAGE);
    assert.equal(c.Config.Labels["avion.task"], label);
    assert.equal(c.Config.Labels["avion.fixture"], marker);
    assert.equal(c.HostConfig.Memory, 268435456);
    assert.equal(c.HostConfig.NanoCpus, 1000000000);
    assert.equal(c.HostConfig.PidsLimit, 128);
    assert.ok(c.HostConfig.Tmpfs["/var/lib/postgresql/data"]);
    assert.ok(c.Mounts.every((m: { Type: string }) => m.Type === "tmpfs"));
    const binds = c.NetworkSettings.Ports["5432/tcp"];
    assert.equal(binds.length, 1);
    assert.equal(binds[0].HostIp, "127.0.0.1");
    return c;
  }
  let admin: Pool | undefined;
  let runtime: Pool | undefined;
  let migration: Pool | undefined;
  let browser: Pool | undefined;
  try {
    const container = inspect();
    writeFileSync(
      join(evidence, "inspected-container.json"),
      JSON.stringify({ id, marker, context, endpoint, container }, null, 2),
    );
    const port = Number(container.NetworkSettings.Ports["5432/tcp"][0].HostPort);
    const config = {
      host: "127.0.0.1",
      port,
      database,
      password,
      ssl: false as const,
      max: 2,
      connectionTimeoutMillis: 2000,
      statement_timeout: 5000,
    };
    // Read-only readiness probes, not time-based race scheduling.
    for (let attempt = 0; ; attempt++) {
      try {
        docker("exec", id, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", database);
        break;
      } catch (e) {
        if (attempt === 60) throw e;
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    admin = new Pool({ ...config, user: "postgres" });
    const identitySQL =
      "SELECT current_database() AS db, current_user AS role, pg_catalog.host(inet_server_addr()) AS address, inet_server_port() AS port";
    const cli = JSON.parse(
      docker(
        "exec",
        "--env",
        `PGPASSWORD=${password}`,
        id,
        "psql",
        "-X",
        "-U",
        "postgres",
        "-d",
        database,
        "-h",
        "127.0.0.1",
        "-Atc",
        `SELECT row_to_json(i) FROM (${identitySQL}) i`,
      ),
    );
    const tcp = (await admin.query(identitySQL)).rows[0];
    assert.equal(tcp.db, database);
    assert.equal(tcp.role, "postgres");
    assert.equal(tcp.port, 5432);
    writeFileSync(
      join(evidence, "identity-probe.json"),
      JSON.stringify({ cli, tcp, networks: container.NetworkSettings.Networks }, null, 2),
    );
    assert.ok(
      [
        "127.0.0.1",
        container.NetworkSettings.Networks.bridge.IPAddress,
        `::ffff:${container.NetworkSettings.Networks.bridge.IPAddress}`,
      ].includes(tcp.address),
      JSON.stringify({ tcp, networks: container.NetworkSettings.Networks }),
    );
    assert.equal(cli.db, tcp.db);
    assert.equal(cli.role, tcp.role);
    assert.equal(cli.port, tcp.port);
    const manifest = {
      id,
      image: IMAGE,
      marker,
      database,
      port,
      context,
      endpoint,
      cli,
      tcp,
      container,
    };
    writeFileSync(join(evidence, "fixture.json"), JSON.stringify(manifest, null, 2));
    // First mutations: exact owned container, after independent CLI/TCP identity attestations.
    docker(
      "exec",
      id,
      "psql",
      "-X",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      database,
      "-c",
      `
      COMMENT ON DATABASE ${database} IS '${marker}';
      CREATE ROLE fixture_migrator LOGIN NOSUPERUSER NOBYPASSRLS CREATEROLE PASSWORD '${password}';
      GRANT CREATE ON DATABASE ${database} TO fixture_migrator;
      GRANT CONNECT ON DATABASE ${database} TO fixture_migrator WITH GRANT OPTION;
      GRANT USAGE, CREATE ON SCHEMA public TO fixture_migrator;
      CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
      GRANT anon, authenticated TO fixture_migrator;
      CREATE ROLE fixture_browser LOGIN NOINHERIT NOSUPERUSER NOCREATEROLE NOBYPASSRLS PASSWORD '${password}';
      GRANT anon, authenticated TO fixture_browser WITH INHERIT FALSE, SET TRUE;
      CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO fixture_migrator, authenticated;
      GRANT REFERENCES ON auth.users TO fixture_migrator;
      GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
      CREATE FUNCTION public.fixture_admin_only() RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ SELECT 1 $$;
      REVOKE ALL ON FUNCTION public.fixture_admin_only() FROM PUBLIC;
      CREATE TABLE public.fixture_marker(value uuid NOT NULL); INSERT INTO public.fixture_marker VALUES('${marker}');
      GRANT SELECT ON public.fixture_marker TO fixture_migrator;
    `,
    );
    migration = new Pool({ ...config, user: "fixture_migrator" });
    async function guard(pool: Pool, role: string, expectedMarker = marker) {
      inspect();
      const identity = (
        await pool.query(
          "SELECT current_database() db, current_user AS role, pg_catalog.host(inet_server_addr()) AS address, inet_server_port() port, shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()",
        )
      ).rows[0];
      assert.equal(identity.db, database);
      assert.equal(identity.role, role);
      assert.equal(identity.address, tcp.address);
      assert.equal(identity.port, 5432);
      assert.equal(identity.marker, expectedMarker, "wrong fixture marker; refusing mutation");
    }
    await guard(migration, "fixture_migrator");
    const capabilities = (
      await migration.query(
        "SELECT rolsuper,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=current_user",
      )
    ).rows[0];
    assert.deepEqual(capabilities, { rolsuper: false, rolcreaterole: true, rolbypassrls: false });
    runtime = new Pool({ ...config, user: "studyroom_music_runtime" });
    async function enableRuntime() {
      await guard(admin!, "postgres");
      docker(
        "exec",
        id,
        "psql",
        "-X",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        "postgres",
        "-d",
        database,
        "-c",
        `ALTER ROLE studyroom_music_runtime LOGIN PASSWORD '${password}'; GRANT SELECT ON public.fixture_marker TO studyroom_music_runtime`,
      );
      await guard(runtime!, "studyroom_music_runtime");
    }
    browser = new Pool({ ...config, user: "fixture_browser" });
    await guard(browser, "fixture_browser");
    return {
      admin,
      runtime,
      migration,
      browser,
      guard,
      enableRuntime,
      marker,
      evidence,
      async close() {
        await Promise.all([admin!.end(), runtime!.end(), migration!.end(), browser!.end()]);
        cleanup();
      },
    };
  } catch (error) {
    await Promise.all([admin?.end(), runtime?.end(), migration?.end(), browser?.end()]);
    cleanup();
    throw error;
  }
}
