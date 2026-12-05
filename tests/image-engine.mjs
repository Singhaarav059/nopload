// The image engine's pure parts, run in Node: the SSIM the "looks identical" floor and the format
// shoot-out are measured with, and the head-size check Passport Photo Maker holds a photo to.
// (The encoders and the canvas need a browser; they are covered by the QA sweep.)
//
//   node tests/image-engine.mjs
import { moduleForNode } from "./qa/lib/bundle.mjs";

const sim = await moduleForNode("src/lib/kit/lib/similar.ts", "kit-similar");
const hs = await moduleForNode("src/lib/kit/lib/headsize.ts", "kit-headsize");
let failed = 0;
const check = async (name, fn) => { try { const r = await fn(); console.log(`ok   ${name}${r ? ` — ${r}` : ""}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); } };
const ok = (c, what) => { if (!c) throw new Error(what); };

// A noisy test picture and a copy with more or less damage.
const W = 96, H = 96;
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const base = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = 128 + 90 * Math.sin(x / 6) * Math.cos(y / 9) + (rnd() - 0.5) * 30, k = (y * W + x) * 4; base[k] = base[k + 1] = base[k + 2] = v; base[k + 3] = 255; }
const noisy = (amp) => { const c = new Uint8ClampedArray(base); for (let i = 0; i < c.length; i += 4) { const d = (rnd() - 0.5) * amp; c[i] += d; c[i + 1] += d; c[i + 2] += d; } return c; };

await check("SSIM: identical is 1, damage lowers it, more damage lowers it more", () => {
  const same = sim.ssim(base, base, W, H), a = sim.ssim(base, noisy(20), W, H), b = sim.ssim(base, noisy(120), W, H);
  ok(same === 1, `identical gave ${same}`);
  ok(a < 1 && b < a, `order wrong: ${a} ${b}`);
  return `0 → ${same}, light ${a.toFixed(3)}, heavy ${b.toFixed(3)}`;
});
await check("SSIM: a picture under 8 px is still told apart from a different one", () => {
  const x = new Uint8ClampedArray(4 * 4 * 4).fill(255), y = new Uint8ClampedArray(4 * 4 * 4).fill(40);
  ok(sim.ssimAny(x, x, 4, 4) === 1, "same");
  ok(sim.ssimAny(x, y, 4, 4) < 0.5, "different");
});

// A head and shoulders: an ellipse head, a narrow neck, then wide shoulders.
const mask = (w, h, headTop, headH, headW, neckW, shoulderAt, collar = false) => {
  const m = new Uint8Array(w * h), cx = w / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let half = 0;
    if (y >= headTop && y < headTop + headH) { const t = (y - headTop - headH / 2) / (headH / 2); half = (headW / 2) * Math.sqrt(Math.max(0, 1 - t * t)); }
    else if (y >= headTop + headH && y < shoulderAt) half = neckW / 2;
    else if (y >= shoulderAt) half = Math.min(w / 2 - 2, neckW / 2 + (y - shoulderAt) * 2.2);
    if (collar && y >= headTop + headH * 0.8) half = Math.max(half, headW / 2); // a high collar hides the neck
    if (Math.abs(x - cx) <= half) m[y * w + x] = 255;
  }
  return m;
};
await check("head: crown and chin found from the neck", () => {
  const w = 200, h = 300, m = mask(w, h, 40, 120, 90, 40, 175), r = hs.headOf(m, w, h);
  ok(r && r.method === "neck", `method ${r?.method}`);
  ok(Math.abs(r.top * h - 40) < 4, `top ${r.top * h}`);
  ok(Math.abs(r.chin * h - 160) < 8, `chin ${r.chin * h}`);
  return `top ${Math.round(r.top * h)}, chin ${Math.round(r.chin * h)} (true 40 and 160)`;
});
await check("head: no neck falls back to the head's proportions", () => {
  const w = 200, h = 300, m = mask(w, h, 40, 120, 90, 40, 175, true), r = hs.headOf(m, w, h);
  ok(r && r.method === "proportion", `method ${r?.method}`);
  ok(Math.abs(r.chin * h - (40 + 90 * 1.35)) < 6, `chin ${r.chin * h}`);
});
await check("head: an empty mask gives nothing", () => { ok(hs.headOf(new Uint8Array(100 * 100), 100, 100) === null, "found one"); });

await check("rules: the offered sizes have their own head range, others the ICAO guide", () => {
  const eu = hs.ruleFor("35x45"), us = hs.ruleFor("51x51"), cn = hs.ruleFor("33x48"), ca = hs.ruleFor("50x70"), odd = hs.ruleFor("30x40");
  ok(Math.abs(eu.min - 0.7) < 1e-9 && Math.abs(eu.max - 0.8) < 1e-9, "eu");
  ok(Math.abs(us.min - 0.5) < 1e-3 && Math.abs(us.max - 0.6875) < 1e-3, "us");
  ok(cn.min < 0.6 && cn.max > 0.68, "cn");
  ok(ca.max < 0.52, "ca");
  ok(odd === hs.GENERAL_RULE, "fallback");
  ok(hs.ruleFor(" 35 x 45 mm") === eu, "tolerates spaces and mm");
});
await check("check: pass, too small, too big, cut off", () => {
  const r = hs.ruleFor("35x45");
  ok(hs.checkHead(r, 0.1, 0.86).ok, "75% should pass");
  const small = hs.checkHead(r, 0.2, 0.7); ok(!small.ok && small.low, "50% is small");
  const big = hs.checkHead(r, 0.02, 0.95); ok(!big.ok && big.high, "93% is big");
  const cut = hs.checkHead(r, -0.02, 0.74); ok(!cut.ok && !cut.inside, "above the edge");
});
await check("fit: a too-small head comes out inside the range, centred, edge never shown", () => {
  const rule = hs.ruleFor("35x45"), head = { top: 0.3, chin: 0.45, method: "neck" }; // head is 15% of a 4:5 picture
  const iw = 800, ih = 1000, pw = 413, ph = 531;
  const f = hs.fitHead(rule, head, pw, ph, iw, ih);
  const at = hs.headInPhoto(head, pw, ph, iw, ih, f.zoom, f.up), c = hs.checkHead(rule, at.top, at.chin);
  ok(c.ok, `still failing: ${JSON.stringify(c)}`);
  ok(Math.abs(c.share - 0.75) < 0.01, `share ${c.share}`);
  const h = ih * Math.max(pw / iw, ph / ih) * f.zoom, y0 = (ph - h) / 2 - f.up * ph;
  ok(y0 <= 0.5 && y0 + h >= ph - 0.5, "the picture's edge shows");
  return `zoom ${f.zoom.toFixed(2)}, up ${(f.up * 100).toFixed(1)}%, head ${(c.share * 100).toFixed(0)}% from ${(at.top * 100).toFixed(0)}%`;
});
await check("fit: a head too big zooms no further out than the picture allows", () => {
  const rule = hs.ruleFor("35x45"), head = { top: 0.05, chin: 0.95, method: "neck" };
  const f = hs.fitHead(rule, head, 413, 531, 800, 1000);
  ok(f.zoom === 1, `zoom ${f.zoom}`);
  const at = hs.headInPhoto(head, 413, 531, 800, 1000, f.zoom, f.up);
  ok(hs.checkHead(rule, at.top, at.chin).high, "should still be reported too big");
});

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log("\nall passed");
