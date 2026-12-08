// TrueType / OpenType fonts, read and written by hand: enough to tell which glyphs a PDF's subset
// font really has, to take glyphs out of another font, and to write a new font that is the old
// subset plus the glyphs it was missing (glyph numbers of the old ones unchanged).

import { unzlibSync } from "fflate";

export type Pt = { x: number; y: number; on: boolean };
export type Outline = Pt[][];

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const i16 = (b: Uint8Array, o: number) => { const v = u16(b, o); return v & 0x8000 ? v - 0x10000 : v; };
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) >>> 0) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
const tag = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

export class Sfnt {
  tables = new Map<string, Uint8Array>();
  numGlyphs = 0;
  unitsPerEm = 1000;
  private loca: number[] | null = null;
  private advances: number[] = [];
  private lsbs: number[] = [];
  cmaps: { platform: number; encoding: number; map: Map<number, number> }[] = [];
  names: string[] | null = null;

  constructor(raw: Uint8Array) {
    let b = raw;
    if (tag(b, 0) === "wOFF") b = fromWoff(b);
    if (tag(b, 0) === "ttcf") b = b.subarray(u32(b, 12)); // first face of a collection (offsets stay absolute)
    const base = tag(raw, 0) === "ttcf" ? raw : b;
    const n = u16(b, 4);
    for (let i = 0; i < n; i++) {
      const o = 12 + i * 16;
      const off = u32(b, o + 8), len = u32(b, o + 12);
      if (off + len <= base.length) this.tables.set(tag(b, o), base.subarray(off, off + len));
    }
    const head = this.tables.get("head");
    if (head) this.unitsPerEm = u16(head, 18) || 1000;
    const maxp = this.tables.get("maxp");
    this.numGlyphs = maxp ? u16(maxp, 4) : 0;
    const hhea = this.tables.get("hhea"), hmtx = this.tables.get("hmtx");
    if (hhea && hmtx) {
      const nh = Math.min(u16(hhea, 34), this.numGlyphs || u16(hhea, 34));
      let last = 0;
      for (let g = 0; g < this.numGlyphs; g++) {
        if (g < nh && g * 4 + 4 <= hmtx.length) { last = u16(hmtx, g * 4); this.advances.push(last); this.lsbs.push(i16(hmtx, g * 4 + 2)); }
        else { this.advances.push(last); const o = nh * 4 + (g - nh) * 2; this.lsbs.push(o + 2 <= hmtx.length ? i16(hmtx, o) : 0); }
      }
    }
    const loca = this.tables.get("loca");
    if (head && loca) {
      const long = i16(head, 50) === 1;
      this.loca = [];
      const count = Math.min(this.numGlyphs + 1, long ? loca.length >> 2 : loca.length >> 1);
      for (let g = 0; g < count; g++) this.loca.push(long ? u32(loca, g * 4) : u16(loca, g * 2) * 2);
    }
    this.readCmap();
    this.readPost();
  }

  get isCff() { return this.tables.has("CFF ") || this.tables.has("CFF2"); }
  get hasGlyf() { return this.tables.has("glyf") && !!this.loca; }
  advance(g: number) { return this.advances[g] ?? this.advances[this.advances.length - 1] ?? 0; }
  lsb(g: number) { return this.lsbs[g] ?? 0; }

  glyphData(g: number): Uint8Array {
    const glyf = this.tables.get("glyf");
    if (!glyf || !this.loca || g < 0 || g + 1 >= this.loca.length) return new Uint8Array(0);
    const a = this.loca[g], e = this.loca[g + 1];
    return e > a && e <= glyf.length ? glyf.subarray(a, e) : new Uint8Array(0);
  }

  // A glyph with outlines (or, for TrueType, any data at all).
  hasOutline(g: number) { return g > 0 && g < this.numGlyphs && (this.hasGlyf ? this.glyphData(g).length > 0 : true); }

