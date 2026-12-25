"use client";
// One page of the editor: the page as the edited file draws it (pdf.js), the live layer that
// re-draws a paragraph's region from the file as it would be while typing, and the layer of
// things to pick (paragraphs, pictures, shapes), with the tools' drawing on top. Picking or
// hovering only adds outlines over the page: nothing on the page moves.

import { memo, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Mat, PageModel, PathCmd, Pt } from "@/lib/pdf/edit/types";
import { boxOf, rectOf, sizeOf, toPage, toScreen, type View } from "./geometry";

export type Tool = "edit" | "text" | "image" | "draw" | "highlight" | "rect" | "ellipse" | "line" | "arrow" | "whiteout" | "erase" | "link" | "sign"
  | "stamp" | "tick" | "cross" | "note";
// tools placed with one click
const POINT_TOOLS = new Set<Tool>(["text", "stamp", "tick", "cross", "note"]);
export type Pick = { page: number; kind: "para" | "image" | "path" | "link"; id: string };
export type Drawn =
  | { kind: "path"; d: PathCmd[]; closed: boolean; pts?: Pt[] }
  | { kind: "rect"; rect: [number, number, number, number] } // page space x0 y0 x1 y1
  | { kind: "point"; at: Pt };

type Props = {
  id: number; pos: number; view: View; doc: PDFDocumentProxy | null; version: number; changedAt: number;
  model?: PageModel; tool: Tool; pick: Pick | null; editingPara: string | null;
  preview: { doc: PDFDocumentProxy; seq: number; top: number; bottom: number } | null;
  labels: { text: string; image: string; shape: string; page: string; scan: string; read: string; editImage: string; editScanText: string };
  onPick: (p: Pick | null, at: Pt, detail: number) => void;
  onDraw: (page: number, d: Drawn) => void;
  onTransform: (page: number, id: string, m: Mat) => void;
  onVisible: (id: number, on: boolean) => void;
  onReadScan?: (page: number) => void;
  onEditScanImage?: (page: number, id: string, mode: "text" | "pictures") => void;
  children?: React.ReactNode;
  scanLines?: { key: string; box: [number, number, number, number]; text: string }[];
  onScanLine?: (page: number, key: string) => void;
};

const MAX_PX = 16_000_000;

// Reuse one observer and one passive scroll listener per editor. Keep nearby
// pages warm when reading at a normal pace, but do not start new PDF.js paints
// or worker model requests for pages that fly past during a fast scroll.
type Observe = (near: boolean) => void;
const viewports = new WeakMap<Element, ReturnType<typeof pageViewport>>();

function pageViewport(root: Element) {
  const callbacks = new Map<Element, Observe>();
  const pending = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let until = 0;
  let lastTop = root.scrollTop;
  let lastAt = performance.now();
  const flush = () => {
    timer = undefined;
    const work = [...pending];
    pending.clear();
    for (const start of work) start();
  };
  const scroll = () => {
    const now = performance.now();
    const next = root.scrollTop;
    const elapsed = Math.max(8, Math.min(50, now - lastAt));
    if (Math.abs(next - lastTop) / elapsed > 2 || now < until) {
      until = now + 100;
      clearTimeout(timer);
      timer = pending.size ? setTimeout(flush, 100) : undefined;
    }
    lastAt = now;
    lastTop = next;
  };
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) callbacks.get(entry.target)?.(entry.isIntersecting);
  }, { root, rootMargin: "400px 0px" });
  root.addEventListener("scroll", scroll, { passive: true });
  return {
    watch(el: Element, fn: Observe) {
      callbacks.set(el, fn);
      observer.observe(el);
      return () => {
        callbacks.delete(el);
        observer.unobserve(el);
        if (!callbacks.size) {
          root.removeEventListener("scroll", scroll);
          clearTimeout(timer);
          viewports.delete(root);
        }
      };
    },
    afterFastScroll(fn: () => void) {
      if (performance.now() >= until) { fn(); return () => {}; }
      pending.add(fn);
      if (timer === undefined) timer = setTimeout(flush, Math.max(0, until - performance.now()));
      return () => { pending.delete(fn); };
    },
  };
}

