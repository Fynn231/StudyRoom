// Explicit opt-in LOCAL gate. No database inputs, URLs, env credentials or hosted targets.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, openSync, closeSync, existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createIdentity, cleanupOwned } from "./music-grant-lifecycle.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

// Only fixed local fault workers are injectable; CLI exposes no fault/exec/environment targets.
export async function runMusicGrantGate(evidence, fault) {
  assert.ok(isAbsolute(evidence));
  assert.ok(
    fault === undefined || ["hang", "signal-hang", "exit", "lost-run-response"].includes(fault),
  );
  mkdirSync(evidence, { recursive: false });
  const identity = createIdentity();
  writeFileSync(join(evidence, "ownership.json"), JSON.stringify(identity, null, 2), {
    flag: "wx",
  });
  writeFileSync(
    join(evidence, "parent-cleanup.json"),
    JSON.stringify(
      {
        removed: false,
        verified: false,
        state: "pending; interruption or missing final record is UNVERIFIED",
        orphanHandle: identity,
      },
      null,
      2,
    ),
    { flag: "wx" },
  );
  const paths = [
    "server/musicGrantStore.ts",
    "server/rememberedSpotify.ts",
    "server/musicGrantCrypto.ts",
    "docs/sql/spotify-music-grants.sql",
    "tests/music-grant-db.integration.ts",
    "tests/music-grant-local-fixture.ts",
    "scripts/verify-music-grants-local.mjs",
    "scripts/music-grant-lifecycle.mjs",
    "scripts/music-grant-lifecycle.d.mts",
    "scripts/verify-music-grants-local.d.mts",
    "tests/music-grant-cleanup.integration.ts",
    "tests/music-grant-cleanup-worker.integration.ts",
  ];
  writeFileSync(
    join(evidence, "source-hashes.json"),
    JSON.stringify(
      Object.fromEntries(
        paths.map((p) => [
          p,
          createHash("sha256")
            .update(readFileSync(join(root, p)))
            .digest("hex"),
        ]),
      ),
      null,
      2,
    ),
  );
  const log = openSync(join(evidence, "native.log"), "wx");
  let child;
  let reason;
  let killTimer;
  let groupError;
  const killGroup = (signal) => {
    if (!child?.pid) return;
    try {
      process.kill(-child.pid, signal);
    } catch (e) {
      if (e.code !== "ESRCH") groupError = String(e);
    }
  };
  const stop = (why) => {
    reason ??= why;
    killGroup("SIGTERM");
    killTimer ??= setTimeout(() => killGroup("SIGKILL"), 1000);
  };
  const interrupt = () => stop("SIGINT");
  const terminate = () => stop("SIGTERM");
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", terminate);
  let result;
  let completed;
  let deadline;
  let readiness;
  const evidenceErrors = [];
  const record = (name, value) => {
    try {
      writeFileSync(join(evidence, name), JSON.stringify(value, null, 2));
    } catch (error) {
      evidenceErrors.push(`${name}: ${String(error)}`);
    }
  };
  try {
    try {
      child = spawn(
        process.execPath,
        fault
          ? ["--import", "tsx", "tests/music-grant-cleanup-worker.integration.ts", fault]
          : [
              "--import",
              "tsx",
              "--test",
              "--test-concurrency=1",
              "tests/music-grant-db.integration.ts",
            ],
        {
          cwd: root,
          detached: true,
          env: {
            ...process.env,
            STUDYROOM_MUSIC_LOCAL_OPT_IN: "disposable-only",
            STUDYROOM_MUSIC_LOCAL_EVIDENCE: evidence,
          },
          stdio: ["ignore", log, log],
        },
      );
      // Install completion/error ownership before any fallible evidence write.
      completed = new Promise((done) => {
        child.once("error", (e) => done({ status: null, signal: null, error: String(e) }));
        child.once("close", (status, signal) => done({ status, signal }));
      });
      writeFileSync(
        join(evidence, "worker-process.json"),
        JSON.stringify({ pid: child.pid, processGroup: child.pid, detached: true }, null, 2),
      );
      deadline = setTimeout(() => stop("timeout"), 180000);
      // Short test-local deadline begins only after the actual database fixture is ready.
      if (fault === "hang")
        readiness = setInterval(() => {
          if (existsSync(join(evidence, "fixture.json"))) {
            clearInterval(readiness);
            stop("timeout");
          }
        }, 50);
      result = await completed;
    } catch (error) {
      // Resource cleanup must not depend on successful metadata persistence.
      const parentError = String(error);
      stop("parent-error");
      const childResult = completed ? await completed : { status: null, signal: null };
      result = { ...childResult, error: parentError };
    }
    clearTimeout(deadline);
    clearInterval(readiness);
    // The test child can exit while its native workers or Docker CLI descendants are alive.
    // Do not inspect/delete until this exclusively created process group is gone.
    let terminationError;
    if (child?.pid) {
      killGroup("SIGTERM");
      for (let n = 0; n < 60; n++) {
        try {
          process.kill(-child.pid, 0);
        } catch (e) {
          if (e.code === "ESRCH") break;
          groupError = String(e);
        }
        if (n === 10) killGroup("SIGKILL");
        await delay(50);
      }
      terminationError = groupError;
      try {
        process.kill(-child.pid, 0);
        groupError ??= "owned worker process group still exists";
      } catch (e) {
        // macOS can report transient EPERM while a dying group is being reaped.
        // Only this final successful absence proof supersedes an earlier signal error.
        groupError = e.code === "ESRCH" ? undefined : String(e);
      }
    }
    if (terminationError)
      record("group-termination-error.json", {
        error: terminationError,
        finalAbsenceVerified: !groupError,
      });
    const cleanup = groupError
      ? { removed: false, verified: false, error: groupError, orphanHandle: identity }
      : cleanupOwned(identity);
    record("parent-cleanup.json", cleanup);
    const exit = {
      ...result,
      reason,
      processGroupVerifiedGone: !groupError,
      cleanupVerified: cleanup.verified,
      exitCode: !cleanup.verified
        ? 1
        : reason === "SIGINT"
          ? 130
          : reason === "SIGTERM"
            ? 143
            : reason
              ? 1
              : (result.status ?? 1),
    };
    if (evidenceErrors.length) {
      exit.evidenceErrors = [...evidenceErrors];
      exit.exitCode = 1;
    }
    record("producer-exit.json", exit);
    if (evidenceErrors.length) {
      exit.evidenceErrors = [...evidenceErrors];
      exit.exitCode = 1;
    }
    return exit;
  } finally {
    clearTimeout(deadline);
    clearTimeout(killTimer);
    clearInterval(readiness);
    closeSync(log);
    process.removeListener("SIGINT", interrupt);
    process.removeListener("SIGTERM", terminate);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--evidence-dir" || !isAbsolute(args[1])) {
    console.error(
      "Usage: npm run verify:music-grants:local -- --evidence-dir /absolute/new-evidence-directory",
    );
    process.exitCode = 2;
  } else {
    try {
      const result = await runMusicGrantGate(args[1]);
      process.stdout.write(readFileSync(join(args[1], "native.log"), "utf8"));
      console.log(JSON.stringify(result));
      process.exitCode = result.exitCode;
    } catch (error) {
      console.error(error);
      process.exitCode = 1;
    }
  }
}
