import assert from "node:assert/strict";
import { test } from "node:test";
import { driveProblem } from "./drive.ts";

test("a full Google account is explained; other errors keep their details", () => {
  const full = JSON.stringify({ error: { code: 403, errors: [{ domain: "usageLimits", reason: "storageQuotaExceeded" }] } });
  assert.match(driveProblem(403, full), /storage is full/);
  assert.doesNotMatch(driveProblem(403, full), /[{}]/);
  // deleting a file that is already gone relies on the number being there
  assert.match(driveProblem(404, "gone"), / 404/);
});
