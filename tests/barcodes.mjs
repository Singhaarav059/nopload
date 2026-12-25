// The kit's code makers (src/lib/kit/lib/qr.ts, barcode.ts, datamatrix.ts),
// read back by decoders that share no code with them: jsQR for QR codes
// (logo, corner styles, round dots, transparent background), and Chrome's
// BarcodeDetector (macOS Vision) for Code 93, UPC-E, ITF-14, Data Matrix and
// the older types. Chrome runs when CHROME_PATH is set; without it those
// cases are reported as skipped.
//
//   CHROME_PATH=… node tests/barcodes.mjs
import sharp from "sharp";
import jsQR from "jsqr";
import { loadLib } from "./lib/load.mjs";
const { qrSvg } = await loadLib("kit/lib/qr");
const { barcodeSvg, upceToUpca, eanCheck } = await loadLib("kit/lib/barcode");
const { dmSvg, dmCodewords, dmMatrix } = await loadLib("kit/lib/datamatrix");

let failed = 0, skipped = 0;
const test = async (name, fn) => {
  try {
    const note = await fn();
    if (note === "skip") { skipped++; console.log(`skip ${name}`); return; }
    console.log(`ok   ${name}${note ? ` (${note})` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}: ${e.message}`);
  }
};
const eq = (a, b, what = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what} got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };

