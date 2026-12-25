import { type KitTool, type Opt, type Out, type OutFile, fmt, sel, tog, nm, tx, ta, col, pic, num, own } from "./types";
import { words } from "./utilities";
import { km } from "./msg";

const b = (x: Omit<KitTool, "family" | "input" | "live"> & Partial<Pick<KitTool, "input" | "live">>): KitTool =>
  ({ family: "business", input: "none", live: true, ...x });

const CUR: [string, string][] = [["INR", "₹ Indian rupee"], ["USD", "$ US dollar"], ["EUR", "€ Euro"], ["GBP", "£ Pound"], ["AED", "AED Dirham"], ["SGD", "S$ Singapore dollar"], ["AUD", "A$ Australian dollar"], ["CAD", "C$ Canadian dollar"], ["JPY", "¥ Yen"]];
const SYM: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£", AED: "AED ", SGD: "S$", AUD: "A$", CAD: "C$", JPY: "¥" };
// A typed currency is printed as typed, before the amount, in any script.
const curOpt = own(sel("cur", "Currency", CUR), { kind: "text", placeholder: "A code or symbol, like CHF", default: "CHF" });
// Lakh/crore grouping (12,34,567) only for rupees; other currencies group in thousands.
const moneyOf = (n: number, c: unknown) => `${SYM[String(c)] ?? (String(c).trim() ? `${String(c).trim()} ` : "")}${n.toLocaleString(String(c) === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: String(c) === "JPY" ? 0 : 2, maximumFractionDigits: String(c) === "JPY" ? 0 : 2 })}`;
// "Rupees Twelve Thousand and Fifty Paise Only": the fraction is spelled out too.
const amountWords = (total: number, cur: string) => {
  const cents = cur === "JPY" ? 0 : Math.round(total * 100), whole = cur === "JPY" ? Math.round(total) : Math.floor(cents / 100), frac = cents % 100;
  const w = (x: number) => words(x, cur === "INR").replace(/\b\w/g, (c) => c.toUpperCase());
  return `Amount in words: ${cur === "INR" ? "Rupees" : cur} ${w(whole)}${frac ? ` and ${w(frac)} ${cur === "INR" ? "Paise" : cur === "GBP" ? "Pence" : "Cents"}` : ""} Only`;
};
// A date typed as yyyy-mm-dd, printed the way the paper's reader expects.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dateAs = (iso: unknown, f: unknown) => {
  const m = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso ?? "");
  const [, y, mo, d] = m;
  switch (String(f || "dmy-short")) {
    case "dd/mm/yyyy": return `${d}/${mo}/${y}`;
    case "mm/dd/yyyy": return `${mo}/${d}/${y}`;
    case "dd.mm.yyyy": return `${d}.${mo}.${y}`;
    case "dd-mm-yyyy": return `${d}-${mo}-${y}`;
    case "yyyy-mm-dd": return `${y}-${mo}-${d}`;
    case "mdy-short": return `${MONTHS[+mo - 1]} ${+d}, ${y}`;
    default: return `${+d} ${MONTHS[+mo - 1]} ${y}`;
  }
};
// The money part of a paper: discounts (a percentage and/or an amount), tax
// added to the prices or already in them, shipping, rounding to whole units,
// and what's been paid so far.
const minorUnits = (cur: unknown) => cur === "JPY" ? 1 : 100;
function roundedMoney(n: number, cur: unknown) {
  const scale = minorUnits(cur);
  return Math.sign(n) * Math.round((Math.abs(n) + Number.EPSILON * Math.abs(n)) * scale) / scale;
}
export function totals(sub: number, o: Record<string, unknown>) {
  const round = (n: number) => roundedMoney(n, o.cur);
  sub = round(sub);
  const pct = round(sub * num(o.disc) / 100), flat = round(Math.max(0, num(o.discAmt)));
  const disc = Math.min(sub, round(pct + flat));
  const rate = num(o.tax) / 100, after = round(sub - disc);
  const taxable = o.incl ? round(after / (1 + rate)) : after;
  const tax = round(o.incl ? after - taxable : taxable * rate);
  const ship = round(num(o.ship));
  const exact = round(taxable + tax + ship);
  const whole = o.round && String(o.cur) !== "JPY" ? Math.round(exact) : exact;
  const paid = round(Math.max(0, num(o.paidAmt)));
  return { sub, pct, flat, disc, taxable, tax, ship, roundOff: round(whole - exact), total: whole, paid, due: round(whole - paid) };
}

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const later = (days: number) => { const d = new Date(Date.now() + days * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

type Kind = { title: string; numLabel: string; prefix: string; partyLabel: string; prices: boolean; due?: string; paid?: boolean; extra?: Opt[]; items: string; hours?: boolean; signature?: boolean; note: string };
const KINDS: Record<string, Kind> = {
  invoice: { title: "INVOICE", numLabel: "Invoice #", prefix: "INV-", partyLabel: "Bill to", prices: true, due: "Due date", items: "Website design | 1 | 45000\nHosting (12 months) | 12 | 800\nLogo refresh | 1 | 12000", note: "Thank you for your business. Payment within 15 days by bank transfer." },
  receipt: { title: "RECEIPT", numLabel: "Receipt #", prefix: "RCT-", partyLabel: "Received from", prices: true, paid: true, items: "Coffee | 2 | 180\nBagel | 1 | 120", note: "Paid in full. Thank you!" },
  quote: { title: "QUOTATION", numLabel: "Quote #", prefix: "QT-", partyLabel: "Prepared for", prices: true, due: "Valid until", items: "Kitchen cabinets | 1 | 185000\nInstallation | 1 | 25000", note: "Prices valid for 30 days. 50% advance to confirm the order." },
  bill: { title: "BILL", numLabel: "Bill #", prefix: "B-", partyLabel: "Customer", prices: true, items: "Item one | 2 | 250\nItem two | 1 | 400", note: "" },
  expense: { title: "EXPENSE REPORT", numLabel: "Report #", prefix: "EXP-", partyLabel: "Submitted to", prices: true, items: "2026-11-02 Taxi to client | 1 | 640\n2026-11-02 Lunch meeting | 1 | 1850\n2026-11-05 Train ticket | 1 | 1200", note: "Receipts attached.", signature: true },
  packing: { title: "PACKING SLIP", numLabel: "Order #", prefix: "ORD-", partyLabel: "Ship to", prices: false, items: "Ceramic mug (blue) | 2 | 0\nTea sampler box | 1 | 0", note: "Please check the contents on arrival." },
  po: { title: "PURCHASE ORDER", numLabel: "PO #", prefix: "PO-", partyLabel: "Vendor", prices: true, due: "Delivery by", items: "A4 paper (box of 5) | 10 | 1450\nToner cartridge | 4 | 3200", note: "Please quote the PO number on your invoice.", signature: true },
  proforma: { title: "PROFORMA INVOICE", numLabel: "Proforma #", prefix: "PF-", partyLabel: "Bill to", prices: true, due: "Valid until", items: "Export carton (500 units) | 1 | 95000", note: "This is not a tax invoice." },
  credit: { title: "CREDIT NOTE", numLabel: "Credit note #", prefix: "CN-", partyLabel: "Issued to", prices: true, items: "Return: damaged item | 1 | 1200", note: "Refers to invoice INV-0042.", extra: [tx("ref", "Original invoice", "INV-0042")] },
  hours: { title: "INVOICE", numLabel: "Invoice #", prefix: "INV-", partyLabel: "Bill to", prices: true, due: "Due date", hours: true, items: "Design review | 6.5 | 2500\nFrontend build | 22 | 2500\nMeetings | 3 | 2000", note: "Hours from the attached timesheet." },
};

// Characters the standard PDF fonts can draw (WinAnsi); others become close
// stand-ins, used only when no bundled font has a glyph.
const winAnsi = (s: string) => s.replace(/₹/g, "Rs.").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/[^\x20-\x7e\xa0-\xff€£¥•…\n]/g, "?");

const parseItems = (o: Record<string, unknown>) => String(o.items).split(/\r?\n/).map((l) => l.split("|").map((x) => x.trim())).filter((x) => x[0]).map(([d, q, p, c]) => ({ d, q: num(q, 1), p: num(p, 0), c: c ?? "" }));

async function documentPdf(k: Kind, o: Record<string, unknown>) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const { layoutText } = await import("../pdf/fonts");
  const doc = await PDFDocument.create();
  doc.setTitle(`${k.title} ${o.num}`);
  doc.setProducer("AllKit");
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const A4: [number, number] = o.size === "letter" ? [612, 792] : o.size === "legal" ? [612, 1008] : [595.28, 841.89];
  let page = doc.addPage(A4);
  const [W, H] = A4;
  const M = 48;
  const hex = String(o.accent || "#6b4eff").replace("#", "");
  const accent = rgb(parseInt(hex.slice(0, 2), 16) / 255, parseInt(hex.slice(2, 4), 16) / 255, parseInt(hex.slice(4, 6), 16) / 255);
  const ink = rgb(0.11, 0.11, 0.1), muted = rgb(0.45, 0.45, 0.42), line = rgb(0.88, 0.88, 0.85);
  // Text the standard font can draw (WinAnsi) goes in Helvetica; anything else
  // (Hindi, Arabic, CJK, Cyrillic, ₹…) in the site's bundled fonts, Arimo with
  // Noto for other scripts. Only a character no bundled font has becomes a stand-in.
  const plain = (s: string) => !/[^\x20-\x7e\xa0-\xff€£¥•…“”‘’–—\n]/.test(s);
  const laid = async (s: string, size: number, f: typeof reg) => (plain(s) ? null : layoutText(doc, s, size, f === bold, "arimo"));
  const widthOf = async (s: string, size: number, f: typeof reg) => (await laid(s, size, f))?.width ?? f.widthOfTextAtSize(winAnsi(s), size);
  const text = async (s: string, x: number, y: number, size = 10, f = reg, color = ink, align: "l" | "r" | "c" = "l") => {
    const l = await laid(s, size, f);
    const w = l ? l.width : f.widthOfTextAtSize(winAnsi(s), size);
    const x0 = align === "r" ? x - w : align === "c" ? x - w / 2 : x;
    if (!l) { page.drawText(winAnsi(s), { x: x0, y, size, font: f, color }); return; }
    for (const r of l.runs) page.drawText(r.text, { x: x0 + r.x, y, size, font: r.font, color });
  };
  const wrap = async (s: string, width: number, size = 10, f = reg) => {
    const out: string[] = [];
    for (const para of s.split("\n")) {
      let cur = "";
      for (const w of para.split(" ")) { const t = cur ? `${cur} ${w}` : w; if (cur && (await widthOf(t, size, f)) > width) { out.push(cur); cur = w; } else cur = t; }
      out.push(cur);
    }
    return out;
  };
  page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: accent });
  let y = H - 64;
  // A logo, top left, at most 160 × 48 pt; the business name goes under it.
  const logo = String(o.logo ?? "").match(/^data:image\/(png|jpeg);base64,(.+)$/);
  if (logo) {
    const data = Uint8Array.from(atob(logo[2]), (c) => c.charCodeAt(0));
    const img = logo[1] === "png" ? await doc.embedPng(data) : await doc.embedJpg(data);
    const k0 = Math.min(160 / img.width, 48 / img.height);
    const lw = img.width * k0, lh = img.height * k0;
    page.drawImage(img, { x: M, y: H - 28 - lh, width: lw, height: lh });
    y = Math.min(y, H - 28 - lh - 22);
  }
  await text(String(o.from_name || "Your business"), M, y, 16, bold);
  await text(k.title, W - M, y, 20, bold, accent, "r");
  y -= 18;
  for (const l of await wrap(String(o.from_addr || ""), 250, 9.5)) { await text(l, M, y, 9.5, reg, muted); y -= 13; }
  let ry = H - 84;
  const meta: [string, string][] = [[k.numLabel, String(o.num)], ["Date", dateAs(o.date, o.datefmt)]];
  if (k.due && o.due) meta.push([k.due, dateAs(o.due, o.datefmt)]);
  if (o.ref) meta.push(["Reference", String(o.ref)]);
  for (const [a, v] of meta) { await text(a, W - M - 120, ry, 9.5, reg, muted); await text(v, W - M, ry, 9.5, bold, ink, "r"); ry -= 14; }
  y = Math.min(y, ry) - 24;
  await text(k.partyLabel.toUpperCase(), M, y, 8.5, bold, muted);
  // A different delivery address sits beside the billing one.
  const shipTo = String(o.ship_addr ?? "").trim();
  let sy = y;
  if (shipTo) {
    const sx = W / 2 + 20;
    await text("SHIP TO", sx, sy, 8.5, bold, muted);
    sy -= 15;
    for (const [i, l] of (await wrap(shipTo, W - M - sx, 9.5)).entries()) { await text(l, sx, sy, i ? 9.5 : 11.5, i ? reg : bold, i ? muted : ink); sy -= i ? 13 : 14; }
  }
  y -= 15;
  await text(String(o.to_name || ""), M, y, 11.5, bold);
  y -= 14;
  for (const l of await wrap(String(o.to_addr || ""), shipTo ? W / 2 - M - 10 : 280, 9.5)) { await text(l, M, y, 9.5, reg, muted); y -= 13; }
  y = Math.min(y, sy) - 18;
  // Room for `h` more points on this page, or a new page.
  const need = (h: number) => { if (y - h < 56) { page = doc.addPage(A4); y = H - 64; } };

  // Items: "description | qty | price" per line, and an optional fourth part
  // (an HSN/SAC or item code) that gets its own column.
  const items = parseItems(o);
  const cols = k.prices ? [M, W - M - 230, W - M - 120, W - M] : [M, W - M];
  const codes = items.some((it) => it.c);
  const codeX = (k.prices ? cols[1] : W - M - 60) - 70;
  const descW = codes ? codeX - M - 12 : k.prices ? cols[1] - cols[0] - 20 : W - 2 * M - 60;
  const header = async () => {
    page.drawRectangle({ x: M - 6, y: y - 6, width: W - 2 * M + 12, height: 22, color: rgb(0.96, 0.96, 0.94) });
    await text("Description", cols[0], y + 1, 9, bold, muted);
    if (codes) await text(String(o.codeName || "HSN/SAC"), codeX, y + 1, 9, bold, muted);
    if (k.prices) { await text(k.hours ? "Hours" : "Qty", cols[1] + 40, y + 1, 9, bold, muted, "r"); await text(k.hours ? "Rate" : "Price", cols[2] + 40, y + 1, 9, bold, muted, "r"); await text("Amount", cols[3], y + 1, 9, bold, muted, "r"); }
    else await text("Qty", cols[1], y + 1, 9, bold, muted, "r");
    y -= 26;
  };
  await header();
  let sub = 0;
  for (const it of items) {
    const amount = roundedMoney(it.q * it.p, o.cur);
    sub += amount;
    const desc = await wrap(it.d, descW, 10);
    if (y - desc.length * 13 < 140) { page = doc.addPage(A4); y = H - 64; await header(); }
    for (const [i, l] of desc.entries()) await text(l, cols[0], y - i * 13, 10);
    if (it.c) await text(it.c, codeX, y, 9.5, reg, muted);
    if (k.prices) { await text(fmt(it.q, 2), cols[1] + 40, y, 10, reg, ink, "r"); await text(moneyOf(it.p, o.cur), cols[2] + 40, y, 10, reg, ink, "r"); await text(moneyOf(amount, o.cur), cols[3], y, 10, bold, ink, "r"); }
    else await text(fmt(it.q, 2), cols[1], y, 10, reg, ink, "r");
    y -= desc.length * 13 + 6;
    page.drawLine({ start: { x: M - 6, y: y + 2 }, end: { x: W - M + 6, y: y + 2 }, thickness: 0.6, color: line });
    y -= 8;
  }
  let t = totals(sub, o);
  if (k.prices) {
    const rate = num(o.tax);
    const rows: [string, string, boolean?][] = [[o.incl ? "Subtotal (tax included)" : "Subtotal", moneyOf(sub, o.cur)]];
    if (t.disc) rows.push([`Discount${t.pct ? ` (${num(o.disc)}%${t.flat ? " and " + moneyOf(t.flat, o.cur) : ""})` : ""}`, `-${moneyOf(t.disc, o.cur)}`]);
    if (o.incl && t.tax) rows.push(["Taxable value", moneyOf(t.taxable, o.cur)]);
    if (t.tax) {
      const inc = o.incl ? ", included" : "";
      if (o.gst) { const half = roundedMoney(t.tax / 2, o.cur); rows.push([`CGST (${rate / 2}%${inc})`, moneyOf(half, o.cur)]); rows.push([`SGST (${rate / 2}%${inc})`, moneyOf(t.tax - half, o.cur)]); }
      else rows.push([`${o.taxName || "Tax"} (${rate}%${inc})`, moneyOf(t.tax, o.cur)]);
    }
    if (t.ship) rows.push(["Shipping", moneyOf(t.ship, o.cur)]);
    if (Math.abs(t.roundOff) >= 0.005) rows.push(["Round off", `${t.roundOff < 0 ? "-" : "+"}${moneyOf(Math.abs(t.roundOff), o.cur)}`]);
    const label = k.paid ? "Paid" : k.title === "CREDIT NOTE" ? "Credit" : "Total";
    if (t.paid && !k.paid) {
      rows.push([label, moneyOf(t.total, o.cur)]);
      rows.push(["Paid so far", `-${moneyOf(t.paid, o.cur)}`]);
      rows.push([t.due < 0 ? "Overpaid" : "Balance due", moneyOf(Math.abs(t.due), o.cur), true]);
    } else rows.push([label, moneyOf(t.total, o.cur), true]);
    need(rows.length * 18 + 40);
    y -= 6;
    for (const [a, v, big] of rows) {
      // The highlighted row's bar starts below the row above it.
      if (big) { y -= 6; page.drawRectangle({ x: W - M - 220, y: y - 8, width: 226, height: 26, color: accent }); await text(a, W - M - 210, y, 11, bold, rgb(1, 1, 1)); await text(v, W - M, y, 12, bold, rgb(1, 1, 1), "r"); y -= 26; }
      else { await text(a, W - M - 210, y, 10, reg, muted); await text(v, W - M, y, 10, reg, ink, "r"); y -= 16; }
    }
    if (o.words) { y -= 6; for (const l of await wrap(amountWords(t.total, String(o.cur)), W - 2 * M, 9)) { need(12); await text(l, M, y, 9, reg, muted); y -= 12; } }
  } else t = { ...t, total: sub };
  y -= 18;
  if (o.notes) { need(30); await text("NOTES", M, y, 8.5, bold, muted); y -= 14; for (const l of await wrap(String(o.notes), W - 2 * M, 9.5)) { need(13); await text(l, M, y, 9.5, reg, ink); y -= 13; } }
  // A QR code to pay with: UPI (with the amount due, in rupees) or a payment link.
  const qrText = !k.prices || k.paid ? "" : o.payqr === "upi" && String(o.upi ?? "").includes("@")
    ? `upi://pay?${new URLSearchParams({ pa: String(o.upi).trim(), pn: String(o.from_name || ""), ...(String(o.cur) === "INR" && t.due > 0 ? { am: t.due.toFixed(2) } : {}), cu: "INR", tn: `${k.title} ${o.num}`.slice(0, 50) }).toString()}`
    : o.payqr === "link" && /^https?:\/\/\S+$/i.test(String(o.paylink ?? "").trim()) ? String(o.paylink).trim() : "";
  if (o.pay || qrText) {
    const Q = 86;
    need(qrText ? Q + 40 : 40);
    y -= 8;
    await text("PAYMENT DETAILS", M, y, 8.5, bold, muted);
    const top = y;
    y -= 14;
    for (const l of await wrap(String(o.pay || ""), W - 2 * M - (qrText ? Q + 24 : 0), 9.5)) { await text(l, M, y, 9.5); y -= 13; }
    if (qrText) {
      const { qrMatrix } = await import("./lib/qr");
      const m = qrMatrix(qrText, "M"), cell = Q / m.length, x0 = W - M - Q, y0 = top + 4;
      m.forEach((row, r) => row.forEach((on, c) => { if (on) page.drawRectangle({ x: x0 + c * cell, y: y0 - (r + 1) * cell, width: cell + 0.02, height: cell + 0.02, color: ink }); }));
      await text(o.payqr === "upi" ? "Scan to pay with any UPI app" : "Scan to pay", W - M - Q / 2, y0 - Q - 12, 8, reg, muted, "c");
      y = Math.min(y, y0 - Q - 22);
    }
  }
  // The toggle defaults to on for kinds that usually carry a signature; turning it off removes it.
  // A picture of the signature goes above the line.
  if (o.sign) {
    const sig = String(o.signImg ?? "").match(/^data:image\/(png|jpeg);base64,(.+)$/);
    need(sig ? 100 : 60);
    const sy = Math.max(70, y - (sig ? 70 : 40));
    if (sig) {
      const data = Uint8Array.from(atob(sig[2]), (c) => c.charCodeAt(0));
      const img = sig[1] === "png" ? await doc.embedPng(data) : await doc.embedJpg(data);
      const k1 = Math.min(170 / img.width, 54 / img.height);
      page.drawImage(img, { x: W - M - 90 - (img.width * k1) / 2, y: sy + 3, width: img.width * k1, height: img.height * k1 });
    }
    page.drawLine({ start: { x: W - M - 180, y: sy }, end: { x: W - M, y: sy }, thickness: 0.8, color: muted });
    await text("Authorised signature", W - M, sy - 13, 9, reg, muted, "r");
  }
  // The footer on every page.
  const pages = doc.getPages();
  for (const p of pages) { page = p; await text(String(o.footer || ""), W / 2, 28, 8.5, reg, muted, "c"); }
  const bytes = await doc.save();
  return { blob: new Blob([bytes as BlobPart], { type: "application/pdf" }), total: t.total, due: t.paid && !k.paid ? t.due : null };
}

