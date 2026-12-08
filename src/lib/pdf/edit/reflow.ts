// Laying a paragraph's text out in its box: the same code on the page (for the caret, at once)
// and in the worker (for the file), so what is typed lands exactly where the caret said.
// Widths come from the PDF's own font (its /Widths), or from the fitted stand-in for letters the
// font lacks. Lines wrap at spaces (and between CJK characters), justified lines spread their
// spaces, and line spacing is the paragraph's own.

// Right-to-left and mixed lines are put in visual order by the bidi rules, and Arabic letters
// take their joining forms (shape.ts) before they are measured: `g` is the glyph key written.

import type { Align, Para, ParaLayout, RichChar, TextStyle } from "./types";
import { baseLevel, bidiLevels, hasRtl, mirrored, shapeKeys, visualOrder } from "./shape";

export type Measure = (text: string, style: TextStyle) => { w: number; standin: boolean; twApplies: boolean } | null;
// g: the glyph key ("" = drawn by the previous character's ligature); rtl: on a right-to-left run
export type Placed = { i: number; u: string; s: number; x: number; w: number; standin: boolean; extra: number; g?: string; rtl?: boolean };
export type LaidLine = { chars: Placed[]; width: number; x0: number; hard: boolean; y: number; start: number };

const CJK = /[⺀-鿿가-힯豈-﫿＀-￯　-〿]/;

// Advance of one character in page units: (w·size + Tc + Tw) · Tz · k.
export function advance(ch: string, style: TextStyle, k: number, measure: Measure): { w: number; standin: boolean } {
  const m = measure(ch, style);
  if (!m) return { w: 0, standin: false };
  const tw = ch === " " && m.twApplies ? style.tw : 0;
  return { w: (m.w * style.size + style.tc + tw) * style.tz * k, standin: m.standin };
}

// Every glyph key a paragraph may write (its shaped forms, and mirrored brackets on bidi text).
export function glyphKeys(chars: RichChar[], rtl?: boolean): { s: number; g: string }[] {
  const us = chars.map((c) => c.u);
  if (!rtl && !hasRtl(us)) return chars.map((c) => ({ s: c.s, g: c.u }));
  const keys = shapeKeys(us);
  const out = chars.map((c, i) => ({ s: c.s, g: keys[i] }));
  chars.forEach((c) => { if (mirrored(c.u) !== c.u) out.push({ s: c.s, g: mirrored(c.u) }); });
  return out.filter((k) => k.g !== "");
}

