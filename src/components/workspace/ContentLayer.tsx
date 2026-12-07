"use client";

import { Fragment, useRef, useState } from "react";
import { RotateCw } from "lucide-react";
import type { ContentObject, EditorItem, FracRect, Paragraph } from "@/lib/pdf/edit";
import type { ScanLine } from "@/lib/pdf/scanedit";
import { fontIn, type RunFont } from "@/lib/pdf/pagefonts";
import { pieces } from "@/lib/pdf/marks";
import { useI18n } from "../I18n";

// Edit PDF's Edit content tool on the page: every paragraph and object the
// page draws, to click; the ones being changed, with handles to move, resize
// and turn them; and a paragraph being typed in, wrapped at its width. What
// the changes look like comes from the edited file itself (Editor's preview),
// so this layer draws only outlines, handles and the text being typed.

// `scan`: a scanned page's lines, once read with OCR.
export type PageContent = { page: number; objects: ContentObject[]; paragraphs: Paragraph[]; scan?: ScanLine[] };
export type ContentTarget = { para: Paragraph } | { obj: ContentObject } | { scan: ScanLine };

// A page that's a picture of text: a picture over half of it, and no text that shows.
export const isScan = (c: PageContent) =>
  c.objects.some((o) => o.kind === "image" && o.box.w * o.box.h > 0.5) && !c.paragraphs.some((p) => !p.invisible);

export const keyOf = (x: ContentTarget) => ("para" in x ? `p${x.para.parts[0].index}:${x.para.parts[0].sig}` : "obj" in x ? `o${x.obj.index}:${x.obj.sig}` : x.scan.key);
export const boxOf = (x: ContentTarget) => ("para" in x ? x.para.box : "obj" in x ? x.obj.box : x.scan.box);

const uid = () => crypto.randomUUID();

// A CSS stand-in for a PDF font, for text being typed.
export const cssFamily = (font = "") =>
  /mono|courier|cousine|consol/i.test(font) ? "'Courier New', Cousine, monospace"
  : /times|serif|tinos|georgia|roman|garamond|cambria|caladea|mincho|song|batang/i.test(font) && !/sans/i.test(font) ? "'Times New Roman', Tinos, serif"
  : "Helvetica, Arial, Arimo, sans-serif";

// The editor item that changes a paragraph or an object, starting as it is.
export function itemFor(page: number, t: ContentTarget): EditorItem {
  if ("scan" in t) {
    const l = t.scan;
    return {
      id: uid(), page, kind: "scanEdit", ...l.box, text: l.text, fontSize: l.size, color: l.ink, fill: l.paper, family: l.family,
      source: { index: -1, sig: l.key, was: l.text, ...l.box, size: l.size, color: l.ink, fill: l.paper, font: l.family },
    };
  }
  if ("para" in t) {
    const p = t.para;
    return {
      id: uid(), page, kind: "paraEdit", ...p.box, text: p.text, fontSize: p.size, color: p.color, bold: p.bold, align: p.align,
      source: {
        index: p.parts[0].index, sig: p.parts[0].sig, parts: p.parts, was: p.text, ...p.box, size: p.size, color: p.color, align: p.align, angle: p.angle, font: p.font, lines: p.lines,
        spans: p.spans, rows: p.rows, gap: p.gap, asc: p.asc, widths: p.widths,
      },
    };
  }
  const o = t.obj;
  return {
    id: uid(), page, kind: "objEdit", ...o.box, fill: o.fill, color: o.stroke ?? undefined, stroke: o.strokeWidth,
    source: { index: o.index, sig: o.sig, kind: o.kind, was: "", ...o.box, fill: o.fill, color: o.stroke ?? undefined, stroke: o.strokeWidth, angle: o.angle, pixels: o.pixels },
  };
}

// Whether an item changes this target.
export const isFor = (i: EditorItem, t: ContentTarget) =>
  "scan" in t ? i.kind === "scanEdit" && i.source?.sig === t.scan.key
  : "para" in t ? i.kind === "paraEdit" && i.source?.index === t.para.parts[0].index && i.source.sig === t.para.parts[0].sig
  : i.kind === "objEdit" && i.source?.index === t.obj.index && i.source.sig === t.obj.sig;