  private readCmap() {
    const t = this.tables.get("cmap");
    if (!t) return;
    const n = u16(t, 2);
    for (let i = 0; i < n; i++) {
      const platform = u16(t, 4 + i * 8), encoding = u16(t, 6 + i * 8), off = u32(t, 8 + i * 8);
      if (off >= t.length) continue;
      const map = new Map<number, number>();
      const fmt = u16(t, off);
      try {
        if (fmt === 0) for (let c = 0; c < 256; c++) { const g = t[off + 6 + c]; if (g) map.set(c, g); }
        else if (fmt === 4) {
          const segX2 = u16(t, off + 6), ends = off + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
          for (let s = 0; s < segX2 / 2; s++) {
            const end = u16(t, ends + s * 2), start = u16(t, starts + s * 2), delta = i16(t, deltas + s * 2), ro = u16(t, ranges + s * 2);
            for (let c = start; c <= end && c !== 0xffff; c++) {
              let g: number;
              if (ro === 0) g = (c + delta) & 0xffff;
              else {
                const gi = ranges + s * 2 + ro + (c - start) * 2;
                g = gi + 1 < t.length ? u16(t, gi) : 0;
                if (g) g = (g + delta) & 0xffff;
              }
              if (g) map.set(c, g);
            }
          }
        } else if (fmt === 6) {
          const first = u16(t, off + 6), count = u16(t, off + 8);
          for (let k = 0; k < count; k++) { const g = u16(t, off + 10 + k * 2); if (g) map.set(first + k, g); }
        } else if (fmt === 12) {
          const groups = u32(t, off + 12);
          for (let k = 0; k < groups; k++) {
            const o = off + 16 + k * 12, s = u32(t, o), e = u32(t, o + 4), g0 = u32(t, o + 8);
            for (let c = s; c <= e && c - s < 0x10000; c++) map.set(c, g0 + c - s);
          }
        }
      } catch { /* a damaged subtable is skipped */ }
      this.cmaps.push({ platform, encoding, map });
    }
  }

  cmap(platform: number, encoding: number) { return this.cmaps.find((c) => c.platform === platform && c.encoding === encoding)?.map ?? null; }
  // Unicode to glyph, from whichever Unicode table the font has.
  unicodeMap(): Map<number, number> {
    return this.cmap(3, 10) ?? this.cmap(3, 1) ?? this.cmap(0, 4) ?? this.cmap(0, 3) ?? this.cmap(0, 1) ?? this.cmap(0, 0) ?? new Map();
  }

  private readPost() {
    const t = this.tables.get("post");
    if (!t || t.length < 32 || u32(t, 0) !== 0x20000) return;
    const n = u16(t, 32);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) idx.push(u16(t, 34 + i * 2));
    const extra: string[] = [];
    let o = 34 + n * 2;
    while (o < t.length) { const len = t[o]; extra.push(String.fromCharCode(...t.subarray(o + 1, o + 1 + len))); o += 1 + len; }
    this.names = idx.map((k) => (k < 258 ? MAC_NAMES[k] : extra[k - 258] ?? ""));
  }

  // The font's glyph substitutions (GSUB): single substitutions and ligatures, by feature tag
  // (every script's features together). Enough for Arabic joining forms and lam-alef.
  private gsubCache: Gsub | null | undefined;
  gsub(): Gsub | null {
    if (this.gsubCache !== undefined) return this.gsubCache;
    const t = this.tables.get("GSUB");
    this.gsubCache = null;
    if (!t || t.length < 10) return null;
    try { this.gsubCache = readGsub(t); } catch { /* damaged: no substitutions */ }
    return this.gsubCache;
  }

  italicAngle() { const t = this.tables.get("post"); return t ? i16(t, 4) + u16(t, 6) / 65536 : 0; }
  metrics() {
    const os2 = this.tables.get("OS/2"), hhea = this.tables.get("hhea");
    return {
      ascent: hhea ? i16(hhea, 4) : this.unitsPerEm * 0.8, descent: hhea ? i16(hhea, 6) : -this.unitsPerEm * 0.2,
      capHeight: os2 && os2.length >= 90 && u16(os2, 0) >= 2 ? i16(os2, 88) : 0,
      xHeight: os2 && os2.length >= 88 && u16(os2, 0) >= 2 ? i16(os2, 86) : 0,
      weight: os2 ? u16(os2, 4) : 400,
    };
  }

  // A glyph's outline in font units, composites resolved.
  outline(g: number, depth = 0): Outline {
    const d = this.glyphData(g);
    if (d.length < 10 || depth > 6) return [];
    const nc = i16(d, 0);
    if (nc >= 0) return decodeSimple(d, nc);
    const out: Outline = [];
    let o = 10;
    for (;;) {
      const flags = u16(d, o), gi = u16(d, o + 2);
      o += 4;
      let dx: number, dy: number;
      if (flags & 1) { dx = i16(d, o); dy = i16(d, o + 2); o += 4; } else { dx = (d[o] << 24) >> 24; dy = (d[o + 1] << 24) >> 24; o += 2; }
      let a = 1, b = 0, c = 0, e = 1;
      const f2 = (p: number) => i16(d, p) / 16384;
      if (flags & 8) { a = e = f2(o); o += 2; } else if (flags & 0x40) { a = f2(o); e = f2(o + 2); o += 4; } else if (flags & 0x80) { a = f2(o); b = f2(o + 2); c = f2(o + 4); e = f2(o + 6); o += 8; }
      if (!(flags & 2)) { dx = 0; dy = 0; } // point matching: rare, ignored
      for (const contour of this.outline(gi, depth + 1)) out.push(contour.map((p) => ({ x: p.x * a + p.y * c + dx, y: p.x * b + p.y * e + dy, on: p.on })));
      if (!(flags & 0x20)) break;
    }
    return out;
  }
}

