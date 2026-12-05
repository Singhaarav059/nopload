// The 1D barcode reader the QR scanner uses where BarcodeDetector is missing
// or finds nothing (src/lib/kit/lib/barcode1d.ts), against codes drawn by the
// site's own generator (barcodeSvg in src/lib/kit/lib/barcode.ts). Each SVG's
// bars are rasterised at an odd number of pixels per module, anti-aliased,
// blurred (by up to about a module: more and narrow spaces fill in, for
// ean.ts's reader too), lit unevenly and given noise, then read back.
//
//   node tests/barcode1d.mjs
import { moduleForNode } from "./qa/lib/bundle.mjs";

const { barcodeSvg } = await moduleForNode("src/lib/kit/lib/barcode.ts", "kit-barcode");
const { decodeBarcode1d } = await moduleForNode("src/lib/kit/lib/barcode1d.ts", "kit-barcode1d");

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

let seed = 11;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

// The generator's bars as [x0, x1] spans (in SVG units, 1 unit = 1 module at scale 1).
function spans(svg) {
  const g = svg.match(/<g fill="[^"]*">(.*?)<\/g>/)?.[1] ?? "";
  const out = [];
  for (const m of g.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"\/>/g)) {
    const [x, , w, h] = m.slice(1).map(Number);
    if (h > 20) out.push([x, x + w]); // bars, not ITF-14's horizontal bearers
  }
  return { out, width: +svg.match(/width="([\d.]+)"/)[1] };
}

// An RGBA picture, `px` pixels per module, the code across the middle band.
function picture(svg, { px = 2.3, h = 120, blur = 1, noise = 16, flip = false, pad = 20 } = {}) {
  const { out, width } = spans(svg);
  const w = Math.ceil(width * px) + pad * 2;
  const row = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let dark = 0;
    for (let s = 0; s < 4; s++) {
      const u = (x + (s + 0.5) / 4 - pad) / px;
      if (out.some(([a, b]) => u >= a && u < b)) dark += 0.25;
    }
    row[x] = 238 - dark * 210;
  }
  const blurred = row.map((_, x) => { let s = 0, n = 0; for (let k = -blur; k <= blur; k++) { s += row[Math.min(w - 1, Math.max(0, x + k))]; n++; } return s / n; });
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xx = flip ? w - 1 - x : x;
    const band = y > h * 0.15 && y < h * 0.85;
    const light = 0.78 + 0.22 * (x / w);
    const v = (band ? blurred[xx] : 238) * light + (rnd() - 0.5) * noise;
    const p = (y * w + x) * 4;
    data[p] = data[p + 1] = data[p + 2] = v; data[p + 3] = 255;
  }
  return { data, w, h };
}
const read = (svg, o) => { const p = picture(svg, o); return decodeBarcode1d(p.data, p.w, p.h); };
const svg = (kind, value) => barcodeSvg(kind, value, { scale: 1, height: 60, text: false });

const CASES = [
  ["code128", "AllKit-2026", "code_128", "AllKit-2026"],
  ["code128", "1234567890", "code_128", "1234567890"],
  ["code128", "INV 2026/00451 ok", "code_128", "INV 2026/00451 ok"],
  ["code128", "ab12345678cd", "code_128", "ab12345678cd"],
  ["ean13", "400638133393", "ean_13", "4006381333931"],
  ["ean8", "9638507", "ean_8", "96385074"],
  ["upca", "03600029145", "upc_a", "036000291452"],
  ["upce", "0123456", "upc_e", "01234565"],
  ["upce", "1654321", "upc_e", `1654321${barcodeSvg("upce", "1654321").match(/>(\d{8})</)[1][7]}`],
  ["code39", "ALLKIT-39", "code_39", "ALLKIT-39"],
  ["code39", "CODE 39 $/+%", "code_39", "CODE 39 $/+%"],
  ["code93", "CODE93-TEST", "code_93", "CODE93-TEST"],
  ["code93", "AllKit 93", "code_93", "AllKit 93"],
  ["itf", "12345678", "itf", "12345678"],
  ["itf", "1234567", "itf", "01234567"],
  ["itf14", "1540014128876", "itf", "15400141288763"],
];

