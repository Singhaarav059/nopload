// Layout analysis: the page's shown strings become lines and paragraphs, the way a reader sees
// them. Lines are glyphs on one baseline with no column gap between them; paragraphs are lines
// in one column with the same size and a steady line spacing; each paragraph learns how it is
// aligned (left, right, centred, justified), its first-line indent and the box it wraps in.
// Text this editor wrote carries its own paragraph tag, so it stays exactly one paragraph.

import type { Run } from "./interp";
import { apply } from "./interp";
import { visualToLogical } from "./shape";
import type { Align, CharBox, Line, Para, Pt, Quad, TextStyle } from "./types";

export type GlyphRef = [number, number]; // run index, glyph index
export type ParaInt = { para: Para; glyphs: GlyphRef[]; runs: number[] };

type G = { run: number; gi: number; u: string; x: number; y: number; adv: number; size: number; style: number };
type Seg = { gs: G[]; y: number; x0: number; x1: number; size: number; stream: number; tag: string | null; dirKey: string; font: string };

const RTL = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
const CJK = /[⺀-鿿가-힯豈-﫿＀-￯　-〿]/;
const BULLET = /^\s*([•●◦▪■□–\-*·]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|[ivxIVX]{1,4}[.)])\s/;
const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const norm = (x: number, y: number): Pt => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
const styleKey = (s: TextStyle) => JSON.stringify(s);

