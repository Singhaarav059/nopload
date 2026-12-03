// The shop-barcode reader the QR scanner falls back to where BarcodeDetector
// is missing (src/lib/kit/lib/ean.ts). Each picture is synthetic: a code drawn
// from the standard's bit tables (not the reader's width tables) at an odd
// module width, blurred, with noise and a lighting gradient.
//
//   node tests/ean.mjs
import { decodeShopBarcode } from "../src/lib/kit/lib/ean.ts";

let failed = 0;
const test = (name, fn) => {
  try {
    const note = fn();
    console.log(`ok   ${name}${note ? ` (${note})` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message}`);
  }
};
const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };

// GS1 General Specifications, the L (odd), G (even) and R bit patterns.
const Lb = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const Gb = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const Rb = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

function bits(code) {
  const d = [...code].map(Number);
  if (d.length === 8) return "101" + d.slice(0, 4).map((x) => Lb[x]).join("") + "01010" + d.slice(4).map((x) => Rb[x]).join("") + "101";
  const p = FIRST[d[0]];
  return "101" + d.slice(1, 7).map((x, i) => (p[i] === "L" ? Lb : Gb)[x]).join("") + "01010" + d.slice(7).map((x) => Rb[x]).join("") + "101";
}

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

// A w × h RGBA picture of the code, `module` pixels per module, starting at x0.
function picture(code, { module = 2.6, w = 400, h = 160, flip = false, noise = 18, blur = 1 } = {}) {
  const b = bits(code), x0 = Math.round((w - b.length * module) / 2);
  const row = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    // Coverage of this pixel by dark modules (anti-aliased edges).
    let dark = 0;
    for (let s = 0; s < 4; s++) {
      const m = Math.floor((x + (s + 0.5) / 4 - x0) / module);
      if (m >= 0 && m < b.length && b[m] === "1") dark += 0.25;
    }
    row[x] = 235 - dark * 205;
  }
  const blurred = row.map((_, x) => { let s = 0, n = 0; for (let k = -blur; k <= blur; k++) { const v = row[Math.min(w - 1, Math.max(0, x + k))]; s += v; n++; } return s / n; });
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xx = flip ? w - 1 - x : x;
    const light = 0.75 + 0.25 * (x / w); // a lighting gradient
    const v = blurred[xx] * light + (rnd() - 0.5) * noise;
    const p = (y * w + x) * 4;
    data[p] = data[p + 1] = data[p + 2] = v; data[p + 3] = 255;
  }
  return { data, w, h };
}
const read = (pic) => decodeShopBarcode(pic.data, pic.w, pic.h);

test("EAN-13", () => eq(read(picture("4006381333931")), { value: "4006381333931", format: "ean_13" }));
test("EAN-13 at every first digit", () => {
  for (const c of ["0012345678905", "1234567890128", "2000000000008", "3017620422003", "4902102072618", "5012345678900", "6901234567892", "7622210449283", "8710398527622", "9780306406157"]) {
    const r = read(picture(c));
    const want = c[0] === "0" ? { value: c.slice(1), format: "upc_a" } : { value: c, format: "ean_13" };
    eq(r, want);
  }
});
test("UPC-A is reported as 12 digits", () => eq(read(picture("0036000291452")), { value: "036000291452", format: "upc_a" }));
test("EAN-8", () => eq(read(picture("96385074", { module: 3.1 })), { value: "96385074", format: "ean_8" }));
test("upside down", () => {
  eq(read(picture("9780306406157", { flip: true })), { value: "9780306406157", format: "ean_13" });
  eq(read(picture("96385074", { flip: true, module: 3 })), { value: "96385074", format: "ean_8" });
});
test("small (1.3 px per module) and large (6.7 px)", () => {
  eq(read(picture("5012345678900", { module: 1.3, blur: 0, noise: 8 })), { value: "5012345678900", format: "ean_13" });
  eq(read(picture("5012345678900", { module: 6.7, w: 900, blur: 2 })), { value: "5012345678900", format: "ean_13" });
});
test("sideways (bars run across the picture)", () => {
  const p = picture("4006381333931"), t = new Uint8ClampedArray(p.data.length);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) for (let c = 0; c < 4; c++) t[(x * p.h + y) * 4 + c] = p.data[(y * p.w + x) * 4 + c];
  eq(decodeShopBarcode(t, p.h, p.w), { value: "4006381333931", format: "ean_13" });
});
test("a wrong check digit is not read", () => eq(read(picture("4006381333932")), null));
test("noise alone reads nothing", () => {
  const w = 400, h = 160, data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = data[i + 1] = data[i + 2] = rnd() < 0.5 ? 20 : 235; data[i + 3] = 255; }
  eq(decodeShopBarcode(data, w, h), null);
});
test("a blank picture reads nothing", () => eq(decodeShopBarcode(new Uint8ClampedArray(100 * 50 * 4).fill(255), 100, 50), null));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
