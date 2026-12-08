// Glyph positioning from a font program's own tables, for retyped text: GPOS pair kerning
// (PairPos formats 1 and 2), cursive attachment, mark-to-base, mark-to-ligature and
// mark-to-mark, with GDEF's glyph classes; or the old 'kern' table when there's no GPOS kern.
// The results follow HarfBuzz's conventions (font units, logical order): an advance per glyph,
// and an offset from where the pen puts it. Marks are placed by their anchors on their base.

import type { Sfnt } from "./sfnt";

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const i16 = (b: Uint8Array, o: number) => { const v = u16(b, o); return v & 0x8000 ? v - 0x10000 : v; };
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) >>> 0) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
const tag = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

function coverage(t: Uint8Array, o: number, g: number): number {
  const fmt = u16(t, o);
  if (fmt === 1) {
    let lo = 0, hi = u16(t, o + 2) - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1, v = u16(t, o + 4 + m * 2); if (v === g) return m; if (v < g) lo = m + 1; else hi = m - 1; }
  } else if (fmt === 2) {
    const n = u16(t, o + 2);
    for (let i = 0; i < n; i++) { const r = o + 4 + i * 6, s = u16(t, r), e = u16(t, r + 2); if (g >= s && g <= e) return u16(t, r + 4) + g - s; }
  }
  return -1;
}
function classOf(t: Uint8Array, o: number, g: number): number {
  if (!o) return 0;
  const fmt = u16(t, o);
  if (fmt === 1) { const s = u16(t, o + 2), n = u16(t, o + 4); return g >= s && g < s + n ? u16(t, o + 6 + (g - s) * 2) : 0; }
  if (fmt === 2) {
    const n = u16(t, o + 2);
    for (let i = 0; i < n; i++) { const r = o + 4 + i * 6; if (g >= u16(t, r) && g <= u16(t, r + 2)) return u16(t, r + 4); }
  }
  return 0;
}
const valueSize = (fmt: number) => { let n = 0; for (let b = fmt; b; b >>= 1) n += b & 1; return n * 2; };
type Value = { xp: number; yp: number; xa: number };
function value(t: Uint8Array, o: number, fmt: number): Value {
  const v = { xp: 0, yp: 0, xa: 0 };
  if (fmt & 1) { v.xp = i16(t, o); o += 2; }
  if (fmt & 2) { v.yp = i16(t, o); o += 2; }
  if (fmt & 4) { v.xa = i16(t, o); o += 2; }
  return v;
}
const anchor = (t: Uint8Array, o: number): [number, number] => [i16(t, o + 2), i16(t, o + 4)];

type Lookup = { type: number; flag: number; subs: number[] };
export type Placement = { adv: number[]; x: number[]; y: number[]; attach: number[] };

