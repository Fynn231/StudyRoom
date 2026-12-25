import { test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { createStudyServer } from "../server/app.js";
import { siteHandler } from "../server/site.js";

const origin = "https://studyroom.example.test";
function status(url: string, headers: Record<string, string>) {
  return new Promise<number | undefined>((resolve, reject) => {
    const req = request(url, { headers }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    });
    req.on("error", reject);
    req.end();
  });
}

test("hosted health checks are never refused, even when the shared per-address budget is spent", async () => {
  const config = {
    STUDY_DEPLOYMENT_MODE: "hosted",
    STUDY_PROXY_POLICY: "render",
    STUDY_PUBLIC_ORIGIN: origin,
    SUPABASE_URL: "https://auth.fixture.invalid",
    SUPABASE_ANON_KEY: "sb_publishable_healthfixture",
  };
  const previous: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(config)) {
    previous[key] = process.env[key];
    process.env[key] = value;
  }
  let app: ReturnType<typeof createStudyServer> | undefined;
  try {
    app = createStudyServer(siteHandler);
    const base = await app.listen(0);
    const headers = { Host: "internal.proxy", Origin: origin };
    // Spend the whole per-address budget on ordinary page requests.
    let refused = 0;
    for (let i = 0; i < 260; i++) if ((await status(base + "/", headers)) === 429) refused++;
    assert.ok(refused > 0, "ordinary requests are still limited");
    for (let i = 0; i < 20; i++)
      assert.equal(await status(base + "/healthz", headers), 200, "the ping always gets through");
  } finally {
    await app?.close();
    for (const key of Object.keys(config)) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