export function targetLabel(t: ContentTarget, tr: (k: string) => string) {
  if ("scan" in t) return t.scan.text.length > 60 ? `${t.scan.text.slice(0, 60)}…` : t.scan.text;
  // Lines broken by hand read as one line here.
  if ("para" in t) {
    const s = t.para.text.replace(/\s*\n\s*/g, " ");
    return s.length > 60 ? `${s.slice(0, 60)}…` : s;
  }
  const o = t.obj;
  const name = tr(o.kind === "image" ? "ed.objImage" : o.kind === "path" ? "ed.objShape" : o.kind === "shading" ? "ed.objGradient" : o.kind === "text" ? "ed.objText" : "ed.objGraphic");
  return o.pixels ? `${name} ${o.pixels[0]}×${o.pixels[1]}` : name;
}

// Everything on the page that can be picked, the biggest first so smaller
// things on top of it stay clickable; text over everything.
// A drawing with tens of thousands of tiny shapes (a map, a CAD plan) offers
// its largest MAX_OBJECTS: the page stays responsive, and the rest are too
// small to pick one by one anyway.
const MAX_OBJECTS = 600, MAX_PARAGRAPHS = 1500;
export function targetsOf(c: PageContent): ContentTarget[] {
  const objects = c.objects.filter((o) => o.kind !== "text").sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h).slice(0, MAX_OBJECTS);
  // On a scan that's been read, its lines (the picture itself stays pickable under them).
  return [...objects.map((obj) => ({ obj })), ...c.paragraphs.slice(0, MAX_PARAGRAPHS).map((para) => ({ para })), ...(c.scan ?? []).map((scan) => ({ scan }))];
}

const pct = (v: number) => `${v * 100}%`;
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;