export function layoutPara(chars: RichChar[], styles: TextStyle[], lay: ParaLayout, k: number, measure: Measure, rtl?: boolean): LaidLine[] {
  const us = chars.map((c) => c.u);
  const bidi = !!rtl || hasRtl(us);
  const base: 0 | 1 = rtl === undefined ? baseLevel(us) : rtl ? 1 : 0;
  rtl = base === 1;
  const keys = bidi ? shapeKeys(us) : us;
  const items = chars.map((c, i) => {
    const g = keys[i];
    const a = g === "" ? { w: 0, standin: false } : advance(g, styles[c.s] ?? styles[0], k, measure);
    return { i, u: c.u, s: c.s, w: a.w, standin: a.standin, ...(g !== c.u ? { g } : {}) };
  });
  const lines: LaidLine[] = [];
  let start = 0;
  const lineStart = (n: number) => (n === 0 ? lay.indent : lay.rest);
  const avail = (n: number) => Math.max(1, lay.width - lineStart(n));
  // hard breaks first, then wrapping inside each piece
  const pieces: { from: number; to: number }[] = [];
  for (let i = 0; i <= items.length; i++) {
    if (i === items.length || items[i].u === "\n") { pieces.push({ from: start, to: i }); start = i + 1; }
  }
  for (let p = 0; p < pieces.length; p++) {
    const { from, to } = pieces[p];
    let i = from;
    if (from === to) { lines.push({ chars: [], width: 0, x0: lineStart(lines.length), hard: true, y: 0, start: from }); continue; }
    while (i < to) {
      const room = avail(lines.length);
      let w = 0, lastBreak = -1, j = i;
      for (; j < to; j++) {
        const it = items[j];
        if (w + it.w > room * 1.002 + 0.05 && j > i) {
          // trailing spaces may hang past the edge
          if (it.u === " ") { j++; while (j < to && items[j].u === " ") j++; lastBreak = j; }
          break;
        }
        w += it.w;
        if (it.u === " ") lastBreak = j + 1;
        else if (it.u === "-" || it.u === "‐" || CJK.test(it.u)) lastBreak = j + 1;
        else if (j + 1 < to && CJK.test(items[j + 1].u)) lastBreak = j + 1;
      }
      let end: number;
      if (j >= to) end = to;
      else if (lastBreak > i) end = lastBreak;
      else end = Math.max(i + 1, j); // a word wider than the box: broken where it overflows
      const lineItems = items.slice(i, end);
      lines.push({ chars: lineItems.map((it) => ({ ...it, x: 0, extra: 0 })), width: 0, x0: lineStart(lines.length), hard: end === to, y: 0, start: i });
      i = end;
    }
  }
  // positions
  lines.forEach((l, n) => {
    l.y = n * lay.lineGap;
    // the spaces a line ends with take no room
    let visEnd = l.chars.length;
    while (visEnd > 0 && l.chars[visEnd - 1].u === " ") visEnd--;
    const natural = l.chars.slice(0, visEnd).reduce((s, c) => s + c.w, 0);
    const room = avail(n);
    let x = 0;
    let spread = 0, gaps = 0;
    const justify = lay.align === "justify" && !l.hard;
    if (justify) {
      gaps = l.chars.slice(0, visEnd).filter((c) => c.u === " ").length;
      const cjkGaps = gaps ? 0 : Math.max(0, visEnd - 1);
      if (gaps || cjkGaps) spread = (room - natural) / (gaps || cjkGaps);
      if (spread < 0 || spread > room * 0.25) spread = Math.max(0, Math.min(spread, room * 0.25));
      if (!gaps) gaps = -1; // spread between all characters
    }
    let shift = 0;
    if (lay.align === "center") shift = (room - natural) / 2;
    else if (lay.align === "right") shift = room - natural;
    if (rtl && lay.align === "left") shift = 0;
    l.chars.forEach((c, k) => {
      c.x = x + shift;
      if (justify && k < visEnd - 1) {
        if (gaps > 0 && c.u === " ") c.extra = spread;
        else if (gaps < 0) c.extra = spread;
      }
      x += c.w + c.extra;
    });
    l.width = visEnd ? l.chars[visEnd - 1].x + l.chars[visEnd - 1].w - (l.chars[0]?.x ?? 0) : 0;
    if (bidi) {
      // visual order by the bidi levels, aligned as the box says (right means flush right; a
      // right-to-left paragraph's last justified line ends at the right). A character's extra
      // space goes after it in reading order: to its left on a right-to-left run.
      const vis = l.chars.slice(0, visEnd);
      const span = vis.reduce((s, c) => s + c.w + c.extra, 0);
      const lv = bidiLevels(vis.map((c) => c.u), base);
      const flushRight = lay.align === "right" || (rtl && lay.align === "justify");
      let x = flushRight ? room - span : lay.align === "center" ? (room - span) / 2 : 0;
      const vstart = x;
      for (const j of visualOrder(lv)) {
        const c = vis[j];
        const odd = !!(lv[j] & 1);
        if (odd) { c.rtl = true; x += c.extra; if (c.g === undefined && mirrored(c.u) !== c.u) c.g = mirrored(c.u); }
        c.x = x;
        x += c.w + (odd ? 0 : c.extra);
      }
      // trailing spaces hang past the end, in the paragraph's direction
      let t = rtl ? vstart : vstart + span;
      for (const c of l.chars.slice(visEnd)) { if (rtl) { t -= c.w; c.x = t; c.rtl = true; } else { c.x = t; t += c.w; } }
    }
  });
  return lines;
}

// A paragraph's characters in reading order, lines joined by a space (a line ending in a hyphen
// joins as it is). A right-to-left line's characters are stored left to right: back into order.
export function paraChars(p: Para): RichChar[] {
  const out: RichChar[] = [];
  p.lines.forEach((l, i) => {
    if (i > 0) {
      const prev = out[out.length - 1];
      if (prev && prev.u !== " " && prev.u !== "-") out.push({ u: " ", s: prev.s });
    }
    const order = p.rtl ? visualOrder(bidiLevels(l.chars.map((c) => c.u), 1)) : l.chars.map((_, k) => k);
    order.forEach((k) => out.push({ u: l.chars[k].u, s: l.styles[k] }));
  });
  while (out.length && out[out.length - 1].u === " ") out.pop();
  return out;
}

export function alignOf(a: string | undefined): Align {
  return a === "right" || a === "center" || a === "justify" ? a : "left";
}