export type Gsub = {
  // the glyph a feature's single substitutions turn g into (null: none)
  single(features: string[], g: number): number | null;
  // the glyphs a feature's multiple substitution makes of g (a letter into its skeleton and dots)
  multiple(features: string[], g: number): number[] | null;
  // every ligature the features make: its components and its glyph
  ligatures(features: string[]): { parts: number[]; glyph: number }[];
  // the ligature a feature makes of these glyphs (null: none)
  ligature(features: string[], gs: number[]): number | null;
  features: Set<string>;
};
type SubTable = { type: number; t: Uint8Array; o: number };

function coverage(t: Uint8Array, o: number, g: number): number {
  const fmt = u16(t, o);
  if (fmt === 1) {
    const n = u16(t, o + 2);
    let lo = 0, hi = n - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1, v = u16(t, o + 4 + m * 2); if (v === g) return m; if (v < g) lo = m + 1; else hi = m - 1; }
  } else if (fmt === 2) {
    const n = u16(t, o + 2);
    for (let i = 0; i < n; i++) {
      const r = o + 4 + i * 6, s = u16(t, r), e = u16(t, r + 2);
      if (g >= s && g <= e) return u16(t, r + 4) + g - s;
    }
  }
  return -1;
}

function readGsub(t: Uint8Array): Gsub {
  const featList = u16(t, 6), lookList = u16(t, 8);
  const byFeature = new Map<string, number[]>();
  const nf = u16(t, featList);
  for (let i = 0; i < nf; i++) {
    const r = featList + 2 + i * 6;
    const tg = tag(t, r), fo = featList + u16(t, r + 4);
    const n = u16(t, fo + 2);
    const l = byFeature.get(tg) ?? [];
    for (let k = 0; k < n; k++) l.push(u16(t, fo + 4 + k * 2));
    byFeature.set(tg, l);
  }
  const subtables = new Map<number, SubTable[]>();
  const lookup = (li: number): SubTable[] => {
    let s = subtables.get(li);
    if (s) return s;
    s = [];
    if (li < u16(t, lookList)) {
      const lo = lookList + u16(t, lookList + 2 + li * 2);
      const type = u16(t, lo), n = u16(t, lo + 4);
      for (let k = 0; k < n; k++) {
        const so = lo + u16(t, lo + 6 + k * 2);
        if (type === 7) s.push({ type: u16(t, so + 2), t, o: so + u32(t, so + 4) });
        else s.push({ type, t, o: so });
      }
    }
    subtables.set(li, s);
    return s;
  };
  const lookupsOf = (features: string[]) => [...new Set(features.flatMap((f) => byFeature.get(f) ?? []))].sort((a, b) => a - b);
  return {
    features: new Set(byFeature.keys()),
    ligatures(features) {
      const out: { parts: number[]; glyph: number }[] = [];
      for (const li of lookupsOf(features)) for (const s of lookup(li)) {
        if (s.type !== 4) continue;
        const cov = s.o + u16(s.t, s.o + 2), fmt = u16(s.t, cov);
        const firsts: number[] = [];
        if (fmt === 1) for (let k = 0; k < u16(s.t, cov + 2); k++) firsts.push(u16(s.t, cov + 4 + k * 2));
        else if (fmt === 2) for (let k = 0; k < u16(s.t, cov + 2); k++) { const r = cov + 4 + k * 6; for (let g = u16(s.t, r); g <= u16(s.t, r + 2); g++) firsts.push(g); }
        firsts.forEach((g0, c) => {
          if (c >= u16(s.t, s.o + 4)) return;
          const set = s.o + u16(s.t, s.o + 6 + c * 2);
          for (let k = 0; k < u16(s.t, set); k++) {
            const lg = set + u16(s.t, set + 2 + k * 2);
            const parts = [g0];
            for (let j = 1; j < u16(s.t, lg + 2); j++) parts.push(u16(s.t, lg + 4 + (j - 1) * 2));
            out.push({ parts, glyph: u16(s.t, lg) });
          }
        });
      }
      return out;
    },
    multiple(features, g) {
      for (const li of lookupsOf(features)) for (const s of lookup(li)) {
        if (s.type !== 2) continue;
        const c = coverage(s.t, s.o + u16(s.t, s.o + 2), g);
        if (c < 0 || c >= u16(s.t, s.o + 4)) continue;
        const seq = s.o + u16(s.t, s.o + 6 + c * 2);
        const out: number[] = [];
        for (let k = 0; k < u16(s.t, seq); k++) out.push(u16(s.t, seq + 2 + k * 2));
        return out.length ? out : null;
      }
      return null;
    },
    single(features, g) {
      for (const li of lookupsOf(features)) for (const s of lookup(li)) {
        if (s.type !== 1) continue;
        const c = coverage(s.t, s.o + u16(s.t, s.o + 2), g);
        if (c < 0) continue;
        if (u16(s.t, s.o) === 1) return (g + i16(s.t, s.o + 4)) & 0xffff;
        if (c < u16(s.t, s.o + 4)) return u16(s.t, s.o + 6 + c * 2);
      }
      return null;
    },
    ligature(features, gs) {
      for (const li of lookupsOf(features)) for (const s of lookup(li)) {
        if (s.type !== 4) continue;
        const c = coverage(s.t, s.o + u16(s.t, s.o + 2), gs[0]);
        if (c < 0 || c >= u16(s.t, s.o + 4)) continue;
        const set = s.o + u16(s.t, s.o + 6 + c * 2);
        for (let k = 0; k < u16(s.t, set); k++) {
          const lg = set + u16(s.t, set + 2 + k * 2);
          const comp = u16(s.t, lg + 2);
          if (comp !== gs.length) continue;
          let all = true;
          for (let j = 1; j < comp && all; j++) all = u16(s.t, lg + 4 + (j - 1) * 2) === gs[j];
          if (all) return u16(s.t, lg);
        }
      }
      return null;
    },
  };
}

