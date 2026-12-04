// Explicit opt-in: node --import tsx --test tests/music-grant-cleanup.integration.ts
// Requires STUDYROOM_MUSIC_LOCAL_OPT_IN=disposable-only and a new absolute evidence dir.
import assert from "node:assert/strict";
import childProcess, { spawn } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import fs, { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { test } from "node:test";
import { runMusicGrantGate } from "../scripts/verify-music-grants-local.mjs";
import {
  createIdentity,
  docker,
  inspectOwned,
  cleanupOwned,
  IMAGE,
  type FixtureIdentity,
} from "../scripts/music-grant-lifecycle.mjs";
import { startMusicGrantFixture } from "./music-grant-local-fixture";
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));
async function ready(path: string) {
  for (let n = 0; n < 400; n++) {
    if (existsSync(path)) return;
    await delay(50);
  }
  assert.fail(`no fixture readiness acknowledgement: ${path}`);
}
function absent(identity: FixtureIdentity) {
  assert.equal(
    docker(
      identity,
      "container",
      "ls",
      "--all",
      "--quiet",
      "--no-trunc",
      "--filter",
      `name=^/${identity.name}$`,
    ),
    "",
  );
}

test("LOCAL grant lifecycle faults retain ownership and verify exact cleanup", async (t) => {
  assert.equal(process.env.STUDYROOM_MUSIC_LOCAL_OPT_IN, "disposable-only");
  const evidence = process.env.STUDYROOM_MUSIC_LOCAL_EVIDENCE!;
  assert.ok(evidence && isAbsolute(evidence));
  mkdirSync(evidence, { recursive: false });
  const sentinelDir = join(evidence, "untouched-sentinel");
  mkdirSync(sentinelDir);
  const sentinelIdentity = createIdentity();
  writeFileSync(join(sentinelDir, "ownership.json"), JSON.stringify(sentinelIdentity));
  process.env.STUDYROOM_MUSIC_LOCAL_EVIDENCE = sentinelDir;
  const sentinel = await startMusicGrantFixture();
  const sentinelID = inspectOwned(sentinelIdentity).Id;
  try {
    for (const mode of ["hang", "exit", "lost-run-response"] as const) {
      await t.test(mode, async () => {
        const dir = join(evidence, mode);
        const result = await runMusicGrantGate(dir, mode);
        assert.equal(result.processGroupVerifiedGone, true);
        assert.equal(result.cleanupVerified, true);
        assert.notEqual(result.exitCode, 0);
        if (mode === "hang") assert.equal(result.reason, "timeout");
        if (mode === "exit") assert.equal(result.status, 23);
        if (mode === "lost-run-response") {
          assert.equal(result.status, 1);
          const fault = json(join(dir, "fault-created.json"));
          assert.match(fault.id, /^[0-9a-f]{64}$/);
          const identity = json(join(dir, "ownership.json"));
          assert.equal(fault.container.Id, fault.id);
          assert.equal(fault.container.Image, IMAGE);
          assert.equal(fault.container.Config.Labels["avion.fixture"], identity.marker);
          assert.equal(fault.container.Config.Labels["avion.task"], identity.task);
          assert.equal(json(join(dir, "cleanup.json")).id, fault.id);
        }
        absent(json(join(dir, "ownership.json")));
        assert.equal(inspectOwned(sentinelIdentity).Id, sentinelID, "unrelated fixture untouched");
      });
    }
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      await t.test(signal, async () => {
        const dir = join(evidence, signal);
        const child = spawn(
          process.execPath,
          ["--import", "tsx", "tests/music-grant-cleanup-worker.integration.ts", "supervisor"],
          { env: { ...process.env, STUDYROOM_MUSIC_LOCAL_EVIDENCE: dir }, stdio: "inherit" },
        );
        const closed = new Promise<number | null>((r) => child.once("exit", r));
        try {
          await ready(join(dir, "fixture.json"));
          child.kill(signal);
          assert.equal(await closed, signal === "SIGTERM" ? 143 : 130);
          const result = json(join(dir, "producer-exit.json"));
          assert.equal(result.reason, signal);
          assert.equal(result.processGroupVerifiedGone, true);
          assert.equal(result.cleanupVerified, true);
          absent(json(join(dir, "ownership.json")));
          assert.equal(inspectOwned(sentinelIdentity).Id, sentinelID);
        } finally {
          child.kill("SIGKILL");
        }
      });
    }
    await t.test(
      "parent evidence failure after real spawn still drains and cleans up",
      async () => {
        const dir = join(evidence, "parent-write-failure");
        const original = fs.writeFileSync;
        let pid: number | undefined;
        fs.writeFileSync = ((...args: Parameters<typeof fs.writeFileSync>) => {
          if (String(args[0]) === join(dir, "worker-process.json")) {
            pid = JSON.parse(String(args[1])).pid;
            throw new Error("TEST ONLY controlled parent evidence-write failure");
          }
          return original(...args);
        }) as typeof fs.writeFileSync;
        syncBuiltinESMExports();
        let outcome: Awaited<ReturnType<typeof runMusicGrantGate>> | undefined;
        let thrown: unknown;
        try {
          try {
            outcome = await runMusicGrantGate(dir, "signal-hang");
          } catch (error) {
            thrown = error;
          } finally {
            fs.writeFileSync = original;
            syncBuiltinESMExports();
          }
          assert.ok(pid, "fault occurred only after an actual worker PID existed");
          // RED path: the unfixed supervisor throws, while the real orphan worker creates its DB.
          if (!outcome) await ready(join(dir, "fixture.json"));
          writeFileSync(
            join(dir, "parent-fault-observation.json"),
            JSON.stringify({
              pid,
              outcome,
              thrown: String(thrown),
              fixtureCreated: existsSync(join(dir, "fixture.json")),
            }),
          );
          assert.equal(outcome?.processGroupVerifiedGone, true);
          assert.equal(outcome?.cleanupVerified, true);
          assert.notEqual(outcome?.exitCode, 0);
          assert.match(outcome?.error ?? "", /controlled parent evidence-write failure/);
          absent(json(join(dir, "ownership.json")));
          assert.equal(inspectOwned(sentinelIdentity).Id, sentinelID);
        } finally {
          fs.writeFileSync = original;
          syncBuiltinESMExports();
          if (pid) {
            try {
              process.kill(-pid, "SIGKILL");
            } catch (error) {
              if ((error as { code?: string }).code !== "ESRCH") throw error;
            }
            let gone = false;
            for (let i = 0; i < 60; i++) {
              try {
                process.kill(-pid, 0);
              } catch (error) {
                if ((error as { code?: string }).code === "ESRCH") {
                  gone = true;
                  break;
                }
              }
              await delay(50);
            }
            assert.equal(
              gone,
              true,
              "test fallback verifies only its captured owned process group is gone",
            );
          }
          if (existsSync(join(dir, "ownership.json"))) {
            const cleanup = cleanupOwned(json(join(dir, "ownership.json")));
            writeFileSync(join(dir, "test-fallback-cleanup.json"), JSON.stringify(cleanup));
            assert.equal(cleanup.verified, true);
          }
        }
      },
    );
    await t.test("ownership mismatch refuses deletion", () => {
      const identity = createIdentity();
      let id: string | undefined;
      try {
        id = docker(
          identity,
          "run",
          "--detach",
          "--pull=never",
          "--name",
          identity.name,
          "--label",
          `avion.task=${identity.task}`,
          "--label",
          "avion.fixture=deliberate-mismatch",
          "--memory=256m",
          "--cpus=1",
          "--pids-limit=128",
          "--tmpfs",
          "/var/lib/postgresql/data:rw,noexec,nosuid,size=128m",
          "--publish",
          "127.0.0.1::5432",
          "--env",
          "POSTGRES_PASSWORD=synthetic-disposable-only",
          "--env",
          "POSTGRES_DB=synthetic_mismatch",
          IMAGE,
        );
        const result = cleanupOwned(identity);
        writeFileSync(
          join(evidence, "ownership-mismatch.json"),
          JSON.stringify({ identity, id, result }),
        );
        assert.equal(result.removed, false);
        assert.equal(result.verified, false);
        const actual = JSON.parse(docker(identity, "container", "inspect", id))[0];
        assert.equal(actual.Id, id);
        assert.equal(actual.Image, IMAGE);
        assert.equal(actual.Name, `/${identity.name}`);
        assert.equal(actual.Config.Labels["avion.fixture"], "deliberate-mismatch");
      } finally {
        if (id) {
          docker(identity, "container", "rm", "--force", id);
          absent(identity);
        }
      }
    });
    for (const fault of ["daemon", "inspection", "removal"] as const) {
      await t.test(`${fault} failure is UNVERIFIED, never removed=true`, () => {
        const original = childProcess.execFileSync;
        let removals = 0;
        childProcess.execFileSync = ((file: string, args: readonly string[], options: object) => {
          if (file === "docker") {
            if (args.includes("rm")) removals++;
            if (
              fault === "daemon" ||
              (fault === "inspection" && args.includes("container") && args.includes("inspect")) ||
              (fault === "removal" && args.includes("rm"))
            )
              throw new Error(`TEST ONLY controlled ${fault} CLI failure`);
          }
          return original(file, args, options);
        }) as typeof childProcess.execFileSync;
        syncBuiltinESMExports();
        try {
          const result = cleanupOwned(sentinelIdentity);
          writeFileSync(
            join(evidence, `${fault}-failure.json`),
            JSON.stringify({ result, removals }),
          );
          assert.equal(result.removed, false);
          assert.equal(result.verified, false);
          assert.ok(result.orphanHandle);
          assert.equal(removals, fault === "removal" ? 1 : 0);
        } finally {
          childProcess.execFileSync = original;
          syncBuiltinESMExports();
        }
        assert.equal(inspectOwned(sentinelIdentity).Id, sentinelID);
      });
    }
  } finally {
    await sentinel.close();
    absent(sentinelIdentity);
    process.env.STUDYROOM_MUSIC_LOCAL_EVIDENCE = evidence;
  }
});
