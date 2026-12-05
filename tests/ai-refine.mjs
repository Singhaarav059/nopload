// The cut-out refine brush, the eraser's helpers and head finding (src/lib/kit/lib/ai-engine.ts): pure pixels, no model.
import { loadLib, check, eq } from "./lib/load.mjs";

const ai = await loadLib("kit/lib/ai-engine");
const results = { failed: 0 };
const test = check(results);
const ok = (c, what) => { if (!c) throw new Error(what); };

const W = 60, H = 40;
await test("keep brush brings a spot back, erase takes it away, newest wins", () => {
  const base = new Uint8Array(W * H), keep = new Uint8Array(W * H), erase = new Uint8Array(W * H);
  base.fill(0); for (let y = 0; y < H; y++) for (let x = 30; x < W; x++) base[y * W + x] = 255;
  ai.stampBrush(keep, erase, W, H, { mode: "keep", r: 6, pts: [[10, 20], [20, 20]] });
  let a = ai.mixAlpha(base, keep, erase);
  ok(a[20 * W + 15] === 255 && a[20 * W + 45] === 255 && a[2 * W + 2] === 0, "kept area is opaque, the rest unchanged");
  ai.stampBrush(keep, erase, W, H, { mode: "erase", r: 6, pts: [[15, 20]] });
  a = ai.mixAlpha(base, keep, erase);
  eq(a[20 * W + 15], 0, "erase over keep wins");
  ok(a[20 * W + 8] === 255, "outside the erase stroke stays kept");
  ai.stampBrush(keep, erase, W, H, { mode: "erase", r: 6, pts: [[45, 20]] });
  eq(ai.mixAlpha(base, keep, erase)[20 * W + 45], 0, "erase removes the model's subject");
  return "ok";
});
await test("incremental stamping equals one pass, and scale maps the stroke", () => {
  const s = { mode: "keep", r: 5, pts: [[5, 5], [15, 10], [25, 5], [35, 12]] };
  const k1 = new Uint8Array(W * H), e1 = new Uint8Array(W * H), k2 = new Uint8Array(W * H), e2 = new Uint8Array(W * H);
  ai.stampBrush(k1, e1, W, H, s);
  for (let n = 1; n <= s.pts.length; n++) ai.stampBrush(k2, e2, W, H, { ...s, pts: s.pts.slice(0, n) }, 1, n - 1);
  eq(Buffer.compare(k1, k2), 0, "same coverage");
  const k3 = new Uint8Array(30 * 20), e3 = new Uint8Array(30 * 20);
  ai.stampBrush(k3, e3, 30, 20, s, 0.5);
  ok(k3[Math.round(5 * 0.5) * 30 + Math.round(15 * 0.5)] > 0, "half-size layer is painted at half the place");
  return "ok";
});
await test("mixAlpha with an area only touches that area", () => {
  const base = new Uint8Array(W * H).fill(100), keep = new Uint8Array(W * H).fill(255), erase = new Uint8Array(W * H), out = new Uint8Array(W * H).fill(7);
  ai.mixAlpha(base, keep, erase, out, { x: 2, y: 2, w: 3, h: 3 }, W);
  eq(out[2 * W + 2], 255, "inside"); eq(out[0], 7, "outside left alone");
  return "ok";
});
await test("maskWindow and dilate", () => {
  const m = new Uint8Array(W * H); m[10 * W + 20] = 255; m[14 * W + 26] = 255;
  eq(JSON.stringify(ai.maskWindow(m, W, H, 3)), JSON.stringify({ x: 17, y: 7, w: 13, h: 11 }), "window");
  eq(ai.maskWindow(new Uint8Array(W * H), W, H, 3), null, "empty");
  eq(JSON.stringify(ai.maskWindow(m, W, H, 500)), JSON.stringify({ x: 0, y: 0, w: W, h: H }), "clamped");
  const d = ai.dilate(m, W, H, 2);
  ok(d[10 * W + 22] && d[12 * W + 20] && !d[10 * W + 23], "grows by 2");
  return "ok";
});
await test("edgeMask crisp and grow", () => {
  const a = new Uint8Array(W * H); for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) a[y * W + x] = 255;
  const g = ai.edgeMask(a, W, H, "natural", 2);
  ok(g[15 * W + 8] === 255 && g[15 * W + 7] === 0, "grown 2");
  eq(a[15 * W + 8], 0, "input untouched");
  return "ok";
});
await test("headBoxes finds a head per person, ignores specks", () => {
  const w = 200, h = 160, m = new Uint8Array(w * h);
  const person = (cx, top) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const hd = Math.hypot(x - cx, y - (top + 8)) < 8, body = Math.abs(x - cx) < 18 && y > top + 20 && y < top + 125, neck = Math.abs(x - cx) < 3 && y >= top + 15 && y <= top + 20; if (hd || body || neck) m[y * w + x] = 255; } };
  person(50, 10); person(140, 20); m[2 * w + 2] = 255;
  const b = ai.headBoxes(m, w, h);
  eq(b.length, 2, "two heads");
  b.sort((p, q) => p.x - q.x);
  ok(b[0].x < 44 && b[0].x + b[0].w > 56 && b[0].y <= 12 && b[0].y + b[0].h < 40, `first head box ${JSON.stringify(b[0])}`);
  ok(b[1].x < 134 && b[1].x + b[1].w > 146 && b[1].y <= 22 && b[1].y + b[1].h < 50, `second head box ${JSON.stringify(b[1])}`);
  return JSON.stringify(b);
});
console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