export class Positioner {
  private t: Uint8Array | null = null;
  private lookups: Lookup[] = [];
  private byFeature = new Map<string, number[]>();
  private byScript = new Map<string, Map<string, number[]>>();
  private gdef: { t: Uint8Array; classDef: number; markAttach: number } | null = null;
  private kern: Map<number, number> | null = null; // (left << 16 | right) -> value
  private space: number;
  constructor(private s: Sfnt) {
    this.space = s.unicodeMap().get(32) ?? -1;
    const t = s.tables.get("GPOS");
    const gd = s.tables.get("GDEF");
    if (gd && gd.length >= 12) this.gdef = { t: gd, classDef: u16(gd, 4), markAttach: u16(gd, 10) };
    if (t && t.length >= 10) {
      try {
        this.t = t;
        const sl = u16(t, 4), fl = u16(t, 6), ll = u16(t, 8);
        const feature = (fi: number): [string, number[]] => {
          const r = fl + 2 + fi * 6, fo = fl + u16(t, r + 4);
          const l: number[] = [];
          for (let k = 0; k < u16(t, fo + 2); k++) l.push(u16(t, fo + 4 + k * 2));
          return [tag(t, r), l];
        };
        for (let i = 0; i < u16(t, fl); i++) { const [tg, l] = feature(i); this.byFeature.set(tg, [...(this.byFeature.get(tg) ?? []), ...l]); }
        // per script (its default language): the features it lists, as a shaper picks them
        for (let i = 0; i < u16(t, sl); i++) {
          const r = sl + 2 + i * 6, so = sl + u16(t, r + 4);
          const dl = u16(t, so);
          if (!dl) continue;
          const ls = so + dl;
          const m = new Map<string, number[]>();
          for (let k = 0; k < u16(t, ls + 4); k++) { const [tg, l] = feature(u16(t, ls + 6 + k * 2)); m.set(tg, [...(m.get(tg) ?? []), ...l]); }
          this.byScript.set(tag(t, r), m);
        }
        for (let i = 0; i < u16(t, ll); i++) {
          const lo = ll + u16(t, ll + 2 + i * 2);
          let type = u16(t, lo);
          const subs: number[] = [];
          for (let k = 0; k < u16(t, lo + 4); k++) {
            let so = lo + u16(t, lo + 6 + k * 2);
            if (type === 9) { const et = u16(t, so + 2); so += u32(t, so + 4); subs.push(so); type = et === 9 ? 0 : -et; continue; }
            subs.push(so);
          }
          this.lookups.push({ type: type < 0 ? -type : type, flag: u16(t, lo + 2), subs });
        }
      } catch { this.t = null; this.lookups = []; }
    }
    // the old kern table (format 0), used when GPOS has no kern feature
    const k = s.tables.get("kern");
    if (k && k.length > 4 && !this.byFeature.has("kern")) {
      try {
        const pairs = new Map<number, number>();
        let o = 4;
        for (let n = 0; n < u16(k, 2) && o + 6 <= k.length; n++) {
          const len = u16(k, o + 2), cov = u16(k, o + 4);
          if ((cov >> 8) === 0 && (cov & 1) && !(cov & 4)) {
            const np = u16(k, o + 6);
            for (let i = 0; i < np; i++) { const p = o + 14 + i * 6; pairs.set((u16(k, p) << 16) | u16(k, p + 2), i16(k, p + 4)); }
          }
          o += len;
        }
        if (pairs.size) this.kern = pairs;
      } catch { /* no kerning */ }
    }
  }
  get active() { return !!this.lookups.length || !!this.kern; }
  isMark(g: number) { return !!this.gdef && classOf(this.gdef.t, this.gdef.classDef, g) === 3; }
  private skip(flag: number, g: number) {
    if (!this.gdef) return false;
    const c = classOf(this.gdef.t, this.gdef.classDef, g);
    if ((flag & 2 && c === 1) || (flag & 4 && c === 2) || (flag & 8 && c === 3)) return true;
    const mat = flag >> 8;
    return !!mat && c === 3 && classOf(this.gdef.t, this.gdef.markAttach, g) !== mat;
  }

