// Finding a picture's lines of text (textfind.ts) off the page, for textread.ts: one job, then done.
import { findLines, lineImages, cutTurned, cutArc, arcsOf, type Cluster, type LineBox } from "./textfind";

// Each line with its pictures for the reader (small print has three).
export type Circle = { cx: number; cy: number; R: number; boxes: Cluster["boxes"] };
export type Cut = { lines: LineBox[]; images: ReturnType<typeof lineImages>[]; clusters: Cluster[]; arcs?: Circle[] };
// Text running at an angle, to be turned upright and cut out (none: the picture's upright lines).
export type Turn = { angle: number; boxes: Cluster["boxes"]; arc?: { cx: number; cy: number; R: number } };
export type CutJob = { rgba: Uint8ClampedArray; W: number; H: number; turns?: Turn[] };

export function cut({ rgba, W, H, turns }: CutJob): Cut[] {
  if (turns) return turns.map((t) => ({ ...(t.arc ? cutArc(rgba, W, H, t.arc.cx, t.arc.cy, t.arc.R, t.boxes) : cutTurned(rgba, W, H, t.angle, t.boxes)), clusters: [] }));
  const f = findLines(rgba, W, H, true);
  // Text on circles, at each look; one of two that share most of their letters (the same arc
  // seen at two looks).
  const arcs: Circle[] = [];
  for (const a of f.looks.flatMap((c) => arcsOf(c)).sort((p, q) => q.boxes.length - p.boxes.length)) {
    const box = (c: Circle) => [Math.min(...c.boxes.map((b) => b[0])), Math.min(...c.boxes.map((b) => b[1])), Math.max(...c.boxes.map((b) => b[2])), Math.max(...c.boxes.map((b) => b[3]))];
    const A = box(a);
    if (arcs.some((o) => { const B = box(o), ix = Math.min(A[2], B[2]) - Math.max(A[0], B[0]), iy = Math.min(A[3], B[3]) - Math.max(A[1], B[1]); return ix > 0 && iy > 0 && ix * iy > 0.6 * Math.min((A[2] - A[0]) * (A[3] - A[1]), (B[2] - B[0]) * (B[3] - B[1])) && Math.abs(Math.abs(o.R) - Math.abs(a.R)) < 0.3 * Math.abs(o.R); })) continue;
    arcs.push(a);
    if (arcs.length === 6) break;
  }
  return [{ lines: f.lines, images: f.lines.map((l) => lineImages(f, l)), clusters: f.clusters, arcs }];
}

export function handle(data: CutJob) {
  try {
    const cuts = cut(data);
    (self as unknown as Worker).postMessage(cuts, cuts.flatMap((c) => c.images.flat().map((i) => i.data.buffer as ArrayBuffer)));
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) });
  }
}