async function draw(doc: PDFDocumentProxy, pos: number, view: View, signal: AbortSignal, region?: { top: number; bottom: number }) {
  const page = await doc.getPage(pos);
  signal.throwIfAborted();
  const dpr = Math.min(3, typeof devicePixelRatio === "number" ? devicePixelRatio : 1);
  const { w, h } = sizeOf(view);
  let k = dpr;
  if (w * h * k * k > MAX_PX) k = Math.sqrt(MAX_PX / (w * h));
  const vp = page.getViewport({ scale: view.scale * k });
  const canvas = document.createElement("canvas");
  const top = region ? Math.max(0, Math.floor(region.top * k)) : 0;
  const bottom = region ? Math.min(Math.ceil(vp.height), Math.ceil(region.bottom * k)) : Math.ceil(vp.height);
  canvas.width = Math.max(1, Math.ceil(vp.width));
  canvas.height = Math.max(1, bottom - top);
  try {
    const ctx = canvas.getContext("2d", { alpha: false })!;
    const task = page.render({ canvas, canvasContext: ctx, viewport: vp, transform: top ? [1, 0, 0, 1, 0, -top] : undefined, background: "#ffffff" });
    const abort = () => task.cancel();
    signal.addEventListener("abort", abort, { once: true });
    try { await task.promise; }
    finally { signal.removeEventListener("abort", abort); }
    return { canvas, top: top / k };
  } catch (error) {
    canvas.width = canvas.height = 0;
    throw error;
  }
}