// E-invoice XML next to (or inside) the invoice PDF, for buyers whose systems read invoices by machine.
const EIN = { group: "E-invoice" } as const;
const whenE = { key: "einv", is: ["facturx", "ubl", "both"] };
const EINV_OPTS: Opt[] = [
  { ...sel("einv", "E-invoice", [["none", "PDF only"], ["facturx", "Factur-X / ZUGFeRD: PDF/A-3 with the XML inside"], ["ubl", "Peppol UBL XML, next to the PDF"], ["both", "Both"]], "none"), ...EIN, help: "A machine-readable copy of this invoice, for European public buyers and Peppol networks. Needs an email and a tax number for you and the customer, written in the address blocks." },
  { ...tx("ecountry", "Your country (2 letters)", "IN"), ...EIN, when: whenE },
  { ...tx("bcountry", "Customer's country (2 letters)", "IN"), ...EIN, when: whenE },
  { ...tx("bref", "Customer's reference or PO number", ""), ...EIN, when: whenE, help: "Public buyers usually require one. Left empty, the invoice number is used." },
  { ...tx("iban", "Your IBAN or bank account (to pay into)", ""), ...EIN, when: whenE },
];
async function eInvoiceOut(k: Kind, o: Record<string, unknown>, r: { blob: Blob; total: number; due: number | null }): Promise<Out> {
  const { einvTotals, einvProblems, einvFatal, partyOf, ublInvoice, facturxXml, embedFacturX } = await import("./lib/einvoice");
  const cur = String(o.cur ?? "").trim().toUpperCase();
  const items = parseItems(o), t = totals(items.reduce((s, it) => s + roundedMoney(it.q * it.p,o.cur), 0), o);
  const e = {
    num: String(o.num ?? "").trim(), date: String(o.date ?? ""), due: o.due ? String(o.due) : undefined, cur,
    buyerRef: String(o.bref ?? "").trim() || undefined, note: String(o.notes ?? "").trim() || undefined,
    seller: partyOf(String(o.from_name ?? ""), String(o.from_addr ?? ""), String(o.ecountry ?? "").trim().toUpperCase()),
    buyer: partyOf(String(o.to_name ?? ""), String(o.to_addr ?? ""), String(o.bcountry ?? "").trim().toUpperCase()),
    unit: k.hours ? "HUR" : "C62", lines: items.map((it) => ({ name: it.d, code: it.c || undefined, qty: it.q, price: it.p })),
    gross: !!o.incl, rate: num(o.tax), discount: t.disc, shipping: t.ship, round: !!o.round && cur !== "JPY", prepaid: t.paid,
    iban: String(o.iban ?? "").replace(/\s+/g, "") || undefined, pay: String(o.pay ?? "").trim() || undefined,
  };
  const fatal = einvFatal(e);
  if (fatal) return { error: fatal };
  const name = String(o.num || "invoice").replace(/[^\w.-]+/g, "_"), kind = String(o.einv);
  const files: OutFile[] = [];
  const notes: string[] = [];
  if (kind === "facturx" || kind === "both") {
    const { pdfToPdfa } = await import("../pdf/convert");
    const [a] = await pdfToPdfa(new File([r.blob], `${name}.pdf`, { type: "application/pdf" }), { pdfaDpi: "150", keepText: true, pdfaLevel: "3b" });
    const bytes = await embedFacturX(new Uint8Array(await a.blob.arrayBuffer()), facturxXml(e));
    files.push({ name: `${name}.pdf`, blob: new Blob([bytes as BlobPart], { type: "application/pdf" }), detail: km("Factur-X / ZUGFeRD, EN 16931 profile") });
    const bad = (a.report as { issues?: unknown[] } | undefined)?.issues?.length;
    if (bad) notes.push(km("The PDF/A check found {n} issues.", { n: bad }));
  }
  if (kind === "ubl" || kind === "both") {
    if (kind === "ubl") files.push({ name: `${name}.pdf`, blob: r.blob });
    files.push({ name: `${name}-ubl.xml`, blob: new Blob([ublInvoice(e)], { type: "application/xml" }), detail: km("Peppol BIS Billing 3.0 (UBL 2.1)") });
  }
  const tt = einvTotals(e);
  const pdfPays = r.due ?? r.total;
  if (Math.abs(tt.payable - pdfPays) >= 0.005) notes.push(km("The XML's amount to pay ({xml}) differs from the PDF's ({pdf}) by rounding of the lines.", { xml: moneyOf(tt.payable, cur), pdf: moneyOf(pdfPays, cur) }));
  const missing = einvProblems(e);
  if (missing.length) notes.push(km("Before sending it to a buyer's system, add: {what}.", { what: missing.join("; ") }));
  return { files, note: [km("Total {total}", { total: moneyOf(tt.payable, cur) }), ...notes].join(" · ") };
}

