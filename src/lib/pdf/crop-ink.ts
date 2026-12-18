// Work in visual top-left page fractions so a shared crop is usable across
// sizes and rotations without losing any of the detected ink.
import type { FracRect } from "./edit";

export function cropInkBounds(pixels: Uint8ClampedArray, width: number, height: number): FracRect | null {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const at = (y * width + x) * 4;
    if (pixels[at] + pixels[at + 1] + pixels[at + 2] >= 720) continue;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y);
    x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (x1 < 0 || y1 < 0) return null;
  const pad = 0.015;
  const x = Math.max(0, x0 / width - pad), y = Math.max(0, y0 / height - pad);
  const right = Math.min(1, (x1 + 1) / width + pad), bottom = Math.min(1, (y1 + 1) / height + pad);
  return { x, y, w: right - x, h: bottom - y };
}

export function enclosingCrop(a: FracRect, b: FracRect): FracRect {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