export const PageView = memo(function PageView(p: Props) {
  const { view } = p;
  const size = sizeOf(view);
  const viewKey = `${view.scale}|${view.rotate}|${view.box.join(",")}`;
  const host = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const drawn = useRef({ version: -1, scale: 0, rot: -1 });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = host.current;
    const root = el?.closest(".pe2-scroll");
    if (!el || !root) return;
    let vp = viewports.get(root);
    if (!vp) { vp = pageViewport(root); viewports.set(root, vp); }
    const viewport = vp;
    let cancel: (() => void) | undefined;
    let active = false;
    const set = (on: boolean) => {
      if (active === on) return;
      active = on;
      setVisible(on);
      p.onVisible(p.id, on);
    };
    const unwatch = viewport.watch(el, (near) => {
      cancel?.();
      if (near) cancel = viewport.afterFastScroll(() => set(true));
      else set(false);
    });
    return () => {
      cancel?.();
      if (active) p.onVisible(p.id, false);
      unwatch();
    };
    // onVisible changes only when the editor's PDF worker changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id]);

  // the page itself: drawn again only when this page changed or the zoom did
  useEffect(() => {
    if (!visible || !p.doc) return;
    const d = drawn.current;
    if (d.version >= p.changedAt && Math.abs(d.scale - view.scale) < 1e-6 && d.rot === view.rotate) return;
    const cancel = new AbortController();
    const v = p.version;
    const doc = p.doc;
    void draw(doc, p.pos, view, cancel.signal).then(({ canvas }) => {
      if (cancel.signal.aborted || !base.current) { canvas.width = canvas.height = 0; return; }
      canvas.className = "pe2-canvas";
      const old = base.current.firstChild as HTMLCanvasElement | null;
      base.current.replaceChildren(canvas);
      if (old) old.width = old.height = 0;
      drawn.current = { version: v, scale: view.scale, rot: view.rotate };
      setReady(true);
      // a finished edit's live layer goes once the page shows it
      if (!p.preview && live.current) live.current.replaceChildren();
    }).catch(() => {});
    return () => cancel.abort();
    // the view by value: a new object with the same numbers mustn't restart a drawing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, p.doc, p.version, p.changedAt, p.pos, viewKey, p.preview]);

  // an edit given up (nothing to save): the live layer goes at once
  useEffect(() => {
    if (!p.preview && drawn.current.version >= p.changedAt) live.current?.replaceChildren();
  }, [p.preview, p.changedAt, ready]);

  // far-away pages give their pixels back (long files)
  useEffect(() => {
    if (visible || !base.current) return;
    const t = setTimeout(() => {
      const c = base.current?.firstChild as HTMLCanvasElement | null;
      if (c) { c.width = c.height = 0; base.current?.replaceChildren(); drawn.current.version = -1; setReady(false); }
    }, 15000);
    return () => clearTimeout(t);
  }, [visible]);

  // the live layer: the edited paragraph's band of the page, drawn from the file as it would be
  useEffect(() => {
    const pv = p.preview;
    if (!pv) return;
    const cancel = new AbortController();
    void draw(pv.doc, p.pos, view, cancel.signal, { top: pv.top, bottom: pv.bottom }).then(({ canvas, top }) => {
      if (cancel.signal.aborted || !live.current) { canvas.width = canvas.height = 0; return; }
      canvas.className = "pe2-live-canvas";
      canvas.style.top = `${top}px`;
      canvas.style.height = `${canvas.height / (canvas.width / size.w)}px`;
      const old = live.current.firstChild as HTMLCanvasElement | null;
      live.current.replaceChildren(canvas);
      if (old) old.width = old.height = 0;
    }).catch(() => {});
    return () => cancel.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.preview, p.pos, viewKey, size.w]);

  // ---- picking and drawing ----
  const [draft, setDraft] = useState<{ pts: Pt[]; kind: Tool } | null>(null);
  const [drag, setDrag] = useState<{ id: string; kind: "move" | "resize"; from: Pt; to: Pt; box: { x: number; y: number; w: number; h: number }; corner?: number } | null>(null);
  const local = (ev: React.PointerEvent | React.MouseEvent): Pt => {
    const r = (ev.currentTarget as HTMLElement).closest(".pe2-page")!.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top];
  };

  const drawing = p.tool !== "edit" && p.tool !== "image" && p.tool !== "sign";
  const onDown = (ev: React.PointerEvent) => {
    if (ev.button !== 0) return;
    const at = local(ev);
    if (POINT_TOOLS.has(p.tool)) { p.onDraw(p.id, { kind: "point", at: toPage(view, at) }); ev.preventDefault(); return; }
    if (!drawing) return;
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
    setDraft({ pts: [at], kind: p.tool });
    ev.preventDefault();
  };
  const onMove = (ev: React.PointerEvent) => {
    if (draft) {
      const at = local(ev);
      setDraft((d) => d && { ...d, pts: d.kind === "draw" || d.kind === "highlight" ? [...d.pts, at] : [d.pts[0], at] });
    } else if (drag) setDrag({ ...drag, to: local(ev) });
  };
  const onUp = (ev: React.PointerEvent) => {
    if (draft) {
      const d = draft;
      setDraft(null);
      const pts = d.pts.map((q) => toPage(view, q));
      if (d.kind === "draw" || d.kind === "highlight") { if (pts.length > 1) p.onDraw(p.id, { kind: "path", d: smooth(pts), closed: false, pts }); }
      else if (pts.length > 1) {
        const [a, b] = pts;
        if (d.kind === "line" || d.kind === "arrow") p.onDraw(p.id, { kind: "path", d: d.kind === "arrow" ? arrow(a, b) : [["m", a[0], a[1]], ["l", b[0], b[1]]], closed: false });
        else p.onDraw(p.id, { kind: "rect", rect: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] });
      }
    }
    if (drag) {
      const d = drag;
      setDrag(null);
      // A coalesced move can leave drag.to one sample behind the actual release.
      const to = local(ev);
      const dx = to[0] - d.from[0], dy = to[1] - d.from[1];
      if (Math.abs(dx) + Math.abs(dy) < 2) return;
      let m: Mat;
      if (d.kind === "move") {
        const a = toPage(view, [0, 0]), b = toPage(view, [dx, dy]);
        m = [1, 0, 0, 1, b[0] - a[0], b[1] - a[1]];
      } else {
        // corner drag: scale about the opposite corner, keeping the proportions
        const { x, y, w, h } = d.box;
        const c = d.corner!;
        const fx = c === 0 || c === 3 ? x + w : x, fy = c < 2 ? y + h : y;
        const s = Math.max(0.05, Math.max((Math.abs(to[0] - fx)) / w, Math.abs(to[1] - fy) / h));
        const fp = toPage(view, [fx, fy]);
        m = [s, 0, 0, s, fp[0] * (1 - s), fp[1] * (1 - s)];
      }
      p.onTransform(p.id, d.id, m);
    }
  };

  const m = p.model;
  const scanImage = m?.scan ? m.images.filter((image) => image.kind === "image" && !image.inline)
    .reduce<(typeof m.images)[number] | undefined>((largest, image) => {
      const { w, h } = rectOf(view, image.quad);
      const previous = largest && rectOf(view, largest.quad);
      return !previous || w * h > previous.w * previous.h ? image : largest;
    }, undefined) : undefined;
  const sel = p.pick && p.pick.page === p.id ? p.pick : null;
  const pickables = p.tool === "edit" && m;
  const shapeList = m ? m.paths.filter((s) => { const r = rectOf(view, s.quad); return r.w * r.h > 36 && r.w * r.h < size.w * size.h * 0.9; }).slice(0, 600) : [];
  const box = (kind: Pick["kind"], id: string) => {
    const q = kind === "para" ? m?.paras.find((x) => x.id === id)?.quad : kind === "image" ? m?.images.find((x) => x.id === id)?.quad : m?.paths.find((x) => x.id === id)?.quad;
    return q ? rectOf(view, q) : null;
  };
  const selBox = sel && sel.kind !== "para" ? box(sel.kind, sel.id) : null;
  const dragOffset = drag ? [drag.to[0] - drag.from[0], drag.to[1] - drag.from[1]] : [0, 0];

  return (
    <div ref={host} className="pe2-page" style={{ width: size.w, height: size.h }} data-page={p.id} data-ready={ready || undefined}
      aria-label={p.labels.page} role="group"
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { setDraft(null); setDrag(null); }} data-tool={p.tool}>
      <div ref={base} className="pe2-base" />
      <div ref={live} className="pe2-live" data-live={p.preview ? "" : undefined} />
      {pickables && (
        <div className="pe2-hits">
          {m!.paras.map((q) => {
            if (q.id === p.editingPara) return null;
            const b = boxOf(view, q.quad);
            return (
              <div key={q.id} role="button" tabIndex={-1} className="pe2-hit pe2-hit-text" data-content="text" data-id={q.id}
                aria-label={`${p.labels.text}: ${q.text.slice(0, 60)}${q.text.length > 60 ? "…" : ""}`}
                style={{ left: b.left, top: b.top, width: b.w, height: b.h, transform: b.angle ? `rotate(${b.angle}rad)` : undefined }}
                onPointerDown={(ev) => { ev.stopPropagation(); ev.preventDefault(); }} onClick={(ev) => { if (ev.button === 0) { ev.stopPropagation(); p.onPick({ page: p.id, kind: "para", id: q.id }, toPage(view, local(ev)), ev.detail); } }} />
            );
          })}
          {m!.images.map((im) => {
            const r = rectOf(view, im.quad);
            if (r.w * r.h > size.w * size.h * 0.85 && m!.scan) return null;
            return <div key={im.id} role="button" tabIndex={-1} className="pe2-hit pe2-hit-obj" data-content="image" data-id={im.id} aria-label={`${p.labels.image} ${im.w}×${im.h}`}
              style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
              onPointerDown={(ev) => { ev.stopPropagation(); ev.preventDefault(); }} onClick={(ev) => { if (ev.button === 0) { ev.stopPropagation(); p.onPick({ page: p.id, kind: "image", id: im.id }, toPage(view, local(ev)), ev.detail); } }} />;
          })}
          {shapeList.map((s) => {
            const r = rectOf(view, s.quad);
            return <div key={s.id} role="button" tabIndex={-1} className="pe2-hit pe2-hit-obj" data-content="path" data-id={s.id} aria-label={p.labels.shape}
              style={{ left: r.x - 2, top: r.y - 2, width: r.w + 4, height: r.h + 4 }}
              onPointerDown={(ev) => { ev.stopPropagation(); ev.preventDefault(); }} onClick={(ev) => { if (ev.button === 0) { ev.stopPropagation(); p.onPick({ page: p.id, kind: "path", id: s.id }, toPage(view, local(ev)), ev.detail); } }} />;
          })}
        </div>
      )}
      {selBox && (
        <div className="pe2-frame" data-selected={sel!.kind}
          style={{ left: selBox.x + dragOffset[0], top: selBox.y + dragOffset[1], width: selBox.w, height: selBox.h,
            transform: drag?.kind === "resize" ? resizeTransform(drag) : undefined, transformOrigin: drag?.kind === "resize" ? origin(drag.corner!) : undefined }}
          onPointerDown={(ev) => { if (ev.button) return; ev.stopPropagation(); ev.preventDefault(); (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId); setDrag({ id: sel!.id, kind: "move", from: local(ev), to: local(ev), box: selBox }); }}
          >
          {sel!.kind === "image" && [0, 1, 2, 3].map((c) => (
            <span key={c} className="pe2-handle" data-corner={c}
              onPointerDown={(ev) => { ev.stopPropagation(); ev.preventDefault(); (ev.currentTarget.parentElement as HTMLElement).setPointerCapture(ev.pointerId); setDrag({ id: sel!.id, kind: "resize", from: local(ev), to: local(ev), box: selBox, corner: c }); }} />
          ))}
        </div>
      )}
      {draft && <Draft draft={draft} />}
      {m?.scan && p.tool === "edit" && (
        <div className="pe2-scan-actions" onPointerDown={(e) => e.stopPropagation()}>
          {scanImage && p.onEditScanImage && <>
            <button type="button" className="pe2-scan-chip" onClick={() => p.onEditScanImage?.(p.id, scanImage.id, "text")}>{p.labels.editScanText}</button>
            <button type="button" className="pe2-scan-chip" onClick={() => p.onEditScanImage?.(p.id, scanImage.id, "pictures")}>{p.labels.editImage}</button>
          </>}
          {!p.scanLines && p.onReadScan && <button type="button" className="pe2-scan-chip" onClick={() => p.onReadScan?.(p.id)}>{p.labels.read}</button>}
        </div>
      )}
      {p.scanLines?.map((l) => {
        const a = toScreen(view, [l.box[0], l.box[3]]), b = toScreen(view, [l.box[2], l.box[1]]);
        return <div key={l.key} role="button" tabIndex={-1} className="pe2-hit pe2-hit-text" data-content="scanline" aria-label={`${p.labels.scan}: ${l.text}`}
          style={{ left: Math.min(a[0], b[0]), top: Math.min(a[1], b[1]), width: Math.abs(b[0] - a[0]), height: Math.abs(b[1] - a[1]) }}
          onPointerDown={(ev) => { ev.stopPropagation(); ev.preventDefault(); p.onScanLine?.(p.id, l.key); }} />;
      })}
      {p.children}
    </div>
  );
});

