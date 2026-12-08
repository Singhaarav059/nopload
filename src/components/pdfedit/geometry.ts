// Page space (PDF points, y up, before /Rotate) to the page's box on screen (CSS px), as pdf.js draws it.
import type { Pt, Quad } from "@/lib/pdf/edit/types";

export type View = { box: [number, number, number, number]; rotate: number; scale: number };

export const sizeOf = (v: View) => {
  const w = (v.box[2] - v.box[0]) * v.scale, h = (v.box[3] - v.box[1]) * v.scale;
  return v.rotate % 180 ? { w: h, h: w } : { w, h };
};

export function toScreen(v: View, p: Pt): Pt {
  const [x0, y0, x1, y1] = v.box, s = v.scale, [x, y] = p;
  switch (v.rotate) {
    case 90: return [(y - y0) * s, (x - x0) * s];
    case 180: return [(x1 - x) * s, (y - y0) * s];
    case 270: return [(y1 - y) * s, (x1 - x) * s];
    default: return [(x - x0) * s, (y1 - y) * s];
  }
}

export function toPage(v: View, p: Pt): Pt {
  const [x0, y0, x1, y1] = v.box, s = v.scale, [X, Y] = p;
  switch (v.rotate) {
    case 90: return [x0 + Y / s, y0 + X / s];
    case 180: return [x1 - X / s, y0 + Y / s];
    case 270: return [x1 - Y / s, y1 - X / s];
    default: return [x0 + X / s, y1 - Y / s];
  }
}

// A quad's screen rectangle (axis-aligned) and its turn (degrees, for rotated text).
export function rectOf(v: View, q: Quad) {
  const pts = q.map((p) => toScreen(v, p));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

// A quad as a turned box: its bottom-left corner on screen, width, height and angle.
export function boxOf(v: View, q: Quad) {
  const [a, b, , d] = q.map((p) => toScreen(v, p));
  const w = Math.hypot(b[0] - a[0], b[1] - a[1]), h = Math.hypot(d[0] - a[0], d[1] - a[1]);
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return { left: d[0], top: d[1], w, h, angle };
}

// Screen distance to page distance, as a vector (dx, dy on screen -> page space delta).
export function deltaToPage(v: View, dx: number, dy: number): Pt {
  const a = toPage(v, [0, 0]), b = toPage(v, [dx, dy]);
  return [b[0] - a[0], b[1] - a[1]];
}
