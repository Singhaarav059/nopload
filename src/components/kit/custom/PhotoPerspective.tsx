"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { canvas, ctx, put, type Cv } from "@/lib/kit/lib/img";
import { FULL_QUAD, perspectivePlan, warpPerspective, type PerspectivePlan, type Quad } from "@/lib/kit/lib/photo-perspective";
import { useKitT } from "../words";

export function rectifyPhoto(source: Cv, plan: PerspectivePlan) {
  const { data } = ctx(source).getImageData(0, 0, source.width, source.height);
  const out = canvas(plan.width, plan.height);
  const image = ctx(out).createImageData(plan.width, plan.height);
  image.data.set(warpPerspective(data, source.width, source.height, plan));
  put(out, image);
  return out;
}

export function PhotoPerspective({ source, width, height, onApply, onCancel, busy, finishPreview }: {
  source: Cv; width: number; height: number; busy: boolean;
  onApply: (plan: PerspectivePlan) => void; onCancel: () => void; finishPreview: (photo: Cv) => Cv;
}) {
  const t = useKitT();
  const [quad, setQuad] = useState<Quad>(FULL_QUAD);
  const [active, setActive] = useState(0);
  const pointer = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const stage = useRef<HTMLDivElement>(null), raw = useRef<HTMLCanvasElement>(null), result = useRef<HTMLCanvasElement>(null);
  const plan = useMemo(() => perspectivePlan(quad, width, height), [quad, width, height]);
  useEffect(() => {
    const el = raw.current;
    if (!el) return;
    el.width = source.width; el.height = source.height;
    el.getContext("2d")?.drawImage(source, 0, 0);
  }, [source]);
  useEffect(() => {
    if (!plan) return;
    const frame = requestAnimationFrame(() => {
      const el = result.current;
      if (!el) return;
      const k = Math.min(1, 480 / Math.max(plan.width, plan.height));
      const small = finishPreview(rectifyPhoto(source, { ...plan, width: Math.max(2, Math.round(plan.width * k)), height: Math.max(2, Math.round(plan.height * k)) }));
      el.width = small.width; el.height = small.height;
      el.getContext("2d")?.drawImage(small, 0, 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [source, plan, finishPreview]);
  const bump = (i: number, x: number, y: number) => setQuad((old) =>
    [0, 1, 2, 3].map((j) => j === i ? [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))] as const : old[j]) as unknown as Quad);
  const move = (i: number, e: PointerEvent<HTMLButtonElement>) => {
    const offset = pointer.current;
    if (!offset || offset.id !== e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId) || !stage.current) return;
    const r = stage.current.getBoundingClientRect();
    bump(i, (e.clientX - r.left) / r.width + offset.dx, (e.clientY - r.top) / r.height + offset.dy);
  };
  const key = (i: number, e: KeyboardEvent<HTMLButtonElement>) => {
    const dir = ({ ArrowRight: [1,0], ArrowLeft: [-1,0], ArrowUp: [0,-1], ArrowDown: [0,1] } as Record<string, number[] | undefined>)[e.key];
    if (!dir) return;
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    bump(i, quad[i][0] + step * dir[0] / width, quad[i][1] + step * dir[1] / height);
  };
  const unchanged = quad.every(([x,y], i) => x === FULL_QUAD[i][0] && y === FULL_QUAD[i][1]);
  return <section className="card grid gap-4 p-4" data-photo-perspective aria-busy={busy}>
    <div>
      <h2 className="font-semibold">{t("Perspective correction")}</h2>
      <p className="text-sm text-muted">{t("Match the four corners to the object. You can also use the arrow keys.")}</p>
    </div>
    <div className="grid gap-4 md:grid-cols-2">
      <div className="grid min-w-0 place-items-center p-6">
        <div ref={stage} className="relative max-w-full">
          <canvas ref={raw} className="block max-h-[50vh] max-w-full" aria-hidden />
          <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>
            <polygon points={quad.map(([x,y]) => [x*1000,y*1000].join(",")).join(" ")} fill="rgb(14 165 233 / .12)" stroke="white" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          {quad.map(([x,y], i) => <button type="button" key={i} data-photo-corner={i + 1}
            aria-label={t("Corner {n}", { n: i + 1 })}
            className="absolute z-10 grid size-11 -translate-x-1/2 -translate-y-1/2 touch-none cursor-move place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-sky-500"
            style={{ left: (100 * x) + "%", top: (100 * y) + "%", zIndex: active === i ? 20 : undefined }}
            onPointerDown={(e) => {
              const r = stage.current?.getBoundingClientRect();
              if (!r) return;
              pointer.current = { id: e.pointerId, dx: x - (e.clientX - r.left) / r.width, dy: y - (e.clientY - r.top) / r.height };
              setActive(i); e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onLostPointerCapture={(e) => { if (pointer.current?.id === e.pointerId) pointer.current = null; }}
            onPointerMove={(e) => move(i, e)} onKeyDown={(e) => key(i, e)} disabled={busy}>
            <span className="grid size-6 place-items-center rounded-full border-2 border-white bg-black text-xs font-semibold text-white">{i + 1}</span>
          </button>)}
        </div>
      </div>
      <div className="grid min-w-0 place-items-center content-center gap-2 rounded-xl border border-line p-3">
        <p className="text-sm font-medium">{t("Preview")}</p>
        {plan ? <><canvas ref={result} data-rectified-preview className="max-h-[38vh] max-w-full" aria-label={t("Preview")} /><p className="text-xs text-muted tabular" data-perspective-size>{plan.width} × {plan.height} px</p></>
          : <p role="status" className="text-sm text-muted">{t("Arrange the corners without crossing the sides.")}</p>}
      </div>
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn btn-primary min-h-11" disabled={!plan || unchanged || busy} onClick={() => { if (plan) onApply(plan); }}>{t("Apply")}</button>
      <button type="button" className="btn min-h-11" disabled={unchanged || busy} onClick={() => setQuad(FULL_QUAD)}>{t("Reset")}</button>
      <button type="button" className="btn btn-quiet min-h-11" disabled={busy} onClick={onCancel}>{t("Cancel")}</button>
    </div>
  </section>;
}