// ---- QR: rendered by librsvg (sharp), read by jsQR ----
const logo = `data:image/png;base64,${(await sharp({ create: { width: 120, height: 120, channels: 4, background: "#e2662b" } }).composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><circle cx="60" cy="60" r="40" fill="#111"/></svg>') }]).png().toBuffer()).toString("base64")}`;
async function readQr(svg) {
  const { data, info } = await sharp(Buffer.from(svg)).flatten({ background: "#ffffff" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data ?? null;
}
const SHORT = "https://allkit.site";
const LONG = "https://allkit.site/en/edit-pdf?utm_source=print&utm_medium=flyer&utm_campaign=winter-2026&ref=ABCDEFGHIJKLMNOP";
for (const text of [SHORT, LONG]) {
  for (const eyes of ["square", "rounded", "dot"]) {
    for (const round of [false, true]) {
      await test(`QR ${text === SHORT ? "short" : "long"}: corner squares ${eyes}, ${round ? "round" : "square"} dots`, async () => eq(await readQr(qrSvg(text, { eyes, round, scale: 8 })), text));
    }
  }
  for (const size of [0.1, 0.2, 0.3]) {
    await test(`QR ${text === SHORT ? "short" : "long"}: a logo at ${size * 100}% with High error correction`, async () => eq(await readQr(qrSvg(text, { ecc: "H", logo, logoSize: size, eyes: "rounded", round: true, scale: 8 })), text));
  }
}
await test("QR: transparent background has no background rectangle and still reads on white", async () => {
  const svg = qrSvg(SHORT, { bg: "none", fg: "#1e3a8a" });
  if (/<rect width="100%"/.test(svg)) throw new Error("background drawn");
  eq(await readQr(svg), SHORT);
});
await test("QR: the logo sits on a pad in the middle, the modules under it left out", async () => {
  const svg = qrSvg(SHORT, { ecc: "H", logo, logoSize: 0.2 });
  if (!svg.includes(`href="${logo}"`)) throw new Error("no logo image");
  const plain = qrSvg(SHORT, { ecc: "H" });
  const count = (s) => (s.match(/h1v1h-1z/g) ?? []).length;
  if (!(count(svg) < count(plain))) throw new Error(`modules ${count(svg)} vs ${count(plain)}`);
});

// ---- Known answers worked out from the standards ----
await test("UPC-E 0123456 stands for UPC-A 01234500006, check digit 5", () => { eq(upceToUpca("0123456"), "01234500006"); eq(eanCheck("01234500006"), "5"); });
await test("UPC-E expansions for last digits 0, 3 and 4", () => { eq(upceToUpca("0120003"), "01200000000"); eq(upceToUpca("0123453"), "01230000045"); eq(upceToUpca("0123454"), "01234000005"); eq(upceToUpca("0125670"), "01200000567"); });
await test("ITF-14 adds the GTIN check digit: 1540014128876 → 15400141288763", () => { if (!barcodeSvg("itf14", "1540014128876").includes("15400141288763")) throw new Error("label"); });
await test("Data Matrix ASCII: digit pairs packed, letters +1, Latin-1 behind the upper shift", () => { eq(dmCodewords("123456"), [142, 164, 186]); eq(dmCodewords("Aé"), [66, 235, 233 - 127]); });
await test("Data Matrix UTF-8 text goes behind ECI 26", () => eq(dmCodewords("東").slice(0, 2), [241, 27]));
await test("Data Matrix GS1: FNC1 first, and after a variable-length field", () => {
  const cw = dmCodewords("(10)AB(01)09506000134352", true);
  eq(cw[0], 232);
  eq(cw.filter((c) => c === 232).length, 2);
  eq(dmCodewords("(01)09506000134352(10)AB", true).filter((c) => c === 232).length, 1);
});
await test("Data Matrix: 123456 fits 10×10; finder L solid, timing alternates", () => {
  const { modules, size } = dmMatrix("123456");
  eq(size, 10);
  eq(modules.map((r) => (r[0] ? 1 : 0)).join(""), "1111111111");
  eq(modules[9].map((v) => (v ? 1 : 0)).join(""), "1111111111");
  eq(modules[0].map((v) => (v ? 1 : 0)).join(""), "1010101010");
  eq(modules.map((r) => (r[9] ? 1 : 0)).join(""), "0101010101");
});
await test("Data Matrix: too much for one size names a bigger one", () => {
  try { dmMatrix("A".repeat(40), 12); } catch (e) { if (/bigger size/.test(e.message)) return; throw e; }
  throw new Error("no error");
});

// ---- Chrome's BarcodeDetector ----
const cases = [
  ["code_93", barcodeSvg("code93", "CODE 93-TEST"), "CODE 93-TEST"],
  ["code_93", barcodeSvg("code93", "Hello World 2026"), "Hello World 2026"],
  ["upc_e", barcodeSvg("upce", "0123456"), "01234565"],
  ["upc_e", barcodeSvg("upce", "012345000065"), "01234565"],
  ["upc_e", barcodeSvg("upce", "1234567"), null], // number system 1: read back as itself plus its check digit
  ["itf", barcodeSvg("itf14", "1540014128876"), "15400141288763"],
  ["itf", barcodeSvg("itf14", "1540014128876", { bearer: "bars" }), "15400141288763"],
  ["itf", barcodeSvg("itf14", "1540014128876", { bearer: "none", fg: "#1e3a8a", bg: "none" }), "15400141288763"],
  ["ean_13", barcodeSvg("ean13", "400638133393"), "4006381333931"],
  ["code_128", barcodeSvg("code128", "NOPLOAD-2026"), "NOPLOAD-2026"],
  ["code_39", barcodeSvg("code39", "NOPLOAD 26"), "NOPLOAD 26"],
  ["data_matrix", dmSvg("Hi"), "Hi"],
  ["data_matrix", dmSvg("AllKit makes PDF tools that run in your browser."), "AllKit makes PDF tools that run in your browser."],
  ["data_matrix", dmSvg("A", { size: 52 }), "A"],
  ["data_matrix", dmSvg("0123456789".repeat(50), { scale: 5 }), "0123456789".repeat(50)],
  ["data_matrix", dmSvg("The quick brown fox jumps over the lazy dog. ".repeat(20), { scale: 4 }), "The quick brown fox jumps over the lazy dog. ".repeat(20)],
  ["data_matrix", dmSvg("9".repeat(2500), { scale: 4 }), "9".repeat(2500)],
  ["data_matrix", dmSvg("Grüße aus Köln"), "Grüße aus Köln"],
  ["data_matrix", dmSvg("नमस्ते 東京"), "नमस्ते 東京"],
  ["data_matrix", dmSvg("(01)09506000134352(17)261231(10)AB-123", { gs1: true }), "01095060001343521726123110AB-123"],
  ["data_matrix", dmSvg("Hi", { fg: "#7b4fe0", bg: "none" }), "Hi"],
];
const sizes = new Set(cases.filter(([f]) => f === "data_matrix").map(([, svg]) => +svg.match(/viewBox="0 0 (\d+)/)[1]));
console.log(`     Data Matrix sizes covered (with quiet zone): ${[...sizes].sort((a, b) => a - b).join(", ")}`);

const chrome = process.env.CHROME_PATH;
let page = null, browser = null;
if (chrome) {
  const pw = (await import("playwright-core")).default;
  browser = await pw.chromium.launch({ executablePath: chrome });
  page = await browser.newPage();
  // BarcodeDetector needs a secure page.
  await page.route("https://barcodes.test/", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><title>t</title>" }));
  await page.goto("https://barcodes.test/");
}
for (const [format, svg, want] of cases) {
  await test(`Chrome reads ${format} ${want === null ? "(number system 1)" : JSON.stringify(want.length > 40 ? want.slice(0, 37) + "…" : want)}`, async () => {
    if (!page) return "skip";
    const got = await page.evaluate(async ([svg, format]) => {
      if (!("BarcodeDetector" in window)) return { error: "no BarcodeDetector" };
      const img = new Image();
      img.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      await img.decode();
      const pad = 40, c = document.createElement("canvas");
      c.width = img.naturalWidth + 2 * pad; c.height = img.naturalHeight + 2 * pad;
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, pad, pad);
      const r = await new BarcodeDetector({ formats: [format] }).detect(c);
      return r.map((x) => ({ format: x.format, value: x.rawValue }));
    }, [svg, format]);
    if (got.error) return "skip";
    if (!got.length) throw new Error("nothing read");
    eq(got[0].format, format, "format");
    if (want === null) { if (!/^1234567\d$/.test(got[0].value)) throw new Error(got[0].value); return got[0].value; }
    // GS1: the detector gives FNC1 separators as GS (0x1d).
    eq(got[0].value.replace(/\x1d/g, ""), want);
  });
}
await browser?.close();

console.log(failed ? `\n${failed} failed` : `\nall passed${skipped ? ` (${skipped} skipped: set CHROME_PATH to read the 1D and Data Matrix codes)` : ""}`);
process.exit(failed ? 1 : 0);
