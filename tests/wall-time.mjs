import test from "node:test";
import assert from "node:assert/strict";
import { resolveWallTime } from "../src/lib/kit/lib/wall-time.ts";

const iso = (local, zone) => resolveWallTime(local, zone)?.map((d) => d.toISOString());

test("preserves the entered wall time across ordinary offset and date changes", () => {
  assert.deepEqual(iso("2026-01-01T00:15:52", "Asia/Kathmandu"), ["2025-12-31T18:30:52.000Z"]);
  assert.deepEqual(iso("2026-03-08T03:01", "America/New_York"), ["2026-03-08T07:01:00.000Z"]);
});
test("distinguishes skipped times from repeated times, including half-hour changes", () => {
  assert.deepEqual(iso("2026-03-08T02:30", "America/New_York"), []);
  assert.deepEqual(iso("2026-11-01T01:30", "America/New_York"), ["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"]);
  assert.deepEqual(iso("2026-04-05T01:45", "Australia/Lord_Howe"), ["2026-04-04T14:45:00.000Z", "2026-04-04T15:15:00.000Z"]);
  assert.deepEqual(iso("2011-12-30T08:00", "Pacific/Apia"), []);
});
test("rejects invalid dates instead of rolling into a different day", () => {
  assert.equal(resolveWallTime("2026-02-29T13:00", "UTC"), null);
  assert.equal(resolveWallTime("2026-05-01T24:00", "UTC"), null);
  assert.equal(resolveWallTime("", "UTC"), null);
  assert.throws(() => resolveWallTime("2026-01-01T12:00", "Not/A_Zone"), RangeError);
});

test("converter exposes both wall times and offsets in the result", async () => {
  const { loadLib } = await import("./lib/load.mjs");
  const { UTILITY_TOOLS } = await loadLib("kit/utilities");
  const tool = UTILITY_TOOLS.find((t) => t.slug === "timezone-converter");
  const run = (at) => tool.run({ o: { at, tz: "America/New_York", also: "UTC" } });
  assert.match((await run("2026-03-08T02:30")).error, /skipped/);
  const result = await run("2026-11-01T01:30");
  assert.deepEqual(result.table.head, ["Zone", "First occurrence", "Second occurrence"]);
  assert.match(result.table.rows[0][1], /GMT-4/);
  assert.match(result.table.rows[0][2], /GMT-5/);
  assert.match(result.note, /occurred twice/);
});
