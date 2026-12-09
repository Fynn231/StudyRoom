import { test } from "node:test";
import assert from "node:assert/strict";
import { builtInSteps, shareMinutes } from "../src/builtInPlan.js";

test("job applications get their own steps, including cover letters", () => {
  for (const goal of ["Job apps using my AI assistants", "Write a cover letter"])
    assert.match(builtInSteps(goal)![0].title, /roles to apply/);
  assert.match(builtInSteps("Write my history essay")![0].title, /main point/);
  const minutes = shareMinutes(builtInSteps("Internship applications")!, 28);
  assert.equal(
    minutes.reduce((a, b) => a + b, 0),
    28,
  );
});
