// QR Code Generator: the art QR (photo halftone) still scans, at small, medium
// and large sizes and after a blur, with jsQR as the scanner.
//
//   node tests/qr-art.mjs
import jsQR from "jsqr";
import { loadLib, check, eq } from "./lib/load.mjs";

const { qrArtCells, qrMatrix } = await loadLib("kit/lib/qr");
const results = { failed: 0 };
const test = check(results);

// Grey pixels for a grid of 0/1 cells, `px` pixels each, with a quiet zone of `q` cells.
function raster(rows, px, q) {
  const N = rows.length, W = (N + 2 * q) * px, d = new Uint8ClampedArray(W * W * 4).fill(255);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (rows[y][x]) for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) { const o = (((y + q) * px + j) * W + (x + q) * px + i) * 4; d[o] = d[o + 1] = d[o + 2] = 0; }
  return { d, W };
}
function blur(img, r) {
  const { d, W } = img, o = new Uint8ClampedArray(d.length);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    let s = 0, c = 0;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const xx = x + i, yy = y + j; if (xx >= 0 && yy >= 0 && xx < W && yy < W) { s += d[(yy * W + xx) * 4]; c++; } }
    const v = s / c, k = (y * W + x) * 4; o[k] = o[k + 1] = o[k + 2] = v; o[k + 3] = 255;
  }
  return { d: o, W };
}
const scan = (img) => jsQR(img.d, img.W, img.W)?.data ?? null;
// A photo: a bright blob, a ramp and ripples, so every tone shows up.
const photo = (u, v) => 255 * Math.max(0, Math.min(1, 0.5 + 0.5 * Math.sin(u * 9) * Math.cos(v * 7) + 0.4 * Math.exp(-(((u - 0.6) ** 2 + (v - 0.4) ** 2) * 14)) - 0.3 * u));
const rows = (cells) => cells.map((r) => Array.from(r));

const URLS = ["https://allkit.site", "https://allkit.site/tools/pdf-merge?ref=qr-art-test&x=1234567890"];
for (const text of URLS) {
  await test(`art QR scans: ${text.length} characters`, async () => {
    const { cells, modules } = qrArtCells(text, { lum: photo });
    eq(cells.length, modules * 4, "four cells per module");
    for (const px of [2, 3, 5]) eq(scan(raster(rows(cells), px, 12)), text, `${px}px per cell`);
    eq(scan(blur(raster(rows(cells), 8, 12), 2)), text, "after a blur (a quarter of a cell)");
  });
}
await test("the photo shows: dark cells follow the photo's tones", async () => {
  const { cells } = qrArtCells("https://allkit.site", { lum: photo });
  const dark = rows(cells).flat().reduce((a, b) => a + b, 0) / (cells.length ** 2);
  eq(dark > 0.25 && dark < 0.75, true, `dark share ${dark.toFixed(2)}`);
  const { cells: plain } = qrArtCells("https://allkit.site", { lum: () => 255 });
  eq(rows(plain).flat().reduce((a, b) => a + b, 0) / (plain.length ** 2) < dark, true, "a white photo gives lighter art");
});
await test("a plain code is unchanged by the refactor", async () => {
  const m = qrMatrix("hello");
  eq(m.length, 21, "version 1");
  eq(scan(raster(m, 4, 4)), "hello", "scans");
});

console.log(results.failed ? `\n${results.failed} failed` : "\nall passed");
process.exit(results.failed ? 1 : 0);