function decodeSimple(d: Uint8Array, nc: number): Outline {
  const ends: number[] = [];
  for (let i = 0; i < nc; i++) ends.push(u16(d, 10 + i * 2));
  const n = nc ? ends[nc - 1] + 1 : 0;
  let o = 10 + nc * 2;
  o += 2 + u16(d, o); // instructions
  const flags: number[] = [];
  while (flags.length < n) {
    const f = d[o++];
    flags.push(f);
    if (f & 8) { let r = d[o++]; while (r-- > 0 && flags.length < n) flags.push(f); }
  }
  const xs: number[] = [], ys: number[] = [];
  let v = 0;
  for (const f of flags) {
    if (f & 2) { const k = d[o++]; v += f & 16 ? k : -k; } else if (!(f & 16)) { v += i16(d, o); o += 2; }
    xs.push(v);
  }
  v = 0;
  for (const f of flags) {
    if (f & 4) { const k = d[o++]; v += f & 32 ? k : -k; } else if (!(f & 32)) { v += i16(d, o); o += 2; }
    ys.push(v);
  }
  const out: Outline = [];
  let s = 0;
  for (const e of ends) {
    const c: Pt[] = [];
    for (let i = s; i <= e; i++) c.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 1) });
    out.push(c);
    s = e + 1;
  }
  return out;
}

