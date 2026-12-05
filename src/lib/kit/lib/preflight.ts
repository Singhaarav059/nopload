// Print preflight for a PDF: page boxes and bleed, picture resolution at the
// size each is printed, picture colour spaces, font embedding and
// transparency, with a pass, warning or fail for each, the way a print shop
// reads a file. `inspectPrint` reads the file; `judge` applies the rules.
import type { PDFDocument, PDFDict } from "pdf-lib";

export type PageBoxes = { page: number; w: number; h: number; trim: boolean; bleedPt: number | null; rotated: boolean };
export type Placed = { page: number; px: [number, number]; pt: [number, number]; dpi: [number, number] };
export type Colour = "RGB" | "CMYK" | "Gray" | "Spot" | "Other";
export type PrintFacts = {
  pages: PageBoxes[];
  placed: Placed[];
  colours: Record<Colour, number>;
  fontsLoose: string[];
  fontsTotal: number;
  transparency: { alpha: number; softMask: number; blend: number };
  encrypted: boolean;
};
export type Verdict = "pass" | "warn" | "fail";
export type Check = { name: string; verdict: Verdict; detail: string };
export type PrintRules = { minDpi: number; bleedMm: number; needCmyk: boolean };

type Matrix = [number, number, number, number, number, number];
const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const asMatrix = (v: unknown): Matrix | null =>
  (Array.isArray(v) || ArrayBuffer.isView(v)) && (v as ArrayLike<unknown>).length === 6 && Array.from(v as ArrayLike<unknown>).every((x) => typeof x === "number") ? (Array.from(v as ArrayLike<number>) as Matrix) : null;

/** Pictures with the size they are printed at, from the page's drawing operators (form XObjects included). */
export function placements(ops: { fnArray: number[]; argsArray: unknown[][] }, OPS: Record<string, number>, page: number): Placed[] {
  const out: Placed[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  const dims = (a: unknown[] | undefined, fn: number): [number, number] | null => {
    if (!a) return null;
    if (fn === OPS.paintImageXObject || fn === OPS.paintImageXObjectRepeat) return typeof a[1] === "number" && typeof a[2] === "number" ? [a[1], a[2]] : null;
    const im = a[0] as { width?: number; height?: number } | undefined;
    return im && typeof im.width === "number" && typeof im.height === "number" ? [im.width, im.height] : null;
  };
  const isImage = new Set([OPS.paintImageXObject, OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) { const m = asMatrix(args); if (m) ctm = mul(ctm, m); }
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); const m = asMatrix(args?.[0]); if (m) ctm = mul(ctm, m); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (isImage.has(fn)) {
      const px = dims(args, fn), w = Math.hypot(ctm[0], ctm[1]), h = Math.hypot(ctm[2], ctm[3]);
      if (px && w > 0 && h > 0) out.push({ page, px, pt: [w, h], dpi: [px[0] / (w / 72), px[1] / (h / 72)] });
    }
  });
  return out;
}

