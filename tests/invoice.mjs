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
import { loadLib, root, nodeCanvas } from "./lib/load.mjs";

nodeCanvas();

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

// E-invoices: Peppol UBL and Factur-X / ZUGFeRD, with the amounts agreeing, a PDF/A-3 that veraPDF accepts,
// and the XML readable back out of the PDF with an ordinary tool (pdfdetach).
const { partyOf } = await loadLib("kit/lib/einvoice");
const run = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8" });
const work = mkdtempSync(join(tmpdir(), "einv-"));
const fileOf = (out, ext) => out.files.find((f) => f.name.endsWith(ext));
async function makeE(o) {
  const t = tool("invoice-generator");
  const out = await t.run({ o: { ...defaults(t), ...o }, text: "", files: [] });
  if (out.error) throw new Error(out.error);
  return out;
}
const amount = (xml, tag) => Number(xml.match(new RegExp(`<${tag}[^>]*>([\\d.-]+)</${tag}>`))?.[1]);
const cents = (n) => Math.round(n * 100) / 100;

await test("e-invoice: the address blocks give the tax number, the email and the street", () => {
  const p = partyOf("Studio Nine", "12 MG Road, Bengaluru 560001\nGSTIN 29ABCDE1234F1Z5 · hello@studionine.in", "IN");
  eq([p.tax, p.email, p.addr], ["29ABCDE1234F1Z5", "hello@studionine.in", "12 MG Road, Bengaluru 560001"]);
  eq(partyOf("Müller GmbH", "Hauptstr. 5, 10115 Berlin\nVAT ID: DE 123 456 789\nEmail: ap@mueller.de", "DE").tax, "DE123456789");
});
await test("e-invoice: UBL for the default invoice is well formed and adds up (66,600 + 18% = 78,588)", async () => {
  const out = await makeE({ einv: "ubl", to_addr: "44 Park Street, Kolkata 700016\nbuyer@acme.in" });
  eq(out.files.map((f) => f.name), ["INV-0042.pdf", "INV-0042-ubl.xml"]);
  const xml = await fileOf(out, ".xml").blob.text();
  writeFileSync(join(work, "a.xml"), xml);
  const lint = run("xmllint", ["--noout", join(work, "a.xml")]);
  eq(lint.status, 0, lint.stderr);
  eq([amount(xml, "cbc:LineExtensionAmount"), amount(xml, "cbc:TaxExclusiveAmount"), amount(xml, "cbc:TaxInclusiveAmount"), amount(xml, "cbc:PayableAmount")], [66600, 66600, 78588, 78588]);
  eq(xml.includes("<cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>"), true, "Peppol BIS 3.0");
  eq(xml.includes('<cbc:EndpointID schemeID="EM">hello@studionine.in</cbc:EndpointID>') && xml.includes("buyer@acme.in"), true, "endpoints");
  eq(xml.includes("<cbc:CompanyID>29ABCDE1234F1Z5</cbc:CompanyID>"), true, "seller tax number");
  eq(/add:/.test(out.note), false, "nothing missing: " + out.note);
});
await test("e-invoice: the PDF, UBL and payment QR use the same rounded line amounts", async () => {
  async function check(entry, currency, options, expectation) {
    const t = tool(entry);
    const out = await t.run({ o: { ...defaults(t), einv: "ubl", cur: currency, tax: 0, gst: false, ...options }, files: [], text: "" });
    if (out.error) throw new Error(out.error);
    const pdf = new Uint8Array(await fileOf(out, ".pdf").blob.arrayBuffer());
    const xml = await fileOf(out, ".xml").blob.text();
    const loaded = await getDocument({ data: pdf.slice(), verbosity: 0 }).promise;
    const text = (await (await loaded.getPage(1)).getTextContent()).items.map(({str}) => str).join(" ").replace(/\s+/g, " ");
    eq(amount(xml, "cbc:PayableAmount"), expectation.pay, "XML payable");
    eq(text.replace(/([₹€¥]) /g, "$1").includes(expectation.print), true, "printed payable " + text);
    if (expectation.unit) eq(xml.includes('unitCode="HUR"'), true, "hourly unit");
    if (expectation.qr) {
      const qr = await qrOn(pdf);
      if (qr !== null) eq(new URL(qr).searchParams.get("am"), expectation.qr, "actual QR amount");
    }
  }
  const items = Array.from({ length: 6 }, (_, i) => `Item ${i + 1} | 1 | 1.005`).join("\n");
  await check("invoice-generator", "INR", { items, paidAmt: 1, payqr: "upi" }, { pay: 5.06, print: "Balance due ₹5.06", qr: "5.06" });
  await check("invoice-hours", "EUR", { items, incl: true, tax: 20 }, { pay: 6.05, print: "Total €6.05", unit: true });
  await check("invoice-generator", "JPY", { items: "Service | 3 | 1.6", tax: 20 }, { pay: 6, print: "Total ¥6" });
});