// A simple glyph from an outline (coordinates rounded); the bounding box is worked out.
export function encodeSimple(ol: Outline): Uint8Array {
  const pts = ol.flat().map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), on: p.on }));
  if (!pts.length) return new Uint8Array(0);
  const xMin = Math.min(...pts.map((p) => p.x)), xMax = Math.max(...pts.map((p) => p.x));
  const yMin = Math.min(...pts.map((p) => p.y)), yMax = Math.max(...pts.map((p) => p.y));
  const w = new Writer();
  w.i16(ol.length); w.i16(xMin); w.i16(yMin); w.i16(xMax); w.i16(yMax);
  let k = -1;
  for (const c of ol) { k += c.length; w.u16(k); }
  w.u16(0); // no instructions
  const fl: number[] = [], xb: number[] = [], yb: number[] = [];
  let px = 0, py = 0;
  for (const p of pts) {
    let f = p.on ? 1 : 0;
    const dx = p.x - px, dy = p.y - py;
    if (dx === 0) f |= 16; else if (Math.abs(dx) < 256) { f |= 2 | (dx > 0 ? 16 : 0); xb.push(Math.abs(dx)); } else { xb.push((dx >> 8) & 0xff, dx & 0xff); }
    if (dy === 0) f |= 32; else if (Math.abs(dy) < 256) { f |= 4 | (dy > 0 ? 32 : 0); yb.push(Math.abs(dy)); } else { yb.push((dy >> 8) & 0xff, dy & 0xff); }
    fl.push(f);
    px = p.x; py = p.y;
  }
  w.bytes(fl); w.bytes(xb); w.bytes(yb);
  return w.done();
}

// A composite glyph: parts placed at offsets (font units).
export function encodeComposite(parts: { glyph: number; dx: number; dy: number }[], bbox: [number, number, number, number]): Uint8Array {
  const w = new Writer();
  w.i16(-1); bbox.forEach((v) => w.i16(Math.round(v)));
  parts.forEach((p, i) => {
    // ARG_1_AND_2_ARE_WORDS | ARGS_ARE_XY_VALUES | ROUND_XY_TO_GRID | MORE_COMPONENTS
    w.u16(1 | 2 | 4 | (i < parts.length - 1 ? 0x20 : 0) | (i === 0 ? 0x200 : 0)); // USE_MY_METRICS on the base
    w.u16(p.glyph); w.i16(Math.round(p.dx)); w.i16(Math.round(p.dy));
  });
  return w.done();
}

export function bboxOf(ol: Outline): [number, number, number, number] {
  const pts = ol.flat();
  if (!pts.length) return [0, 0, 0, 0];
  return [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))];
}

class Writer {
  a: number[] = [];
  u8(v: number) { this.a.push(v & 0xff); }
  u16(v: number) { this.a.push((v >> 8) & 0xff, v & 0xff); }
  i16(v: number) { this.u16(v < 0 ? v + 0x10000 : v); }
  u32(v: number) { this.a.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff); }
  bytes(b: ArrayLike<number>) { for (let i = 0; i < b.length; i++) this.a.push(b[i]); }
  done() { return Uint8Array.from(this.a); }
}

function fromWoff(b: Uint8Array): Uint8Array {
  const flavor = u32(b, 4), n = u16(b, 12);
  const dir: { tag: string; data: Uint8Array }[] = [];
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20;
    const off = u32(b, o + 4), comp = u32(b, o + 8), orig = u32(b, o + 12);
    const raw = b.subarray(off, off + comp);
    dir.push({ tag: tag(b, o), data: comp < orig ? unzlibSync(raw) : raw });
  }
  return writeSfnt(flavor, dir);
}