/** Reads every print fact from the file. Encrypted files report only what pdf.js can see. */
export async function inspectPrint(buf: Uint8Array, doc: PDFDocument | null, pdfjsDoc: { numPages: number; getPage(n: number): Promise<{ getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }> }> } | null, OPS: Record<string, number> | null): Promise<PrintFacts> {
  const facts: PrintFacts = { pages: [], placed: [], colours: { RGB: 0, CMYK: 0, Gray: 0, Spot: 0, Other: 0 }, fontsLoose: [], fontsTotal: 0, transparency: { alpha: 0, softMask: 0, blend: 0 }, encrypted: !doc };
  void buf;
  if (doc) {
    const { PDFName, PDFDict, PDFArray, PDFNumber, PDFRawStream, PDFRef, PDFStream } = await import("pdf-lib");
    const N = (s: string) => PDFName.of(s);
    doc.getPages().forEach((pg, i) => {
      const media = pg.getMediaBox(), has = pg.node.has(N("TrimBox")), trim = has ? pg.getTrimBox() : null;
      const ref = pg.node.has(N("BleedBox")) ? pg.getBleedBox() : media;
      const rot = ((pg.getRotation().angle % 360) + 360) % 360;
      const box = trim ?? pg.getCropBox();
      const bleed = trim ? Math.min(trim.x - ref.x, trim.y - ref.y, ref.x + ref.width - (trim.x + trim.width), ref.y + ref.height - (trim.y + trim.height)) : null;
      facts.pages.push({ page: i + 1, w: rot % 180 ? box.height : box.width, h: rot % 180 ? box.width : box.height, trim: has, bleedPt: bleed === null ? null : Math.max(0, bleed), rotated: rot !== 0 });
    });
    const all = [...doc.context.enumerateIndirectObjects()];
    const dictOf = (o: unknown): PDFDict | null => (o instanceof PDFDict ? o : o instanceof PDFStream ? o.dict : null);
    const nameOf = (o: unknown) => (o instanceof PDFName ? o.decodeText() : "");
    const maskRefs = new Set<unknown>();
    for (const [, o] of all) { const d = dictOf(o); const m = d?.get(N("SMask")); if (m instanceof PDFRef) maskRefs.add(m); }
    const colourOf = (cs: unknown, depth = 0): Colour => {
      if (cs instanceof PDFRef) cs = doc.context.lookup(cs);
      if (cs instanceof PDFName) { const n = cs.decodeText(); return n === "DeviceRGB" || n === "CalRGB" ? "RGB" : n === "DeviceCMYK" ? "CMYK" : n === "DeviceGray" || n === "CalGray" ? "Gray" : "Other"; }
      if (cs instanceof PDFArray && depth < 3) {
        const head = nameOf(cs.lookup(0));
        if (head === "ICCBased") { const s = cs.lookup(1); const n = s instanceof PDFStream ? s.dict.lookup(N("N")) : null; const c = n instanceof PDFNumber ? n.asNumber() : 0; return c === 3 ? "RGB" : c === 4 ? "CMYK" : c === 1 ? "Gray" : "Other"; }
        if (head === "Indexed") return colourOf(cs.lookup(1), depth + 1);
        if (head === "Separation" || head === "DeviceN") return "Spot";
        if (head === "CalRGB") return "RGB";
        if (head === "CalGray") return "Gray";
      }
      return "Other";
    };
    const fontOf = (d: PDFDict) => {
      let f = d;
      if (nameOf(d.lookup(N("Subtype"))) === "Type0") { const desc = d.lookup(N("DescendantFonts")); const first = desc instanceof PDFArray ? desc.lookup(0) : null; if (first instanceof PDFDict) f = first; }
      const fd = f.lookup(N("FontDescriptor"));
      return fd instanceof PDFDict && (fd.has(N("FontFile")) || fd.has(N("FontFile2")) || fd.has(N("FontFile3")));
    };
    const gs = (d: PDFDict) => {
      for (const k of ["ca", "CA"]) { const v = d.lookup(N(k)); if (v instanceof PDFNumber && v.asNumber() < 1) { facts.transparency.alpha++; break; } }
      const bm = d.lookup(N("BM")), bn = nameOf(bm instanceof PDFArray ? bm.lookup(0) : bm);
      if (bn && bn !== "Normal" && bn !== "Compatible") facts.transparency.blend++;
      if (d.lookup(N("SMask")) instanceof PDFDict) facts.transparency.softMask++;
    };
    const seenFonts = new Set<string>();
    for (const [ref, o] of all) {
      const d = dictOf(o);
      if (!d) continue;
      const type = nameOf(d.lookup(N("Type"))), sub = nameOf(d.lookup(N("Subtype")));
      if (o instanceof PDFRawStream && sub === "Image" && !maskRefs.has(ref) && !(d.lookup(N("ImageMask")) as { asBoolean?: () => boolean } | undefined)?.asBoolean?.()) {
        facts.colours[colourOf(d.get(N("ColorSpace")))]++;
        if (d.has(N("SMask"))) facts.transparency.softMask++;
      }
      if (type === "Font" && sub !== "CIDFontType0" && sub !== "CIDFontType2" && sub !== "Type3") {
        const base = nameOf(d.lookup(N("BaseFont"))).replace(/^[A-Z]{6}\+/, "") || "?";
        if (!seenFonts.has(base + (fontOf(d) ? "+" : "-"))) { seenFonts.add(base + (fontOf(d) ? "+" : "-")); facts.fontsTotal++; if (!fontOf(d)) facts.fontsLoose.push(base); }
      }
      if (type === "ExtGState") gs(d);
    }
    // Graphics states written straight into a page's resources are not indirect objects.
    for (const pg of doc.getPages()) {
      const res = pg.node.Resources(), egs = res?.lookup(N("ExtGState"));
      if (egs instanceof PDFDict) for (const k of egs.keys()) { if (!(egs.get(k) instanceof PDFRef)) { const g = egs.lookup(k); if (g instanceof PDFDict) gs(g); } }
    }
  }
  if (pdfjsDoc && OPS) for (let i = 1; i <= pdfjsDoc.numPages; i++) {
    try { facts.placed.push(...placements(await (await pdfjsDoc.getPage(i)).getOperatorList(), OPS, i)); } catch { /* an unreadable page adds nothing */ }
  }
  return facts;
}

const mmOf = (pt: number) => (pt / 72) * 25.4;

