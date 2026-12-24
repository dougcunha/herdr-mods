import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

test("mods-hub has the same helper client", () => {
  const root = path.resolve(import.meta.dirname, "../.."), read = (f) => fs.readFileSync(path.join(root, f), "utf8").replace(/\r/g, "");
  assert.equal(read("mods-hub-app/mods/mods-hub/helper-client.js"), read("db-client-app/mods/db-client/helper-client.js"));
});
