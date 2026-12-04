// Fixed local fault worker, launched only by the opt-in lifecycle regression.
import childProcess, { spawn } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

assert.equal(process.env.STUDYROOM_MUSIC_LOCAL_OPT_IN, "disposable-only");
const mode = process.argv[2];
assert.ok(["hang", "signal-hang", "exit", "lost-run-response", "supervisor"].includes(mode));
if (mode === "supervisor") {
  const { runMusicGrantGate } = await import("../scripts/verify-music-grants-local.mjs");
  const result = await runMusicGrantGate(
    process.env.STUDYROOM_MUSIC_LOCAL_EVIDENCE!,
    "signal-hang",
  );
  process.exitCode = result.exitCode;
} else {
  if (mode === "lost-run-response") {
    const original = childProcess.execFileSync;
    childProcess.execFileSync = ((file: string, args: readonly string[], options: object) => {
      const result = original(file, args, options);
      if (file === "docker" && args.includes("run")) {
        // Actual daemon creation succeeded; caller deliberately never receives the ID.
        const id = result.toString().trim();
        const container = JSON.parse(
          original(
            file,
            [...args.slice(0, args.indexOf("run")), "container", "inspect", id],
            options,
          ).toString(),
        )[0];
        writeFileSync(
          join(process.env.STUDYROOM_MUSIC_LOCAL_EVIDENCE!, "fault-created.json"),
          JSON.stringify({
            id,
            container,
            fault: "controlled lost docker-run response after actual creation",
          }),
        );
        throw new Error("TEST ONLY: lost docker-run response after actual daemon creation");
      }
      return result;
    }) as typeof childProcess.execFileSync;
    syncBuiltinESMExports();
  }
  const { startMusicGrantFixture } = await import("./music-grant-local-fixture");
  await startMusicGrantFixture();
  if (mode === "exit") {
    // Descendant deliberately outlives its producer unless the supervisor drains its group.
    const descendant = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
      stdio: "ignore",
    });
    writeFileSync(
      join(process.env.STUDYROOM_MUSIC_LOCAL_EVIDENCE!, "descendant.json"),
      JSON.stringify({ pid: descendant.pid }),
    );
    process.exit(23);
  }
  setInterval(() => {}, 1000);
}
