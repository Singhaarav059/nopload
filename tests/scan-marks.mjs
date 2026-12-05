// Clean up scans: punch holes, staples and thumb shadows at the page edges are
// found and removed without touching the text; scan to PDF's steady-page
// watcher fires once per page; a book spread is cut at its fold.
//   node tests/scan-marks.mjs
import { load, check, eq } from "./lib/load.mjs";

const results = { failed: 0 };
const test = check(results);
const { edgeMarks, inpaint, liftShadows, cleanImage } = await load("cleanscan");
const { SteadyWatch, findSpine, splitSpread, STEADY_READINGS } = await load("autoshot");
const { paperGrid } = await load("ocrprep");

const W = 800, H = 1000, PAPER = 200;
const page = () => {
  const g = { w: W, h: H, data: new Uint8Array(W * H).fill(PAPER) };
  // Rows of "text": small dark glyph boxes from 90 px in.
  for (let y = 90; y < H - 90; y += 34)
    for (let x = 90; x < W - 90; x += 22)
      if ((x * 7 + y * 3) % 5) for (let yy = 0; yy < 14; yy++) for (let xx = 0; xx < 10; xx++) g.data[(y + yy) * W + x + xx] = 40;
  return g;
};
const disc = (g, cx, cy, r, v) => {
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) g.data[y * W + x] = v;
};
const rect = (g, x0, y0, x1, y1, v) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g.data[y * W + x] = v; };
const mean = (g, x0, y0, x1, y1) => { let s = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) s += g.data[y * W + x]; return s / ((x1 - x0) * (y1 - y0)); };

await test("a clean page has no marks", () => {
  const m = edgeMarks(page(), PAPER);
  eq(JSON.stringify([m.holeCount, m.staples, m.holes, m.thumbs]), "[0,0,null,null]", "marks");
});

await test("punch holes and a staple are found; text is not", () => {
  const g = page();
  for (const cy of [250, 500, 750]) disc(g, 40, cy, 17, 30);
  rect(g, 30, 20, 62, 25, 60); // a staple in the top left corner
  const m = edgeMarks(g, PAPER);
  eq(m.holeCount, 3, "holes");
  eq(m.staples, 1, "staples");
  let hit = 0;
  for (let y = 100; y < H - 100; y++) for (let x = 100; x < W - 100; x++) hit += m.holes.data[y * W + x] ? 1 : 0;
  eq(hit, 0, "text pixels masked");
});

await test("inpaint fills a hole with paper and leaves text alone", () => {
  const g = page();
  const clean = g.data.slice();
  disc(g, 40, 500, 17, 30);
  const m = edgeMarks(g, PAPER);
  inpaint(g, m.holes.data);
  const hole = mean(g, 30, 490, 50, 510);
  if (Math.abs(hole - PAPER) > 4) throw new Error(`hole level ${hole}`);
  for (let y = 90; y < H - 90; y++) for (let x = 90; x < W - 90; x++) if (g.data[y * W + x] !== clean[y * W + x]) throw new Error("text changed");
});

await test("a thumb shadow is found and lifted, text kept", () => {
  const g = page();
  rect(g, W - 150, 400, W, 590, 140);
  for (let y = 410; y < 580; y += 34) rect(g, W - 140, y, W - 120, y + 14, 30);
  const m = edgeMarks(g, PAPER);
  if (!m.thumbs) throw new Error("no thumb found");
  const { B, max } = paperGrid(g);
  liftShadows(g, m.thumbs, B, max, PAPER);
  const lit = mean(g, W - 100, 450, W - 20, 540);
  if (lit < PAPER - 12) throw new Error(`patch still ${lit.toFixed(0)}`);
  const ink = g.data[415 * W + W - 135];
  if (ink > 100) throw new Error(`text lost (${ink})`);
});