export function invoiceTrace(o: Record<string,unknown>) {
  const items=parseItems(o);
  const format=(n:number)=>moneyOf(n,o.cur);
  const amounts=items.map(it=>roundedMoney(it.q*it.p,o.cur));
  const t=totals(amounts.reduce((n,v)=>n+v,0),o);
  return [
    ...items.map((it,i)=>(i+1)+". "+it.q+" × "+it.p+" → "+format(amounts[i])),
    "Subtotal "+format(t.sub),"Discount −"+format(t.disc),"Taxable "+format(t.taxable),
    "Tax "+format(t.tax)+(o.incl?" (included)":""),"Shipping "+format(t.ship),"Rounding "+format(t.roundOff),
    "Total "+format(t.total),...(t.paid?["Paid "+format(t.paid),"Balance "+format(t.due)]:[])
  ].join("\n");
}
const docTool = (slugName: string, name: string, desc: string, kind: string, featured = false): KitTool => {
  const k = KINDS[kind];
  // Headings over the settings, in the order they appear on the paper.
  const G: Record<string, string> = { from_name: "From", from_addr: "From", to_name: k.partyLabel, to_addr: k.partyLabel, ship_addr: k.partyLabel, num: "Details", date: "Details", due: "Details", datefmt: "Details", items: "Items", codeName: "Items", notes: "Notes and payment", pay: "Notes and payment", payqr: "Notes and payment", upi: "Notes and payment", paylink: "Notes and payment", logo: "Look", accent: "Look", size: "Look", sign: "Look", signImg: "Look", footer: "Look" };
  const grouped = (list: Opt[]) => { let last = "Details"; return list.map((x) => { const g = x.group ?? G[x.key] ?? (["cur", "tax", "gst", "taxName", "incl", "disc", "discAmt", "ship", "round", "paidAmt"].includes(x.key) ? "Money" : last); last = g; return { ...x, group: g } as Opt; }); };
  const shipKinds = ["invoice", "proforma", "quote", "bill", "po", "hours"];
  return b({
    slug: slugName, name, desc, featured, live: true,
    opts: grouped([
      tx("from_name", "Your business", "Studio Nine"), ta("from_addr", "Your address, tax ID, contact", "12 MG Road, Bengaluru 560001\nGSTIN 29ABCDE1234F1Z5 · hello@studionine.in", 2),
      tx("to_name", k.partyLabel, "Acme Traders Pvt Ltd"), ta("to_addr", `${k.partyLabel} address`, "44 Park Street, Kolkata 700016", 2),
      ...(shipKinds.includes(kind) ? [{ ...ta("ship_addr", "Ship to, if not the same (name, then address)", "", 2), placeholder: "Acme Warehouse\nPlot 7, Dankuni 712311" } as Opt] : []),
      tx("num", k.numLabel, `${k.prefix}${String(42).padStart(4, "0")}`), { key: "date", label: "Date", type: "date", default: today() },
      ...(k.due ? [{ key: "due", label: k.due, type: "date", default: later(15) } as Opt] : []),
      sel("datefmt", "Dates printed as", [["dmy-short", "4 Dec 2026"], ["mdy-short", "Dec 4, 2026"], ["dd/mm/yyyy", "04/12/2026"], ["mm/dd/yyyy", "12/04/2026"], ["dd.mm.yyyy", "04.12.2026"], ["dd-mm-yyyy", "04-12-2026"], ["yyyy-mm-dd", "2026-12-04"]]),
      ...(k.extra ?? []),
      { key: "items", label: k.prices ? `Items: description | ${k.hours ? "hours | rate" : "qty | price"} (one per line)` : "Items: description | qty (one per line)", type: "textarea", default: k.items, rows: 5, help: "Add a fourth part, like | 998314, for an HSN/SAC or item code: it gets its own column." } as Opt,
      tx("codeName", "Code column heading", "HSN/SAC"),
      ...(k.prices ? [curOpt, nm("tax", "Tax rate", kind === "receipt" ? 5 : 18, 0, 100, 0.5, "%"), tog("gst", "Split tax into CGST + SGST", kind !== "receipt"), tx("taxName", "Tax name", "GST"), tog("incl", "Prices already include tax"), nm("disc", "Discount", 0, 0, 100, 0.5, "%"), nm("discAmt", "Discount, as an amount", 0, 0), nm("ship", "Shipping", 0, 0), tog("round", "Round the total to a whole number"), ...(!k.paid && kind !== "credit" ? [nm("paidAmt", "Paid so far (shows the balance due)", 0, 0)] : []), tog("words", "Amount in words", true)] : []),
      ...(kind === "invoice" || kind === "hours" ? EINV_OPTS : []),
      ta("notes", "Notes", k.note, 2), ...(k.prices && !k.paid ? [ta("pay", "Payment details", "Bank: HDFC Bank · A/C 50100123456789 · IFSC HDFC0001234 · UPI studionine@hdfcbank", 2), sel("payqr", "Payment QR code", [["none", "None"], ["upi", "UPI (India), with the amount due"], ["link", "A payment link"]]), { ...tx("upi", "UPI ID", "studionine@hdfcbank"), when: { key: "payqr", is: ["upi"] } } as Opt, { ...tx("paylink", "Payment link (https://…)", "", "https://pay.example.com/inv-0042"), when: { key: "payqr", is: ["link"] } } as Opt] : []),
      pic("logo", "Logo (PNG or JPEG)"), col("accent", "Accent colour", "#6b4eff"), sel("size", "Paper", [["a4", "A4"], ["letter", "US Letter"], ["legal", "US Legal"]]), tog("sign", "Signature line", !!k.signature), { ...pic("signImg", "Signature picture (PNG or JPEG)"), when: { key: "sign", is: [true] } } as Opt, tx("footer", "Footer", "Made privately with AllKit"),
    ]),
    run: async ({ o }) => { const r = await documentPdf(k, o); if ((kind === "invoice" || kind === "hours") && o.einv && o.einv !== "none") return eInvoiceOut(k, o, r); return { pdf: r.blob, name: `${String(o.num || kind).replace(/[^\w.-]+/g, "_")}.pdf`, note: k.prices ? (r.due === null ? km("Total {total}", { total: moneyOf(r.total, o.cur) }) : r.due < 0 ? km("Total {total}, overpaid {due}", { total: moneyOf(r.total, o.cur), due: moneyOf(Math.abs(r.due), o.cur) }) : km("Total {total}, balance due {due}", { total: moneyOf(r.total, o.cur), due: moneyOf(Math.abs(r.due), o.cur) })) : undefined }; },
  });
};

