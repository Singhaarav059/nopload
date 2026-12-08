// A PDF font as the editor needs it: decode a string's bytes into codes, text and widths; tell
// whether a code's glyph really exists in the embedded (often subset) program; and encode new
// text back into codes, longest match first so ligature glyphs (fi, ffl) are used where the
// font has them.

import { PDFDict, PDFName, PDFStream, PDFArray, PDFNumber, PDFRef, StandardFonts, type PDFContext } from "pdf-lib";
import { arrOf, dictOf, get, nameOf, numOf, nums, streamData, refKey, look } from "./pdfobj";
import { parseCMap, splitCodes, cidOf, type CMap } from "./cmap";
import { ENCODINGS, unicodeOfName, nameOfUnicode } from "./glyphnames";
import { readProgram, type Program } from "./programs";

export type Decoded = { code: number; len: number; uni: string; w: number };
export type Encoded = { code: number; len: number; text: string; w: number };

export type FontStyle = { serif: boolean; fixed: boolean; italic: boolean; bold: boolean; script: boolean; symbolic: boolean };

const STD14: Record<string, keyof typeof StandardFonts> = {
  Helvetica: "Helvetica", "Helvetica-Bold": "HelveticaBold", "Helvetica-Oblique": "HelveticaOblique", "Helvetica-BoldOblique": "HelveticaBoldOblique",
  Arial: "Helvetica", "Arial-Bold": "HelveticaBold", "Arial,Bold": "HelveticaBold", ArialMT: "Helvetica", "Arial-BoldMT": "HelveticaBold", "Arial-ItalicMT": "HelveticaOblique",
  "Times-Roman": "TimesRoman", "Times-Bold": "TimesRomanBold", "Times-Italic": "TimesRomanItalic", "Times-BoldItalic": "TimesRomanBoldItalic",
  TimesNewRoman: "TimesRoman", TimesNewRomanPSMT: "TimesRoman", "TimesNewRoman,Bold": "TimesRomanBold", "TimesNewRomanPS-BoldMT": "TimesRomanBold",
  Courier: "Courier", "Courier-Bold": "CourierBold", "Courier-Oblique": "CourierOblique", "Courier-BoldOblique": "CourierBoldOblique", CourierNew: "Courier",
  Symbol: "Symbol", ZapfDingbats: "ZapfDingbats",
};
// Widths of the standard 14 fonts by glyph name (1/1000 em), measured once with pdf-lib's AFM data.
const stdCache = new Map<string, Promise<Map<string, number>>>();
async function stdWidths(base: string): Promise<Map<string, number> | null> {
  const key = STD14[base] ?? STD14[base.replace(/[-,](Regular|Roman)$/, "")];
  if (!key) return null;
  let p = stdCache.get(key);
  if (!p) {
    p = (async () => {
      const { PDFDocument } = await import("pdf-lib");
      const doc = await PDFDocument.create();
      const f = await doc.embedFont(StandardFonts[key]);
      const m = new Map<string, number>();
      const enc = key === "Symbol" ? ENCODINGS.Symbol : ENCODINGS.WinAnsiEncoding;
      for (let c = 32; c < 256; c++) {
        const n = enc[c];
        if (!n) continue;
        const u = unicodeOfName(n);
        try { m.set(n, f.widthOfTextAtSize(u, 1000)); } catch { /* not in this font */ }
      }
      // names outside WinAnsi that Standard encoding has
      for (const n of ENCODINGS.StandardEncoding) if (n && !m.has(n)) { try { m.set(n, f.widthOfTextAtSize(unicodeOfName(n), 1000)); } catch { /* */ } }
      return m;
    })();
    stdCache.set(key, p);
  }
  return p;
}

