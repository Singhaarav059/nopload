import assert from "node:assert/strict";
import test from "node:test";
import { comparePixels } from "../src/lib/kit/lib/image-diff.ts";
import { editTimestamp } from "../src/lib/kit/lib/timestamps.ts";

test("edit points accept fractions and minute or hour timestamps", () => {
  assert.equal(editTimestamp("12.5"), 12.5);
  assert.equal(editTimestamp(" 0:12.5 "), 12.5);
  assert.equal(editTimestamp("1:02:03.5"), 3723.5);
});

test("a time field never guesses at partial, negative, or malformed text", () => {
  for (const bad of ["banana", "1xyz", "1:", ":30", "-3", "1:60", "1:60:00", "1:02:03:04", "1e2", "1.5:00"]) {
    assert.equal(editTimestamp(bad), null, bad);
  }
});

test("a visible threshold doesn't turn different pixels into identical pixels", () => {
  const first = new Uint8ClampedArray([20, 40, 60, 255]);
  const second = new Uint8ClampedArray([21, 40, 60, 255]);
  const extent = { width: 1, height: 1 };
  assert.deepEqual(comparePixels(first, second, 1, extent, extent, 16), {
    changed: 1, highlighted: 0, rgbSquaredError: 1,
  });
});

test("different image footprints count even when all their pixels are transparent", () => {
  const transparent = new Uint8ClampedArray(8);
  assert.deepEqual(comparePixels(transparent, transparent, 2, { width: 1, height: 1 }, { width: 2, height: 1 }, 16), {
    changed: 1, highlighted: 1, rgbSquaredError: 0,
  });
});
