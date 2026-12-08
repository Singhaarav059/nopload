// A PDF font as the editor needs it: decode a string's bytes into codes, text and widths; tell
// whether a code's glyph really exists in the embedded (often subset) program; and encode new
// text back into codes, longest match first so ligature glyphs (fi, ffl) are used where the
// font has them.

import { PDFDict, PDFName, PDFStream, PDFArray, PDFNumber, PDFRef, StandardFonts, type PDFContext } from "pdf-lib";
import { arrOf, dictOf, get, nameOf, numOf, nums, streamData, refKey, look, text as textOf } from "./pdfobj";
import { parseCMap, splitCodes, cidOf, codeLength, codeOfCid, collectionUnicode, predefinedCMap, type CMap } from "./cmap";
import { ENCODINGS, unicodeOfName, nameOfUnicode } from "./glyphnames";
import { readProgram, type Program } from "./programs";
import { readCffFont, cffFromType1, readType1Font, type Cff } from "./cff";
import { formOfKey, isPresentation, presentationKeys, shapeKeys, textOfKey } from "./shape";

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
  cidWidths: Map<number, number> | null = null; // predefined or embedded CMap: widths by CID
  ordering = "";                               // Adobe character collection (Japan1, GB1, …)
  collection: Map<number, string> | null = null; // its CIDs to Unicode
  w2 = new Map<number, [number, number, number]>(); // CID -> [w1y, vx, vy] (em)
  dw2: [number, number] = [0.88, -1];

  // ---- decoding ----
  decode(b: Uint8Array): Decoded[] {
    const codes = this.cid ? splitCodes(b, this.cmap?.codespace ?? null, 2) : Array.from(b, (code) => ({ code, len: 1 }));
    return codes.map(({ code, len }) => ({ code, len, uni: this.uniOf(code), w: this.widthOf(code) }));
  }
  uniOf(code: number): string {
    const u = this.toUni.get(code);
    if (u !== undefined) return lig(u.replace(/\0/g, ""));
    if (this.cid && this.collection && this.cmap) return this.collection.get(cidOf(this.cmap, code)) ?? "";
    if (this.cid) return "";
    const n = this.codeName.get(code);
    if (n) return lig(unicodeOfName(n));
    return code >= 32 && code < 127 ? String.fromCharCode(code) : "";
  }
  widthOf(code: number): number {
    if (this.cidWidths && this.cmap) return this.cidWidths.get(cidOf(this.cmap, code)) ?? this.dw;
    const w = this.widths.get(code);
    if (w !== undefined) return w;
    return this.cid ? this.dw : this.missingWidth;
  }
  // Vertical writing: a code's advance down the column (em, positive) and its position vector
  // (from the horizontal origin to the vertical one), from W2 / DW2.
  vMetrics(code: number): { w1: number; vx: number; vy: number } {
    const cid = this.identity || !this.cmap ? code : cidOf(this.cmap, code);
    const m = this.w2.get(cid);
    if (m) return { w1: -m[0], vx: m[1], vy: m[2] };
    return { w1: -this.dw2[1], vx: this.widthOf(code) / 2, vy: this.dw2[0] };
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
      // (a ToUnicode naming presentation forms is not taken at its word: forms come from formGid)
      if (!t || rev.has(t) || !this.has(code) || [...t].some(isPresentation)) return;
      rev.set(t, { code, len, text: t, w: this.widthOf(code) });
      this.maxKey = Math.max(this.maxKey, t.length);
    };
    if (this.cid && !this.identity && this.cmap) {
      // a predefined or embedded CMap: each character through its CID to the CMap's own code
      const cm = this.cmap;
      for (const code of this.toUni.keys()) add(code, codeLength(cm, code));
      if (this.collection) for (const [cid, u] of this.collection) {
        if (rev.has(u)) continue;
        const code = codeOfCid(cm, cid);
        if (code >= 0) add(code, codeLength(cm, code));
      }
    } else if (this.cid) {
      const len = this.cmap?.codespace[0]?.bytes ?? 2;
      for (const code of this.toUni.keys()) add(code, len);
      // glyphs the subset kept but the text never used: through the program's own character map
      const p = this.program;
      if (p?.kind === "truetype" && p.sfnt && this.identity && !this.cidToGid) {
        for (const [u, g] of p.sfnt.unicodeMap()) {
          const t = String.fromCodePoint(u);
          if (!rev.has(t) && !isPresentation(t) && g > 0 && p.sfnt.hasOutline(g)) { rev.set(t, { code: g, len, text: t, w: (p.sfnt.advance(g) / p.sfnt.unitsPerEm) }); }
        }
      }
    } else for (let c = 0; c < 256; c++) add(c, 1);
    // Arabic joining forms and lam-alef, by presentation-form key (shape.ts), where the font has them
    if (this.mayJoin()) {
      for (const key of presentationKeys()) {
        if (rev.has(key)) continue;
        const code = this.codeOfGid(this.formGid(key));
        if (code < 0 || !this.has(code) || (this.cid && !this.widths.has(code))) continue;
        // written in this font only if its ToUnicode reads the glyph as the letter(s) (else the
        // extended copy, with a right ToUnicode, draws the same glyph)
        const t = textOfKey(key), u = this.uniOf(code);
        if (u !== t && [...u].reverse().join("") !== t) continue;
        rev.set(key, { code, len: this.cid ? this.cmap?.codespace[0]?.bytes ?? 2 : 1, text: key, w: this.widthOf(code) });
      }
    }
    this.reverse = rev;
  }

  // ---- CFF and Type 1 programs, parsed for extending (cff.ts) ----
  private cffCache: Cff | null | undefined;
  cffFont(): Cff | null {
    if (this.cffCache !== undefined) return this.cffCache;
    this.cffCache = null;
    const p = this.program;
    try {
      if (p?.kind === "cff" && p.raw) this.cffCache = readCffFont(p.raw);
      else if (p?.kind === "type1" && p.raw) this.cffCache = cffFromType1(readType1Font(p.raw, p.length1 ?? 0));
    } catch { /* unreadable: no extension */ }
    return this.cffCache;
  }
  // The glyph of a code in the parsed CFF (cffFont), or -1.
  cffGid(code: number): number {
    const c = this.cffFont();
    if (!c) return -1;
    if (this.cid) {
      const cid = this.identity ? code : cidOf(this.cmap!, code);
      if (!c.isCid) return cid < c.charstrings.length ? cid : -1;
      const g = c.ids.indexOf(cid);
      return g;
    }
    const n = this.codeName.get(code);
    return n ? c.names?.indexOf(n) ?? -1 : -1;
  }

  // ---- Arabic forms ----
  learned = new Map<string, number>(); // presentation key -> code, from how the page itself drew its text
  gap = 0;                             // a word gap seen on the page (em), for fonts with no space glyph
  // A space this font can't draw is left as a gap of the page's own width (nothing borrowed).
  gapFor(u: string): number { return u === " " && this.gap > 0 && !this.canType(" ") ? this.gap : 0; }
  private mayJoin(): boolean {
    if (this.learned.size) return true;
    for (const u of this.toUni.values()) if (/[ؠ-ۿ]/.test(u)) return true;
    return !!this.program?.sfnt?.unicodeMap().has(0x0644);
  }
  // A glyph of the program for a joining form: its cmap (presentation forms), its GSUB from the
  // letter's own glyph, or the form the page itself used. 0 if none.
  formGid(key: string): number {
    const s = this.program?.sfnt;
    const ok = (g: number | null | undefined) => !!g && g > 0 && (!s || s.hasOutline(g));
    if (s) {
      const g = s.unicodeMap().get(key.codePointAt(0)!);
      if (ok(g)) return g!;
      const gsub = s.gsub();
      const f = formOfKey(key);
      if (gsub && f) {
        const nominal = (letter: string): number[] => {
          const out: number[] = [];
          const c = s.unicodeMap().get(letter.codePointAt(0)!);
          if (c) out.push(c);
          for (const [code, u] of this.toUni) if (u === letter) { const g2 = this.gidOf(code); if (g2 > 0 && !out.includes(g2)) out.push(g2); }
          return out;
        };
        const sub = (g: number, form: string) => (form === "isol" ? gsub.single(["isol"], g) ?? g : gsub.single([form], g));
        if ("letter" in f) {
          for (const g of nominal(f.letter)) { const r = sub(g, f.form); if (ok(r)) return r!; }
        } else {
          const [lam, alef] = [...f.lig];
          const lams = nominal(lam).flatMap((g) => (f.form === "fina" ? [gsub.single(["medi"], g), g] : [gsub.single(["init"], g), g]));
          const alefs = nominal(alef).flatMap((g) => [gsub.single(["fina"], g), g]);
          for (const l of lams) for (const a of alefs) {
            if (!l || !a) continue;
            const r = gsub.ligature(["rlig", "liga", "dlig", "calt"], [l, a]);
            if (ok(r)) return r!;
          }
        }
      }
    }
    const code = this.learned.get(key);
    return code !== undefined ? this.gidOf(code) : 0;
  }
  private gidToCode: Map<number, number> | null = null;
  codeOfGid(g: number): number {
    if (g <= 0) return -1;
    if (this.cid) {
      if (!this.identity) return -1;
      if (!this.cidToGid) return this.program?.cids ? [...this.program.cids].find(([, gg]) => gg === g)?.[0] ?? -1 : g;
      if (!this.gidToCode) { this.gidToCode = new Map(); this.cidToGid.forEach((gg, cid) => { if (gg && !this.gidToCode!.has(gg)) this.gidToCode!.set(gg, cid); }); }
      return this.gidToCode.get(g) ?? -1;
    }
    for (let c = 0; c < 256; c++) if (this.gidOf(c) === g) return c;
    return -1;
  }
  // Glyphs read in visual order (left to right) along one line: each letter's form, worked out
  // from its neighbours, is the form that glyph draws.
  learnForms(seq: { code: number; uni: string }[]) {
    const letters: string[] = [], at: number[] = [];
    [...seq].reverse().forEach((g, gi) => {
      // (a lam-alef's text may be stored in visual order: alef, lam)
      const cs = [...(g.uni || " ")];
      if (cs.length === 2 && cs[1] === "ل") cs.reverse();
      cs.forEach((c) => { letters.push(c); at.push(gi); });
    });
    const keys = shapeKeys(letters);
    const rev = [...seq].reverse();
    let grew = false;
    keys.forEach((k, i) => {
      const g = rev[at[i]];
      if (!isPresentation(k) || g.code < 0 || this.learned.has(k)) return;
      // a glyph standing for one letter, or for the lam-alef pair its key names
      const t = textOfKey(k), u = g.uni.normalize("NFC");
      if (t !== u && [...t].reverse().join("") !== u) return;
      this.learned.set(k, g.code);
      grew = true;
    });
    if (grew) this.reverse = null;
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
  if (f.subtype === "Type0") {
    f.cid = true;
    const enc = get(ctx, dict, "Encoding");
    const encName = enc instanceof PDFName ? enc.decodeText() : null;
    if (encName === "Identity-V") f.vertical = true;
    if (enc instanceof PDFStream) {
      f.cmap = parseCMap(streamData(enc)); f.identity = false;
      if (numOf(ctx, enc, "WMode", 0) === 1) f.vertical = true;
    } else if (encName && encName !== "Identity-H" && encName !== "Identity-V") {
      f.identity = false;
      // a predefined CMap (UniGB-UCS2-H, 90ms-RKSJ-V, …): read from pdf.js's binary CMaps
      const pre = await predefinedCMap(encName).catch(() => null);
      if (pre) { f.cmap = pre; f.vertical = pre.vertical; }
      else {
        f.cmap = { codespace: /UCS2|UTF16/.test(encName) ? [{ bytes: 2, lo: 0, hi: 0xffff }] : [{ bytes: 1, lo: 0, hi: 0x80 }, { bytes: 2, lo: 0x8140, hi: 0xffff }], toUni: new Map(), toCid: new Map(), cidRanges: [] };
        f.problem = `cmap:${encName}`; // a CMap we have no file for: drawn, but retyped in a stand-in
      }
    }
    const kids = arrOf(ctx, dict, "DescendantFonts");
    const d = kids ? look(ctx, kids.get(0)) : undefined;
    if (d instanceof PDFDict) {
      // the character collection (Adobe-Japan1, -GB1, …): CIDs to Unicode when there's no ToUnicode
      const csi = dictOf(ctx, d, "CIDSystemInfo");
      const ordering = csi ? textOf(get(ctx, csi, "Ordering")) : "";
      if (!f.identity && /^(Japan1|GB1|CNS1|Korea1)$/.test(ordering)) { f.ordering = ordering; f.collection = await collectionUnicode(ordering).catch(() => null); }
      // vertical metrics: W2 and DW2 (thousandths of an em, y down is negative)
      const dw2 = nums(ctx, arrOf(ctx, d, "DW2"));
      if (dw2.length === 2) f.dw2 = [dw2[0] / 1000, dw2[1] / 1000];
      const w2 = arrOf(ctx, d, "W2");
      if (w2) {
        const a = w2.asArray().map((x) => look(ctx, x));
        for (let i = 0; i < a.length;) {
          const first = a[i];
          if (!(first instanceof PDFNumber)) { i++; continue; }
          const second = a[i + 1];
          if (second instanceof PDFArray) {
            const v = nums(ctx, second);
            for (let k = 0; k + 2 < v.length; k += 3) f.w2.set(first.asNumber() + k / 3, [v[k] / 1000, v[k + 1] / 1000, v[k + 2] / 1000]);
            i += 2;
          } else if (second instanceof PDFNumber) {
            const v = [a[i + 2], a[i + 3], a[i + 4]].map((x) => (x instanceof PDFNumber ? x.asNumber() / 1000 : 0));
            for (let c = first.asNumber(); c <= second.asNumber() && c - first.asNumber() < 65536; c++) f.w2.set(c, [v[0], v[1], v[2]]);
            i += 5;
          } else i++;
        }
      }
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
      // widths are by CID; codes map to CIDs through the CMap (widthOf)
      if (!f.identity && f.cmap) { f.cidWidths = f.widths; f.widths = new Map(); }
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
  return f;
}

export { nameOfUnicode };

// Ligature characters (U+FB00-FB06) read as the letters they join.
const lig = (s: string) => (/[ﬀ-ﬆ]/.test(s) ? s.normalize("NFKC") : s);