export class PdfFont {
  id = "";
  ref: PDFRef | null = null;
  dict: PDFDict | null = null;
  subtype = "Type1";
  baseName = "";
  family = "";
  cid = false;
  vertical = false;
  cmap: CMap | null = null;          // encoding CMap (Type 0), null for Identity
  identity = true;
  widths = new Map<number, number>(); // code -> width in text space per unit font size
  dw = 0;
  missingWidth = 0;
  toUni = new Map<number, string>();
  codeName = new Map<number, string>(); // simple fonts: code -> glyph name
  program: Program | null = null;
  cidToGid: Uint16Array | null = null;
  style: FontStyle = { serif: false, fixed: false, italic: false, bold: false, script: false, symbolic: false };
  ascent = 0.8;
  descent = -0.2;
  capHeight = 0.7;
  xHeight = 0.5;
  italicAngle = 0;
  fontMatrix = [0.001, 0, 0, 0.001, 0, 0];
  charProcs: Set<string> | null = null;
  embedded = false;
  stdNames: Set<string> | null = null; // standard-14: the glyph names it has
  problem: string | null = null;      // why typing in this font is impossible (then text is retyped in a stand-in)
  private reverse: Map<string, Encoded> | null = null;
  private maxKey = 1;

  // ---- decoding ----
  decode(b: Uint8Array): Decoded[] {
    const codes = this.cid ? splitCodes(b, this.cmap?.codespace ?? null, 2) : Array.from(b, (code) => ({ code, len: 1 }));
    return codes.map(({ code, len }) => ({ code, len, uni: this.uniOf(code), w: this.widthOf(code) }));
  }
  uniOf(code: number): string {
    const u = this.toUni.get(code);
    if (u !== undefined) return lig(u.replace(/\0/g, ""));
    if (this.cid) return "";
    const n = this.codeName.get(code);
    if (n) return lig(unicodeOfName(n));
    return code >= 32 && code < 127 ? String.fromCharCode(code) : "";
  }
  widthOf(code: number): number {
    const w = this.widths.get(code);
    if (w !== undefined) return w;
    return this.cid ? this.dw : this.missingWidth;
  }

  // ---- glyph existence ----
  gidOf(code: number): number {
    const p = this.program;
    if (this.cid) {
      const cid = this.identity ? code : cidOf(this.cmap!, code);
      if (p?.kind === "truetype") return this.cidToGid ? this.cidToGid[cid] ?? 0 : cid;
      if (p?.cids) return p.cids.get(cid) ?? 0;
      return cid;
    }
    if (p?.kind === "truetype" && p.sfnt) {
      const s = p.sfnt;
      const name = this.codeName.get(code);
      if (this.style.symbolic || !name) {
        const c30 = s.cmap(3, 0);
        if (c30) return c30.get(code) ?? c30.get(0xf000 + code) ?? c30.get(0xf100 + code) ?? c30.get(0xf200 + code) ?? 0;
        const c10 = s.cmap(1, 0);
        if (c10) return c10.get(code) ?? 0;
      }
      if (name) {
        const u = unicodeOfName(name);
        const c31 = s.cmap(3, 1);
        if (c31 && u) { const g = c31.get(u.codePointAt(0)!); if (g) return g; }
        if (s.names) { const g = s.names.indexOf(name); if (g > 0) return g; }
        const c10 = s.cmap(1, 0);
        if (c10) { const mac = ENCODINGS.MacRomanEncoding.indexOf(name); if (mac >= 0) return c10.get(mac) ?? 0; }
      }
      return s.unicodeMap().get(code) ?? 0;
    }
    return -1;
  }

  has(code: number): boolean {
    if (this.problem) return false;
    if (this.subtype === "Type3") { const n = this.codeName.get(code); return !!n && !!this.charProcs?.has(n); }
    const p = this.program;
    if (!this.embedded) {
      if (this.cid) return true;
      const n = this.codeName.get(code);
      return !!n && (!this.stdNames || this.stdNames.has(n));
    }
    if (!p) return this.widths.has(code) || this.cid; // unreadable program: trust the widths
    if (p.kind === "truetype") {
      const g = this.gidOf(code);
      if (!p.sfnt || g <= 0) return false;
      // spaces have no outline but a width
      return p.sfnt.hasOutline(g) || (/^\s$/.test(this.uniOf(code)) && p.sfnt.advance(g) > 0);
    }
    if (this.cid) return p.cids ? p.cids.has(this.identity ? code : cidOf(this.cmap!, code)) : code < p.numGlyphs;
    const n = this.codeName.get(code);
    return !!n && !!p.names?.includes(n);
  }

