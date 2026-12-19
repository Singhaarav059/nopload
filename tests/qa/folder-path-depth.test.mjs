import assert from "node:assert/strict";
import test from "node:test";
import { maxFolderPathDepth } from "../../src/lib/kit/lib/folder-path-depth.ts";

test("folder report depth handles large listings without spreading entries on the call stack", () => {
  assert.equal(maxFolderPathDepth([]), 0);
  assert.equal(maxFolderPathDepth([{path: "file"}, {path: "root/sub/file"}]), 2);
  const entries = Array.from({ length: 150_000 }, (_, index) => ({ path: "root/file-" + index }));
  entries[149_999] = { path: "root/sub/nested/file" };
  assert.equal(maxFolderPathDepth(entries), 3);
});