export function ContentLayer({
  content, items, sel, editing, stage, ptToPx, pageHeight, onPick, onSelect, onEdit, update, snapshot, cropping, cropFrame, onCropFrame, fonts, onRange, onBold,
}: {
  content: PageContent;
  items: EditorItem[]; // this page's paraEdit and objEdit items
  sel: string | null;
  editing: string | null;
  stage: React.RefObject<HTMLDivElement | null>;
  ptToPx: number;
  pageHeight: number; // px
  onPick: (t: ContentTarget, edit: boolean) => void;
  onSelect: (id: string) => void;
  onEdit: (id: string | null) => void;
  update: (id: string, p: Partial<EditorItem>, record: boolean) => void;
  snapshot: () => void;
  // A picture being cropped: its id, and the part kept (fractions of its box).
  cropping?: string | null;
  cropFrame?: FracRect;
  onCropFrame?: (r: FracRect) => void;
  // The page's embedded fonts (pagefonts.ts), for the text being typed.
  fonts?: RunFont[] | null;
  // The letters chosen in the paragraph being typed in (none: null), and Ctrl/⌘+B on them.
  onRange: (r: { id: string; from: number; to: number } | null) => void;
  onBold: (it: EditorItem) => void;
}) {
  const { t } = useI18n();
  // Where each text box's caret was, so coming back to it (after choosing a style at the side,
  // say) finds the letters as they were chosen; and where a double click asked for it.
  const carets = useRef(new Map<string, [number, number]>());
  const clickAt = useRef<{ x: number; y: number } | null>(null);
  // Focus and the caret are set once, when the box appears: a redraw never moves them again.
  const startBox = (el: HTMLTextAreaElement | HTMLInputElement, id: string) => {
    if (el.dataset.ready) return;
    el.dataset.ready = "1";
    el.focus({ preventScroll: true });
    const n = el.value.length, had = carets.current.get(id);
    let at: [number, number] = had ?? [n, n];
    const c = clickAt.current;
    clickAt.current = null;
    if (c) {
      const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
      const p = doc.caretPositionFromPoint?.(c.x, c.y);
      if (p && (p.offsetNode === el || el.contains(p.offsetNode))) at = [p.offset, p.offset];
    }
    el.setSelectionRange(Math.min(at[0], n), Math.min(at[1], n));
  };
  const keepCaret = (el: HTMLTextAreaElement | HTMLInputElement, id: string) => carets.current.set(id, [el.selectionStart ?? 0, el.selectionEnd ?? 0]);
  const choose = (el: HTMLTextAreaElement, id: string) => {
    keepCaret(el, id);
    onRange(el.selectionEnd > el.selectionStart ? { id, from: el.selectionStart, to: el.selectionEnd } : null);
  };
  // Leaving the box for the panel at the side (a style, a size, a colour) keeps it open.
  const leave = (e: React.FocusEvent) => { if (!(e.relatedTarget as HTMLElement | null)?.closest("[data-content-panel]")) onEdit(null); };
  const drag = useRef<null | { id: string; mode: "move" | "rotate" | string; x0: number; y0: number; orig: FracRect; angle0: number; rot0: number; ratio: boolean; slop: number; sx: number; sy: number; moved: boolean }>(null);

  // The last press on a target was a finger's.
  const touched = useRef(false);

  const frac = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, r };
  };

  const again = useRef<{ id: string; x: number; y: number } | null>(null);
  const start = (e: React.PointerEvent, it: EditorItem, mode: string) => {
    if (e.button !== 0 || editing === it.id) return;
    e.stopPropagation();
    // A click on the text already chosen, without dragging it, is the way into it.
    again.current = mode === "move" && sel === it.id && it.kind === "text" && e.pointerType !== "touch" && !e.shiftKey ? { id: it.id, x: e.clientX, y: e.clientY } : null;
    // A finger on something not yet selected selects it and no more: the
    // page scrolls on under it, and nothing moves by accident.
    if (e.pointerType === "touch" && mode === "move" && sel !== it.id) {
      onSelect(it.id);
      return;
    }
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSelect(it.id);
    snapshot();
    const p = frac(e);
    const cx = (it.x + it.w / 2) * p.r.width, cy = (it.y + it.h / 2) * p.r.height;
    drag.current = {
      id: it.id, mode, x0: p.x, y0: p.y, orig: { x: it.x, y: it.y, w: it.w, h: it.h },
      angle0: Math.atan2(p.y * p.r.height - cy, p.x * p.r.width - cx), rot0: it.rotate ?? 0,
      // Pictures keep their proportions from a corner, unless Shift is held.
      ratio: it.source?.kind === "image" && mode.length === 2,
      slop: e.pointerType === "touch" ? 8 : 3, sx: e.clientX, sy: e.clientY, moved: false,
    };
  };

  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    // A press that barely moves is a tap: nothing moves.
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < d.slop) return;
    d.moved = true;
    const p = frac(e);
    const dx = p.x - d.x0, dy = p.y - d.y0, o = d.orig;
    if (d.mode === "move") {
      update(d.id, { x: Math.min(1 - o.w * 0.2, Math.max(-o.w * 0.8, o.x + dx)), y: Math.min(1 - o.h * 0.2, Math.max(-o.h * 0.8, o.y + dy)) }, false);
    } else if (d.mode === "rotate") {
      const cx = (o.x + o.w / 2) * p.r.width, cy = (o.y + o.h / 2) * p.r.height;
      const a = Math.atan2(p.y * p.r.height - cy, p.x * p.r.width - cx);
      // Screen angles run clockwise; the item's rotation counter-clockwise.
      let deg = d.rot0 - ((a - d.angle0) * 180) / Math.PI;
      deg = ((deg % 360) + 540) % 360 - 180;
      const snap = Math.round(deg / 45) * 45;
      if (!e.shiftKey && Math.abs(deg - snap) < 4) deg = snap;
      update(d.id, { rotate: Math.round(deg * 10) / 10 }, false);
    } else {
      const r = resize(o, d.mode, dx, dy);
      if (d.ratio && !e.shiftKey && o.w > 0 && o.h > 0) {
        // The larger change wins; the other side follows, anchored at the opposite corner.
        const s = Math.max(r.w / o.w, r.h / o.h);
        const w = o.w * s, h = o.h * s;
        r.x = d.mode.includes("w") ? o.x + o.w - w : o.x;
        r.y = d.mode.includes("n") ? o.y + o.h - h : o.y;
        r.w = w;
        r.h = h;
      }
      update(d.id, r, false);
    }
  };

  const end = (e: React.PointerEvent) => {
    if (!drag.current) return;
    e.stopPropagation();
    drag.current = null;
    const a = again.current;
    again.current = null;
    if (a && Math.hypot(e.clientX - a.x, e.clientY - a.y) < 4) onEdit(a.id);
  };

  const targets = targetsOf(content).filter((x) => !items.some((i) => isFor(i, x)));
  const minBox = { minWidth: 6, minHeight: 6 };

  return (
    <>
      {/* What can be picked */}
      {targets.map((x) => {
        const box = boxOf(x);
        const text = !("obj" in x);
        const label = `${text ? t("ed.objText") : t("ed.object")}: ${targetLabel(x, t)}`;
        return (
          <button key={keyOf(x)} type="button" aria-label={label} title={targetLabel(x, t)}
            data-content={"para" in x ? "text" : "scan" in x ? "scan" : x.obj.kind}
            className={`absolute rounded-[2px] outline-dashed outline-1 hover:bg-[color-mix(in_oklab,var(--accent)_12%,transparent)] hover:outline-2 focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${text ? "cursor-text outline-[color-mix(in_oklab,var(--accent)_55%,transparent)]" : "cursor-pointer outline-[color-mix(in_oklab,var(--accent)_30%,transparent)]"}`}
            style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h), ...minBox }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              touched.current = e.pointerType === "touch";
              if (touched.current) return;
              e.preventDefault();
              onPick(x, false);
            }}
            // A tap (a mouse press picked it already; the keyboard has its own).
            onClick={() => touched.current && onPick(x, false)}
            onDoubleClick={(e) => { if (!text) return; clickAt.current = { x: e.clientX, y: e.clientY }; onPick(x, true); }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onPick(x, text);
              }
            }} />
        );
      })}

      {/* What's being changed */}
      {items.map((it) => {
        const isSel = sel === it.id;
        const src = it.source!;
        const scan = it.kind === "scanEdit";
        const text = it.kind === "paraEdit" || scan;
        const rotate = it.rotate ?? 0;
        const style: React.CSSProperties = {
          left: pct(it.x), top: pct(it.y), width: pct(it.w), height: pct(it.h), ...minBox,
          transform: rotate ? `rotate(${-rotate}deg)` : undefined,
        };
        if (it.removed) {
          return (
            <div key={it.id} role="button" tabIndex={0} data-content-item={src.kind ?? "text"} data-removed aria-label={`${t("ed.deleted")}: ${t(text ? "ed.objText" : "ed.object")}`}
              className={`absolute border border-dashed border-[var(--danger)] bg-[color-mix(in_oklab,var(--danger)_8%,transparent)] ${isSel ? "outline outline-2 outline-offset-2 outline-[var(--accent)]" : ""}`}
              style={style} onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); onSelect(it.id); }} onFocus={() => onSelect(it.id)} />
          );
        }
        if (editing === it.id && scan) {
          const fs = (it.fontSize ?? src.size ?? 12) * ptToPx;
          // Opaque, in the paper's colour: the old line stays under it until the page is redrawn.
          return (
            <input key={it.id} data-content-editing aria-label={t("ed.paragraphText")}
              ref={(el) => { if (el) startBox(el, it.id); }}
              value={it.text ?? ""}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => { keepCaret(e.target, it.id); update(it.id, { text: e.target.value }, false); }}
              onSelect={(e) => keepCaret(e.currentTarget, it.id)}
              onKeyDown={(e) => { if (e.key === "Escape" || e.key === "Enter") onEdit(null); }}
              onBlur={leave}
              className="absolute z-10 p-0 outline outline-2 outline-offset-2 outline-[var(--accent)]"
              style={{
                left: pct(it.x), top: pct(it.y), minWidth: pct(it.w), height: pct(it.h), width: `${Math.max(4, (it.text ?? "").length * 0.55)}em`,
                fontSize: fs, lineHeight: 1, color: it.color, background: it.fill ?? "#fff", fontFamily: cssFamily(it.family === "tinos" ? "Times" : it.family === "cousine" ? "Courier" : ""),
              }} />
          );
        }
        if (editing === it.id && text) {
          const fs = (it.fontSize ?? src.size ?? 12) * ptToPx;
          const lines = src.lines ?? 1;
          // The paragraph's own line spacing, when it has more than one line.
          // (The box runs from the first line's tops to the last line's descenders, about one size.)
          const scale = (it.fontSize ?? src.size ?? 12) / (src.size ?? it.fontSize ?? 12);
          const lineHeight = lines > 1 && src.gap ? src.gap * ptToPx * scale
            : lines > 1 ? Math.max(fs * 1.05, ((src.h ?? it.h) * pageHeight - fs * 0.95) / (lines - 1)) : fs * 1.2;
          // Set like the page: the stand-in font spaced so each line is as wide as the PDF's, and
          // its first baseline where the PDF's is, so the text doesn't jump or rewrap when typing starts.
          // The PDF's own embedded font when typed letters reach it (pagefonts.ts), the bundled
          // stand-in after it for letters a subset lacks. A face that is bold already isn't made bolder.
          const run = fontIn(fonts, { x: src.x, y: src.y, w: src.w ?? it.w, h: src.h ?? it.h });
          const srcItalic = /italic|oblique/i.test(src.font ?? "");
          const own = run && (!run.bold || it.bold) && (!run.italic || srcItalic) ? run : null;
          const family = own ? `"${own.family}", ${cssFamily(src.font)}` : cssFamily(src.font);
          const weight = own ? (it.bold && !own.bold ? 700 : 400) : it.bold ? 700 : 400;
          const italic = own ? srcItalic && !own.italic : srcItalic;
          const fit = fitLines(src, it, fs, lineHeight, ptToPx, `${italic ? "italic " : ""}${weight} ${fs}px ${family}`);
          const look: React.CSSProperties = {
            left: pct(it.x), top: pct(it.y), width: `calc(${pct(it.w)} + 3px)`, minHeight: pct(it.h),
            fontSize: fs, lineHeight: `${Math.min(lineHeight, fs * 2.2)}px`, color: it.color, fontWeight: weight,
            fontFamily: family, textAlign: it.align === "justify" ? "justify" : it.align ?? "left",
            letterSpacing: fit.spacing ? `${fit.spacing}px` : undefined, marginTop: fit.shift || undefined,
            fontStyle: italic ? "italic" : undefined,
          };
          const typed = it.text ?? "";
          return (
            <Fragment key={it.id}>
            <textarea data-content-editing aria-label={t("ed.paragraphText")}
              data-font={own ? "embedded" : "stand-in"}
              ref={(el) => {
                if (!el) return;
                startBox(el, it.id);
                el.style.height = "auto";
                el.style.height = `${el.scrollHeight}px`;
              }}
              value={it.text ?? ""}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => { choose(e.target, it.id); update(it.id, { text: e.target.value }, false); }}
              onSelect={(e) => choose(e.currentTarget, it.id)}
              onKeyDown={(e) => {
                if (e.key === "Escape") onEdit(null);
                if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "b") { e.preventDefault(); e.stopPropagation(); onBold(it); }
              }}
              onBlur={leave}
              className="absolute z-10 resize-none overflow-hidden bg-[color-mix(in_oklab,var(--accent)_5%,transparent)] p-0 outline outline-2 outline-offset-2 outline-[var(--accent)]"
              style={it.marks ? { ...look, WebkitTextFillColor: "transparent", caretColor: it.color } : look} />
            {/* A text box has one style for all its letters: with words styled on their own, they're
                drawn here, over it, set the same; the box keeps the caret and the selection. Bold is
                an outline, as in the saved file, so no letter moves. */}
            {it.marks && (
              <div aria-hidden data-content-marks className="pointer-events-none absolute z-10 whitespace-pre-wrap break-words" style={look}>
                {pieces(it.marks, typed.length).map((k) => (
                  <span key={k.from} style={{ color: k.color, WebkitTextStroke: k.bold ? `${fs * 0.035}px ${k.color ?? it.color ?? "#000"}` : undefined }}>{typed.slice(k.from, k.to)}</span>
                ))}
              </div>
            )}
            </Fragment>
          );
        }
        if (cropping === it.id && cropFrame && onCropFrame) {
          return <CropFrame key={it.id} style={style} frame={cropFrame} onChange={onCropFrame} />;
        }
        // Text resizes across (its width is where it wraps, or a scan line's room); everything else on every side.
        const handles = text ? (["e", "w"] as const) : HANDLES;
        return (
          <div key={it.id} role="button" tabIndex={0} data-content-item={src.kind ?? "text"} data-selected={isSel || undefined}
            aria-label={`${t(text ? "ed.objText" : "ed.object")}: ${text ? it.text : t(src.kind === "image" ? "ed.objImage" : "ed.objShape")}`}
            className={`absolute ${isSel ? "outline outline-2 outline-[var(--accent)]" : "outline-dashed outline-1 outline-[var(--accent)]"} ${text ? "cursor-text" : "cursor-move"}`}
            style={{ ...style, touchAction: isSel ? "none" : undefined }}
            onFocus={() => onSelect(it.id)}
            onPointerDown={(e) => start(e, it, "move")} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
            onDoubleClick={(e) => { if (!text) return; clickAt.current = { x: e.clientX, y: e.clientY }; onEdit(it.id); }}
            onKeyDown={(e) => { if (e.key === "Enter" && text) { e.preventDefault(); onEdit(it.id); } }}>
            {isSel && handles.map((h) => (
              <span key={h} aria-hidden onPointerDown={(e) => start(e, it, h)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
                data-handle className="absolute h-3.5 w-3.5 rounded-full border-2 border-white bg-accent shadow"
                style={{
                  // A paragraph's side handles sit just outside it, clear of its letters.
                  left: h.includes("w") ? (text ? -15 : -7) : h.includes("e") ? `calc(100% - ${text ? 0 : 7}px)` : "calc(50% - 7px)",
                  top: h.includes("n") ? -7 : h.includes("s") ? "calc(100% - 7px)" : "calc(50% - 7px)",
                  cursor: `${h}-resize`, touchAction: "none",
                }} />
            ))}
            {isSel && !text && (
              <span aria-hidden title={t("ed.rotate")} onPointerDown={(e) => start(e, it, "rotate")} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
                data-handle className="absolute left-[calc(50%-11px)] top-[-34px] grid h-[22px] w-[22px] cursor-grab place-items-center rounded-full border-2 border-white bg-accent text-white shadow"
                style={{ touchAction: "none" }}>
                <RotateCw size={12} />
              </span>
            )}
          </div>
        );
      })}
    </>
  );
}

