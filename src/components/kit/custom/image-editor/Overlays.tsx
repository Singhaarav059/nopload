"use client";

// What the image editor draws over the picture (never into it): the selected layer's frame
// and handles, the caret and selected letters while typing (the canvas draws the words
// themselves, so nothing moves), and the crop frame.
import { advance, isLine, lines, turns, type Box, type Layer, type TextL } from "@/lib/kit/lib/layers";
import { useKitT } from "../../words";

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;

export function Selection({ l, z }: { l: Layer; z: number }) {
  const t = useKitT();
  if (isLine(l)) return (
    <>
      <span className="ie-h" data-h="p1" style={{ left: l.x * z, top: l.y * z }} />
      <span className="ie-h" data-h="p2" style={{ left: (l.x + l.w) * z, top: (l.y + l.h) * z }} />
    </>
  );
  const text = l.kind === "text", round = l.kind === "step";
  return (
    <span className="ie-sel" data-sel={l.id} style={{ left: l.x * z, top: l.y * z, width: l.w * z, height: l.h * z, transform: l.rot ? `rotate(${l.rot}deg)` : undefined }}>
      {!l.locked && HANDLES.filter((h) => !(text && (h === "n" || h === "s")) && !(round && h.length === 1)).map((h) => <span key={h} className={`ie-h ie-${h}`} data-h={h} />)}
      {!l.locked && turns(l) && <span className="ie-h ie-rot" data-h="rot" title={t("Turn")} />}
    </span>
  );
}

// The frame round a line of text found in the picture, chosen but not yet changed.
export function FoundFrame({ b, z, all }: { b: Box; z: number; all: boolean }) {
  return <span className={`ie-sel ied-found-sel ${all ? "ied-all" : ""}`} data-sel="found" style={{ left: b.x * z, top: b.y * z, width: b.w * z, height: b.h * z }} />;
}

// Where `i` (an offset in the words) falls: its line and column, for text that grows with its
// words (lines break where typed) or wraps in its box.
function placeOf(t: TextL, i: number): { line: number; col: number; all: string[] } {
  const all = lines(t).lines;
  if (t.fit !== "box") {
    const before = t.text.slice(0, i).split("\n");
    return { line: before.length - 1, col: before[before.length - 1].length, all };
  }
  // Wrapped: walk the drawn lines through the words (spaces dropped at the breaks).
  let at = 0;
  for (let n = 0; n < all.length; n++) {
    const s = t.text.indexOf(all[n], at);
    const start = s < 0 ? at : s, end = start + all[n].length;
    if (i <= end || n === all.length - 1) return { line: n, col: Math.max(0, Math.min(all[n].length, i - start)), all };
    at = end;
  }
  return { line: 0, col: 0, all };
}

export function Caret({ l, z, start, end }: { l: TextL; z: number; start: number; end: number }) {
  if (l.curve) return <span className="ie-sel" style={{ left: l.x * z, top: l.y * z, width: l.w * z, height: l.h * z, transform: l.rot ? `rotate(${l.rot}deg)` : undefined }} />;
  const L = l.size * l.lh;
  const lineX = (all: string[], n: number) => {
    const lw = advance(l, all[n] ?? "", (all[n] ?? "").length);
    return l.align === "left" ? 0 : l.align === "center" ? (l.w - lw) / 2 : l.w - lw;
  };
  const a = placeOf(l, Math.min(start, end)), b = placeOf(l, Math.max(start, end));
  const rects: Box[] = [];
  if (start !== end) {
    for (let n = a.line; n <= b.line; n++) {
      const line = a.all[n] ?? "", x0 = lineX(a.all, n);
      const c0 = n === a.line ? a.col : 0, c1 = n === b.line ? b.col : line.length;
      const x = x0 + advance(l, line, c0), w = Math.max(l.size * 0.25, advance(l, line, c1) - advance(l, line, c0));
      rects.push({ x, y: n * L, w, h: L });
    }
  }
  const cp = placeOf(l, end), cx = lineX(cp.all, cp.line) + advance(l, cp.all[cp.line] ?? "", cp.col);
  return (
    <span className="ied-caret-box" style={{ left: l.x * z, top: l.y * z, width: l.w * z, height: l.h * z, transform: l.rot ? `rotate(${l.rot}deg)` : undefined }}>
      {rects.map((r, i) => <span key={i} className="ied-textsel" style={{ left: r.x * z, top: r.y * z, width: r.w * z, height: r.h * z }} />)}
      {start === end && <span className="ied-caret" style={{ left: cx * z, top: cp.line * L * z + L * z * 0.1, height: L * z * 0.8, background: l.color }} />}
    </span>
  );
}

export function CropFrame({ b, z }: { b: Box; z: number }) {
  return (
    <span className="ie-dim">
      <span className="ie-crop ied-crop" style={{ left: b.x * z, top: b.y * z, width: b.w * z, height: b.h * z }}>
        <span className="ied-thirds" aria-hidden />
        {HANDLES.map((h) => <span key={h} className={`ie-h ie-${h}`} data-crop={h} />)}
      </span>
    </span>
  );
}
