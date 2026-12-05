// Screenshot contrast audit: for each line of text found in a picture (boxes
// come from OCR), take the background as the colour most of the box has and
// the text colour as the pixels furthest from it, then apply the WCAG ratio.
// Pure pixel maths here; the OCR and drawing live in the tool.
import { type RGB, wcag, fixContrast, hex } from "./color";

export type Box = { x: number; y: number; w: number; h: number };
export type Pixels = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };
export type Measured = { fg: RGB; bg: RGB; ratio: number; ink: number };

const rgb = (r: number, g: number, b: number): RGB => ({ r, g, b, a: 1 });

/** Background and text colour inside a box, or null when the box holds one flat colour (no text to measure). */
export function measureBox(img: Pixels, box: Box): Measured | null {
  const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y)), x1 = Math.min(img.width, Math.ceil(box.x + box.w)), y1 = Math.min(img.height, Math.ceil(box.y + box.h));
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  // The background is the commonest colour (5 bits a channel), averaged exactly.
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  const px: number[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * img.width + x) * 4, r = img.data[i], g = img.data[i + 1], b = img.data[i + 2];
    if (img.data[i + 3] < 128) continue;
    const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3), s = bins.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    s.n++; s.r += r; s.g += g; s.b += b; bins.set(k, s);
    px.push(r, g, b);
  }
  if (!bins.size) return null;
  let top = { n: 0, r: 0, g: 0, b: 0 };
  for (const s of bins.values()) if (s.n > top.n) top = s;
  const bg = rgb(top.r / top.n, top.g / top.n, top.b / top.n), n = px.length / 3;
  // Text: the mean of the farthest 8% of pixels from the background (the middle of strokes, not the soft edges).
  const dist = (i: number) => { const dr = px[i] - bg.r, dg = px[i + 1] - bg.g, db = px[i + 2] - bg.b; return dr * dr + dg * dg + db * db; };
  const idx = Array.from({ length: n }, (_, i) => i * 3).sort((a, b) => dist(b) - dist(a));
  const take = Math.max(1, Math.round(n * 0.08)), far = idx.slice(0, take);
  if (dist(far[0]) < 30 * 30) return null;
  let r = 0, g = 0, b = 0;
  for (const i of far) { r += px[i]; g += px[i + 1]; b += px[i + 2]; }
  const fg = rgb(r / take, g / take, b / take);
  return { fg, bg, ratio: wcag(fg, bg), ink: far.length / n };
}

export type Line = { text: string; box: Box };
export type Finding = { text: string; box: Box; fg: string; bg: string; ratio: number; need: number; pass: boolean; fix: string };

/** Checks every line. A line counts as large text from `largeFrom` px tall (its box), which needs 3:1 instead of 4.5:1. */
export function audit(img: Pixels, lines: Line[], largeFrom = 36): Finding[] {
  const out: Finding[] = [];
  for (const l of lines) {
    const m = measureBox(img, l.box);
    if (!m) continue;
    const need = l.box.h >= largeFrom ? 3 : 4.5, pass = m.ratio >= need;
    const fix = pass ? null : fixContrast(m.fg, m.bg, need);
    out.push({ text: l.text, box: l.box, fg: hex(m.fg, false), bg: hex(m.bg, false), ratio: m.ratio, need, pass, fix: fix ? hex(fix, false) : "" });
  }
  return out;
}
