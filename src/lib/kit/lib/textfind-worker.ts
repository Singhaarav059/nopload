// Finding a picture's lines of text (textfind.ts) off the page, for textread.ts: one job, then done.
import { findLines, lineImages, cutTurned, type Cluster, type LineBox } from "./textfind";

// Each line with its pictures for the reader (small print has three).
export type Cut = { lines: LineBox[]; images: ReturnType<typeof lineImages>[]; clusters: Cluster[] };
// Text running at an angle, to be turned upright and cut out (none: the picture's upright lines).
export type Turn = { angle: number; boxes: Cluster["boxes"] };
export type CutJob = { rgba: Uint8ClampedArray; W: number; H: number; turns?: Turn[] };

export function cut({ rgba, W, H, turns }: CutJob): Cut[] {
  if (turns) return turns.map((t) => ({ ...cutTurned(rgba, W, H, t.angle, t.boxes), clusters: [] }));
  const f = findLines(rgba, W, H);
  return [{ lines: f.lines, images: f.lines.map((l) => lineImages(f, l)), clusters: f.clusters }];
}

export function handle(data: CutJob) {
  try {
    const cuts = cut(data);
    (self as unknown as Worker).postMessage(cuts, cuts.flatMap((c) => c.images.flat().map((i) => i.data.buffer as ArrayBuffer)));
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) });
  }
}