const calcTool = (slugName: string, name: string, desc: string, opts: Opt[], run: (o: Record<string, number | string | boolean>) => [string, string | number][]): KitTool =>
  b({ slug: slugName, name, desc, opts, run: ({ o }) => ({ stats: run(o) }) });
// A share of 0 has no value; say so instead of "—%".
const pc = (n: number) => (Number.isFinite(n) ? `${fmt(n, 2)}%` : km("Undefined (÷ 0)"));
const cu = own(sel("c", "Currency", [["₹", "₹"], ["$", "$"], ["€", "€"], ["£", "£"], ["", "None"]]), { kind: "text", placeholder: "Any symbol or code", default: "CHF" });
const mo = (n: number, c: unknown) => `${c ?? ""}${fmt(n, 2)}`;

export const BUSINESS_TOOLS: KitTool[] = [
  docTool("invoice-generator", "Invoice Generator", "Professional invoices with line items, tax and discounts, saved as PDF", "invoice", true),
  docTool("receipt-generator", "Receipt Generator", "Payment receipts as printable PDFs", "receipt", true),
  docTool("quote-generator", "Quotation Generator", "Price quotes with validity dates, as PDF", "quote"),
  docTool("bill-generator", "Simple Bill Generator", "A quick bill for a customer", "bill"),
  docTool("expense-report", "Expense Report", "Itemized expenses for reimbursement", "expense"),
  docTool("packing-slip", "Packing Slip", "Shipment contents without prices", "packing"),
  docTool("purchase-order", "Purchase Order Generator", "POs for vendors with delivery dates", "po"),
  docTool("proforma-invoice", "Proforma Invoice", "A preliminary invoice for advance payment or customs", "proforma"),
  docTool("credit-note", "Credit Note Generator", "Refunds and adjustments against an invoice", "credit"),
  docTool("invoice-hours", "Hourly Invoice", "Bill by hours and rate from your timesheet", "hours"),
  calcTool("profit-margin", "Profit Margin Calculator", "Margin, markup and profit from cost and price", [nm("cost", "Cost", 600), nm("price", "Selling price", 1000), cu], (o) => { const p = num(o.price) - num(o.cost); return [[km("Profit"), mo(p, o.c)], [km("Gross margin"), pc((p / num(o.price)) * 100)], [km("Markup"), pc((p / num(o.cost)) * 100)]]; }),
  calcTool("markup-calculator", "Markup Calculator", "Selling price from cost and a markup or target margin", [nm("cost", "Cost", 600), nm("markup", "Markup", 50, 0, 1000, 1, "%"), nm("margin", "Or target margin", 40, 0, 99, 1, "%"), cu], (o) => [[km("Price at markup"), mo(num(o.cost) * (1 + num(o.markup) / 100), o.c)], [km("Price at margin"), mo(num(o.cost) / (1 - num(o.margin) / 100), o.c)], [km("Margin from that markup"), pc((num(o.markup) / (100 + num(o.markup))) * 100)]]),
  calcTool("break-even-calculator", "Break-Even Calculator", "Units and revenue needed to cover fixed costs", [nm("fixed", "Fixed costs (per month)", 150000), nm("price", "Price per unit", 500), nm("var", "Variable cost per unit", 220), cu], (o) => { const cm = num(o.price) - num(o.var); const u0 = num(o.fixed) / cm; return [[km("Break-even units"), fmt(Math.ceil(u0))], [km("Break-even revenue"), mo(Math.ceil(u0) * num(o.price), o.c)], [km("Contribution margin"), `${mo(cm, o.c)} (${pc((cm / num(o.price)) * 100)})`]]; }),
  calcTool("revenue-calculator", "Revenue Calculator", "Revenue, cost and profit from units and prices", [nm("units", "Units sold", 1200), nm("price", "Price", 499), nm("cost", "Cost per unit", 180), nm("fixed", "Fixed costs", 100000), cu], (o) => { const r = num(o.units) * num(o.price), c = num(o.units) * num(o.cost) + num(o.fixed); return [[km("Revenue"), mo(r, o.c)], [km("Costs"), mo(c, o.c)], [km("Profit"), mo(r - c, o.c)], [km("Net margin"), pc(((r - c) / r) * 100)]]; }),
  calcTool("commission-calculator", "Commission Calculator", "Commission on a sale, flat or tiered", [nm("sale", "Sale amount", 250000), nm("rate", "Rate", 5, 0, 100, 0.25, "%"), nm("base", "Base pay", 0), cu], (o) => { const c = (num(o.sale) * num(o.rate)) / 100; return [[km("Commission"), mo(c, o.c)], [km("Total pay"), mo(c + num(o.base), o.c)]]; }),
  calcTool("salary-calculator", "Salary Converter", "Annual, monthly, weekly, daily and hourly pay", [nm("amt", "Amount", 1200000), sel("per", "Per", [["y", "Year"], ["m", "Month"], ["w", "Week"], ["d", "Day"], ["h", "Hour"]]), nm("hours", "Hours per week", 40, 1, 100), nm("days", "Days per week", 5, 1, 7), cu], (o) => { const hy = num(o.hours) * 52, dy = num(o.days) * 52; const yr = { y: 1, m: 12, w: 52, d: dy, h: hy }[String(o.per) as "y"] * num(o.amt); return [[km("Yearly"), mo(yr, o.c)], [km("Monthly"), mo(yr / 12, o.c)], [km("Weekly"), mo(yr / 52, o.c)], [km("Daily"), mo(yr / dy, o.c)], [km("Hourly"), mo(yr / hy, o.c)]]; }),
  calcTool("roi-calculator", "ROI Calculator", "Return on investment, total and per year", [nm("cost", "Invested", 100000), nm("gain", "Returned", 145000), nm("y", "Years", 2, 0.1, 100, 0.5)], (o) => { const r = (num(o.gain) - num(o.cost)) / num(o.cost); return [["ROI", pc(r * 100)], [km("Annualized"), pc(((num(o.gain) / num(o.cost)) ** (1 / num(o.y)) - 1) * 100)], [km("Net gain"), fmt(num(o.gain) - num(o.cost))]]; }),
  calcTool("roas-calculator", "ROAS Calculator", "Return on ad spend and break-even ROAS", [nm("spend", "Ad spend", 50000), nm("rev", "Revenue from ads", 210000), nm("margin", "Profit margin", 35, 1, 100, 1, "%")], (o) => [["ROAS", `${fmt(num(o.rev) / num(o.spend), 2)}×`], ["ROAS %", pc((num(o.rev) / num(o.spend)) * 100)], [km("Break-even ROAS"), `${fmt(100 / num(o.margin), 2)}×`], [km("Profit after ads"), fmt((num(o.rev) * num(o.margin)) / 100 - num(o.spend))]]),
  calcTool("conversion-rate", "Conversion Rate Calculator", "Conversion rate, and what an uplift is worth", [nm("visits", "Visitors", 18000), nm("conv", "Conversions", 432), nm("value", "Value per conversion", 1200)], (o) => { const r = num(o.conv) / num(o.visits); return [[km("Conversion rate"), pc(r * 100)], [km("Revenue"), fmt(num(o.conv) * num(o.value))], [km("+1 point would add"), fmt(num(o.visits) * 0.01 * num(o.value))]]; }),
  calcTool("ctr-calculator", "CTR Calculator", "Click-through rate from clicks and impressions", [nm("imp", "Impressions", 120000), nm("clicks", "Clicks", 1850)], (o) => [["CTR", pc((num(o.clicks) / num(o.imp)) * 100)], [km("Impressions per click"), fmt(num(o.imp) / num(o.clicks), 1)]]),
  calcTool("cpm-calculator", "CPM Calculator", "Cost per thousand impressions, cost or impressions", [nm("cost", "Cost", 25000), nm("imp", "Impressions", 500000)], (o) => [["CPM", fmt((num(o.cost) / num(o.imp)) * 1000, 2)], [km("Cost per impression"), fmt(num(o.cost) / num(o.imp), 5)]]),
  calcTool("cpc-calculator", "CPC Calculator", "Cost per click and cost per acquisition", [nm("cost", "Spend", 25000), nm("clicks", "Clicks", 3100), nm("conv", "Conversions", 95)], (o) => [["CPC", fmt(num(o.cost) / num(o.clicks), 2)], ["CPA", fmt(num(o.cost) / num(o.conv), 2)], [km("Click-to-conversion"), pc((num(o.conv) / num(o.clicks)) * 100)]]),
  calcTool("freelance-rate-calculator", "Freelance Rate Calculator", "The hourly rate that pays your target income", [nm("income", "Target yearly income", 1800000), nm("costs", "Yearly business costs", 200000), nm("weeks", "Working weeks", 46, 1, 52), nm("hours", "Billable hours per week", 25, 1, 80), nm("tax", "Tax set-aside", 20, 0, 60, 1, "%"), cu], (o) => { const need = (num(o.income) + num(o.costs)) / (1 - num(o.tax) / 100); const h = num(o.weeks) * num(o.hours); return [[km("Hourly rate"), mo(need / h, o.c)], [km("Day rate (8 h)"), mo((need / h) * 8, o.c)], [km("Billable hours a year"), fmt(h)], [km("Revenue needed"), mo(need, o.c)]]; }),
  calcTool("gst-calculator", "GST Calculator (India)", "Add or remove GST with the CGST, SGST and IGST split", [nm("amt", "Amount", 10000), own(sel("rate", "GST rate", [["5", "5%"], ["12", "12%"], ["18", "18%"], ["28", "28%"], ["3", "3%"], ["0.25", "0.25%"]], "18"), { kind: "number", min: 0, max: 100, step: "any", unit: "%", default: "40" }), sel("mode", "Amount is", [["excl", "Before GST"], ["incl", "Including GST"]]), sel("where", "Supply", [["intra", "Within the state (CGST + SGST)"], ["inter", "Between states (IGST)"]])], (o) => { const r = +o.rate / 100; const net = o.mode === "incl" ? num(o.amt) / (1 + r) : num(o.amt); const g = net * r; return [[km("Net amount"), `₹${fmt(net, 2)}`], ["GST", `₹${fmt(g, 2)}`], ...((o.where === "intra" ? [["CGST", `₹${fmt(g / 2, 2)}`], ["SGST", `₹${fmt(g / 2, 2)}`]] : [["IGST", `₹${fmt(g, 2)}`]]) as [string, string][]), [km("Total"), `₹${fmt(net + g, 2)}`]]; }),
  calcTool("payback-period", "Payback Period Calculator", "How long an investment takes to pay for itself", [nm("cost", "Investment", 500000), nm("cash", "Cash flow per month", 42000)], (o) => { const mths = num(o.cost) / num(o.cash); if (!(num(o.cash) > 0)) return [[km("Payback"), km("Never: cash flow must be above 0")]]; return [[km("Payback"), km("{y|one:# year|other:# years} {m|one:# month|other:# months}", { y: Math.floor(mths / 12), m: fmt(mths % 12, 1) })], [km("In months"), fmt(mths, 1)]]; }),
  calcTool("customer-lifetime-value", "Customer Lifetime Value", "CLV from order value, frequency, margin and churn", [nm("aov", "Average order value", 1500), nm("freq", "Orders per year", 4), nm("margin", "Gross margin", 40, 1, 100, 1, "%"), nm("years", "Average customer lifespan (years)", 3, 0.1, 50, 0.5), nm("cac", "Cost to acquire a customer", 1200)], (o) => { const clv = num(o.aov) * num(o.freq) * (num(o.margin) / 100) * num(o.years); return [[km("Lifetime value (profit)"), fmt(clv)], ["LTV : CAC", `${fmt(clv / num(o.cac), 2)} : 1`], [km("Revenue per customer"), fmt(num(o.aov) * num(o.freq) * num(o.years))]]; }),
  calcTool("invoice-discount-late-fee", "Early Payment and Late Fee Calculator", "Early-payment discount or late fee on an invoice", [nm("amt", "Invoice amount", 100000), nm("disc", "Early-payment discount", 2, 0, 50, 0.5, "%"), nm("late", "Late fee per month", 1.5, 0, 20, 0.25, "%"), nm("months", "Months late", 2, 0, 60)], (o) => [[km("Paid early"), fmt(num(o.amt) * (1 - num(o.disc) / 100))], [km("Paid late"), fmt(num(o.amt) * (1 + (num(o.late) / 100) * num(o.months)))], [km("Annualized discount value"), pc((num(o.disc) / (100 - num(o.disc))) * (365 / 20) * 100)]]),
];