  // ---- encoding new text ----
  private build() {
    const rev = new Map<string, Encoded>();
    const add = (code: number, len: number) => {
      const t = this.uniOf(code);
      if (!t || rev.has(t) || !this.has(code)) return;
      rev.set(t, { code, len, text: t, w: this.widthOf(code) });
      this.maxKey = Math.max(this.maxKey, t.length);
    };
    if (this.cid) {
      const len = this.cmap?.codespace[0]?.bytes ?? 2;
      for (const code of this.toUni.keys()) add(code, len);
      // glyphs the subset kept but the text never used: through the program's own character map
      const p = this.program;
      if (p?.kind === "truetype" && p.sfnt && this.identity && !this.cidToGid) {
        for (const [u, g] of p.sfnt.unicodeMap()) {
          const t = String.fromCodePoint(u);
          if (!rev.has(t) && g > 0 && p.sfnt.hasOutline(g)) { rev.set(t, { code: g, len, text: t, w: (p.sfnt.advance(g) / p.sfnt.unitsPerEm) }); }
        }
      }
    } else for (let c = 0; c < 256; c++) add(c, 1);
    this.reverse = rev;
  }

  // The codes for `text`, longest match first; characters with no glyph come back as `missing`.
  encode(text: string): { codes: Encoded[]; missing: string[] } {
    if (!this.reverse) this.build();
    const rev = this.reverse!;
    const codes: Encoded[] = [];
    const missing: string[] = [];
    const chars = [...text];
    for (let i = 0; i < chars.length;) {
      let hit: Encoded | undefined;
      let n = Math.min(this.maxKey, chars.length - i);
      for (; n >= 1 && !hit; n--) hit = rev.get(chars.slice(i, i + n).join(""));
      if (hit) { codes.push(hit); i += [...hit.text].length; }
      else { missing.push(chars[i]); codes.push({ code: -1, len: 0, text: chars[i], w: 0 }); i++; }
    }
    return { codes, missing };
  }
  canType(ch: string) {
    if (!this.reverse) this.build();
    return this.reverse!.has(ch);
  }
  // Every character this font can type (for the editor's own layout on the page).
  typeable(): Map<string, Encoded> {
    if (!this.reverse) this.build();
    return this.reverse!;
  }
  spaceCode(): Encoded | null {
    const e = this.encode(" ");
    return e.missing.length ? null : e.codes[0];
  }
}

const stripSubset = (n: string) => n.replace(/^[A-Z]{6}\+/, "");

export function styleOf(name: string, flags: number, weight: number, stemV: number, italicAngle: number): FontStyle {
  const n = name.toLowerCase();
  return {
    serif: !!(flags & 2) || /times|serif|roman|georgia|garamond|cambria|book|minion|caslon|palatino|baskerville|cmr|lmroman|stix|tinos|caladea|bodoni|century|didot|charter|merriweather|playfair|lora/.test(n) && !/sans/.test(n),
    fixed: !!(flags & 1) || /courier|mono|consol|menlo|cmtt|code|cousine/.test(n),
    italic: !!(flags & 64) || italicAngle !== 0 || /italic|oblique|-it\b|cmti/.test(n),
    bold: !!(flags & 0x40000) || weight >= 600 || stemV >= 120 || /bold|black|heavy|semibold|demi|cmbx/.test(n),
    script: !!(flags & 8),
    symbolic: !!(flags & 4) && !(flags & 32),
  };
}