  // Positions for glyphs in logical order (advances from hmtx; `comp`: for a mark, which
  // component of a ligature before it it belongs to).
  position(gs: number[], rtl: boolean, comp: number[] = [], script = "latn"): Placement {
    const n = gs.length;
    const adv = gs.map((g) => this.s.advance(g)), x = new Array(n).fill(0), y = new Array(n).fill(0), attach = new Array(n).fill(-1);
    const cursiveParent = new Array(n).fill(-1);
    // marks take no room (as shapers zero them by GDEF)
    gs.forEach((g, i) => { if (this.isMark(g)) adv[i] = 0; });
    const t = this.t;
    if (t) {
      // the script's own features (its lookups once each), else every script's
      const feats = this.byScript.get(script) ?? this.byScript.get("DFLT") ?? this.byFeature;
      const want = new Set(["kern", "mark", "mkmk", "curs", "dist"].flatMap((f) => feats.get(f) ?? []));
      for (const li of [...want].sort((a, b) => a - b)) {
        const lk = this.lookups[li];
        if (!lk) continue;
        const next = (i: number) => { for (let j = i + 1; j < n; j++) if (!this.skip(lk.flag, gs[j])) return j; return -1; };
        for (let i = 0; i < n; i++) {
          if (this.skip(lk.flag, gs[i])) continue;
          for (const so of lk.subs) {
            if (lk.type === 2) {
              const j = next(i);
              if (j < 0) break;
              // (no kerning across a word space: browsers shape word by word, and so do we)
              if (gs[i] === this.space || gs[j] === this.space) break;
              const c = coverage(t, so + u16(t, so + 2), gs[i]);
              if (c < 0) continue;
              const f1 = u16(t, so + 4), f2 = u16(t, so + 6);
              let v1: Value | null = null, v2: Value | null = null;
              if (u16(t, so) === 1) {
                if (c >= u16(t, so + 8)) continue;
                const ps = so + u16(t, so + 10 + c * 2);
                const rec = 2 + valueSize(f1) + valueSize(f2);
                let lo = 0, hi = u16(t, ps) - 1;
                while (lo <= hi) {
                  const m = (lo + hi) >> 1, r = ps + 2 + m * rec, g2 = u16(t, r);
                  if (g2 === gs[j]) { v1 = value(t, r + 2, f1); v2 = value(t, r + 2 + valueSize(f1), f2); break; }
                  if (g2 < gs[j]) lo = m + 1; else hi = m - 1;
                }
              } else {
                const c1 = classOf(t, so + u16(t, so + 8), gs[i]), c2 = classOf(t, so + u16(t, so + 10), gs[j]);
                const n1 = u16(t, so + 12), n2 = u16(t, so + 14);
                if (c1 >= n1 || c2 >= n2) continue;
                const r = so + 16 + (c1 * n2 + c2) * (valueSize(f1) + valueSize(f2));
                v1 = value(t, r, f1); v2 = value(t, r + valueSize(f1), f2);
              }
              if (!v1 || !v2) continue;
              adv[i] += v1.xa; x[i] += v1.xp; y[i] += v1.yp;
              adv[j] += v2.xa; x[j] += v2.xp; y[j] += v2.yp;
              break;
            } else if (lk.type === 3) {
              // cursive: this glyph's exit meets the next one's entry
              const j = next(i);
              if (j < 0) break;
              const ci = coverage(t, so + u16(t, so + 2), gs[i]), cj = coverage(t, so + u16(t, so + 2), gs[j]);
              if (ci < 0 || cj < 0) continue;
              const exitO = u16(t, so + 6 + ci * 4 + 2), entryO = u16(t, so + 6 + cj * 4);
              if (!exitO || !entryO) continue;
              const [ex, ey] = anchor(t, so + exitO), [nx, ny] = anchor(t, so + entryO);
              if (!rtl) { adv[i] = ex + x[i]; const d = nx + x[j]; adv[j] -= d; x[j] -= d; }
              else { const d = ex + x[i]; adv[i] -= d; x[i] -= d; adv[j] = nx + x[j]; }
              // the cross-stream offset: a chain from child to parent, resolved below
              if (lk.flag & 1) { cursiveParent[i] = j; y[i] = ny - ey; } else { cursiveParent[j] = i; y[j] = ey - ny; }
              break;
            } else if (lk.type === 4 || lk.type === 5 || lk.type === 6) {
              if (!this.isMark(gs[i])) break;
              const mc = coverage(t, so + u16(t, so + 2), gs[i]);
              if (mc < 0) continue;
              // the base: the previous glyph that isn't a mark (or, for mark-to-mark, the previous mark)
              let b = i - 1;
              if (lk.type === 6) { if (b < 0 || !this.isMark(gs[b])) continue; }
              else while (b >= 0 && this.isMark(gs[b])) b--;
              if (b < 0) continue;
              const bc = coverage(t, so + u16(t, so + 4), gs[b]);
              if (bc < 0) continue;
              const classCount = u16(t, so + 6);
              const markArr = so + u16(t, so + 8), baseArr = so + u16(t, so + 10);
              const mr = markArr + 2 + mc * 4, klass = u16(t, mr);
              const [mx, my] = anchor(t, markArr + u16(t, mr + 2));
              let ao = 0;
              if (lk.type === 5) {
                const la = baseArr + u16(t, baseArr + 2 + bc * 2);
                const comps = u16(t, la);
                const k = Math.min(comps - 1, Math.max(0, comp[i] ?? comps - 1));
                ao = u16(t, la + 2 + (k * classCount + klass) * 2);
                if (ao) ao += la;
              } else {
                ao = u16(t, baseArr + 2 + (bc * classCount + klass) * 2);
                if (ao) ao += baseArr;
              }
              if (!ao) continue;
              const [bx, by] = anchor(t, ao);
              // placed against its base's own origin: x and y are absolute below
              x[i] = bx - mx; y[i] = by - my; attach[i] = b;
              break;
            }
          }
        }
      }
      // cursive chains: a child sits at its parent's height plus its own offset
      const order = [...Array(n).keys()];
      const resolved = new Array(n).fill(false);
      const yOf = (i: number, depth = 0): number => {
        if (resolved[i] || depth > n) return y[i];
        const p = cursiveParent[i];
        if (p >= 0) y[i] += yOf(p, depth + 1);
        resolved[i] = true;
        return y[i];
      };
      order.forEach((i) => { if (attach[i] < 0) yOf(i); });
      // marks ride on their base's offset
      for (let i = 0; i < n; i++) if (attach[i] >= 0) { x[i] += x[attach[i]]; y[i] += y[attach[i]]; }
    } else if (this.kern) {
      for (let i = 0; i + 1 < n; i++) { const v = this.kern.get((gs[i] << 16) | gs[i + 1]); if (v) adv[i] += v; }
    }
    return { adv, x, y, attach };
  }
}