const checksum = (d: Uint8Array) => {
  let s = 0;
  for (let i = 0; i < d.length; i += 4) s = (s + ((d[i] << 24) | ((d[i + 1] ?? 0) << 16) | ((d[i + 2] ?? 0) << 8) | (d[i + 3] ?? 0))) >>> 0;
  return s;
};

export function writeSfnt(flavor: number, tables: { tag: string; data: Uint8Array }[]): Uint8Array {
  tables = [...tables].sort((a, b) => (a.tag < b.tag ? -1 : 1));
  const n = tables.length;
  let size = 12 + n * 16;
  const offs: number[] = [];
  for (const t of tables) { offs.push(size); size += (t.data.length + 3) & ~3; }
  const out = new Uint8Array(size);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, flavor);
  dv.setUint16(4, n);
  let es = 0; while (1 << (es + 1) <= n) es++;
  dv.setUint16(6, (1 << es) * 16); dv.setUint16(8, es); dv.setUint16(10, n * 16 - (1 << es) * 16);
  let headAt = -1;
  tables.forEach((t, i) => {
    const o = 12 + i * 16;
    for (let k = 0; k < 4; k++) out[o + k] = t.tag.charCodeAt(k);
    let data = t.data;
    if (t.tag === "head" && data.length >= 12) { data = data.slice(); data[8] = data[9] = data[10] = data[11] = 0; headAt = offs[i]; }
    dv.setUint32(o + 4, checksum(data)); dv.setUint32(o + 8, offs[i]); dv.setUint32(o + 12, data.length);
    out.set(data, offs[i]);
  });
  if (headAt >= 0) dv.setUint32(headAt + 8, (0xb1b0afba - checksum(out)) >>> 0);
  return out;
}

export type NewGlyph = { data: Uint8Array; advance: number; lsb: number };

// The base font with glyphs added after its own (numbered from base.numGlyphs on). Its
// character map becomes `unicode` (character to glyph) so a browser can also draw it.
export function extendFont(base: Sfnt, added: NewGlyph[], unicode: Map<number, number>): Uint8Array {
  const total = base.numGlyphs + added.length;
  const glyf: number[] = [], loca: number[] = [];
  const hmtx = new Writer();
  let maxPts = 0, maxCont = 0, maxComp = 0;
  const push = (d: Uint8Array) => {
    loca.push(glyf.length);
    for (let i = 0; i < d.length; i++) glyf.push(d[i]);
    while (glyf.length & 3) glyf.push(0);
    if (d.length >= 10) {
      const nc = i16(d, 0);
      if (nc >= 0) { maxCont = Math.max(maxCont, nc); maxPts = Math.max(maxPts, nc ? u16(d, 10 + (nc - 1) * 2) + 1 : 0); } else maxComp = Math.max(maxComp, 3);
    }
  };
  for (let g = 0; g < base.numGlyphs; g++) { push(base.glyphData(g)); hmtx.u16(base.advance(g)); hmtx.i16(base.lsb(g)); }
  for (const a of added) { push(a.data); hmtx.u16(Math.max(0, Math.round(a.advance))); hmtx.i16(Math.round(a.lsb)); }
  loca.push(glyf.length);
  const locaW = new Writer();
  for (const v of loca) locaW.u32(v);

  const head = (base.tables.get("head") ?? new Uint8Array(54)).slice();
  new DataView(head.buffer).setInt16(50, 1); // long loca
  const hhea = (base.tables.get("hhea") ?? new Uint8Array(36)).slice();
  const hv = new DataView(hhea.buffer);
  hv.setUint16(34, total);
  let advMax = 0;
  for (let g = 0; g < base.numGlyphs; g++) advMax = Math.max(advMax, base.advance(g));
  for (const a of added) advMax = Math.max(advMax, a.advance);
  hv.setUint16(10, Math.min(0xffff, Math.round(advMax)));
  const maxpOld = base.tables.get("maxp");
  const maxp = maxpOld && maxpOld.length >= 32 ? maxpOld.slice() : (() => { const m = new Uint8Array(32); new DataView(m.buffer).setUint32(0, 0x10000); return m; })();
  const mv = new DataView(maxp.buffer);
  mv.setUint16(4, total);
  if (maxp.length >= 32) {
    mv.setUint16(6, Math.max(mv.getUint16(6), maxPts)); mv.setUint16(8, Math.max(mv.getUint16(8), maxCont));
    mv.setUint16(10, Math.max(mv.getUint16(10), maxPts * 4)); mv.setUint16(12, Math.max(mv.getUint16(12), maxCont * 4));
    mv.setUint16(28, Math.max(mv.getUint16(28), maxComp)); mv.setUint16(30, Math.max(mv.getUint16(30), maxComp ? 2 : 0));
    if (mv.getUint16(14) === 0) mv.setUint16(14, 2); // maxZones
  }
  const post = new Writer();
  post.u32(0x30000); post.u32(Math.round(base.italicAngle() * 65536) | 0); post.i16(-100); post.i16(50); post.u32(0); post.u32(0); post.u32(0); post.u32(0); post.u32(0);
  const keep = ["OS/2", "name", "cvt ", "fpgm", "prep", "gasp"];
  const tables = [
    { tag: "head", data: head }, { tag: "hhea", data: hhea }, { tag: "maxp", data: maxp },
    { tag: "hmtx", data: hmtx.done() }, { tag: "loca", data: locaW.done() }, { tag: "glyf", data: Uint8Array.from(glyf) },
    { tag: "cmap", data: cmap4(unicode) }, { tag: "post", data: post.done() },
    ...keep.filter((k) => base.tables.has(k)).map((k) => ({ tag: k, data: base.tables.get(k)! })),
  ];
  if (!base.tables.has("OS/2")) tables.push({ tag: "OS/2", data: os2(base) });
  if (!base.tables.has("name")) tables.push({ tag: "name", data: nameTable("AllKitExtended") });
  return writeSfnt(0x10000, tables);
}

