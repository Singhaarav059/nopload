// A warm catalog must not freeze the date-time defaults at module load.
import { mock } from "node:test";
import assert from "node:assert/strict";
import { moduleForNode } from "./lib/bundle.mjs";

const started = new Date("2026-12-15T10:00:00Z");
const later = new Date("2026-12-15T10:24:00Z");
const localTime = (d) => d.toLocaleString("sv-SE", { hour12: false }).replace(" ", "T").slice(0, 16);
mock.timers.enable({ apis: ["Date"], now: started });
// Deliberately use the legacy ICU spelling, even on hosts that ship both names.
const tzs = mock.method(Intl, "supportedValuesOf", (key) => {
  assert.equal(key, "timeZone");
  return ["America/New_York", "Asia/Calcutta"];
});
try {
  const { UTILITY_TOOLS } = await moduleForNode("src/lib/kit/utilities.ts", "clock-defaults");
  const option = (slug, key) => UTILITY_TOOLS.find((t) => t.slug === slug).opts.find((o) => o.key === key);
  const iso = option("iso-8601-formatter", "at");
  const zone = option("timezone-converter", "at");
  const relative = option("relative-time", "from");
  const from = option("timezone-converter", "tz");
  const values = from.choices.map((value) => Array.isArray(value) ? value[0] : value);
  assert.ok(values.includes(from.default), "the time zone dropdown shows its actual default");
  assert.deepEqual(values, ["UTC", "Asia/Kolkata", "America/New_York"]);
  assert.equal(iso.default, localTime(started));
  assert.equal(zone.default, "2026-12-15T15:30");
  mock.timers.setTime(later.valueOf());
  assert.equal(iso.default, localTime(later));
  assert.equal(relative.default, localTime(later));
  assert.equal(zone.default, "2026-12-15T15:54");
} finally {
  tzs.mock.restore();
  mock.timers.reset();
}
console.log("PASS: date-time defaults advance even when the catalogue stays loaded");
