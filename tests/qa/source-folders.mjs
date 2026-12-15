import assert from "node:assert/strict";
import { test } from "node:test";
import { unzipSync } from "fflate";
import { archiveInputs, relativeSourcePath, rememberSourcePath, sourceFolder, sourcePath } from "../../src/lib/kit/source-path.ts";
import { zipBlob } from "../../src/lib/zipstream.ts";

test("each selected or unpacked file keeps its own relative folder even when basenames match", async () => {
  const files = archiveInputs({
    "album/a/cover.png": new Uint8Array([1]),
    "album/b/cover.png": new Uint8Array([2]),
    "cover.png": new Uint8Array([3]),
  }).map(({ path, bytes }) => rememberSourcePath(new File([bytes], path.split("/").at(-1)), path));
  assert.deepEqual(files.map(sourcePath), ["album/a/cover.png", "album/b/cover.png", "cover.png"]);
  const browserFile = new File(["picked"], "logo.png");
  Object.defineProperty(browserFile, "webkitRelativePath", { value: "picked/images/logo.png" });
  assert.equal(sourceFolder(browserFile), "picked/images");
  assert.equal(sourceFolder(files[2]), undefined);
  const packaged = async (folders) => unzipSync(new Uint8Array(await (await zipBlob(files.map((file) => ({
    blob: file, name: folders && sourceFolder(file) ? `${sourceFolder(file)}/cover.webp` : "cover.webp",
  })))).arrayBuffer()));
  const tree = await packaged(true);
  assert.deepEqual(Object.keys(tree), ["album/a/cover.webp", "album/b/cover.webp", "cover.webp"]);
  assert.deepEqual(Object.values(tree).flatMap((bytes) => [...bytes]), [1, 2, 3]);
  assert.deepEqual(Object.keys(await packaged(false)), ["cover.webp", "cover-2.webp", "cover-3.webp"]);
});

test("folder names retain normal text and reject absolute, hidden, and non-relative entries", () => {
  for (const input of ["/abs/x.png", "../outside.png", "images/../x.jpg", "a//b", "D:/x", "a\\b", "__MACOSX/a", "a/.hidden", "a/x\x00.jpg"]) {
    assert.equal(relativeSourcePath(input), undefined, input);
  }
  assert.equal(relativeSourcePath("Albums/Phone photos/日本語.png"), "Albums/Phone photos/日本語.png");
  const file = rememberSourcePath(new File(["x"], "x.png"), "folder/y.png");
  assert.equal(sourcePath(file), undefined, "path must match the file it describes");
});
