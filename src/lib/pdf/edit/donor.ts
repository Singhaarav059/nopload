// Letters a subset font doesn't have. In order of preference:
//  1. made from the font's own outlines: an accented letter is its base letter plus the
//     accent, both from the font itself (a TrueType composite glyph);
//  2. borrowed: the outline comes from a metrically matched open font (Arimo for Arial and
//     Helvetica, Tinos for Times, Cousine for Courier, Carlito for Calibri, Caladea for Cambria,
//     Noto for other scripts), scaled so its x-height, cap height and widths match the PDF's
//     font, and merged into a copy of the PDF's own font, which is embedded in its place;
//  3. for fonts whose outlines can't be extended here (CFF, Type 1, Type 3): the fitted borrowed
//     letters become a small companion font used only for those letters.
// The editor says which letters were borrowed.

import { Sfnt, encodeSimple, encodeComposite, bboxOf, type Outline, type NewGlyph } from "./sfnt";
import type { PdfFont } from "./font";
import { encodeCharstring, glyphPath, nominalWidth, pathBox, quadToCubic, scale, translate, unitsPerEm, writeCidCff, type NewCffGlyph, type Path } from "./cff";
import { nameOfUnicode } from "./glyphnames";

export type Family = "arimo" | "tinos" | "cousine" | "carlito" | "caladea";

