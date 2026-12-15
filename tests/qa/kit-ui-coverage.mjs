// Merge the local-origin Kit UI shards without treating marks, skips or
// duplicate rows as browser coverage. No dependencies or second build needed.
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [dir = "kit-evidence", count = "4", engine = "chromium"] = process.argv.slice(2);
if (!["chromium", "webkit"].includes(engine)) throw new Error("Unknown Kit browser");
const shardCount = Number(count);
if (!Number.isInteger(shardCount) || shardCount < 1 || shardCount > 64) throw new Error("Invalid Kit shard count");
const read = (...segments) => JSON.parse(readFileSync(join(dir, ...segments), "utf8"));
const checks = { workflows: 0, customScreens: 0, dedicatedRoundTrips: 0, environmentLimited: 0 };
const custom = read(`kit-ui-${engine}-custom`, "kit-custom.json");
const hasRoundTrip = custom.some((r) => r.browser === engine && r.test === "encrypt-file → decrypt-file round trip" && r.ok === true);
let registry;
for (let i = 1; i <= shardCount; i++) {
  const doc = read(`kit-ui-${engine}-${i}`, `kit-ui${shardCount === 1 ? "" : `-${i}-of-${shardCount}`}-coverage.json`);
  if (doc.shard !== i + "/" + shardCount || doc.interrupted || doc.browsers.join(",") !== engine) throw new Error("Incomplete or unexpected shard " + i);
  if (!registry) {
    registry = doc.registry;
    if (!registry.length || new Set(registry.map((r) => r.slug)).size !== registry.length) throw new Error("Empty or duplicate Kit registry");
  } else if (JSON.stringify(registry) !== JSON.stringify(doc.registry)) {
    throw new Error("Shard " + i + " used a different Kit registry");
  }
  const expected = new Map(registry.filter((_, index) => index % shardCount === i - 1).map((t) => [t.slug, t.scope]));
  for (const result of doc.results) {
    const scope = expected.get(result.test);
    if (!scope || result.browser !== engine) throw new Error("Duplicate or unexpected result: " + result.test);
    expected.delete(result.test);
    if (scope === "custom-round-trip" && result.test === "decrypt-file" && result.scope === scope && result.ok === "skip" && hasRoundTrip) {
      checks.dedicatedRoundTrips++;
    } else if (scope === "custom-render" && result.ok === true && result.scope === scope) {
      checks.customScreens++;
    } else if (scope === "workflow" && result.ok === "skip" && engine === "webkit" && result.test === "video-speed-changer" && result.scope === "engine-limitation" && /can't record video \(MediaRecorder\)/.test(result.detail)) {
      checks.environmentLimited++;
    } else if (scope === "workflow" && result.ok === true) {
      checks.workflows++;
    } else {
      throw new Error("Unverified " + scope + " " + result.test + ": " + result.detail);
    }
  }
  if (expected.size) throw new Error("Missing " + expected.size + " Kit results in shard " + i + ": " + [...expected.keys()].slice(0, 8).join(", "));
}
const total = Object.values(checks).reduce((a, b) => a + b, 0);
console.log("KIT_COVERAGE " + JSON.stringify({ browser: engine, accounted: total, registry: registry.length, ...checks }));
