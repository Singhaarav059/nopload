import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const collector = fileURLToPath(new URL("./kit-ui-coverage.mjs", import.meta.url));
const registry = [
  { slug: "split-image", scope: "workflow" },
  { slug: "decrypt-file", scope: "custom-round-trip" },
  { slug: "document-editor", scope: "custom-render" },
];
function setup(t, engine) {
  const dir = mkdtempSync(join(tmpdir(), "kit-ui-coverage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (name, data) => {
    const file = join(dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(data));
  };
  put("kit-ui-" + engine + "-custom/kit-custom.json", [{ browser: engine, test: "encrypt-file → decrypt-file round trip", ok: true }]);
  put("kit-ui-" + engine + "-custom/kit-option-plan.json", registry.map(({ slug }) => ({
    slug, family: "test", fields: [{ reveal: true, witnesses: [{ mode: "sample" }] }],
  })));
  put("kit-ui-" + engine + "-custom/kit-option-workflows.json", [{ browser: engine, test: "split grid", slug: "split-image", ok: true, optionKeys: ["parts"] },
    { browser: engine, test: "phone split rows", slug: "split-image", viewport: "phone", ok: true, optionKeys: ["axis"], optionValues: { axis: "rows" } }]);
  put("kit-ui-" + engine + "-custom/screen-recording.json", [
    { browser: engine, test: "record transfer", slug: "split-image", viewport: "phone", ok: "skip", scope: "engine-limitation", detail: "no matching API" },
    { browser: engine, test: "not in this fixture", slug: "split-image", viewport: "phone", ok: "skip", detail: "arbitrary skip" },
  ]);
  put("kit-ui-" + engine + "-custom/rounded-corners.json", [
    { browser: engine, test: "rounding engine pixels", slug: "split-image", ok: true, scope: "engine-decoded-output", optionKeys: ["r"] },
    { browser: engine, test: "rounding real phone download", slug: "split-image", viewport: "phone", ok: true, scope: "browser-ui-decoded-download", optionKeys: ["which"] },
  ]);
  const shard = (part, variant, reported = variant) => {
    const p = variant === "phone" ? "-phone" : "";
    const doc = {
      shard: part + "/2", registry, browsers: [engine], interrupted: false,
      results: registry.filter((_, i) => i % 2 === part - 1).map(({ slug: test, scope }) => ({
        test, scope, browser: engine, ok: scope === "custom-round-trip" ? "skip" : true,
      })),
    };
    // Legacy desktop artifacts had no viewport field; desktop remains readable.
    if (reported !== "desktop") doc.viewport = reported;
    put("kit-ui-" + engine + p + "-" + part + "/kit-ui" + p + "-" + part + "-of-2-coverage.json", doc);
  };
  const run = (viewport = null) => {
    const reportPath = join(dir, "report.json");
    const r = spawnSync(process.execPath, [collector, dir, "2", engine, reportPath, ...(viewport ? [viewport] : [])], { encoding: "utf8" });
    return { ...r, report: r.status === 0 ? JSON.parse(readFileSync(reportPath, "utf8")) : null };
  };
  return { shard, run };
}

test("desktop artifacts and positional report path still work", (t) => {
  const { shard, run } = setup(t, "chromium");
  shard(1, "desktop");
  shard(2, "desktop");
  const r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /"viewport":"desktop".*"accounted":3.*"dedicatedRoundTrips":1/);
  assert.equal(r.report.rows.find((row) => row.slug === "split-image").focusedPasses.length, 1);
  assert.equal(r.report.rows.find((row) => row.slug === "split-image").focusedLimitations, undefined);
  assert.equal(r.report.rows.find((row) => row.slug === "decrypt-file").evidence, "dedicated-round-trip");
});

for (const engine of ["chromium", "webkit"]) test(engine + " phone evidence is separate from desktop focused passes", (t) => {
  const { shard, run } = setup(t, engine);
  shard(1, "phone");
  shard(2, "phone");
  const r = run("phone");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /"viewport":"phone".*"accounted":3.*"dedicatedRoundTrips":0.*"notExercised":1/);
  assert.equal(r.report.viewport, "phone");
  assert.deepEqual(r.report.rows.find((row) => row.slug === "split-image").focusedPasses, [{ test: "phone split rows", optionKeys: ["axis"], optionValues: { axis: "rows" } }, { test: "rounding real phone download", optionKeys: ["which"] }]);
  assert.equal(r.report.rows.find((row) => row.slug === "decrypt-file").evidence, "desktop-round-trip-not-exercised-on-phone");
  assert.deepEqual(r.report.rows.find((row) => row.slug === "split-image").focusedLimitations, [{ test: "record transfer", detail: "no matching API" }]);
  shard(2, "phone", "desktop");
  const wrong = run("phone");
  assert.notEqual(wrong.status, 0);
  assert.match(wrong.stderr, /Incomplete or unexpected shard 2/);
});
