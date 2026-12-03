// The crop rectangle, the same for Crop Image's run and for the box drawn over the
// photo: the area (x, y, w, h in percent of the picture), and when a shape is chosen,
// the largest box of that shape inside the area, placed by the anchor.
export type CropOpts = { ratio?: unknown; anchor?: unknown; x?: unknown; y?: unknown; w?: unknown; h?: unknown };

export const shapeOf = (v: unknown): number | null => {
  const m = String(v ?? "").match(/^\s*(\d+(?:\.\d+)?)\s*[:x×/]\s*(\d+(?:\.\d+)?)\s*$/);
  return m && +m[1] > 0 && +m[2] > 0 ? +m[1] / +m[2] : null;
};

export function cropRect(W: number, H: number, o: CropOpts) {
  const pct = (v: unknown, d: number) => (Number.isFinite(+(v as number)) ? Math.min(100, Math.max(0, +(v as number))) : d);
  const ax = (W * pct(o.x, 0)) / 100, ay = (H * pct(o.y, 0)) / 100;
  const aw = Math.max(1, Math.min(W - ax, (W * pct(o.w, 100)) / 100)), ah = Math.max(1, Math.min(H - ay, (H * pct(o.h, 100)) / 100));
  const r = o.ratio === "free" ? null : shapeOf(o.ratio);
  if (!r) return { x: ax, y: ay, w: aw, h: ah };
  let w = aw, h = ah;
  if (aw / ah > r) w = ah * r; else h = aw / r;
  const a = String(o.anchor ?? "c");
  const x = a.includes("l") ? ax : a.includes("r") ? ax + aw - w : ax + (aw - w) / 2;
  const y = a.startsWith("t") ? ay : a.startsWith("b") ? ay + ah - h : ay + (ah - h) / 2;
  return { x, y, w, h };
}
