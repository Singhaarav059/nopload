// "Flatten the curve" (src/lib/pdf/autoshot.ts): a synthetic book page whose
// text lines sag towards the gutter is straightened.
//
//   node tests/autoshot-curve.mjs
import { load } from "./lib/load.mjs";
const { curveShifts, flattenCurve, splitFlat, joinPages } = await load("autoshot");
const { sheetPlan } = await load("sheetplan");

let failed = 0;
const test = (name, fn) => {
  try { const n = fn(); console.log(`ok   ${name}${n ? ` (${n})` : ""}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
};

const W = 400, H = 560, LINE = 28;
// Ruled text lines of word-like dashes; the line at a column is moved down by sag(distance from the fold).
const page = (sag, gutter) => {
  const data = new Uint8ClampedArray(W * H * 4).fill(240);
  for (let x = 0; x < W; x++) {
    const d = gutter === "right" ? W - x : x;
    const off = Math.round(sag(d));
    for (let y0 = 60; y0 < H - 60; y0 += LINE) {
      if (x % 14 > 10) continue;
      for (let t = 0; t < 4; t++) { const y = y0 + t + off; if (y >= 0 && y < H) { const i = (y * W + x) * 4; data[i] = data[i + 1] = data[i + 2] = 30; } }
    }
  }
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { data, width: W, height: H };
};
// Up to 12px down, over the last 35% towards the fold.
const sagOf = (d) => (d < 140 ? 12 * Math.pow(1 - d / 140, 2) : 0);
// Where the lines sit at column x, as a phase of the line spacing (circular, so any line counts).
const phase = (r, x) => {
  let c = 0, sn = 0;
  for (let y = 0; y < r.height; y++) if (r.data[(y * r.width + x) * 4] < 100) { const a = (2 * Math.PI * y) / LINE; c += Math.cos(a); sn += Math.sin(a); }
  return Math.atan2(sn, c) * LINE / (2 * Math.PI);
};
const onDash = (x) => x - (x % 14) + 2;
const wrap = (d) => ((d + LINE / 2 + LINE * 10) % LINE) - LINE / 2;
// Worst offset (px) of the lines at the given columns from where they sit in the flat part.
const spread = (r, xs) => {
  const ref = phase(r, onDash(200));
  return Math.max(...xs.map((x) => Math.abs(wrap(phase(r, onDash(x)) - ref))));
};

for (const gutter of ["right", "left"]) {
  test(`sagging lines get straight (fold on the ${gutter})`, () => {
    const p = page(sagOf, gutter);
    const xs = gutter === "right" ? [300, 340, 370, 385] : [15, 30, 60, 100];
    const before = spread(p, xs);
    const after = spread(flattenCurve(p, gutter), xs);
    if (!(before > 6)) throw new Error(`test image not curved enough: ${before}`);
    if (!(after <= before * 0.3)) throw new Error(`before ${before.toFixed(1)}px, after ${after.toFixed(1)}px`);
    return `${before.toFixed(1)}px to ${after.toFixed(1)}px`;
  });
}
test("a flat page comes back untouched", () => {
  const p = page(() => 0, "right");
  if (flattenCurve(p, "right") !== p) throw new Error("changed a flat page");
});
test("a page with no text is left alone", () => {
  const p = { data: new Uint8ClampedArray(W * H * 4).fill(240), width: W, height: H };
  if (curveShifts(p, "left") !== null) throw new Error("found a curve in blank paper");
});
test("a spread is split and both halves straightened", () => {
  const out = splitFlat(joinPages([page(sagOf, "right"), page(sagOf, "left")]));
  if (out.length !== 2) throw new Error(`${out.length} pages`);
  const a = spread(out[0], [300, 370]), b = spread(out[1], [15, 60]);
  if (a > 5 || b > 5) throw new Error(`left ${a.toFixed(1)}px, right ${b.toFixed(1)}px`);
  return `${a.toFixed(1)}px, ${b.toFixed(1)}px`;
});

// The organize board's sheet preview.
test("booklet of 8: which pages share a sheet", () => {
  const s = sheetPlan(8, "booklet").map((x) => `${x.sheet}${x.side[0]}:${x.cells.map((c) => c ?? "-").join(",")}`).join(" ");
  if (s !== "1f:8,1 1b:2,7 2f:6,3 2b:4,5") throw new Error(s);
});
test("booklet of 5 pads with blanks; right binding swaps", () => {
  const s = sheetPlan(5, "booklet", "right").map((x) => x.cells.map((c) => c ?? "-").join(",")).join(" ");
  if (s !== "1,- -,2 3,- 5,4") throw new Error(s);
});
test("4 per sheet groups in reading order", () => {
  const s = sheetPlan(6, "4up").map((x) => x.cells.map((c) => c ?? "-").join(",")).join(" ");
  if (s !== "1,2,3,4 5,6,-,-") throw new Error(s);
});
process.exit(failed ? 1 : 0);