export async function loadFont(ctx: PDFContext, ref: PDFRef | null, dict: PDFDict, resName: string): Promise<PdfFont> {
  const f = new PdfFont();
  f.ref = ref;
  f.dict = dict;
  f.id = ref ? refKey(ref) : `inline:${resName}`;
  f.subtype = nameOf(ctx, dict, "Subtype") ?? "Type1";
  f.baseName = nameOf(ctx, dict, "BaseFont") ?? resName;
  f.family = stripSubset(f.baseName).replace(/[-,](Bold|Italic|Oblique|BoldItalic|BoldOblique|Regular|Roman|MT|PSMT|Medium|Light|Semibold|Black)+$/i, "").replace(/(PS)?MT$/, "");
  const tu = get(ctx, dict, "ToUnicode");
  if (tu instanceof PDFStream) f.toUni = parseCMap(streamData(tu)).toUni;

  let desc: PDFDict | undefined;
  let fontDict = dict;
  if (f.subtype === "Type0") {
    f.cid = true;
    const enc = get(ctx, dict, "Encoding");
    const encName = enc instanceof PDFName ? enc.decodeText() : null;
    if (encName === "Identity-V") f.vertical = true;
    if (enc instanceof PDFStream) { f.cmap = parseCMap(streamData(enc)); f.identity = false; }
    else if (encName && encName !== "Identity-H" && encName !== "Identity-V") {
      f.identity = false;
      f.cmap = { codespace: /UCS2|UTF16/.test(encName) ? [{ bytes: 2, lo: 0, hi: 0xffff }] : [{ bytes: 1, lo: 0, hi: 0x80 }, { bytes: 2, lo: 0x8140, hi: 0xffff }], toUni: new Map(), toCid: new Map(), cidRanges: [] };
      f.problem = `cmap:${encName}`; // predefined CJK CMaps are drawn but not retyped in their own font
    }
    const kids = arrOf(ctx, dict, "DescendantFonts");
    const d = kids ? look(ctx, kids.get(0)) : undefined;
    if (d instanceof PDFDict) {
      fontDict = d;
      f.dw = numOf(ctx, d, "DW", 1000) / 1000;
      const w = arrOf(ctx, d, "W");
      if (w) {
        const a = w.asArray().map((x) => look(ctx, x));
        for (let i = 0; i < a.length;) {
          const first = a[i];
          if (!(first instanceof PDFNumber)) { i++; continue; }
          const second = a[i + 1];
          if (second instanceof PDFArray) {
            nums(ctx, second).forEach((v, k) => f.widths.set(first.asNumber() + k, v / 1000));
            i += 2;
          } else if (second instanceof PDFNumber) {
            const v = look(ctx, a[i + 2]);
            const wv = v instanceof PDFNumber ? v.asNumber() / 1000 : 0;
            for (let c = first.asNumber(); c <= second.asNumber() && c - first.asNumber() < 65536; c++) f.widths.set(c, wv);
            i += 3;
          } else i++;
        }
      }
      // widths are by CID; codes map to CIDs through the CMap
      if (!f.identity && f.cmap) {
        const byCode = new Map<number, number>();
        for (const code of f.toUni.keys()) { const cid = cidOf(f.cmap, code); const v = f.widths.get(cid); if (v !== undefined) byCode.set(code, v); }
        f.widths = byCode;
      }
      const c2g = get(ctx, d, "CIDToGIDMap");
      if (c2g instanceof PDFStream) {
        const b = streamData(c2g);
        f.cidToGid = new Uint16Array(b.length >> 1);
        for (let i = 0; i < f.cidToGid.length; i++) f.cidToGid[i] = (b[i * 2] << 8) | b[i * 2 + 1];
      }
      desc = dictOf(ctx, d, "FontDescriptor");
    }
  } else {
    desc = dictOf(ctx, dict, "FontDescriptor");
    const first = numOf(ctx, dict, "FirstChar", 0);
    const ws = nums(ctx, arrOf(ctx, dict, "Widths"));
    const fm = nums(ctx, arrOf(ctx, dict, "FontMatrix"));
    if (f.subtype === "Type3" && fm.length === 6) f.fontMatrix = fm;
    const scale = f.subtype === "Type3" ? f.fontMatrix[0] : 0.001;
    ws.forEach((w, i) => f.widths.set(first + i, w * scale));
    f.missingWidth = numOf(ctx, desc, "MissingWidth", 0) * scale;
  }

  const flags = numOf(ctx, desc, "Flags", 32);
  f.italicAngle = numOf(ctx, desc, "ItalicAngle", 0);
  f.style = styleOf(f.baseName, flags, numOf(ctx, desc, "FontWeight", 400), numOf(ctx, desc, "StemV", 80), f.italicAngle);
  if (desc) {
    const a = numOf(ctx, desc, "Ascent", 0), d = numOf(ctx, desc, "Descent", 0);
    if (a > 0) f.ascent = a / 1000;
    if (d < 0) f.descent = d / 1000;
    const ch = numOf(ctx, desc, "CapHeight", 0), xh = numOf(ctx, desc, "XHeight", 0);
    if (ch > 0) f.capHeight = ch / 1000;
    if (xh > 0) f.xHeight = xh / 1000; else f.xHeight = f.capHeight * 0.7;
  }
  if (f.subtype === "Type3") {
    const bb = nums(ctx, arrOf(ctx, dict, "FontBBox"));
    if (bb.length === 4 && bb[3] > bb[1]) { f.ascent = bb[3] * f.fontMatrix[3]; f.descent = Math.min(0, bb[1] * f.fontMatrix[3]); }
    const cp = dictOf(ctx, dict, "CharProcs");
    f.charProcs = new Set(cp ? cp.keys().map((k) => k.decodeText()) : []);
  }

  // the embedded program
  if (desc) {
    for (const key of ["FontFile2", "FontFile3", "FontFile"] as const) {
      const s = get(ctx, desc, key);
      if (!(s instanceof PDFStream)) continue;
      f.embedded = true;
      const sub = nameOf(ctx, s, "Subtype") ?? null;
      f.program = readProgram(key, sub, streamData(s), numOf(ctx, s, "Length1", 0));
      break;
    }
  }
  if (f.subtype === "Type3") f.embedded = true;

  // simple fonts: code -> glyph name
  if (!f.cid) {
    const enc = get(ctx, dict, "Encoding");
    let base: string[] | null = null;
    const diffs = new Map<number, string>();
    if (enc instanceof PDFName) base = ENCODINGS[enc.decodeText()] ?? null;
    else if (enc instanceof PDFDict) {
      const be = nameOf(ctx, enc, "BaseEncoding");
      if (be) base = ENCODINGS[be] ?? null;
      const d = arrOf(ctx, enc, "Differences");
      let code = 0;
      for (const x of d?.asArray() ?? []) {
        const v = look(ctx, x);
        if (v instanceof PDFNumber) code = v.asNumber();
        else if (v instanceof PDFName) diffs.set(code++, v.decodeText());
      }
    }
    const builtin = f.program?.builtin;
    if (!base) {
      if (f.subtype === "TrueType" && f.program?.kind === "truetype") base = f.style.symbolic ? null : ENCODINGS.StandardEncoding;
      else if (builtin && builtin.size && (f.style.symbolic || !(enc instanceof PDFName))) base = null;
      else base = f.baseName.includes("Symbol") ? ENCODINGS.Symbol : ENCODINGS.StandardEncoding;
    }
    for (let c = 0; c < 256; c++) {
      const n = diffs.get(c) ?? base?.[c] ?? builtin?.get(c);
      if (n) f.codeName.set(c, n);
    }
    // TrueType symbolic fonts without names: the cmap decides; Type 3 keep their Differences
    if (!f.embedded) {
      const std = await stdWidths(stripSubset(f.baseName));
      if (std) {
        f.stdNames = new Set(std.keys());
        for (const [c, n] of f.codeName) if (!f.widths.has(c) && std.has(n)) f.widths.set(c, std.get(n)! / 1000);
      } else f.stdNames = null; // a font the viewer finds on the device: trust the widths
    }
  }
  if (f.vertical) f.problem = "vertical";
  return f;
}

export { nameOfUnicode };

// Ligature characters (U+FB00-FB06) read as the letters they join.
const lig = (s: string) => (/[ﬀ-ﬆ]/.test(s) ? s.normalize("NFKC") : s);