// A font made of new glyphs only (glyph 0 empty), for fonts whose own outlines can't be extended.
export function newFont(unitsPerEm: number, metrics: { ascent: number; descent: number }, added: NewGlyph[], unicode: Map<number, number>, name: string): Uint8Array {
  const head = new Uint8Array(54);
  const hv = new DataView(head.buffer);
  hv.setUint32(0, 0x10000); hv.setUint32(4, 0x10000); hv.setUint32(12, 0x5f0f3cf5); hv.setUint16(16, 0x000b); hv.setUint16(18, unitsPerEm);
  hv.setInt16(36, -unitsPerEm); hv.setInt16(38, Math.round(metrics.descent)); hv.setInt16(40, unitsPerEm * 2); hv.setInt16(42, Math.round(metrics.ascent));
  hv.setUint16(46, 8); hv.setInt16(48, 2); hv.setInt16(50, 1);
  const hhea = new Uint8Array(36);
  const hh = new DataView(hhea.buffer);
  hh.setUint32(0, 0x10000); hh.setInt16(4, Math.round(metrics.ascent)); hh.setInt16(6, Math.round(metrics.descent)); hh.setInt16(18, 1);
  const tables = new Map<string, Uint8Array>([["head", head], ["hhea", hhea]]);
  const base = Object.create(Sfnt.prototype) as Sfnt;
  Object.assign(base, { tables, numGlyphs: 1, unitsPerEm, loca: [0, 0], advances: [0], lsbs: [0], cmaps: [], names: null });
  tables.set("glyf", new Uint8Array(0));
  tables.set("name", nameTable(name));
  return extendFont(base, added, unicode);
}