function resizeTransform(d: { from: Pt; to: Pt; box: { w: number; h: number }; corner?: number }) {
  const c = d.corner!;
  const sx = (c === 1 || c === 2 ? 1 : -1) * (d.to[0] - d.from[0]), sy = (c >= 2 ? 1 : -1) * (d.to[1] - d.from[1]);
  const s = Math.max(0.05, 1 + Math.max(sx / d.box.w, sy / d.box.h));
  return `scale(${s})`;
}
const origin = (c: number) => (c === 0 ? "100% 100%" : c === 1 ? "0 100%" : c === 2 ? "0 0" : "100% 0");

function Draft({ draft }: { draft: { pts: Pt[]; kind: Tool } }) {
  const [a, b] = [draft.pts[0], draft.pts[draft.pts.length - 1]];
  const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]);
  return (
    <svg className="pe2-draft" aria-hidden>
      {draft.kind === "draw" || draft.kind === "highlight" ? <polyline points={draft.pts.map((q) => q.join(",")).join(" ")} data-kind={draft.kind} />
        : draft.kind === "line" || draft.kind === "arrow" ? <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
          : draft.kind === "ellipse" ? <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} />
            : <rect x={x} y={y} width={w} height={h} data-kind={draft.kind === "erase" ? "whiteout" : draft.kind} />}
    </svg>
  );
}