export const donorFiles = {
  base: "",
  load: async (path: string): Promise<Uint8Array> => {
    const { VENDOR } = await import("../../vendor");
    const r = await fetch(`${donorFiles.base || VENDOR}${path}`);
    if (!r.ok) throw new Error(`font ${path}: ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  },
};

type Manifest = Record<string, { file: string; weight: number; ranges: number[] }[]>;
let manifest: Promise<Manifest> | null = null;
const sfnts = new Map<string, Promise<Sfnt | null>>();
const loadSfnt = (path: string) => {
  let p = sfnts.get(path);
  if (!p) { p = donorFiles.load(path).then((b) => new Sfnt(b)).catch(() => null); sfnts.set(path, p); }
  return p;
};

export function familyFor(f: PdfFont): Family {
  const n = f.baseName.toLowerCase();
  if (/calibri|carlito|segoe|candara/.test(n)) return "carlito";
  if (/cambria|caladea/.test(n)) return "caladea";
  if (f.style.fixed) return "cousine";
  if (f.style.serif) return "tinos";
  return "arimo";
}

const SUBSETS = ["latin", "latin-ext", "vietnamese", "greek", "greek-ext", "cyrillic", "cyrillic-ext"];
// The donor font files that may hold a character, best first: the family's script slices
// (slices overlap in their ranges, so each is tried), then Noto for scripts the families lack.
async function filesFor(family: Family, bold: boolean, italic: boolean, cp: number): Promise<string[]> {
  manifest ??= donorFiles.load("fonts/fonts.json").then((b) => JSON.parse(new TextDecoder().decode(b)) as Manifest).catch(() => ({}));
  const m = await manifest;
  const w = bold ? 700 : 400;
  const own: string[] = [], noto: string[] = [];
  for (const face of Object.values(m).flat()) {
    if (face.weight !== 400) continue;
    let hit = false;
    for (let i = 0; i + 1 < face.ranges.length; i += 2) if (cp >= face.ranges[i] && cp <= face.ranges[i + 1]) { hit = true; break; }
    if (!hit) continue;
    const sub = /^noto-sans-(.+)-400-normal\.woff$/.exec(face.file)?.[1];
    const familyHas = sub && (family === "carlito" || family === "caladea" ? ["latin", "latin-ext", "greek", "cyrillic", "vietnamese"] : SUBSETS).includes(sub);
    if (familyHas) own.push(`pdfa-fonts/${family}-${sub}-${w}-${italic ? "italic" : "normal"}.woff`);
    noto.push(`fonts/${face.file.replace("-400-", bold ? "-700-" : "-400-")}`);
  }
  // Hebrew: Arimo, Tinos and Cousine have it (Arial, Times New Roman and Courier New Hebrew's
  // metric twins); Carlito and Caladea don't, so their nearest (sans, serif) stands in
  if ((cp >= 0x0590 && cp <= 0x05ff) || (cp >= 0xfb1d && cp <= 0xfb4f)) {
    const fam = family === "carlito" ? "arimo" : family === "caladea" ? "tinos" : family;
    own.push(`pdfa-fonts/${fam}-hebrew-${w}-${italic ? "italic" : "normal"}.woff`);
    if (fam !== "arimo") own.push(`pdfa-fonts/arimo-hebrew-${w}-normal.woff`);
  }
  // the latin slice first: it holds the most common letters
  own.sort((a, b) => Number(b.includes("-latin-4") || b.includes("-latin-7")) - Number(a.includes("-latin-4") || a.includes("-latin-7")));
  return [...own, ...noto];
}

export type Borrowed = { outline: Outline; advance: number; upm: number; src: Sfnt };
async function borrow(family: Family, bold: boolean, italic: boolean, ch: string): Promise<Borrowed | null> {
  const cp = ch.codePointAt(0)!;
  for (const file of await filesFor(family, bold, italic, cp)) {
    let s = await loadSfnt(file);
    if (!s && /-700-|-italic/.test(file)) s = await loadSfnt(file.replace("-700-", "-400-").replace("-italic", "-normal"));
    const g = s?.unicodeMap().get(cp);
    if (s && g) return { outline: s.outline(g), advance: s.advance(g), upm: s.unitsPerEm, src: s };
  }
  return null;
}

// How to scale a donor's glyphs onto the target: from heights the two fonts share, and from the
// widths of letters the target has (median ratio), so borrowed letters sit in the same rhythm.
export type Fit = { sx: number; sy: number; skew: number };
export async function fitFor(f: PdfFont, family: Family): Promise<Fit> {
  const probe = await borrow(family, f.style.bold, f.style.italic, "x");
  const probeH = await borrow(family, f.style.bold, f.style.italic, "H");
  let sy = 1;
  const tgt = targetHeights(f);
  if (probe && tgt.x) { const b = bboxOf(probe.outline); if (b[3] > 0) sy = (tgt.x / (b[3] / probe.upm)); }
  else if (probeH && tgt.cap) { const b = bboxOf(probeH.outline); if (b[3] > 0) sy = (tgt.cap / (b[3] / probeH.upm)); }
  const ratios: number[] = [];
  const sample = async (test: (t: string) => boolean) => {
    for (const [t, e] of f.typeable()) {
      if ([...t].length !== 1 || !test(t)) continue;
      const d = await borrow(family, f.style.bold, f.style.italic, t);
      if (d && d.advance > 0 && e.w > 0) ratios.push(e.w / (d.advance / d.upm));
      if (ratios.length >= 24) break;
    }
  };
  await sample((t) => /[a-zA-Z0-9]/.test(t));
  // a font of another script (Arabic, Hebrew): its own letters (and joining forms) set the scale both ways
  let other = false;
  if (!ratios.length) { await sample((t) => /[\p{L}]/u.test(t)); other = ratios.length > 0; }
  ratios.sort((a, b) => a - b);
  let sx = ratios.length ? ratios[ratios.length >> 1] : sy;
  if (other) sy = sx;
  sx = Math.max(0.75, Math.min(1.3, sx));
  sy = Math.max(0.75, Math.min(1.3, sy || 1));
  return { sx, sy, skew: 0 };
}

// x-height and cap height of the target font (em units): measured from its own outlines when
// it has x and H, else its descriptor.
function targetHeights(f: PdfFont): { x: number; cap: number } {
  const s = f.program?.sfnt;
  if (s && f.program?.kind === "truetype") {
    const m = f.typeable();
    const h = (ch: string) => { const e = m.get(ch); if (!e) return 0; const g = f.gidOf(e.code); const b = bboxOf(s.outline(g)); return b[3] / s.unitsPerEm; };
    const x = h("x") || h("v") || h("z") || h("u") || 0, cap = h("H") || h("I") || h("E") || 0;
    if (x || cap) return { x: x || cap * 0.7, cap: cap || x / 0.7 };
  }
  const cff = f.program?.kind === "cff" || f.program?.kind === "type1" ? f.cffFont() : null;
  if (cff) {
    const m = f.typeable();
    const upm = unitsPerEm(cff);
    const h = (ch: string) => { const e = m.get(ch); const g = e ? f.cffGid(e.code) : -1; return g > 0 ? pathBox(glyphPath(cff, g).path)[3] / upm : 0; };
    const x = h("x") || h("v") || h("z") || h("u") || 0, cap = h("H") || h("I") || h("E") || 0;
    if (x || cap) return { x: x || cap * 0.7, cap: cap || x / 0.7 };
  }
  return { x: f.xHeight, cap: f.capHeight };
}

export const ACCENTS: Record<string, string> = {
  "́": "´", "̀": "`", "̈": "¨", "̂": "ˆ", "̃": "˜", "̊": "˚", "̧": "¸",
  "̌": "ˇ", "̄": "¯", "̆": "˘", "̇": "˙", "̨": "˛", "̋": "˝",
};
// An accented letter as base + spacing accent ("é" -> "e", "´"), when Unicode decomposes it so.
export function decompose(ch: string): [string, string, boolean] | null {
  const d = ch.normalize("NFD");
  if ([...d].length !== 2) return null;
  const [base, mark] = [...d];
  const acc = ACCENTS[mark];
  if (!acc) return null;
  const below = mark === "̧" || mark === "̨";
  return [base === "i" ? "ı" : base === "j" ? "ȷ" : base, acc, below];
}

export type Extension = {
  // the new font program (TrueType), its glyph per character, widths per glyph (em) and the text of each glyph
  program: Uint8Array; gidOf: Map<string, number>; widths: Map<number, number>; toUni: Map<number, string>;
  borrowed: string[]; made: string[]; upm: number;
  cff?: boolean; // the program is a CID-keyed CFF (else TrueType)
};

// A copy of a TrueType font with `chars` added (made from its own outlines when it can, borrowed otherwise).
export async function extendTrueType(f: PdfFont, chars: string[]): Promise<Extension | null> {
  const s = f.program?.sfnt;
  if (!s || f.program?.kind !== "truetype" || !s.hasGlyf) return null;
  const upm = s.unitsPerEm;
  const gidOf = new Map<string, number>();
  const widths = new Map<number, number>();
  const toUni = new Map<number, string>();
  // the font's own characters keep their glyphs and the widths the PDF gives them
  for (const [t, e] of f.typeable()) {
    const g = f.gidOf(e.code);
    if (g > 0) { gidOf.set(t, g); widths.set(g, e.w); toUni.set(g, t); }
  }
  const added: NewGlyph[] = [];
  const family = familyFor(f);
  let fit: Fit | null = null;
  const borrowed: string[] = [], made: string[] = [];
  const addGlyph = (ng: NewGlyph, t: string) => {
    const g = s.numGlyphs + added.length;
    added.push(ng);
    gidOf.set(t, g); widths.set(g, ng.advance / upm); toUni.set(g, t);
    return g;
  };
  const borrowInto = async (t: string): Promise<number> => {
    fit ??= await fitFor(f, family);
    const d = await borrow(family, f.style.bold, f.style.italic, t);
    if (!d) return 0;
    const k = upm / d.upm;
    const ol = d.outline.map((c) => c.map((p) => ({ x: p.x * fit!.sx * k, y: p.y * fit!.sy * k, on: p.on })));
    const b = bboxOf(ol);
    borrowed.push(t);
    return addGlyph({ data: encodeSimple(ol), advance: d.advance * fit!.sx * k, lsb: b[0] }, t);
  };
  for (const ch of chars) {
    if (gidOf.has(ch)) continue;
    // a joining form the program has (by its GSUB) though the PDF never used it
    const fg = f.formGid(ch);
    if (fg > 0) { gidOf.set(ch, fg); widths.set(fg, s.advance(fg) / upm); toUni.set(fg, ch); continue; }
    const dec = decompose(ch);
    if (dec) {
      const [base, acc, below] = dec;
      const bg = gidOf.get(base) ?? (f.canType(base) ? 0 : 0);
      const ag = gidOf.get(acc) ?? 0;
      if (bg && ag) {
        // own outlines: base + accent, the accent centred over the base (raised over capitals)
        const bo = s.outline(bg), ao = s.outline(ag);
        const bb = bboxOf(bo), ab = bboxOf(ao);
        const bw = widths.get(bg)! * upm;
        const h = targetHeights(f);
        const lift = !below && /[A-ZÀ-Þ]/.test(base) ? (h.cap - h.x) * upm : 0;
        const slant = Math.tan((-f.italicAngle * Math.PI) / 180);
        const dx = (bb[0] + bb[2]) / 2 - (ab[0] + ab[2]) / 2 + slant * lift;
        const parts = [{ glyph: bg, dx: 0, dy: 0 }, { glyph: ag, dx, dy: lift }];
        const box: [number, number, number, number] = [Math.min(bb[0], ab[0] + dx), Math.min(bb[1], ab[1] + lift), Math.max(bb[2], ab[2] + dx), Math.max(bb[3], ab[3] + lift)];
        made.push(ch);
        addGlyph({ data: encodeComposite(parts, box), advance: bw, lsb: box[0] }, ch);
        continue;
      }
    }
    await borrowInto(ch);
  }
  const unicode = new Map<number, number>();
  for (const [t, g] of gidOf) if ([...t].length === 1) unicode.set(t.codePointAt(0)!, g);
  const { extendFont } = await import("./sfnt");
  return { program: extendFont(s, added, unicode), gidOf, widths, toUni, borrowed, made, upm };
}

// A copy of a CFF program (bare, CID-keyed, OpenType's, or a Type 1 converted) with `chars`
// added: glyphs the program has but the PDF never encoded (by name), accented letters made of
// its own base and accent charstrings, and borrowed outlines turned into cubic charstrings.
export async function extendCff(f: PdfFont, chars: string[]): Promise<Extension | null> {
  const cff = f.cffFont();
  if (!cff || !cff.charstrings.length) return null;
  const upm = unitsPerEm(cff);
  const gidOf = new Map<string, number>(), widths = new Map<number, number>(), toUni = new Map<number, string>();
  for (const [t, e] of f.typeable()) {
    const g = f.cffGid(e.code);
    if (g > 0) { gidOf.set(t, g); widths.set(g, e.w); toUni.set(g, t); }
  }
  const byName = (ch: string): number => {
    if (cff.isCid || !cff.names) return -1;
    const g = cff.names.indexOf(nameOfUnicode(ch));
    return g > 0 && (cff.charstrings[g]?.length ?? 0) > 1 ? g : -1;
  };
  const added: NewCffGlyph[] = [];
  const borrowed: string[] = [], made: string[] = [];
  const addGlyph = (path: Path, advance: number, fd: number, t: string) => {
    const g = cff.charstrings.length + added.length;
    added.push({ charstring: encodeCharstring(path, advance - nominalWidth(cff, fd)), fd });
    gidOf.set(t, g); widths.set(g, advance / upm); toUni.set(g, t);
  };
  let fit: Fit | null = null;
  const family = familyFor(f);
  const h = targetHeights(f);
  for (const ch of chars) {
    if (gidOf.has(ch)) continue;
    const own = byName(ch);
    if (own > 0) { gidOf.set(ch, own); widths.set(own, glyphPath(cff, own).width / upm); toUni.set(own, ch); continue; }
    const dec = decompose(ch);
    if (dec) {
      const [base, acc, below] = dec;
      const bg = gidOf.get(base) ?? byName(base), ag = gidOf.get(acc) ?? byName(acc);
      if (bg > 0 && ag > 0) {
        const bp = glyphPath(cff, bg), ap = glyphPath(cff, ag).path;
        const bb = pathBox(bp.path), ab = pathBox(ap);
        const lift = !below && /[A-ZÀ-Þ]/.test(base) ? (h.cap - h.x) * upm : 0;
        const slant = Math.tan((-f.italicAngle * Math.PI) / 180);
        const dx = (bb[0] + bb[2]) / 2 - (ab[0] + ab[2]) / 2 + slant * lift;
        made.push(ch);
        addGlyph([...bp.path, ...translate(ap, dx, lift)], (widths.get(bg) ?? bp.width / upm) * upm, cff.fdSelect[bg] ?? 0, ch);
        continue;
      }
    }
    fit ??= await fitFor(f, family);
    const d = await borrow(family, f.style.bold, f.style.italic, ch);
    if (!d) continue;
    const k = upm / d.upm;
    borrowed.push(ch);
    addGlyph(scale(quadToCubic(d.outline), fit.sx * k, fit.sy * k), d.advance * fit.sx * k, 0, ch);
  }
  return { program: writeCidCff(cff, added), gidOf, widths, toUni, borrowed, made, upm, cff: true };
}

// A small font of borrowed letters, fitted to `f` (for fonts that can't be extended).
export async function companion(f: PdfFont, chars: string[]): Promise<Extension | null> {
  const family = familyFor(f);
  const fit = await fitFor(f, family);
  const upm = 1000;
  const added: NewGlyph[] = [];
  const gidOf = new Map<string, number>(), widths = new Map<number, number>(), toUni = new Map<number, string>();
  for (const ch of chars) {
    if (gidOf.has(ch)) continue;
    const d = await borrow(family, f.style.bold, f.style.italic, ch);
    if (!d) continue;
    const k = upm / d.upm;
    const ol = d.outline.map((c) => c.map((p) => ({ x: p.x * fit.sx * k, y: p.y * fit.sy * k, on: p.on })));
    const g = 1 + added.length;
    added.push({ data: encodeSimple(ol), advance: d.advance * fit.sx * k, lsb: bboxOf(ol)[0] });
    gidOf.set(ch, g); widths.set(g, (d.advance * fit.sx * k) / upm); toUni.set(g, ch);
  }
  if (!added.length) return null;
  const unicode = new Map<number, number>();
  for (const [t, g] of gidOf) unicode.set(t.codePointAt(0)!, g);
  const { newFont } = await import("./sfnt");
  return { program: newFont(upm, { ascent: f.ascent * upm, descent: f.descent * upm }, added, unicode, `AllKit${family}`), gidOf, widths, toUni, borrowed: [...gidOf.keys()], made: [], upm };
}

// Widths of characters a font lacks, as they'll be once borrowed and fitted (em units), for the page's own layout.
export async function borrowedWidths(f: PdfFont, chars: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  // CFF and Type 1: exactly as the extended copy will have them
  if (f.program?.kind === "cff" || f.program?.kind === "type1") {
    const ext = await extendCff(f, chars);
    if (ext) {
      for (const ch of chars) { const g = ext.gidOf.get(ch); if (g !== undefined) out.set(ch, ext.widths.get(g)!); }
      return out;
    }
  }
  const family = familyFor(f);
  const fit = await fitFor(f, family);
  for (const ch of chars) {
    const fg = f.program?.kind === "truetype" && f.program.sfnt ? f.formGid(ch) : 0;
    if (fg > 0) { out.set(ch, f.program!.sfnt!.advance(fg) / f.program!.sfnt!.unitsPerEm); continue; }
    const dec = decompose(ch);
    if (dec && f.program?.kind === "truetype" && f.canType(dec[0]) && f.canType(dec[1])) { out.set(ch, f.typeable().get(dec[0])!.w); continue; }
    const d = await borrow(family, f.style.bold, f.style.italic, ch);
    if (d) out.set(ch, (d.advance / d.upm) * fit.sx);
  }
  return out;
}

// A font for text added to a page with no font to match: the family's regular (or bold) face,
// holding just the characters typed.
export async function plainFont(family: Family, bold: boolean, italic: boolean, chars: string[]): Promise<Extension | null> {
  const upm = 1000;
  const added: NewGlyph[] = [];
  const gidOf = new Map<string, number>(), widths = new Map<number, number>(), toUni = new Map<number, string>();
  for (const ch of new Set(chars)) {
    const d = await borrow(family, bold, italic, ch);
    if (!d) continue;
    const k = upm / d.upm;
    const ol = d.outline.map((c) => c.map((p) => ({ x: p.x * k, y: p.y * k, on: p.on })));
    const g = 1 + added.length;
    added.push({ data: encodeSimple(ol), advance: d.advance * k, lsb: bboxOf(ol)[0] });
    gidOf.set(ch, g); widths.set(g, (d.advance * k) / upm); toUni.set(g, ch);
  }
  const unicode = new Map<number, number>();
  for (const [t, g] of gidOf) unicode.set(t.codePointAt(0)!, g);
  const { newFont } = await import("./sfnt");
  return { program: newFont(upm, { ascent: 905, descent: -212 }, added, unicode, `AllKit${family}`), gidOf, widths, toUni, borrowed: [], made: [], upm };
}

export async function plainWidths(family: Family, bold: boolean, italic: boolean, chars: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const ch of new Set(chars)) { const d = await borrow(family, bold, italic, ch); if (d) out.set(ch, d.advance / d.upm); }
  return out;
}
