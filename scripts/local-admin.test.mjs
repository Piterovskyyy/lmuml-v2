import assert from "node:assert/strict";
import { test } from "node:test";
import { adminPasswordHash } from "./local-admin.mjs";

test("the hash has the format that the backend accepts", () => {
  // The same invented password, salt and result as in AdminSecurityTest.
  assert.equal(
    adminPasswordHash("only-a-synthetic-test-password", Buffer.alloc(16, "z")),
    "7a".repeat(16) + "4ce8e3140c2da1d02f60be6c26d607c6eda675a1b1a19e0b4f4f4ac963ba9dc4",
  );
  assert.match(adminPasswordHash("another-invented-password"), /^[0-9a-f]{96}$/);
});