// The paragraph's lines as it was set: each part's text is at spans[k], on line rows[k].
function linesOf(src: NonNullable<EditorItem["source"]>): string[] | null {
  if (!src.spans || !src.rows || src.spans.length !== src.rows.length) return null;
  const by = new Map<number, [number, number]>();
  src.spans.forEach(([a, b], k) => {
    const e = by.get(src.rows![k]) ?? [Infinity, -Infinity];
    by.set(src.rows![k], [Math.min(e[0], a), Math.max(e[1], b)]);
  });
  return [...by.entries()].sort((p, q) => p[0] - q[0]).map(([, [a, b]]) => src.was.slice(a, b).replace(/\n/g, ""));
}

let measurer: CanvasRenderingContext2D | null = null;
// The text box's letter spacing (px) that makes the stand-in font's lines as
// wide as the PDF's, and how far down to move it so its first baseline is the
// PDF's (from the CSS font's own ascent and descent, in a line box `lh` tall).
function fitLines(src: NonNullable<EditorItem["source"]>, it: EditorItem, fs: number, lh: number, ptToPx: number, font: string): { spacing: number; shift: number } {
  const out = { spacing: 0, shift: 0 };
  if (typeof document === "undefined") return out;
  measurer ??= document.createElement("canvas").getContext("2d");
  const ctx = measurer;
  if (!ctx) return out;
  ctx.font = font;
  const scale = (it.fontSize ?? src.size ?? 12) / (src.size ?? it.fontSize ?? 12);
  const lines = linesOf(src);
  // Only while the text and its width are as they were: after that it wraps as typed.
  if (lines && src.widths?.length === lines.length && Math.abs(it.w - (src.w ?? it.w)) < 1e-4 && Math.abs(scale - 1) < 1e-3) {
    let extra = 0, chars = 0;
    lines.forEach((l, i) => {
      // A justified line's spaces are stretched in the PDF: its own width isn't the font's.
      if (it.align === "justify" && i < lines.length - 1) return;
      extra += src.widths![i] * ptToPx - ctx.measureText(l).width;
      chars += [...l].length;
    });
    if (chars) out.spacing = Math.max(-0.12 * fs, Math.min(0.12 * fs, extra / chars));
  }
  if (src.asc !== undefined) {
    const m = ctx.measureText("Hg");
    const A = m.fontBoundingBoxAscent ?? fs * 0.9, D = m.fontBoundingBoxDescent ?? fs * 0.22;
    const baseline = (Math.min(lh, fs * 2.2) - (A + D)) / 2 + A;
    out.shift = Math.round((src.asc * ptToPx * scale - baseline) * 10) / 10;
  }
  return out;
}