export function analyse(runs: Run[], pageBox: [number, number, number, number]): ParaInt[] {
  const styles: TextStyle[] = [];
  const styleIds = new Map<string, number>();
  const styleOf = (r: Run) => {
    const s: TextStyle = { font: r.font.id, size: r.size, color: r.fill, mode: r.mode, tc: r.tc, tw: r.tw, tz: r.tz, rise: r.rise };
    if (r.mode === 1 || r.mode === 2 || r.mode === 5 || r.mode === 6) s.stroke = r.stroke;
    const k = styleKey(s);
    let id = styleIds.get(k);
    if (id === undefined) { id = styles.length; styles.push(s); styleIds.set(k, id); }
    return id;
  };

  // runs grouped by direction (a turned line is its own group)
  const groups = new Map<string, { dir: Pt; up: Pt; segs: Seg[] }>();
  runs.forEach((r, ri) => {
    if (r.mode === 3 || r.mode === 7 || !r.glyphs.length || !r.size) return;
    const dir = norm(r.m[0], r.m[1]);
    let up = norm(r.m[2], r.m[3]);
    // mirrored text space: up is perpendicular to dir, on the side the glyphs rise to
    if (Math.abs(dir[0] * up[0] + dir[1] * up[1]) > 0.2) up = [-dir[1], dir[0]];
    const dirKey = `${Math.round(Math.atan2(dir[1], dir[0]) * 180 / Math.PI)}:${Math.sign(dir[0] * up[1] - dir[1] * up[0])}`;
    let g = groups.get(dirKey);
    if (!g) { g = { dir, up, segs: [] }; groups.set(dirKey, g); }
    const em = r.size * Math.hypot(r.m[2], r.m[3]);
    const sid = styleOf(r);
    const gs: G[] = [];
    for (let gi = 0; gi < r.glyphs.length; gi++) {
      const gl = r.glyphs[gi];
      const p = apply(r.m, gl.x, 0);
      const pe = apply(r.m, gl.x + gl.adv, 0);
      const x = p[0] * g.dir[0] + p[1] * g.dir[1];
      const xe = pe[0] * g.dir[0] + pe[1] * g.dir[1];
      const y = p[0] * g.up[0] + p[1] * g.up[1];
      gs.push({ run: ri, gi, u: gl.u, x, y, adv: xe - x, size: em, style: sid });
    }
    if (!gs.length) return;
    const tag = r.tag?.get("N");
    g.segs.push({
      gs, y: gs[0].y, x0: Math.min(...gs.map((q) => q.x)), x1: Math.max(...gs.map((q) => q.x + q.adv)), size: em, stream: r.stream,
      tag: tag && tag.t === "num" ? `${r.stream}:${tag.v}` : null, dirKey, font: r.font.id,
    });
  });

  const out: ParaInt[] = [];
  let pid = 0;
  for (const [, grp] of groups) {
    // lines: segments on one baseline, joined left to right while no column gap separates them
    const segs = grp.segs.sort((a, b) => b.y - a.y || a.x0 - b.x0);
    type L = { gs: G[]; y: number; x0: number; x1: number; size: number; stream: number; tag: string | null; font: string };
    const bands: L[][] = [];
    for (const s of segs) {
      const band = bands.find((b) => Math.abs(b[0].y - s.y) < Math.min(b[0].size, s.size) * 0.35 && b[0].stream === s.stream && b[0].tag === s.tag);
      const l: L = { gs: s.gs, y: s.y, x0: s.x0, x1: s.x1, size: s.size, stream: s.stream, tag: s.tag, font: s.font };
      if (band) band.push(l); else bands.push([l]);
    }
    const lines: L[] = [];
    for (const band of bands) {
      const all = band.flatMap((l) => l.gs).sort((a, b) => a.x - b.x);
      // drop doubled glyphs (bold made by drawing twice) from the reading, not from the page
      const seen: G[] = [];
      for (const g of all) {
        const prev = seen[seen.length - 1];
        if (prev && prev.u === g.u && Math.abs(prev.x - g.x) < g.size * 0.08 && g.u.trim()) { (prev as G & { twins?: G[] }).twins = [...((prev as G & { twins?: G[] }).twins ?? []), g]; continue; }
        seen.push(g);
      }
      const size = median(seen.map((g) => g.size));
      const spaceGuess = median(band.flatMap((l) => l.gs).filter((g) => g.u === " ").map((g) => g.adv)) || size * 0.28;
      let cur: G[] = [];
      const flush = () => {
        if (!cur.length) return;
        const s = median(cur.map((g) => g.size));
        const fonts = new Set(cur.filter((g) => g.u.trim()).map((g) => runs[g.run].font.id));
        lines.push({ gs: cur, y: median(cur.map((g) => g.y)), x0: cur[0].x, x1: Math.max(...cur.map((g) => g.x + g.adv)), size: s, stream: band[0].stream, tag: band[0].tag, font: fonts.size === 1 ? [...fonts][0] : "*" });
        cur = [];
      };
      for (const g of seen) {
        const prev = cur[cur.length - 1];
        if (prev) {
          const gap = g.x - (prev.x + prev.adv);
          const limit = band[0].tag ? Infinity : Math.max(size * 1.1, spaceGuess * 3.2);
          if (gap > limit) flush();
        }
        cur.push(g);
      }
      flush();
    }
    // paragraphs
    lines.sort((a, b) => b.y - a.y || a.x0 - b.x0);
    type P = { lines: L[]; x0: number; x1: number; gap: number; size: number; stream: number; tag: string | null; closed: boolean };
    const paras: P[] = [];
    for (const l of lines) {
      const text = l.gs.map((g) => g.u).join("");
      let best: P | null = null;
      if (l.tag) best = paras.find((p) => p.tag === l.tag) ?? null;
      else for (const p of paras) {
        if (p.closed || p.tag || p.stream !== l.stream) continue;
        const last = p.lines[p.lines.length - 1];
        const dy = last.y - l.y;
        const size = Math.max(p.size, l.size);
        if (l.size / p.size > 1.2 || p.size / l.size > 1.2) continue;
        // a line wholly in one face under a line wholly in another (a bold heading over body text)
        if (last.font !== "*" && l.font !== "*" && last.font !== l.font) continue;
        if (dy < size * 0.75 || dy > size * 2.0) continue;
        if (p.lines.length >= 2 && Math.abs(dy - p.gap) > size * 0.25) continue;
        const ov = Math.min(p.x1, l.x1) - Math.max(p.x0, l.x0);
        const narrow = Math.min(p.x1 - p.x0, l.x1 - l.x0);
        if (ov < narrow * 0.5 && Math.abs(l.x0 - p.x0) > size) continue;
        if (BULLET.test(text) && Math.abs(l.x0 - p.x0) < size * 0.6) continue;
        // a list item whose bullet is drawn on its own, just left of the line
        if (lines.some((b) => b !== l && Math.abs(b.y - l.y) < l.size * 0.3 && b.x1 <= l.x0 + 0.5 && l.x0 - b.x1 < l.size * 3 && /^[•●◦▪■□–\-*·]$/.test(b.gs.map((g) => g.u).join("").trim()))) continue;
        // a line ending well short of the column ends its paragraph (unless the text is centred or ragged)
        const width = p.x1 - p.x0;
        if (p.lines.length >= 2 && last.x1 < p.x1 - width * 0.3 && Math.abs(last.x0 - p.x0) < size * 0.5 && Math.abs(p.lines[0].x1 - p.lines[1].x1) < size * 0.5) continue;
        if (!best || last.y - l.y < best.lines[best.lines.length - 1].y - l.y) best = p;
      }
      if (best) {
        const last = best.lines[best.lines.length - 1];
        if (best.lines.length === 1) best.gap = last.y - l.y;
        best.lines.push(l);
        best.x0 = Math.min(best.x0, l.x0);
        best.x1 = Math.max(best.x1, l.x1);
      } else {
        // the paragraph above that this line's column passes under is done
        paras.push({ lines: [l], x0: l.x0, x1: l.x1, gap: 0, size: l.size, stream: l.stream, tag: l.tag, closed: false });
      }
    }

    for (const p of paras) {
      const sz = median(p.lines.map((l) => l.size));
      const lefts = p.lines.map((l) => l.x0), rights = p.lines.map((l) => l.x1);
      const left = Math.min(...lefts), right = Math.max(...rights);
      const tol = sz * 0.6;
      let align: Align = "left";
      if (p.lines.length >= 2) {
        const body = p.lines.slice(1);
        const leftsAligned = body.every((l) => Math.abs(l.x0 - left) < tol);
        const fullRights = p.lines.slice(0, -1).every((l) => Math.abs(l.x1 - right) < tol);
        const centers = p.lines.map((l) => (l.x0 + l.x1) / 2);
        const centred = centers.every((c) => Math.abs(c - centers[0]) < tol) && !leftsAligned;
        const rightsAligned = p.lines.every((l) => Math.abs(l.x1 - right) < tol);
        if (leftsAligned && fullRights && p.lines.length >= 2) align = rightsAligned && p.lines.length > 1 && Math.abs(p.lines[0].x0 - left) < tol && Math.abs(p.lines[p.lines.length - 1].x1 - right) < tol ? "justify" : "justify";
        else if (centred) align = "center";
        else if (rightsAligned && !leftsAligned) align = "right";
        // a ragged-right block whose lines happen to be close in length stays left
        if (align === "justify" && p.lines.length >= 2) {
          const natural = p.lines.slice(0, -1).some((l) => spacesStretched(l.gs, sz));
          if (!natural && !rightsAligned) align = "left";
          if (!natural && p.lines.slice(0, -1).every((l) => Math.abs(l.x1 - right) < sz * 0.15)) align = "justify";
        }
      } else {
        // one line: centred on the page (a title), or flush to the right edge of the page
        const pageMid = (pageBox[0] + pageBox[2]) / 2;
        const mid = (left + right) / 2;
        const onPageAxis = Math.abs(grp.dir[0]) > 0.99;
        if (onPageAxis && Math.abs(mid * grp.dir[0] - pageMid) < (pageBox[2] - pageBox[0]) * 0.015 && right - left < (pageBox[2] - pageBox[0]) * 0.8) align = "center";
      }
      const ours = !!p.tag;
      const rtlCount = p.lines.reduce((s, l) => s + l.gs.filter((g) => RTL.test(g.u)).length, 0);
      const allCount = p.lines.reduce((s, l) => s + l.gs.filter((g) => g.u.trim()).length, 0);
      const rtl = rtlCount > allCount / 2;
      if (rtl && align === "left" && p.lines.length === 1) align = "right";

      // characters, with gaps that read as spaces made into spaces
      const lineModels: Line[] = [];
      const glyphs: GlyphRef[] = [];
      const runIds = new Set<number>();
      let text = "";
      p.lines.forEach((l, li) => {
        const origin: Pt = [grp.dir[0] * l.x0 + grp.up[0] * l.y, grp.dir[1] * l.x0 + grp.up[1] * l.y];
        const chars: CharBox[] = [];
        const st: number[] = [];
        let prevEnd = l.x0;
        let prev: G | null = null;
        for (const g of l.gs) {
          const gap = g.x - prevEnd;
          if (prev && gap > g.size * 0.17 && prev.u !== " " && g.u !== " " && !(CJK.test(prev.u) && CJK.test(g.u))) {
            chars.push({ u: " ", x: prevEnd - l.x0, w: gap });
            st.push(prev.style);
          }
          for (const t of [g, ...((g as G & { twins?: G[] }).twins ?? [])]) { glyphs.push([t.run, t.gi]); runIds.add(t.run); }
          // a glyph standing for several characters (ligature) splits its width between them
          // (a right-to-left ligature's text is stored in visual order, as viewers read it back)
          const cs = [...g.u];
          if (!cs.length) { prevEnd = Math.max(prevEnd, g.x + g.adv); prev = g; continue; }
          cs.forEach((c, k) => { chars.push({ u: c, x: g.x - l.x0 + (g.adv * k) / cs.length, w: g.adv / cs.length }); st.push(g.style); });
          prevEnd = Math.max(prevEnd, g.x + g.adv);
          prev = g;
        }
        let lineText = chars.map((c) => c.u).join("");
        if (rtl) lineText = visualToLogical(lineText);
        text += (li ? (text.endsWith("-") && !/\s-$/.test(text) ? "" : " ") : "") + lineText;
        lineModels.push({ origin, chars, styles: st, width: l.x1 - l.x0 });
      });
      // a hyphen that broke a word at a line end is kept in the text: retyping keeps what was there
      // a vertical column is centred on its glyphs' vertical origins: half an em each side
      const vertical = [...runIds].some((r) => runs[r].font.vertical);
      const asc = vertical ? 0.5 : Math.max(0.7, ...[...runIds].map((r) => runs[r].font.ascent));
      const desc = vertical ? -0.5 : Math.min(-0.15, ...[...runIds].map((r) => runs[r].font.descent));
      const top = p.lines[0].y + asc * sz, bottom = p.lines[p.lines.length - 1].y + desc * sz;
      const P = (x: number, y: number): Pt => [grp.dir[0] * x + grp.up[0] * y, grp.dir[1] * x + grp.up[1] * y];
      const quad: Quad = [P(left, bottom), P(right, bottom), P(right, top), P(left, top)];
      const tagRun = p.tag ? runs[p.lines[0].gs[0].run].tag : null;
      const tagged = (k: string) => { const v = tagRun?.get(k); return v?.t === "num" ? v.v : undefined; };
      const tagAlign = tagRun?.get("A");
      const para: Para = {
        id: `p${pid++}`,
        stream: p.stream,
        lines: lineModels,
        styles,
        text: text.replace(/\s+$/, ""),
        dir: grp.dir, up: grp.up, em: sz,
        lineGap: tagged("G") ?? (p.lines.length > 1 ? median(p.lines.slice(1).map((l, i) => p.lines[i].y - l.y)) : sz * 1.2),
        align: tagAlign?.t === "name" ? (tagAlign.v as Align) : align,
        indent: tagged("I") ?? lefts[0] - left,
        rest: tagged("R") ?? (p.lines.length > 1 ? median(lefts.slice(1)) - left : 0),
        k: Math.hypot(runs[p.lines[0].gs[0].run].m[0], runs[p.lines[0].gs[0].run].m[1]) || 1,
        width: tagged("W") ?? right - left,
        left: (tagged("X") ?? left) - p.lines[0].x0,
        quad, ours, rtl,
        list: BULLET.exec(text)?.[1],
        ...(vertical ? { vertical } : {}),
      };
      // A single line (a heading, a label) has no box of its own: retyped longer, it grows along
      // its line up to the page's margin (centred lines both ways) instead of wrapping early.
      if (!ours && p.lines.length === 1 && !rtl && !vertical && Math.abs(grp.dir[0]) > 0.999 && Math.abs(grp.dir[1]) < 0.01) {
        const s = Math.sign(grp.dir[0]);
        const lo = s > 0 ? pageBox[0] : -pageBox[2], hi = s > 0 ? pageBox[2] : -pageBox[0];
        const margin = Math.max(18, Math.min(72, left - lo));
        if (para.align === "center") {
          const mid = (left + right) / 2;
          const half = Math.min(mid - (lo + margin), hi - margin - mid);
          if (half * 2 > right - left) { para.width = half * 2; para.left = mid - half - p.lines[0].x0; para.indent = 0; }
        } else if (hi - margin - left > right - left) para.width = hi - margin - left;
      }
      out.push({ para, glyphs, runs: [...runIds] });
    }
  }
  // reading order: top to bottom, then left to right (by the page)
  out.sort((a, b) => b.para.quad[3][1] - a.para.quad[3][1] || a.para.quad[0][0] - b.para.quad[0][0]);
  out.forEach((p, i) => (p.para.id = `p${i}`));
  return out;
}

// Whether the spaces of a line were widened (justified) beyond what a space measures.
function spacesStretched(gs: G[], size: number) {
  const gaps: number[] = [];
  for (let i = 1; i < gs.length; i++) {
    if (gs[i].u === " ") gaps.push(gs[i].adv);
    else { const gap = gs[i].x - (gs[i - 1].x + gs[i - 1].adv); if (gap > size * 0.15) gaps.push(gap); }
  }
  return gaps.length > 0 && median(gaps) > size * 0.3;
}

// Glyphs of right-to-left text are stored left to right on the page; the reading order is the
// reverse, with runs of left-to-right characters (digits, Latin) turned back (bidi, shape.ts).
export { visualToLogical };
export const logicalToVisual = visualToLogical;