function cmap4(map: Map<number, number>): Uint8Array {
  const codes = [...map.keys()].filter((c) => c < 0xffff).sort((a, b) => a - b);
  // one segment per code (simple and always correct), then the 0xFFFF end segment
  const segs: [number, number, number][] = [];
  for (const c of codes) {
    const g = map.get(c)!;
    const last = segs[segs.length - 1];
    if (last && last[1] === c - 1 && ((last[2] + c) & 0xffff) === g) last[1] = c;
    else segs.push([c, c, (g - c) & 0xffff]);
  }
  segs.push([0xffff, 0xffff, 1]);
  const n = segs.length;
  const w = new Writer();
  w.u16(0); w.u16(1); w.u16(3); w.u16(1); w.u32(12);
  const len = 16 + n * 8;
  w.u16(4); w.u16(len); w.u16(0); w.u16(n * 2);
  let es = 0; while (1 << (es + 1) <= n) es++;
  w.u16((1 << es) * 2); w.u16(es); w.u16(n * 2 - (1 << es) * 2);
  for (const s of segs) w.u16(s[1]);
  w.u16(0);
  for (const s of segs) w.u16(s[0]);
  for (const s of segs) w.u16(s[2]);
  for (let i = 0; i < n; i++) w.u16(0);
  return w.done();
}

function os2(base: Sfnt): Uint8Array {
  const m = base.metrics();
  const t = new Uint8Array(96);
  const v = new DataView(t.buffer);
  v.setUint16(0, 4); v.setUint16(4, m.weight || 400); v.setUint16(6, 5);
  v.setInt16(68, Math.round(m.ascent)); v.setInt16(70, Math.round(m.descent)); v.setInt16(72, 0);
  v.setUint16(74, Math.round(m.ascent)); v.setUint16(76, Math.round(-m.descent));
  v.setInt16(86, Math.round(m.xHeight)); v.setInt16(88, Math.round(m.capHeight));
  return t;
}

function nameTable(family: string): Uint8Array {
  const recs: [number, string][] = [[1, family], [2, "Regular"], [4, family], [6, family.replace(/[^A-Za-z0-9-]/g, "")]];
  const w = new Writer();
  w.u16(0); w.u16(recs.length); w.u16(6 + recs.length * 12);
  const strs: number[] = [];
  for (const [id, s] of recs) {
    const off = strs.length;
    for (const ch of s) { strs.push(0, ch.charCodeAt(0) & 0xff); }
    w.u16(3); w.u16(1); w.u16(0x409); w.u16(id); w.u16(s.length * 2); w.u16(off);
  }
  w.bytes(strs);
  return w.done();
}

// The standard Macintosh glyph order (post format 2 names 0-257).
const MAC_NAMES = (".notdef .null nonmarkingreturn space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash zero one two three four five six seven eight nine colon semicolon less equal greater question at A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore grave a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde Adieresis Aring Ccedilla Eacute Ntilde Odieresis Udieresis aacute agrave acircumflex adieresis atilde aring ccedilla eacute egrave ecircumflex edieresis iacute igrave icircumflex idieresis ntilde oacute ograve ocircumflex odieresis otilde uacute ugrave ucircumflex udieresis dagger degree cent sterling section bullet paragraph germandbls registered copyright trademark acute dieresis notequal AE Oslash infinity plusminus lessequal greaterequal yen mu partialdiff summation product pi integral ordfeminine ordmasculine Omega ae oslash questiondown exclamdown logicalnot radical florin approxequal Delta guillemotleft guillemotright ellipsis nonbreakingspace Agrave Atilde Otilde OE oe endash emdash quotedblleft quotedblright quoteleft quoteright divide lozenge ydieresis Ydieresis fraction currency guilsinglleft guilsinglright fi fl daggerdbl periodcentered quotesinglbase quotedblbase perthousand Acircumflex Ecircumflex Aacute Edieresis Egrave Iacute Icircumflex Idieresis Igrave Oacute Ocircumflex apple Ograve Uacute Ucircumflex Ugrave dotlessi circumflex tilde macron breve dotaccent ring cedilla hungarumlaut ogonek caron Lslash lslash Scaron scaron Zcaron zcaron brokenbar Eth eth Yacute yacute Thorn thorn minus multiply onesuperior twosuperior threesuperior onehalf onequarter threequarters franc Gbreve gbreve Idotaccent Scedilla scedilla Cacute cacute Ccaron ccaron dcroat").split(" ");
