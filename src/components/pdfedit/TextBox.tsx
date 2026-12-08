"use client";
// Typing into a paragraph of the page. The letters themselves are drawn by the PDF renderer from
// the edited file (PageView's preview layer), so what shows is what will be saved; this layer
// only places the caret and the selection, from the same layout the writer uses, and takes the
// keyboard (through a hidden textarea, so IME and dictation work).

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { layoutPara, type LaidLine, type Measure, type Placed } from "@/lib/pdf/edit/reflow";
import type { Para, ParaLayout, Pt, RichChar, TextStyle } from "@/lib/pdf/edit/types";
import { toScreen, toPage, type View } from "./geometry";

export type Editing = {
  page: number;
  para: Para | null;       // null: new text
  at: Pt;                  // the box's left end of the first baseline, page space
  dir: Pt; up: Pt; k: number;
  chars: RichChar[];
  styles: TextStyle[];
  layout: ParaLayout;
  caret: number;
  anchor: number;
  changed: boolean;
  undo: { chars: RichChar[]; styles: TextStyle[]; caret: number }[];
  redo: { chars: RichChar[]; styles: TextStyle[]; caret: number }[];
};

export function laidOut(e: Editing, measure: Measure): LaidLine[] {
  return layoutPara(e.chars, e.styles, e.layout, e.k, measure, e.para?.rtl);
}

// Where character i starts (its caret position), in page space, and the line it's on.
export function caretAt(e: Editing, lines: LaidLine[], i: number): { p: Pt; line: number; h: number } {
  const size = (st: number) => (e.styles[st]?.size ?? e.styles[0]?.size ?? 12) * e.k;
  const at = (n: number, x: number, st: number) => ({ p: linePoint(e, lines[n], x), line: n, h: size(st) });
  // a right-to-left character starts at its right edge
  const startX = (c: Placed) => (c.rtl ? c.x + c.w : c.x);
  const endX = (c: Placed) => (c.rtl ? c.x : c.x + c.w);
  for (let n = 0; n < lines.length; n++) for (const c of lines[n].chars) if (c.i === i) return at(n, startX(c), c.s);
  for (let n = lines.length - 1; n >= 0; n--) {
    const l = lines[n], last = l.chars[l.chars.length - 1];
    if (last && last.i + 1 === i) return at(n, endX(last), last.s);
    if (!last && l.start === i) return at(n, 0, e.chars[i - 1]?.s ?? 0);
  }
  if (!lines.length) return { p: e.at, line: 0, h: size(0) };
  const n = lines.length - 1, last = lines[n].chars[lines[n].chars.length - 1];
  return at(n, last ? endX(last) : 0, last?.s ?? 0);
}

// The caret index for a position along a line (u from the line's own start), bidi-aware.
function indexOnLine(l: LaidLine, u: number, lastLine: boolean): number {
  if (!l.chars.some((c) => c.rtl)) {
    for (const c of l.chars) if (u < c.x + c.w / 2) return c.i;
    const last = l.chars[l.chars.length - 1];
    return last.u === " " && !lastLine ? last.i : last.i + 1;
  }
  // the nearest character; which side of its middle says before or after it (in reading order)
  let best = l.chars[0], d = Infinity;
  for (const c of l.chars) {
    const dd = u < c.x ? c.x - u : u > c.x + c.w ? u - c.x - c.w : 0;
    if (dd < d) { d = dd; best = c; }
  }
  const before = best.rtl ? u > best.x + best.w / 2 : u < best.x + best.w / 2;
  return before ? best.i : best.i + 1;
}

export const linePoint = (e: Editing, l: LaidLine, x: number): Pt => [
  e.at[0] + e.dir[0] * (l.x0 + x) - e.up[0] * l.y,
  e.at[1] + e.dir[1] * (l.x0 + x) - e.up[1] * l.y,
];

// The character index nearest a page-space point.
export function indexAt(e: Editing, lines: LaidLine[], p: Pt): number {
  const rel: Pt = [p[0] - e.at[0], p[1] - e.at[1]];
  const u = rel[0] * e.dir[0] + rel[1] * e.dir[1];
  const v = -(rel[0] * e.up[0] + rel[1] * e.up[1]);
  if (!lines.length) return 0;
  const em = (e.styles[0]?.size ?? 12) * e.k;
  let n = 0;
  for (let k = 0; k < lines.length; k++) if (v >= lines[k].y - em * 0.8) n = k;
  const l = lines[n];
  if (!l.chars.length) return l.start;
  // after a line that wrapped at a space, the caret goes before the next line's first letter
  return indexOnLine(l, u - l.x0, n === lines.length - 1);
}

