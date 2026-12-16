// A warm catalog must not freeze the date-time defaults at module load.
import { mock } from "node:test";
import assert from "node:assert/strict";
import { moduleForNode } from "./lib/bundle.mjs";

const started = new Date("2026-12-15T10:00:00Z");
const later = new Date("2026-12-15T10:24:00Z");
const localTime = (d) => d.toLocaleString("sv-SE", { hour12: false }).replace(" ", "T").slice(0, 16);
mock.timers.enable({ apis: ["Date"], now: started });
try {
  const { UTILITY_TOOLS } = await moduleForNode("src/lib/kit/utilities.ts", "clock-defaults");
  const option = (slug, key) => UTILITY_TOOLS.find((t) => t.slug === slug).opts.find((o) => o.key === key);
  const iso = option("iso-8601-formatter", "at");
  const zone = option("timezone-converter", "at");
  const relative = option("relative-time", "from");
  assert.equal(iso.default, localTime(started));
  assert.equal(zone.default, "2026-12-15T15:30");
  mock.timers.setTime(later.valueOf());
  assert.equal(iso.default, localTime(later));
  assert.equal(relative.default, localTime(later));
  assert.equal(zone.default, "2026-12-15T15:54");
} finally {
  mock.timers.reset();
}
console.log("PASS: date-time defaults advance even when the catalogue stays loaded");