/** Pass, warn or fail for each thing a print shop looks at. `say` turns a message key into the screen's language. */
export function judge(f: PrintFacts, r: PrintRules, say: (s: string, v?: Record<string, string | number>) => string): Check[] {
  const out: Check[] = [];
  const add = (name: string, verdict: Verdict, detail: string) => out.push({ name, verdict, detail });
  if (f.encrypted) add(say("Open file"), "fail", say("The PDF is password-protected. Print shops can't process it; unlock it first."));
  if (f.pages.length) {
    const noTrim = f.pages.filter((p) => !p.trim).length;
    add(say("Trim box"), noTrim ? "warn" : "pass", noTrim ? say("{n|one:# page has|other:# pages have} no TrimBox, so the shop trims at the page edge.", { n: noTrim }) : say("Every page defines where it is trimmed."));
    if (r.bleedMm > 0) {
      const have = f.pages.filter((p) => p.bleedPt !== null), short = have.filter((p) => mmOf(p.bleedPt!) < r.bleedMm - 0.05);
      const least = have.length ? Math.min(...have.map((p) => mmOf(p.bleedPt!))) : 0;
      add(say("Bleed"), !have.length ? "warn" : short.length ? "fail" : "pass", !have.length ? say("Bleed can't be measured without a TrimBox. {mm} mm is needed all round.", { mm: r.bleedMm }) : short.length ? say("{n|one:# page has|other:# pages have} less than {mm} mm of bleed (least: {least} mm, page {page}).", { n: short.length, mm: r.bleedMm, least: +least.toFixed(1), page: short.reduce((a, p) => (p.bleedPt! < a.bleedPt! ? p : a)).page }) : say("At least {mm} mm of bleed on every page (least: {least} mm).", { mm: r.bleedMm, least: +least.toFixed(1) }));
    }
    const sizes = new Set(f.pages.map((p) => `${Math.round(mmOf(p.w))}x${Math.round(mmOf(p.h))}`));
    add(say("Page size"), sizes.size > 1 ? "warn" : "pass", sizes.size > 1 ? say("{n} different page sizes in one file.", { n: sizes.size }) : say("All pages are {w} × {h} mm.", { w: Math.round(mmOf(f.pages[0].w)), h: Math.round(mmOf(f.pages[0].h)) }));
  }
  if (f.placed.length) {
    const low = f.placed.filter((x) => Math.min(...x.dpi) < r.minDpi), worst = f.placed.reduce((a, x) => (Math.min(...x.dpi) < Math.min(...a.dpi) ? x : a));
    const veryLow = f.placed.filter((x) => Math.min(...x.dpi) < r.minDpi / 2);
    add(say("Image resolution"), veryLow.length ? "fail" : low.length ? "warn" : "pass", low.length ? say("{n|one:# picture is|other:# pictures are} below {dpi} dpi at its printed size (lowest: {low} dpi, page {page}).", { n: low.length, dpi: r.minDpi, low: Math.round(Math.min(...worst.dpi)), page: worst.page }) : say("All {n|one:# picture is|other:# pictures are} at least {dpi} dpi (lowest: {low} dpi).", { n: f.placed.length, dpi: r.minDpi, low: Math.round(Math.min(...worst.dpi)) }));
  } else add(say("Image resolution"), "pass", say("No pictures."));
  const c = f.colours, rgb = c.RGB, cmyk = c.CMYK;
  if (rgb + cmyk + c.Gray + c.Spot + c.Other) {
    const mix = [rgb ? `${rgb} RGB` : "", cmyk ? `${cmyk} CMYK` : "", c.Gray ? `${c.Gray} ${say("grey")}` : "", c.Spot ? `${c.Spot} ${say("spot")}` : ""].filter(Boolean).join(", ");
    add(say("Picture colour"), rgb ? (r.needCmyk ? "fail" : "warn") : "pass", rgb ? say("{mix}. RGB pictures are converted by the printer, and colours can shift.", { mix }) : say("{mix}.", { mix }));
  }
  add(say("Fonts"), f.fontsLoose.length ? "fail" : "pass", f.fontsLoose.length ? say("Not embedded: {list}. The printer will substitute them.", { list: f.fontsLoose.slice(0, 6).join(", ") + (f.fontsLoose.length > 6 ? "…" : "") }) : f.fontsTotal ? say("All {n|one:# font is|other:# fonts are} embedded.", { n: f.fontsTotal }) : say("No fonts (outlined text or pictures only)."));
  const t = f.transparency, used = t.alpha + t.softMask + t.blend;
  add(say("Transparency"), used ? "warn" : "pass", used ? say("Uses transparency ({alpha} opacity, {mask} soft-mask, {blend} blend). Fine for most digital presses; PDF/X-1a jobs need it flattened.", { alpha: t.alpha, mask: t.softMask, blend: t.blend }) : say("None."));
  return out;
}

/** The overall result: fail if any check fails, pass with notes if any warns. */
export const overall = (cs: Check[]): Verdict => (cs.some((c) => c.verdict === "fail") ? "fail" : cs.some((c) => c.verdict === "warn") ? "warn" : "pass");
