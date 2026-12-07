// Finding a picture's lines of text (textfind.ts) off the page, for textread.ts: one picture, then done.
import { findLines, lineImage } from "./textfind";

export function handle(data: { rgba: Uint8ClampedArray; W: number; H: number }) {
  try {
    const f = findLines(data.rgba, data.W, data.H);
    const images = f.lines.map((l) => lineImage(f, l));
    (self as unknown as Worker).postMessage({ lines: f.lines, images }, images.map((i) => i.data.buffer as ArrayBuffer));
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) });
  }
}
