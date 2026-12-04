// Invoices and the other business papers (src/lib/kit/business.ts): dates in
// the chosen format, discounts as a percentage and an amount, prices that
// already include tax, rounding, payments so far and the balance due, a
// separate ship-to address, an HSN/SAC column, a UPI or link QR that reads
// back with the amount due, a signature picture, and long notes that run onto
// a second page with the footer on each.
//
//   node tests/invoice.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import jsQR from "jsqr";
import { loadLib } from "./lib/load.mjs";

import { root } from "./lib/load.mjs";

// The bundled fonts (for ₹ and other scripts) are fetched from /vendor; read them from public/.
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const u = String(url);
  if (!u.startsWith("/")) return realFetch(url, init);
  try { return new Response(readFileSync(join(root, "public", u)), { status: 200, headers: { "content-type": u.endsWith(".json") ? "application/json" : "application/octet-stream" } }); }
  catch { return new Response("not found", { status: 404 }); }
};
const { BUSINESS_TOOLS, dateAs, totals } = await loadLib("kit/business");
const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
const { PDFDocument, PDFName } = await import("pdf-lib");
let failed = 0;
const test = async (name, fn) => {
  try { const n = await fn(); console.log(`ok   ${name}${n ? ` (${n})` : ""}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
};
const eq = (a, b, what = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what} got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };
const near = (a, b, what) => { if (Math.abs(a - b) > 1e-6) throw new Error(`${what}: ${a}, expected ${b}`); };

const tool = (slug) => BUSINESS_TOOLS.find((t) => t.slug === slug);
const defaults = (t) => Object.fromEntries(t.opts.map((o) => [o.key, o.default]));
async function make(slug, o) {
  const t = tool(slug);
  const out = await t.run({ o: { ...defaults(t), ...o }, text: "", files: [] });
  if (out.error) throw new Error(out.error);
  const bytes = new Uint8Array(await out.pdf.arrayBuffer());
  const pdf = await getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) pages.push((await (await pdf.getPage(i)).getTextContent()).items.map((x) => x.str).join(" ").replace(/\s+/g, " "));
  return { out, bytes, pages, text: pages.join(" \n ") };
}

await test("dates print in the chosen format", () => {
  eq(["dmy-short", "mdy-short", "dd/mm/yyyy", "mm/dd/yyyy", "dd.mm.yyyy", "dd-mm-yyyy", "yyyy-mm-dd"].map((f) => dateAs("2026-03-07", f)), ["7 Mar 2026", "Mar 7, 2026", "07/03/2026", "03/07/2026", "07.03.2026", "07-03-2026", "2026-03-07"]);
  eq(dateAs("next week", "dd/mm/yyyy"), "next week");
});

await test("discount 10% and 50, then 18% tax on the rest", () => {
  const t = totals(1000, { disc: 10, discAmt: 50, tax: 18 });
  near(t.disc, 150, "discount"); near(t.taxable, 850, "taxable"); near(t.tax, 153, "tax"); near(t.total, 1003, "total");
});
await test("prices that include 18% tax: 1180 is 1000 + 180", () => {
  const t = totals(1180, { tax: 18, incl: true });
  near(t.taxable, 1000, "taxable"); near(t.tax, 180, "tax"); near(t.total, 1180, "total");
});
await test("round off to a whole number, and the balance after a part payment", () => {
  const t = totals(99.5, { tax: 18, round: true, paidAmt: 50, cur: "INR" });
  near(t.total, 117, "total"); near(t.roundOff, 117 - 117.41, "round off"); near(t.due, 67, "due");
});
await test("a discount amount bigger than the subtotal stops at the subtotal", () => near(totals(100, { discAmt: 500, tax: 18 }).total, 0, "total"));

await test("invoice: ship to, HSN/SAC column, balance due, round off, dates", async () => {
  const { text, out } = await make("invoice-generator", {
    items: "Website design | 1 | 45000 | 998314\nHosting | 12 | 800 | 998315", ship_addr: "Acme Warehouse\nPlot 7, Dankuni 712311",
    date: "2026-12-04", due: "2026-12-19", datefmt: "dd/mm/yyyy", round: true, paidAmt: 20000, disc: 5, discAmt: 1000, payqr: "none",
  });
  for (const want of ["SHIP TO", "Acme Warehouse", "Plot 7, Dankuni", "HSN/SAC", "998314", "998315", "04/12/2026", "19/12/2026", "Balance due", "Paid so far", "Discount (5% and"]) if (!text.includes(want)) throw new Error(`no "${want}" in ${text.slice(0, 300)}`);
  // 45000 + 9600 = 54600; less 5% (2730) and 1000 = 50870; + 18% = 60026.6 → 60027; less 20000.
  if (!/Total ₹60,027\.00, balance due ₹40,027\.00/.test(out.note)) throw new Error(out.note);
  return out.note;
});

await test("invoice: prices that include tax say so on the paper", async () => {
  const { text } = await make("invoice-generator", { items: "Phone case | 1 | 1180", incl: true, gst: true, tax: 18 });
  for (const want of ["Subtotal (tax included)", "Taxable value", "CGST (9%, included)", "1,000.00"]) if (!text.includes(want)) throw new Error(`no "${want}" in ${text.slice(0, 400)}`);
});

const tmp = mkdtempSync(join(tmpdir(), "invoice-"));
async function qrOn(bytes) {
  const f = join(tmp, "i.pdf");
  writeFileSync(f, bytes);
  const r = spawnSync("pdftoppm", ["-r", "200", "-f", "1", "-l", "1", "-png", f, join(tmp, "p")]);
  if (r.status !== 0) return null;
  const { data, info } = await sharp(join(tmp, "p-1.png")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data ?? "";
}
await test("invoice: a UPI QR code with the amount due reads back", async () => {
  const { bytes, text } = await make("invoice-generator", { items: "Logo | 1 | 1000", tax: 0, gst: false, paidAmt: 400, payqr: "upi", upi: "studio@okbank", num: "INV-0099" });
  if (!text.includes("Scan to pay with any UPI app")) throw new Error("no caption");
  const read = await qrOn(bytes);
  if (read === null) return "pdftoppm not found; QR not read";
  const u = new URL(read);
  eq([u.protocol, u.searchParams.get("pa"), u.searchParams.get("am"), u.searchParams.get("cu"), u.searchParams.get("tn")], ["upi:", "studio@okbank", "600.00", "INR", "INVOICE INV-0099"]);
  return read;
});
await test("quote: a payment link QR reads back; a bad link draws none", async () => {
  const good = await make("quote-generator", { payqr: "link", paylink: "https://pay.example.com/q-42" });
  const read = await qrOn(good.bytes);
  if (read !== null) eq(read, "https://pay.example.com/q-42");
  const bad = await make("quote-generator", { payqr: "link", paylink: "javascript:alert(1)" });
  if (bad.text.includes("Scan to pay")) throw new Error("drew a QR for a bad link");
});

await test("purchase order: a signature picture above the line", async () => {
  const png = await sharp({ create: { width: 200, height: 60, channels: 4, background: "#00000000" } }).composite([{ input: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><path d="M10 40 C 50 0, 90 60, 190 20" stroke="#123" stroke-width="4" fill="none"/></svg>') }]).png().toBuffer();
  const { bytes, text } = await make("purchase-order", { signImg: `data:image/png;base64,${png.toString("base64")}` });
  if (!text.includes("Authorised signature")) throw new Error("no line");
  const doc = await PDFDocument.load(bytes);
  const xo = doc.getPage(doc.getPageCount() - 1).node.Resources()?.lookup(PDFName.of("XObject"));
  eq(xo ? xo.keys().length : 0, 1, "images");
});

await test("long notes run onto a second page; the footer is on every page", async () => {
  const notes = Array.from({ length: 70 }, (_, i) => `Term ${i + 1}: goods once sold are exchanged within 7 days with the bill.`).join("\n");
  const { pages } = await make("invoice-generator", { notes, footer: "Thank you - Studio Nine" });
  if (pages.length < 2) throw new Error(`${pages.length} page`);
  pages.forEach((p, i) => { if (!p.includes("Thank you - Studio Nine")) throw new Error(`no footer on page ${i + 1}`); });
  if (!pages.at(-1).includes("Term 70")) throw new Error("the last term is missing");
  return `${pages.length} pages`;
});

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
