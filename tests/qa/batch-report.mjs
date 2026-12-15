import assert from "node:assert/strict";
import { test } from "node:test";
import { moduleForNode } from "./lib/bundle.mjs";
const { batchReport } = await moduleForNode("src/lib/kit/batch-report.ts", "batch-report-node");
test("batch reports distinguish input outcome without including contents or raw errors", () => {
  const good = new File(["private photo bytes"], "same.png"),
    bad = new File(["corrupt"], "same.png"),
    later = new File(["unused"], "later.png");
  for (const [file, path] of [[good, "front/same.png"], [bad, "back/same.png"], [later, "next/later.png"]]) {
    Object.defineProperty(file, "webkitRelativePath", { value: path });
  }
  const output = { name: "same.webp", blob: new Blob(["encoded"]), original: good };
  const report = batchReport("image-compressor", [good, bad, later], [output], [{ name: bad.name, original: bad, error: "raw error /private/source" }]);
  assert.equal(report.schema, 1);
  assert.deepEqual(report.files.map((f) => [f.source, f.status]), [
    ["front/same.png", "completed"], ["back/same.png", "failed"], ["next/later.png", "unfinished"],
  ]);
  assert.deepEqual(report.files[0].outputs, [{ name: "same.webp", bytes: 7 }]);
  assert.doesNotMatch(JSON.stringify(report), /raw error|private photo bytes|\/private\/source|settings/);
});
