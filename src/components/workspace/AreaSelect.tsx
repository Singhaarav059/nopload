"use client";

import { useRef, useState } from "react";
import { Eraser, Move, Square, Trash2, X } from "lucide-react";
import type { FracRect } from "@/lib/pdf/edit";
import { useI18n } from "../I18n";

// Edit PDF's Select area tool: a box dragged over part of the page, then what
// to do with it: erase it (filled from the colours around it), white it out,
// delete what's wholly inside it, or drag the box to move what's inside it.
// The Editor does the changes; this draws the box, its choices and, while it
// moves, the area itself going along (a picture of it, until the preview of
// the real change is drawn).
export function AreaSelect({
  page, img, count, onAction, onMoveStart, onMove, onMoveEnd,
}: {
  page: number;
  img: string | null; // the page as shown, for the moving area's picture
  count: (box: FracRect) => number; // how many objects are wholly inside
  onAction: (what: "erase" | "whiteout" | "delete", box: FracRect) => void;
  // A move: starts (what's inside picked up), goes on (by dx, dy, page fractions), ends.
  onMoveStart: (box: FracRect) => boolean;
  onMove: (dx: number, dy: number) => void;
  onMoveEnd: () => void;
}) {
  const { t } = useI18n();
  const [box, setBox] = useState<FracRect | null>(null);
  const [drawing, setDrawing] = useState(false);
  // A move under way, or just made (`img` is the page from before it, until the preview is drawn).
  const [moving, setMoving] = useState<{ from: FracRect; dx: number; dy: number; img: string | null; done?: boolean } | null>(null);
  const drag = useRef<{ mode: "new" | "move"; x0: number; y0: number; from: FracRect } | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [lastPage, setLastPage] = useState(page);
  if (page !== lastPage) {
    // Another page: the box was on the last one.
    setLastPage(page);
    setBox(null);
    setMoving(null);
  }
  if (moving?.done && img !== moving.img) setMoving(null);

  const frac = (e: React.PointerEvent) => {
    const r = layer.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = frac(e);
    drag.current = { mode: "new", x0: p.x, y0: p.y, from: { x: p.x, y: p.y, w: 0, h: 0 } };
    setBox({ x: p.x, y: p.y, w: 0, h: 0 });
    setDrawing(true);
  };
  const downOnBox = (e: React.PointerEvent) => {
    if (e.button !== 0 || !box) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = frac(e);
    if (!onMoveStart(box)) return;
    drag.current = { mode: "move", x0: p.x, y0: p.y, from: box };
    setMoving({ from: box, dx: 0, dy: 0, img });
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    const p = frac(e);
    if (d.mode === "new") {
      setBox({ x: Math.min(d.x0, p.x), y: Math.min(d.y0, p.y), w: Math.abs(p.x - d.x0), h: Math.abs(p.y - d.y0) });
    } else {
      // Kept on the page.
      const dx = Math.min(1 - d.from.x - d.from.w, Math.max(-d.from.x, p.x - d.x0));
      const dy = Math.min(1 - d.from.y - d.from.h, Math.max(-d.from.y, p.y - d.y0));
      setBox({ ...d.from, x: d.from.x + dx, y: d.from.y + dy });
      setMoving((m) => m && { ...m, dx, dy });
      onMove(dx, dy);
    }
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    e.stopPropagation();
    setDrawing(false);
    if (d.mode === "move") {
      setMoving((m) => (m && (m.dx || m.dy) ? { ...m, done: true } : null));
      onMoveEnd();
    } else if (box && (box.w < 0.005 || box.h < 0.004)) setBox(null);
  };

  const n = box && !(moving && !moving.done) ? count(box) : 0;
  const busy = Boolean(moving && !moving.done);
  const pct = (v: number) => `${v * 100}%`;
  return (
    <div ref={layer} data-area-layer className="absolute inset-0 z-[5] cursor-crosshair" style={{ touchAction: "none" }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {moving?.img && (
        <>
          {/* Where it was: emptied, until the preview catches up. */}
          <div aria-hidden className="pointer-events-none absolute bg-white"
            style={{ left: pct(moving.from.x), top: pct(moving.from.y), width: pct(moving.from.w), height: pct(moving.from.h) }} />
          <div aria-hidden className="pointer-events-none absolute"
            style={{
              left: pct(moving.from.x + moving.dx), top: pct(moving.from.y + moving.dy), width: pct(moving.from.w), height: pct(moving.from.h),
              backgroundImage: `url("${moving.img}")`, backgroundSize: `${100 / moving.from.w}% ${100 / moving.from.h}%`,
              backgroundPosition: `${moving.from.w < 1 ? (moving.from.x / (1 - moving.from.w)) * 100 : 0}% ${moving.from.h < 1 ? (moving.from.y / (1 - moving.from.h)) * 100 : 0}%`,
            }} />
        </>
      )}
      {box && (
        <div data-area className="lasso pe-area absolute cursor-move" role="group" aria-label={t("ed.area")}
          style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h) }}
          onPointerDown={downOnBox} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {!drawing && !busy && box.w > 0.005 && (
            <div role="toolbar" aria-label={t("ed.areaActions")} className="lasso-bar" onPointerDown={(e) => e.stopPropagation()}
              style={box.y + box.h > 0.85 ? { top: "auto", bottom: "calc(100% + 10px)" } : undefined}>
              <button type="button" onClick={() => { onAction("erase", box); setBox(null); }} title={t("ed.areaEraseHint")}><Eraser size={15} /> {t("ed.lassoErase")}</button>
              <button type="button" onClick={() => { onAction("whiteout", box); setBox(null); }}><Square size={15} /> {t("ed.whiteout")}</button>
              {n > 0 && <span className="inline-flex h-[34px] items-center gap-1.5 px-2.5 text-[13px] opacity-80"><Move size={15} /> {t("ed.areaMove", { n })}</span>}
              <button type="button" disabled={!n} className="disabled:opacity-40" onClick={() => { onAction("delete", box); setBox(null); }}><Trash2 size={15} /> {t("ed.deleteItem")}</button>
              <button type="button" aria-label={t("nav.close")} onClick={() => setBox(null)}><X size={15} /></button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
