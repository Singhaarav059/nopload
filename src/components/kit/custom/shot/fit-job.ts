// Font matching in the site's worker (lib/worker.ts, job "fit"): retype.ts's search, run off the
// page. The page hands over what only it can measure (a FitEnv) and the font files it has added
// (the served faces and the site's own), which are added here the same way.
//
// "probe": a few lines drawn in each candidate font, as fingerprints. The page draws the same and
// sends lines here to be matched only when every fingerprint agrees: then what's matched here is
// exactly what the page will draw.
import type { FaceSource } from "@/lib/kit/lib/fonts";
import { fitLine, type FitEnv } from "./retype";
import { setFont } from "./text";

export type Draw = { family: string; weight: number; size: number; italic: boolean; legible: boolean };
export type FitAsk = { sources: FaceSource[]; text: string } & (
  | { op: "probe"; draws: Draw[] }
  | { op: "fit"; cover: Float32Array; w: number; h: number; opts: { top: number; base: number; ink?: string; faces?: [string, string][] }; env: FitEnv }
);
export type FitJob = FitAsk & { id: number };

// A drawing of `text` in one font, as a number (FNV-1a of its pixels' coverage).
export function print(d: Draw, text: string): number {
  const c = new OffscreenCanvas(Math.ceil(d.size * ([...text].length * 0.75 + 2)), Math.ceil(d.size * 2)), g = c.getContext("2d", { willReadFrequently: true })!;
  setFont(g, { family: d.family, weight: d.weight, size: d.size, italic: d.italic, ls: 0, legible: d.legible, dpr: 1 });
  g.fillText(text, 4, Math.round(d.size * 1.4));
  const a = g.getImageData(0, 0, c.width, c.height).data;
  let h = 2166136261;
  for (let i = 3; i < a.length; i += 4) { h ^= a[i]; h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const added = new Set<string>();
async function addFonts(sources: FaceSource[], text: string) {
  const fonts = (self as unknown as { fonts: FontFaceSet }).fonts;
  const wanted = new Set<string>();
  for (const f of sources) {
    const key = `${f.family}|${f.src}|${f.desc.weight}|${f.desc.style}|${f.desc.unicodeRange}`;
    if (!added.has(key)) { added.add(key); fonts.add(new FontFace(f.family, f.src, f.desc)); }
    // (A variable font's weight is a range, "100 900": loaded at each end, as a font string takes one.)
    const style = String(f.desc.style ?? "normal").split(" ")[0];
    for (const wt of String(f.desc.weight ?? 400).split(/\s+/)) wanted.add(`${style} ${wt} 40px "${f.family}"`);
  }
  // Loaded for this text (each face covers some characters: only those needed come).
  await Promise.all([...wanted].map((w) => fonts.load(w, text || "A").catch(() => [])));
}

export async function handle(j: FitJob) {
  const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
  try {
    await addFonts(j.sources, j.text);
    if (j.op === "probe") post({ id: j.id, out: j.draws.map((d) => print(d, j.text)) });
    else post({ id: j.id, out: await fitLine(j.cover, j.w, j.h, j.text, j.opts, j.env) });
  } catch (e) {
    post({ id: j.id, error: e instanceof Error ? e.message : String(e) });
  }
}