// A freehand stroke as smooth curves through the midpoints of its samples.
function smooth(pts: Pt[]): PathCmd[] {
  const p = pts.filter((q, i) => i === 0 || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 0.4);
  if (p.length < 3) return [["m", p[0][0], p[0][1]], ["l", p[p.length - 1][0], p[p.length - 1][1]]];
  const d: PathCmd[] = [["m", p[0][0], p[0][1]]];
  for (let i = 1; i < p.length - 1; i++) {
    const m0: Pt = i === 1 ? p[0] : [(p[i - 1][0] + p[i][0]) / 2, (p[i - 1][1] + p[i][1]) / 2];
    const m1: Pt = [(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2];
    // the quadratic m0 -> p[i] -> m1 as a cubic
    d.push(["c", m0[0] + (2 / 3) * (p[i][0] - m0[0]), m0[1] + (2 / 3) * (p[i][1] - m0[1]), m1[0] + (2 / 3) * (p[i][0] - m1[0]), m1[1] + (2 / 3) * (p[i][1] - m1[1]), m1[0], m1[1]]);
  }
  const last = p[p.length - 1];
  d.push(["l", last[0], last[1]]);
  return d;
}

function arrow(a: Pt, b: Pt): PathCmd[] {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const len = Math.min(14, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.4);
  const w1: Pt = [b[0] - len * Math.cos(ang - 0.45), b[1] - len * Math.sin(ang - 0.45)];
  const w2: Pt = [b[0] - len * Math.cos(ang + 0.45), b[1] - len * Math.sin(ang + 0.45)];
  return [["m", a[0], a[1]], ["l", b[0], b[1]], ["m", w1[0], w1[1]], ["l", b[0], b[1]], ["l", w2[0], w2[1]]];
}

export function ellipsePath(r: [number, number, number, number]): PathCmd[] {
  const [x0, y0, x1, y1] = r, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2, k = 0.5523;
  return [["m", cx + rx, cy], ["c", cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry], ["c", cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy],
    ["c", cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry], ["c", cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy], ["h"]];
}
export const rectPath = (r: [number, number, number, number]): PathCmd[] => [["m", r[0], r[1]], ["l", r[2], r[1]], ["l", r[2], r[3]], ["l", r[0], r[3]], ["h"]];