await test("a picture at the edge is not a thumb", () => {
  const g = page();
  for (let y = 300; y < 520; y++) for (let x = 0; x < 220; x++) g.data[y * W + x] = ((x >> 5) + (y >> 5)) % 2 ? 60 : 190;
  eq(edgeMarks(g, PAPER).thumbs, null, "thumbs");
});

await test("cleanImage with marks removes a hole; without, keeps it", async () => {
  const g = page();
  disc(g, 40, 500, 17, 30);
  const rgba = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
  for (let i = 0; i < W * H; i++) { rgba.data[i * 4] = rgba.data[i * 4 + 1] = rgba.data[i * 4 + 2] = g.data[i]; rgba.data[i * 4 + 3] = 255; }
  const o = { straighten: false, whiten: false, upright: false, borders: false };
  const on = await cleanImage(rgba, { ...o, marks: true }, false);
  const off = await cleanImage(rgba, { ...o, marks: false }, false);
  const at = (c) => c.planes[0].data[500 * W + 40];
  if (at(on) < PAPER - 5) throw new Error(`marks on: ${at(on)}`);
  if (at(off) > 60) throw new Error(`marks off: ${at(off)}`);
  eq(on.marks >= 1, true, "count");
});

// ── Steady page

const quad = (dx = 0, dy = 0) => [{ x: 100 + dx, y: 100 + dy }, { x: 900 + dx, y: 100 + dy }, { x: 900 + dx, y: 700 + dy }, { x: 100 + dx, y: 700 + dy }];

await test("steady watch fires once after a held page, again only after it leaves", () => {
  const s = new SteadyWatch();
  let fires = 0;
  for (let i = 0; i < STEADY_READINGS + 6; i++) if (s.read(quad(i % 2), 1000, 800).fire) fires++;
  eq(fires, 1, "fires while held");
  eq(s.read(null, 1000, 800).fire, false, "lost");
  for (let i = 0; i < STEADY_READINGS; i++) if (s.read(quad(), 1000, 800).fire) fires++;
  eq(fires, 2, "fires for the next page");
});

await test("a moving page never fires; a small page never fires", () => {
  const s = new SteadyWatch();
  for (let i = 0; i < 30; i++) if (s.read(quad(i * 30), 2000, 800).fire) throw new Error("fired while moving");
  const t = new SteadyWatch();
  const tiny = [{ x: 10, y: 10 }, { x: 60, y: 10 }, { x: 60, y: 60 }, { x: 10, y: 60 }];
  for (let i = 0; i < 20; i++) if (t.read(tiny, 1000, 800).fire) throw new Error("fired on a tiny page");
});

await test("a page taken by hand isn't taken again by auto", () => {
  const s = new SteadyWatch();
  s.took(quad());
  for (let i = 0; i < 12; i++) if (s.read(quad(), 1000, 800).fire) throw new Error("fired again");
});

// ── Book spreads

const spread = (foldAt) => {
  const w = 1200, h = 800;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dip = Math.max(0, 1 - Math.abs(x - foldAt) / 24); // the gutter's shadow
      const v = Math.round(220 - dip * 90);
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  return { data, width: w, height: h };
};

await test("the fold is found off centre, and the spread is split there", () => {
  const r = spread(560);
  const s = findSpine(r);
  if (Math.abs(s - 560) > 6) throw new Error(`spine at ${s}`);
  const [a, b] = splitSpread(r);
  eq(a.width + b.width, 1200, "widths");
  eq(Math.abs(a.width - 560) <= 6, true, "left width");
});

await test("a single tall page is not split; no gutter splits in the middle", () => {
  eq(splitSpread({ data: new Uint8ClampedArray(600 * 800 * 4), width: 600, height: 800 }).length, 1, "tall");
  const flat = { data: new Uint8ClampedArray(1200 * 800 * 4).fill(200), width: 1200, height: 800 };
  const [a] = splitSpread(flat);
  eq(a.width, 600, "middle");
});

if (results.failed) process.exit(1);