await test("e-invoice: it says what the buyer's system will want that's missing", async () => {
  const out = await makeE({ einv: "ubl" });
  eq(/customer's email/.test(out.note), true, out.note);
});
await test("e-invoice: discount, tax included, shipping, round off and a part payment still add up, on the UBL and the Factur-X XML", async () => {
  const o = { einv: "both", incl: true, disc: 10, discAmt: 33.33, ship: 49.5, round: true, paidAmt: 100, tax: 12, items: "Widget | 3 | 99.99\nGadget | 2.5 | 120.40 | 8471\nService | 1 | 1000", to_addr: "x\nb@c.de" };
  const out = await makeE(o);
  const ubl = await fileOf(out, ".xml").blob.text();
  writeFileSync(join(work, "b.pdf"), Buffer.from(await fileOf(out, ".pdf").blob.arrayBuffer()));
  writeFileSync(join(work, "b.xml"), ubl);
  eq(run("xmllint", ["--noout", join(work, "b.xml")]).status, 0, "ubl well formed");
  const lines = [...ubl.matchAll(/<cac:InvoiceLine>[\s\S]*?<cbc:LineExtensionAmount[^>]*>([\d.-]+)</g)].map((m) => Number(m[1]));
  eq(lines.length, 3, "lines");
  const ext = amount(ubl, "cbc:LineExtensionAmount");
  eq(ext, cents(lines.reduce((x, y) => x + y, 0)), "BR-CO-10: lines add to the line total");
  const allowance = amount(ubl, "cbc:AllowanceTotalAmount"), charge = amount(ubl, "cbc:ChargeTotalAmount"), excl = amount(ubl, "cbc:TaxExclusiveAmount");
  eq(excl, cents(ext - allowance + charge), "BR-CO-13");
  const tax = Number(ubl.match(/<cac:TaxTotal><cbc:TaxAmount[^>]*>([\d.-]+)</)[1]);
  eq(amount(ubl, "cbc:TaxInclusiveAmount"), cents(excl + tax), "BR-CO-15");
  eq(amount(ubl, "cbc:PayableAmount"), cents(amount(ubl, "cbc:TaxInclusiveAmount") + amount(ubl, "cbc:PayableRoundingAmount") - amount(ubl, "cbc:PrepaidAmount")), "BR-CO-16");
  eq(Number.isInteger(cents(amount(ubl, "cbc:TaxInclusiveAmount") + amount(ubl, "cbc:PayableRoundingAmount"))), true, "rounded to a whole amount");
  eq(/amount to pay/.test(out.note), false, "XML and PDF agree: " + out.note);
  const list = run("pdfdetach", ["-list", join(work, "b.pdf")]);
  eq(/factur-x\.xml/.test(list.stdout), true, list.stdout);
  run("pdfdetach", ["-save", "1", "-o", join(work, "b-cii.xml"), join(work, "b.pdf")]);
  const cii = readFileSync(join(work, "b-cii.xml"), "utf8");
  eq(run("xmllint", ["--noout", join(work, "b-cii.xml")]).status, 0, "cii well formed");
  const head = cii.slice(cii.indexOf("<ram:SpecifiedTradeSettlementHeaderMonetarySummation>"));
  const c = (tag) => Number(head.match(new RegExp(`<ram:${tag}[^>]*>([\\d.-]+)</ram:${tag}>`))[1]);
  eq([c("LineTotalAmount"), c("TaxBasisTotalAmount"), c("GrandTotalAmount"), c("DuePayableAmount")], [ext, excl, amount(ubl, "cbc:TaxInclusiveAmount"), amount(ubl, "cbc:PayableAmount")], "same figures as the UBL");
});
await test("Factur-X: the PDF is PDF/A-3b by veraPDF, the XML rides inside as factur-x.xml, and the page still reads", async () => {
  const out = await makeE({ einv: "facturx", to_addr: "44 Park Street, Kolkata 700016\nbuyer@acme.in", iban: "DE89 3704 0044 0532 0130 00" });
  eq(out.files.map((f) => f.name), ["INV-0042.pdf"]);
  const bytes = Buffer.from(await out.files[0].blob.arrayBuffer());
  writeFileSync(join(work, "fx.pdf"), bytes);
  const list = run("pdfdetach", ["-list", join(work, "fx.pdf")]);
  eq(/1 embedded files[\s\S]*factur-x\.xml/.test(list.stdout), true, list.stdout);
  run("pdfdetach", ["-save", "1", "-o", join(work, "fx.xml"), join(work, "fx.pdf")]);
  const xml = readFileSync(join(work, "fx.xml"), "utf8");
  eq(run("xmllint", ["--noout", join(work, "fx.xml")]).status, 0, "xml well formed");
  eq(xml.includes("<ram:ID>urn:cen.eu:en16931:2017</ram:ID>") && xml.includes("<ram:IBANID>DE89370400440532013000</ram:IBANID>") && xml.includes("<ram:DuePayableAmount>78588.00</ram:DuePayableAmount>"), true, "profile, IBAN, amount");
  const pdf = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const txt = (await (await pdf.getPage(1)).getTextContent()).items.map((i) => i.str).join(" ");
  eq(/INVOICE/.test(txt) && /78,588/.test(txt), true, "the page still reads");
  const raw = bytes.toString("latin1");
  eq(raw.includes("<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>") && raw.includes("<fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>") && raw.includes("<pdfaid:part>3</pdfaid:part>"), true, "XMP");
  const vera = process.env.VERAPDF || run("which", ["verapdf"]).stdout.trim();
  if (!vera) return "veraPDF not installed: skipped";
  const r = run(vera, ["--flavour", "3b", "--format", "text", "--verbose", join(work, "fx.pdf")]);
  if (!/^PASS /m.test(r.stdout)) throw new Error("veraPDF: " + r.stdout.split("\n").slice(0, 12).join(" | "));
  return "veraPDF PASS";
});

console.log(failed ? `\n${failed} failed` : "\nall passed");
process.exit(failed ? 1 : 0);