// A picture's crop frame, over the picture: outside it dimmed, handles on its
// sides and corners, and the frame itself dragged to move it.
function CropFrame({ style, frame, onChange }: { style: React.CSSProperties; frame: FracRect; onChange: (r: FracRect) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ mode: string; x0: number; y0: number; from: FracRect } | null>(null);
  const at = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const start = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const mode = (e.currentTarget as HTMLElement).dataset.mode ?? "move";
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = at(e);
    setDrag({ mode, x0: p.x, y0: p.y, from: frame });
  };
  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    e.stopPropagation();
    const p = at(e);
    const dx = p.x - drag.x0, dy = p.y - drag.y0, o = drag.from;
    if (drag.mode === "move") {
      onChange({ ...o, x: Math.min(1 - o.w, Math.max(0, o.x + dx)), y: Math.min(1 - o.h, Math.max(0, o.y + dy)) });
      return;
    }
    const r = resize(o, drag.mode, dx, dy);
    // Inside the picture.
    const x = Math.max(0, r.x), y = Math.max(0, r.y);
    onChange({ x, y, w: Math.max(0.02, Math.min(1 - x, r.w - (x - r.x))), h: Math.max(0.02, Math.min(1 - y, r.h - (y - r.y))) });
  };
  const end = (e: React.PointerEvent) => {
    if (!drag) return;
    e.stopPropagation();
    setDrag(null);
  };
  const pct = (v: number) => `${v * 100}%`;
  return (
    <div ref={box} data-crop-frame className="absolute z-10" style={{ ...style, touchAction: "none" }} onPointerDown={(e) => e.stopPropagation()}>
      {/* What's cut: dimmed. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-black/55"
        style={{ clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${pct(frame.x)} ${pct(frame.y)}, ${pct(frame.x)} ${pct(frame.y + frame.h)}, ${pct(frame.x + frame.w)} ${pct(frame.y + frame.h)}, ${pct(frame.x + frame.w)} ${pct(frame.y)}, ${pct(frame.x)} ${pct(frame.y)})` }} />
      <div className="absolute cursor-move outline outline-2 outline-white [box-shadow:0_0_0_3px_var(--accent)]"
        style={{ left: pct(frame.x), top: pct(frame.y), width: pct(frame.w), height: pct(frame.h) }}
        data-mode="move" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        {HANDLES.map((h) => (
          <span key={h} aria-hidden data-handle data-mode={h} onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
            className="absolute h-3.5 w-3.5 rounded-[3px] border-2 border-white bg-accent shadow"
            style={{
              left: h.includes("w") ? -7 : h.includes("e") ? "calc(100% - 7px)" : "calc(50% - 7px)",
              top: h.includes("n") ? -7 : h.includes("s") ? "calc(100% - 7px)" : "calc(50% - 7px)",
              cursor: `${h}-resize`, touchAction: "none",
            }} />
        ))}
      </div>
    </div>
  );
}

function resize(o: FracRect, handle: string, dx: number, dy: number): FracRect {
  let { x, y, w, h } = o;
  const min = 0.005;
  if (handle.includes("e")) w = Math.max(min, w + dx);
  if (handle.includes("s")) h = Math.max(min, h + dy);
  if (handle.includes("w")) { const nx = Math.min(x + w - min, x + dx); w += x - nx; x = nx; }
  if (handle.includes("n")) { const ny = Math.min(y + h - min, y + dy); h += y - ny; y = ny; }
  return { x, y, w, h };
}
