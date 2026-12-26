// Shop barcodes out of focus (src/lib/kit/lib/ean.ts readBlurred), as Safari and Firefox read them:
// blurred, noisy, shaded and upside down they read right or not at all, and pictures without one give nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { moduleForNode } from "./qa/lib/bundle.mjs";
const { decodeBarcode1d } = await moduleForNode("src/lib/kit/lib/barcode1d.ts", "barcode-blur");
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((s) => [...s].map((c) => (c === "0" ? "1" : "0")).join("")), G = R.map((s) => [...s].reverse().join(""));
const FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff), gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const check = (d) => (10 - ([...d].reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0) % 10)) % 10;
const ean13 = () => { const d = Array.from({ length: 12 }, () => Math.floor(rnd() * 10)); return [...d, check(d)]; };
const bits = (d) => "101" + d.slice(1, 7).map((x, i) => (FIRST[d[0]][i] === "L" ? L : G)[x]).join("") + "01010" + d.slice(7).map((x) => R[x]).join("") + "101";
// The code as a photo: `unit` px a module, blurred by `sigma` px, noise of `noise` levels a pixel, light falling off to one side.
function photo(b, { unit, sigma, noise, flip }) {
  const w = Math.round((b.length + 30) * unit), h = 60, row = new Float32Array(w), fine = 8, sub = new Float32Array(w * fine);
  for (let i = 0; i < sub.length; i++) { const m = Math.floor(i / fine / unit) - 15; sub[i] = b[flip ? b.length - 1 - m : m] === "1" ? 1 : 0; }
  const reach = Math.ceil(3 * sigma * fine) + fine;
  for (let x = 0; x < w; x++) { let v = 0, n = 0; for (let i = Math.max(0, x * fine - reach); i < Math.min(sub.length, (x + 1) * fine + reach); i++) { const d = ((i + 0.5) / fine - x - 0.5) / Math.max(0.2, sigma), g = Math.exp(-0.5 * d * d); v += g * sub[i]; n += g; } row[x] = v / n; }
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = (y * w + x) * 4, v = (235 - (35 * x) / w) * (1 - 0.88 * row[x]) + noise * gauss(); px[p] = px[p + 1] = px[p + 2] = v; px[p + 3] = 255; }
  return [px, w, h];
}
test("blurred EAN-13 and UPC-A: read right, never wrong", () => {
  const rows = [];
  for (const [blur, least] of [[0.5, 0.95], [0.7, 0.9], [0.9, 0]]) {
    let right = 0, n = 0;
    for (let i = 0; i < 60; i++) {
      const d = ean13(); if (i % 5 === 0) { d[0] = 0; d[12] = check(d.slice(0, 12)); }
      const unit = 1.8 + rnd() * 1.6, got = decodeBarcode1d(...photo(bits(d), { unit, sigma: blur * unit, noise: 3, flip: i % 3 === 0 }));
      const want = d.join("").replace(/^0/, "");
      n++; if (got) { assert.equal(got.value, want, `blur ${blur}, ${unit.toFixed(2)} px: read ${got.value} for ${want}`); right++; }
    }
    rows.push(`${blur} modules: ${right}/${n}`);
    assert.ok(right >= least * n, rows.join(", "));
  }
  console.log("      " + rows.join(", "));
});
test("no shop code there: nothing is reported", () => {
  const W = 1000, H = 300;
  let t = 0;
  for (let i = 0; i < 150; i++) {
    let img;
    if (i % 3 === 0) { // random bars, blurred, as wide as a code
      const b = "1" + Array.from({ length: 93 }, () => (rnd() < 0.5 ? "1" : "0")).join("") + "1"; const unit = 1.8 + rnd() * 2;
      img = photo(b, { unit, sigma: (0.3 + rnd() * 0.6) * unit, noise: 3 });
    } else { // lines of text-like dashes, or soft noise
      const px = new Uint8ClampedArray(W * H * 4).fill(255);
      for (let k = 0; k < 260; k++) { const x0 = Math.floor(rnd() * W), y0 = Math.floor(rnd() * H), ww = 2 + Math.floor(rnd() * (i % 3 === 1 ? 9 : 60)), hh = 4 + Math.floor(rnd() * 40), v = rnd() * 160; for (let y = y0; y < Math.min(H, y0 + hh); y++) for (let x = x0; x < Math.min(W, x0 + ww); x++) { const p = (y * W + x) * 4; px[p] = px[p + 1] = px[p + 2] = v; } }
      img = [px, W, H];
    }
    const s = performance.now(), got = decodeBarcode1d(...img); t = Math.max(t, performance.now() - s);
    assert.ok(!got || !/ean|upc_a/.test(got.format), `picture ${i}: read ${got?.format} ${got?.value}`);
  }
  console.log(`      slowest picture ${Math.round(t)} ms`);
});