const WORD = /[\p{L}\p{N}_'’-]/u;

// Keys pressed after a click that opens a text box but before the box can take them: kept by
// the editor (PdfEditor's key listener) and typed into the box as it opens.
export const typeAhead = { on: false, buf: "" };

export function TextBox({ e, view, measure, onChange, onDone, onOutside, label }: {
  e: Editing; view: View; measure: Measure;
  onChange: (next: Editing) => void;
  onDone: (keep: boolean) => void;
  // a press away from the paragraph: the edit ends and the press goes to what's there
  onOutside: (at: Pt) => void;
  label: string;
}) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const lines = useMemo(() => laidOut(e, measure), [e, measure]);
  const caret = caretAt(e, lines, e.caret);
  const [cx, cy] = toScreen(view, caret.p);
  // across the line: ascent and descent; a vertical column is centred on its glyphs (a caret
  // across the column, a selection down it)
  const [over, under] = e.para?.vertical ? [0.5, 0.5] : [0.85, 0.22];
  const up = toScreen(view, [caret.p[0] + e.up[0] * caret.h * over, caret.p[1] + e.up[1] * caret.h * over]);
  const down = toScreen(view, [caret.p[0] - e.up[0] * caret.h * under, caret.p[1] - e.up[1] * caret.h * under]);

  useLayoutEffect(() => { ta.current?.focus({ preventScroll: true }); }, [e.page, e.para?.id]);

  // selection boxes, line by line
  const sel = useMemo(() => {
    const a = Math.min(e.caret, e.anchor), b = Math.max(e.caret, e.anchor);
    if (a === b) return [];
    const out: { x: number; y: number; w: number; h: number; angle: number }[] = [];
    for (const l of lines) {
      // (in visual order: a bidi line's selection spans its leftmost to rightmost chosen letter)
      const cs = l.chars.filter((c) => c.i >= a && c.i < b).sort((p, q) => p.x - q.x);
      if (!cs.length) continue;
      const h = (e.styles[cs[0].s]?.size ?? 12) * e.k;
      const p0 = linePoint(e, l, cs[0].x), p1 = linePoint(e, l, cs[cs.length - 1].x + cs[cs.length - 1].w + (cs[cs.length - 1].rtl ? 0 : cs[cs.length - 1].extra));
      const top0: Pt = [p0[0] + e.up[0] * h * over, p0[1] + e.up[1] * h * over];
      const s0 = toScreen(view, top0), s1 = toScreen(view, p1), sb = toScreen(view, [p0[0] - e.up[0] * h * under, p0[1] - e.up[1] * h * under]);
      const angle = Math.atan2(s1[1] - toScreen(view, p0)[1], s1[0] - toScreen(view, p0)[0]);
      out.push({ x: s0[0], y: s0[1], w: Math.hypot(s1[0] - toScreen(view, p0)[0], s1[1] - toScreen(view, p0)[1]), h: Math.hypot(sb[0] - s0[0], sb[1] - s0[1]), angle });
    }
    return out;
  }, [e, lines, view, over, under]);

  const edit = (chars: RichChar[], caretPos: number, styles = e.styles) => {
    const snap = { chars: e.chars, styles: e.styles, caret: e.caret };
    onChange({ ...e, chars, styles, caret: caretPos, anchor: caretPos, changed: true, undo: [...e.undo.slice(-200), snap], redo: [] });
  };
  const styleAtCaret = () => {
    const c = e.chars[Math.max(0, e.caret - 1)] ?? e.chars[e.caret];
    return c ? c.s : 0;
  };
  const insert = (text: string) => {
    const a = Math.min(e.caret, e.anchor), b = Math.max(e.caret, e.anchor);
    const s = a < b ? e.chars[a].s : styleAtCaret();
    const add = [...text.replace(/\r\n?/g, "\n").replace(/\t/g, " ")].map((u) => ({ u, s }));
    edit([...e.chars.slice(0, a), ...add, ...e.chars.slice(b)], a + add.length);
  };
  // keys typed between the click and this box being there (typeAhead) go in first
  useEffect(() => {
    const buf = typeAhead.buf;
    typeAhead.on = false;
    typeAhead.buf = "";
    if (buf) insert(buf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.page, e.para?.id]);
  const del = (dir: -1 | 1, word: boolean) => {
    let a = Math.min(e.caret, e.anchor), b = Math.max(e.caret, e.anchor);
    if (a === b) {
      if (dir < 0) { a = Math.max(0, a - 1); if (word) while (a > 0 && WORD.test(e.chars[a - 1].u)) a--; }
      else { b = Math.min(e.chars.length, b + 1); if (word) while (b < e.chars.length && WORD.test(e.chars[b].u)) b++; }
    }
    if (a === b) return;
    edit([...e.chars.slice(0, a), ...e.chars.slice(b)], a);
  };
  const move = (to: number, extend: boolean) => {
    const c = Math.max(0, Math.min(e.chars.length, to));
    onChange({ ...e, caret: c, anchor: extend ? e.anchor : c });
  };
  const wordEdge = (from: number, dir: -1 | 1) => {
    let i = from;
    if (dir < 0) { while (i > 0 && !WORD.test(e.chars[i - 1].u)) i--; while (i > 0 && WORD.test(e.chars[i - 1].u)) i--; }
    else { while (i < e.chars.length && !WORD.test(e.chars[i].u)) i++; while (i < e.chars.length && WORD.test(e.chars[i].u)) i++; }
    return i;
  };
  const vertical = (dir: -1 | 1) => {
    const target = caret.line + dir;
    if (target < 0) return 0;
    if (target >= lines.length) return e.chars.length;
    const l = lines[target];
    const p = linePoint(e, l, 0);
    const rel: Pt = [caret.p[0] - p[0], caret.p[1] - p[1]];
    const u = rel[0] * e.dir[0] + rel[1] * e.dir[1];
    if (!l.chars.length) return l.start;
    if (l.chars.some((c) => c.rtl)) return indexOnLine(l, u, target === lines.length - 1);
    for (const c of l.chars) if (u < c.x + c.w / 2) return c.i;
    return (l.chars[l.chars.length - 1]?.i ?? 0) + (target === lines.length - 1 ? 1 : 0);
  };

  const onKey = (ev: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (ev.nativeEvent.isComposing) return;
    const mod = ev.metaKey || ev.ctrlKey;
    // vertical text: up and down move along the column, left goes to the next column (right to left)
    const VKEYS: Record<string, string> = { ArrowUp: "ArrowLeft", ArrowDown: "ArrowRight", ArrowLeft: "ArrowDown", ArrowRight: "ArrowUp" };
    // right to left: the left arrow goes forward in the text
    const RKEYS: Record<string, string> = { ArrowLeft: "ArrowRight", ArrowRight: "ArrowLeft" };
    const k = e.para?.vertical ? VKEYS[ev.key] ?? ev.key : e.para?.rtl ? RKEYS[ev.key] ?? ev.key : ev.key;
    let handled = true;
    if (k === "Escape") onDone(true);
    else if (k === "Backspace") del(-1, ev.altKey || ev.ctrlKey);
    else if (k === "Delete") del(1, ev.altKey || ev.ctrlKey);
    else if (k === "ArrowLeft") move(mod || ev.altKey ? wordEdge(e.caret, -1) : e.caret === e.anchor || ev.shiftKey ? e.caret - 1 : Math.min(e.caret, e.anchor), ev.shiftKey);
    else if (k === "ArrowRight") move(mod || ev.altKey ? wordEdge(e.caret, 1) : e.caret === e.anchor || ev.shiftKey ? e.caret + 1 : Math.max(e.caret, e.anchor), ev.shiftKey);
    else if (k === "ArrowUp") move(vertical(-1), ev.shiftKey);
    else if (k === "ArrowDown") move(vertical(1), ev.shiftKey);
    else if (k === "Home") move(mod ? 0 : lines[caret.line]?.chars[0]?.i ?? 0, ev.shiftKey);
    else if (k === "End") { const l = lines[caret.line]; const last = l?.chars[l.chars.length - 1]; move(mod ? e.chars.length : last ? last.i + (last.u === " " && caret.line < lines.length - 1 ? 0 : 1) : e.chars.length, ev.shiftKey); }
    else if (k === "Enter" && !ev.shiftKey && mod) onDone(true);
    else if (k === "Enter") insert("\n");
    else if (mod && k.toLowerCase() === "a") onChange({ ...e, anchor: 0, caret: e.chars.length });
    else if (mod && k.toLowerCase() === "z" && !ev.shiftKey) {
      const last = e.undo[e.undo.length - 1];
      if (last) onChange({ ...e, ...last, anchor: last.caret, undo: e.undo.slice(0, -1), redo: [...e.redo, { chars: e.chars, styles: e.styles, caret: e.caret }] });
    } else if (mod && (k.toLowerCase() === "y" || (k.toLowerCase() === "z" && ev.shiftKey))) {
      const next = e.redo[e.redo.length - 1];
      if (next) onChange({ ...e, ...next, anchor: next.caret, redo: e.redo.slice(0, -1), undo: [...e.undo, { chars: e.chars, styles: e.styles, caret: e.caret }] });
    } else handled = false;
    if (handled) { ev.preventDefault(); ev.stopPropagation(); }
  };

  const onCopy = (ev: React.ClipboardEvent) => {
    const a = Math.min(e.caret, e.anchor), b = Math.max(e.caret, e.anchor);
    if (a === b) return;
    ev.clipboardData.setData("text/plain", e.chars.slice(a, b).map((c) => c.u).join(""));
    ev.preventDefault();
    if (ev.type === "cut") del(1, false);
  };

  // pointer: place the caret, drag to select, double-click a word, triple-click all
  const drag = useRef(false);
  const pageAt = (ev: React.PointerEvent) => {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    return toPage(view, [ev.clientX - r.left, ev.clientY - r.top]);
  };
  const onDown = (ev: React.PointerEvent) => {
    if (ev.button !== 0) return;
    const at = pageAt(ev);
    if (!inside(at)) { ev.stopPropagation(); onOutside(at); return; }
    const i = indexAt(e, lines, at);
    if (ev.detail === 2) { onChange({ ...e, anchor: wordEdge(Math.min(e.chars.length, i + 1), -1), caret: wordEdge(i, 1) }); return; }
    if (ev.detail >= 3) { onChange({ ...e, anchor: 0, caret: e.chars.length }); return; }
    drag.current = true;
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    onChange({ ...e, caret: i, anchor: ev.shiftKey ? e.anchor : i });
    ev.preventDefault();
    ta.current?.focus({ preventScroll: true });
  };
  // the paragraph's box (its old place too), with half a line around it
  function inside(p: Pt): boolean {
    const rel: Pt = [p[0] - e.at[0], p[1] - e.at[1]];
    const u = rel[0] * e.dir[0] + rel[1] * e.dir[1];
    const v = -(rel[0] * e.up[0] + rel[1] * e.up[1]);
    const em = (e.styles[0]?.size ?? 12) * e.k;
    const bottom = Math.max(lines.length ? lines[lines.length - 1].y : 0, e.para ? (e.para.lines.length - 1) * e.para.lineGap : 0) + em * 0.8;
    if (u >= -em * 0.5 && u <= e.layout.width + em * 0.5 && v >= -em * 1.3 && v <= bottom) return true;
    if (e.para) {
      const xs = e.para.quad.map((q) => q[0]), ys = e.para.quad.map((q) => q[1]);
      return p[0] >= Math.min(...xs) && p[0] <= Math.max(...xs) && p[1] >= Math.min(...ys) && p[1] <= Math.max(...ys);
    }
    return false;
  }
  const onMove = (ev: React.PointerEvent) => { if (drag.current) onChange({ ...e, caret: indexAt(e, lines, pageAt(ev)) }); };
  const onUp = () => { drag.current = false; };

  useEffect(() => {
    const t = ta.current;
    if (!t) return;
    const comp = (ev: CompositionEvent) => { insert(ev.data ?? ""); t.value = ""; };
    t.addEventListener("compositionend", comp);
    return () => t.removeEventListener("compositionend", comp);
  });

  const angle = Math.atan2(down[1] - up[1], down[0] - up[0]) - Math.PI / 2;
  return (
    <div className="pe2-type" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} data-text-editing>
      {sel.map((s, i) => (
        <span key={i} className="pe2-sel" style={{ left: s.x, top: s.y, width: s.w, height: s.h, transform: s.angle ? `rotate(${s.angle}rad)` : undefined, transformOrigin: "0 0" }} />
      ))}
      <span className="pe2-caret" data-caret={e.caret} style={{ left: up[0], top: up[1], height: Math.hypot(down[0] - up[0], down[1] - up[1]), transform: angle ? `rotate(${angle}rad)` : undefined }} />
      <textarea
        ref={ta}
        className="pe2-input"
        aria-label={label}
        data-pe-input
        style={{ left: cx, top: cy - 8 }}
        autoCapitalize="off" autoComplete="off" autoCorrect="off" spellCheck={false}
        onKeyDown={onKey}
        onCopy={onCopy}
        onCut={onCopy}
        onPaste={(ev) => { ev.preventDefault(); insert(ev.clipboardData.getData("text/plain")); }}
        onInput={(ev) => {
          const t = ev.currentTarget;
          if ((ev.nativeEvent as InputEvent).isComposing) return;
          if (t.value) { insert(t.value); t.value = ""; }
        }}
      />
    </div>
  );
}
