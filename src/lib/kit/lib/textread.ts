// Reading a picture's text a line at a time: the lines are found and cut out off the page
// (textfind.ts in textfind-worker.ts: a 4K screenshot takes a second or two, and the editor
// stays live meanwhile), then Tesseract reads each one.
import { findLines, lineImage, type LineBox } from "./textfind";

export type LineImage = ReturnType<typeof lineImage>;
export type Cut = { lines: LineBox[]; images: LineImage[] };

const here = (rgba: Uint8ClampedArray, W: number, H: number): Cut => { const f = findLines(rgba, W, H); return { lines: f.lines, images: f.lines.map((l) => lineImage(f, l)) }; };

// One worker per picture: stopping is ending it, and its memory goes with it. Where a worker
// can't start, the same work is done here.
function cutLines(rgba: Uint8ClampedArray, W: number, H: number, signal?: AbortSignal): Promise<Cut> {
  signal?.throwIfAborted();
  if (typeof Worker === "undefined") return Promise.resolve(here(rgba, W, H));
  return new Promise((resolve, reject) => {
    let wk: Worker;
    try { wk = new Worker(new URL("../../worker.ts", import.meta.url), { type: "module" }); } catch { resolve(here(rgba, W, H)); return; }
    const end = () => { wk.terminate(); signal?.removeEventListener("abort", stop); };
    const stop = () => { end(); reject(signal!.reason); };
    const fallBack = () => { end(); try { resolve(here(rgba, W, H)); } catch (e) { reject(e); } };
    signal?.addEventListener("abort", stop);
    wk.onmessage = ({ data }: MessageEvent<Cut | { error: string }>) => { if ("error" in data) fallBack(); else { end(); resolve(data); } };
    wk.onerror = fallBack;
    // Copied, not handed over: the caller goes on to match colours from the same pixels.
    wk.postMessage({ job: "lines", rgba, W, H });
  });
}

// Tesseract, one line at a time (page segmentation 7); a line it can't make out or isn't sure
// of is read again as raw text (13), which short words alone (a button's "OK") often need.
const LINE = { tessedit_pageseg_mode: "7", preserve_interword_spaces: "1", user_defined_dpi: "300" };
const RAW = { ...LINE, tessedit_pageseg_mode: "13" };
type Read = { text: string; conf: number };
type Page = { confidence: number; blocks: { paragraphs: { lines: { words: { text: string }[] }[] }[] }[] | null };
function textOf(page: Page): Read {
  const words = (page.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words.map((w) => w.text))));
  // Stray marks the reader sometimes adds at the ends (a quote for a chip's edge, a bar for a border).
  const text = words.join(" ").replace(/\s+/g, " ").trim().replace(/^[‘’'`|_~»«]+(?=[\p{L}\p{N}])/u, "").replace(/(?<=[\p{L}\p{N}])[‘’`|_~]+$/u, "");
  return { text, conf: page.confidence };
}
// Something worth offering: letters or figures, read with some confidence (more for a letter or two alone).
const meaningful = (r: Read) => /[\p{L}\p{N}]/u.test(r.text) && r.conf >= (r.text.replace(/\s/g, "").length <= 2 ? 60 : 35);

export type LineRead = { line: LineBox; text: string; conf: number };

export async function readEachLine(rgba: Uint8ClampedArray, W: number, H: number, lang: string, signal?: AbortSignal): Promise<LineRead[]> {
  const found = await cutLines(rgba, W, H, signal);
  if (!found.lines.length) return [];
  const { engine } = await import("@/lib/pdf/ocr");
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2;
  const n = Math.max(1, Math.min(3, cores - 1, Math.ceil(found.lines.length / 6)));
  const { images } = found;
  const reader = await engine.create(lang, n, signal, LINE);
  let raw: Awaited<ReturnType<typeof engine.create>> | null = null;
  let reads: Read[];
  try {
    reads = await Promise.all(images.map(async (g) => textOf(await reader.recognise(g))));
    const again = reads.map((r, i) => (!meaningful(r) || r.conf < 70 ? i : -1)).filter((i) => i >= 0);
    if (again.length && !signal?.aborted) {
      raw = await engine.create(lang, 1, signal, RAW);
      for (const i of again) {
        const r = textOf(await raw.recognise(images[i]));
        if (meaningful(r) && (!meaningful(reads[i]) || r.conf > reads[i].conf + 5)) reads[i] = r;
      }
    }
  } finally {
    await reader.stop();
    await raw?.stop();
  }
  signal?.throwIfAborted();
  return found.lines.map((line, i) => ({ line, ...reads[i] })).filter((r) => meaningful(r));
}