for (const [kind, input, format, value] of CASES) {
  test(`${kind} ${JSON.stringify(input)} at 1.7 px per module`, () => eq(read(svg(kind, input), { px: 1.7, blur: 0, noise: 10 }), { value, format }));
  test(`${kind} ${JSON.stringify(input)} at 2.3 px per module, blurred over 3 px`, () => eq(read(svg(kind, input), { px: 2.3, blur: 1 }), { value, format }));
  test(`${kind} ${JSON.stringify(input)} at 4.5 px per module, blurred over 5 px`, () => eq(read(svg(kind, input), { px: 4.5, blur: 2 }), { value, format }));
}

test("upside down: Code 128, Code 39, Code 93, ITF and UPC-E", () => {
  eq(read(svg("code128", "Flip 128"), { flip: true }), { value: "Flip 128", format: "code_128" });
  eq(read(svg("code39", "FLIP39"), { flip: true }), { value: "FLIP39", format: "code_39" });
  eq(read(svg("code93", "FLIP93"), { flip: true }), { value: "FLIP93", format: "code_93" });
  eq(read(svg("itf", "246810"), { flip: true }), { value: "246810", format: "itf" });
  eq(read(svg("upce", "0123456"), { flip: true }), { value: "01234565", format: "upc_e" });
});

test("sideways (bars run across the picture)", () => {
  const p = picture(svg("code128", "Sideways")), t = new Uint8ClampedArray(p.data.length);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) for (let c = 0; c < 4; c++) t[(x * p.h + y) * 4 + c] = p.data[(y * p.w + x) * 4 + c];
  eq(decodeBarcode1d(t, p.h, p.w), { value: "Sideways", format: "code_128" });
});

test("a Code 128 with one bar missing is not read", () => {
  const s = svg("code128", "AllKit-2026");
  const rects = [...s.matchAll(/<rect x="[^"]*" y="10"[^>]*\/>/g)];
  const cut = s.replace(rects[Math.floor(rects.length / 2)][0], "");
  eq(read(cut), null);
});
test("a Code 93 with a wrong check character is not read", () => {
  // Swap one data symbol's bars for another's by drawing "CODE93-TESU" with "CODE93-TEST"'s checks.
  const good = spans(svg("code93", "CODE93-TEST")).out, bad = spans(svg("code93", "CODE93-TESU")).out;
  // The last data character is the 11th symbol (start + 10 before it): 9 modules each.
  const from = 10 + 9 * 11, to = from + 9;
  const mixed = [...bad.filter(([a]) => a >= from && a < to), ...good.filter(([a]) => a < from || a >= to)];
  const rects = mixed.map(([a, b]) => `<rect x="${a}" y="10" width="${b - a}" height="60"/>`).join("");
  eq(read(`<svg width="${spans(svg("code93", "CODE93-TEST")).width}"><g fill="#000">${rects}</g></svg>`), null);
});
test("noise alone reads nothing", () => {
  const w = 500, h = 120, data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = data[i + 1] = data[i + 2] = rnd() < 0.5 ? 20 : 235; data[i + 3] = 255; }
  eq(decodeBarcode1d(data, w, h), null);
});
test("random bars read nothing", () => {
  for (let t = 0; t < 30; t++) {
    let bits = "";
    while (bits.length < 300) bits += (bits.length % 2 ? "0" : "1").repeat(1 + Math.floor(rnd() * 4));
    const out = [];
    let x = 10;
    for (const r of bits.match(/1+|0+/g)) { if (r[0] === "1") out.push(`<rect x="${x}" y="10" width="${r.length}" height="60"/>`); x += r.length; }
    const r = read(`<svg width="${x + 10}"><g fill="#000">${out.join("")}</g></svg>`);
    if (r) throw new Error(`read ${JSON.stringify(r)} from random bars`);
  }
});
test("a blank picture reads nothing", () => eq(decodeBarcode1d(new Uint8ClampedArray(100 * 50 * 4).fill(255), 100, 50), null));

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
