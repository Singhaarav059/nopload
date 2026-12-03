"use client";

// A crop box over the first picture: drag inside it to move, drag an edge or corner to
// resize (keeping the chosen shape), or drag on the picture outside it to draw a new
// one. Exact numbers in pixels sit under it; arrows move it (Shift: 10 px). It writes
// the same area settings the sliders show, as one undo step per drag.
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { BoxSpec, Vals } from "@/lib/kit/types";
import { cropRect, shapeOf } from "@/lib/kit/lib/cropbox";

type R = { x: number; y: number; w: number; h: number };
type Grab = { kind: "move" | "new" | `${"n" | "s" | ""}${"w" | "e" | ""}`; start: R; px: number; py: number; moved: boolean };
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;

export function CropBox({ file, spec, o, setO, many }: { file: File; spec: BoxSpec; o: Vals; setO: Dispatch<SetStateAction<Vals>>; many: boolean }) {
  const [img, setImg] = useState<{ url: string; W: number; H: number } | null>(null);
  const [err, setErr] = useState("");
  const [live, setLive] = useState<R | null>(null);
  const stage = useRef<HTMLDivElement>(null), grab = useRef<Grab | null>(null);

  useEffect(() => {
    let off = false, url = "";
    import("@/lib/kit/lib/img").then(({ decode }) => decode(file)).then(async (bmp) => {
      // A small copy for the screen; the run uses the full picture.
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      url = URL.createObjectURL(await c.convertToBlob({ type: "image/jpeg", quality: 0.85 }));
      if (!off) setImg({ url, W: bmp.width, H: bmp.height }); else URL.revokeObjectURL(url);
    }, (e: Error) => { if (!off) setErr(e.message); });
    return () => { off = true; if (url) URL.revokeObjectURL(url); };
  }, [file]);

  const ratio = spec.ratio && o[spec.ratio] !== "free" ? shapeOf(o[spec.ratio]) : null;
  const set = useMemo(() => (img ? cropRect(img.W, img.H, { ratio: spec.ratio ? o[spec.ratio] : "free", anchor: spec.anchor ? o[spec.anchor] : "c", x: o[spec.x], y: o[spec.y], w: o[spec.w], h: o[spec.h] }) : null), [img, o, spec]);
  const box = live ?? set;

  const commit = (r: R) => {
    if (!img) return;
    // Thousandths of a percent: a one-pixel nudge stays within a third of a pixel even on the largest pictures.
    const p = (v: number, of: number) => Math.round((v / of) * 100000) / 1000;
    setO((cur) => ({ ...cur, [spec.x]: p(r.x, img.W), [spec.y]: p(r.y, img.H), [spec.w]: Math.max(1, p(r.w, img.W)), [spec.h]: Math.max(1, p(r.h, img.H)) }));
  };
  const toImg = (cx: number, cy: number) => { const b = stage.current!.getBoundingClientRect(); return { x: ((cx - b.left) / b.width) * img!.W, y: ((cy - b.top) / b.height) * img!.H }; };
  // Keep a box inside the picture and in shape. `fixX`/`fixY` say which edge stays put while resizing.
  const fit = (r: R, kind: Grab["kind"], start: R): R => {
    const W = img!.W, H = img!.H, min = Math.max(4, Math.min(W, H) / 100);
    let { x, y, w, h } = r;
    if (kind === "move") { x = Math.min(W - w, Math.max(0, x)); y = Math.min(H - h, Math.max(0, y)); return { x, y, w, h }; }
    w = Math.max(min, w); h = Math.max(min, h);
    if (ratio) {
      const horiz = kind.includes("e") || kind.includes("w"), vert = kind.includes("n") || kind.includes("s");
      if (horiz && !vert) h = w / ratio; else if (vert && !horiz) w = h * ratio; else if (w / h > ratio) h = w / ratio; else w = h * ratio;
    }
    // Anchor to the opposite side of the grab.
    if (kind.includes("w") || kind === "new" && r.x < start.x) x = start.x + start.w - w; else if (!kind.includes("e") && kind !== "new") x = start.x + (start.w - w) / 2;
    if (kind.includes("n") || kind === "new" && r.y < start.y) y = start.y + start.h - h; else if (!kind.includes("s") && kind !== "new") y = start.y + (start.h - h) / 2;
    // Too big for the picture: shrink in shape, then slide inside.
    const k = Math.min(1, W / w, H / h); w *= k; h *= k;
    x = Math.min(W - w, Math.max(0, x)); y = Math.min(H - h, Math.max(0, y));
    return { x, y, w, h };
  };
  const down = (e: React.PointerEvent) => {
    const kind = (e.currentTarget as HTMLElement).dataset.grab as Grab["kind"];
    if (!img || !set || !kind) return;
    e.stopPropagation();
    const p = toImg(e.clientX, e.clientY);
    grab.current = { kind, start: kind === "new" ? { x: p.x, y: p.y, w: 0, h: 0 } : set, px: p.x, py: p.y, moved: false };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const g = grab.current;
    if (!g || !img) return;
    const p = toImg(e.clientX, e.clientY), dx = p.x - g.px, dy = p.y - g.py, s = g.start;
    if (!g.moved && Math.hypot(dx, dy) < Math.max(img.W, img.H) / 200) return;
    g.moved = true;
    let r: R;
    if (g.kind === "move") r = { ...s, x: s.x + dx, y: s.y + dy };
    else if (g.kind === "new") r = { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(dx), h: Math.abs(dy) };
    else {
      r = { ...s };
      if (g.kind.includes("e")) r.w = s.w + dx;
      if (g.kind.includes("w")) { r.w = s.w - dx; }
      if (g.kind.includes("s")) r.h = s.h + dy;
      if (g.kind.includes("n")) { r.h = s.h - dy; }
    }
    setLive(fit(r, g.kind, g.kind === "new" ? { x: s.x, y: s.y, w: 0, h: 0 } : s));
  };
  const up = () => { const g = grab.current; grab.current = null; if (g?.moved && live) commit(live); setLive(null); };
  const key = (e: React.KeyboardEvent) => {
    if (!img || !set) return;
    const step = e.shiftKey ? 10 : 1, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    commit(fit({ ...set, x: set.x + d[0], y: set.y + d[1] }, "move", set));
  };
  const typed = (k: keyof R) => (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!img || !set) return;
    const v = +e.target.value;
    if (!Number.isFinite(v)) return;
    const r = { ...set, [k]: v };
    commit(fit(r, k === "x" || k === "y" ? "move" : k === "w" ? "e" : "s", set));
  };

  const noun = spec.noun ?? "crop box";
  if (err) return <p className="text-[13px] text-muted">{noun[0].toUpperCase()}{noun.slice(1)}: {err}</p>;
  if (!img || !box) return <div className="grid h-40 place-items-center rounded-lg border border-line text-[13px] text-muted">Opening the picture…</div>;
  const pc = (v: number, of: number) => `${(v / of) * 100}%`;
  const r = { left: pc(box.x, img.W), top: pc(box.y, img.H), width: pc(box.w, img.W), height: pc(box.h, img.H) };
  return (
    <div className="grid gap-2" data-cropbox>
      <div className="mx-auto w-full" style={{ maxWidth: `min(100%, calc(60vh * ${img.W / img.H}))` }}>
        <div ref={stage} className="relative w-full select-none rounded-lg bg-surface-2" style={{ aspectRatio: `${img.W} / ${img.H}`, touchAction: "none" }} onPointerDown={down} data-grab="new" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img.url} alt="" draggable={false} className="absolute inset-0 h-full w-full" />
            <div className="absolute" style={{ ...r, boxShadow: "0 0 0 9999px rgb(0 0 0 / .5)" }} />
          </div>
          <div className="absolute cursor-move outline-none focus-visible:ring-2 focus-visible:ring-brand" style={r} onPointerDown={down} data-grab="move" tabIndex={0} role="group" aria-label={`${noun[0].toUpperCase()}${noun.slice(1)}, ${Math.round(box.w)} × ${Math.round(box.h)} px at ${Math.round(box.x)}, ${Math.round(box.y)}. Arrow keys move it.`} onKeyDown={key} data-crop-box>
            <div className="pointer-events-none absolute inset-0 border border-white/90" />
            <div className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-white/40" /><div className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-white/40" />
            <div className="pointer-events-none absolute inset-y-0 left-1/3 border-l border-white/40" /><div className="pointer-events-none absolute inset-y-0 left-2/3 border-l border-white/40" />
            {HANDLES.map((h) => (
              <span key={h} onPointerDown={down} data-grab={h} data-crop-handle={h} aria-hidden
                className="absolute grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center"
                style={{ left: h.includes("w") ? "0%" : h.includes("e") ? "100%" : "50%", top: h.includes("n") ? "0%" : h.includes("s") ? "100%" : "50%", cursor: `${h}-resize` }}>
                <span className="size-3 rounded-sm border border-black/40 bg-white" />
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted tabular">
        {(["x", "y", "w", "h"] as const).map((k) => (
          <label key={k} className="flex items-center gap-1">
            <span>{{ x: "X", y: "Y", w: "W", h: "H" }[k]}</span>
            <input type="number" className="field h-9 w-[5.5rem] py-0" min={0} max={k === "x" || k === "w" ? img.W : img.H} value={Math.round(box[k])} onChange={typed(k)} aria-label={`${{ x: "Left", y: "Top", w: "Width", h: "Height" }[k]} in pixels`} data-crop-num={k} />
          </label>
        ))}
        <span>px of {img.W} × {img.H}{ratio ? ` · shape kept` : ""}</span>
        <button type="button" className="btn btn-sm ms-auto" onClick={() => setO((c) => ({ ...c, [spec.x]: 0, [spec.y]: 0, [spec.w]: 100, [spec.h]: 100 }))} data-crop-reset>Whole picture</button>
      </div>
      {many && <p className="text-[12px] text-muted">The box is shown on the first picture; the same area (in percent) is used on every picture.</p>}
    </div>
  );
}
