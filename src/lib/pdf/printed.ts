// Reads what each page prints, for "Put in printed order" on the page board:
// the lines at its top and bottom (text layer; Tesseract for scans, English
// digits only) and how far the page must turn to stand upright.
// The sorting itself is pageorder.ts.

import { docFor } from "./thumbs";
import { pageText } from "./text";
import type { Reading } from "./pageorder";

const HAS_TEXT = 5;

// Reads the pages (file index, page index) in the given order.
export async function readPrinted(
  files: File[],
  pages: { file: number; page: number }[],
  progress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<Reading[]> {
  const out: (Reading | null)[] = pages.map(() => null);
  const scans: number[] = [];
  const done = (i: number) => progress?.(i + 1, pages.length);
  for (let i = 0; i < pages.length; i++) {
    signal?.throwIfAborted();
    const doc = await docFor(files[pages[i].file]);
    const page = await doc.getPage(pages[i].page + 1);
    const t = await pageText(page, { upright: true });
    const chars = t.lines.reduce((n, l) => n + l.text.trim().length, 0);
    if (chars >= HAS_TEXT) {
      out[i] = {
        lines: t.lines.map((l) => ({ text: l.text, top: l.y / t.height, bottom: (l.y + l.size) / t.height })),
        turn: ((((t.rotation ?? page.rotate) - page.rotate) % 360) + 360) % 360,
      };
      done(i);
    } else scans.push(i);
    page.cleanup();
  }
  if (scans.length) await readScans(files, pages, scans, out, (k) => progress?.(pages.length - scans.length + k, pages.length), signal);
  return out.map((r) => r ?? { lines: [] });
}

// Pages that are pictures of text: Tesseract reads each at about 1,500 pixels
// tall and says which way up it is.
async function readScans(
  files: File[],
  pages: { file: number; page: number }[],
  which: number[],
  out: (Reading | null)[],
  progress: (k: number) => void,
  signal?: AbortSignal,
) {
  const { engine, readPage } = await import("./ocr");
  const { renderPage } = await import("./common");
  const { grayOf } = await import("./ocrprep");
  const { recognise, stop } = await engine.create("eng", 1, signal);
  try {
    for (let k = 0; k < which.length; k++) {
      signal?.throwIfAborted();
      const i = which[k];
      const doc = await docFor(files[pages[i].file]);
      const page = await doc.getPage(pages[i].page + 1);
      const base = page.getViewport({ scale: 1 });
      const canvas = await renderPage(page, 1500 / Math.max(base.width, base.height), "#ffffff", { signal });
      const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      const [w, h] = [canvas.width, canvas.height];
      canvas.width = canvas.height = 0;
      const read = await readPage(recognise, grayOf(data));
      // The clockwise quarter turns that make it upright; each word's corners
      // are in the picture as drawn, so turn them the same way.
      const turns = read.turns % 4;
      const upright = (x: number, y: number): [number, number] => {
        const [nx, ny] = [x / w, y / h];
        return turns === 1 ? [1 - ny, nx] : turns === 2 ? [1 - nx, 1 - ny] : turns === 3 ? [ny, 1 - nx] : [nx, ny];
      };
      const lines = new Map<number, { words: { text: string; x: number }[]; top: number; bottom: number }>();
      for (const word of read.words) {
        const pts = word.corners.map(([x, y]) => upright(x, y));
        const ys = pts.map((p) => p[1]);
        const l = lines.get(word.line) ?? { words: [], top: 1, bottom: 0 };
        l.words.push({ text: word.text, x: pts[0][0] });
        l.top = Math.min(l.top, ...ys);
        l.bottom = Math.max(l.bottom, ...ys);
        lines.set(word.line, l);
      }
      out[i] = {
        lines: [...lines.values()].map((l) => ({ text: l.words.sort((a, b) => a.x - b.x).map((x) => x.text).join(" "), top: l.top, bottom: l.bottom })),
        turn: turns * 90,
      };
      page.cleanup();
      progress(k + 1);
    }
  } finally {
    await stop();
  }
}
