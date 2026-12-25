// Where objects are: bounds (what a redraw must cover), hit testing, handles and the curve of a
// bent line, all in the picture's pixels.
import type { Doc, LineO, Obj, Pt, Rect, TextO } from "./doc";
import { layout, textBox, unbend } from "./text";

export const union = (a: Rect | null, b: Rect | null): Rect | null => {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
export const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const grow = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });
export const norm = (r: Rect): Rect => ({ x: Math.min(r.x, r.x + r.w), y: Math.min(r.y, r.y + r.h), w: Math.abs(r.w), h: Math.abs(r.h) });
export const inRect = (r: Rect, x: number, y: number, m = 0) => x >= r.x - m && x <= r.x + r.w + m && y >= r.y - m && y <= r.y + r.h + m;

// A rectangle turned about its middle: the box round it.
function turned(r: Rect, deg: number): Rect {
  if (!deg) return r;
  const a = (deg * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const w = r.w * c + r.h * s, h = r.w * s + r.h * c;
  return { x: r.x + r.w / 2 - w / 2, y: r.y + r.h / 2 - h / 2, w, h };
}

// The quadratic's control point for a curve that passes through c at its middle.
export const ctrl = (o: LineO): Pt => (o.c ? [2 * o.c[0] - (o.a[0] + o.b[0]) / 2, 2 * o.c[1] - (o.a[1] + o.b[1]) / 2] : [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2]);
export function along(o: LineO, t: number): Pt {
  const q = ctrl(o), u = 1 - t;
  return [u * u * o.a[0] + 2 * u * t * q[0] + t * t * o.b[0], u * u * o.a[1] + 2 * u * t * q[1] + t * t * o.b[1]];
}

// The object's own frame (before turning) for objects that have one.
export function frameOf(o: Obj): Rect | null {
  switch (o.kind) {
    case "text": return textBox(o);
    case "step": return { x: o.x - o.r, y: o.y - o.r, w: 2 * o.r, h: 2 * o.r };
    case "lens": return { x: o.x - o.r, y: o.y - o.r, w: 2 * o.r, h: 2 * o.r };
    case "sticker": return { x: o.x - o.size / 2, y: o.y - o.size / 2, w: o.size, h: o.size };
    case "line": case "arrow": case "pen": case "marker": return null;
    default: return { x: o.x, y: o.y, w: o.w, h: o.h };
  }
}
export const rotOf = (o: Obj) => (o.kind === "text" || o.kind === "image" || o.kind === "rect" || o.kind === "ellipse" || o.kind === "sticker" ? o.rot : 0);

// Everything an object paints, with room for strokes, heads, shadows and soft edges.
export function bounds(o: Obj, d: Doc): Rect {
  switch (o.kind) {
    case "line": case "arrow": {
      const pts = [o.a, o.b, ...(o.c ? [0.25, 0.5, 0.75].map((t) => along(o, t)) : [])];
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const m = o.sw * (o.kind === "arrow" ? 4 : 1) + 4;
      return grow({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }, m);
    }
    case "pen": case "marker": {
      const xs = o.pts.map((p) => p[0]), ys = o.pts.map((p) => p[1]);
      return grow({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }, o.sw / 2 + 3);
    }
    case "spot": return { x: 0, y: 0, w: d.w, h: d.h };
    case "lens": return grow(frameOf(o)!, 10);
    case "step": return grow(frameOf(o)!, 6);
    case "blur": return grow({ x: o.x, y: o.y, w: o.w, h: o.h }, 2);
    case "text": return union(grow(turned(frameOf(o)!, o.rot), Math.ceil(o.size * 0.3) + 4), o.under ? grow(o.under, 1) : null)!;
    case "rect": case "ellipse": return grow(turned(frameOf(o)!, o.rot), o.sw + 3);
    default: return grow(turned(frameOf(o)!, rotOf(o)), 3);
  }
}

// What a redraw of an object must also take in: blur and the magnifier read what's under them.
export function reads(o: Obj): Rect | null {
  if (o.kind === "blur") return grow(o, o.amt * 3 + 4);
  if (o.kind === "lens") { const r = o.r / o.zoom + 4; return { x: o.sx - r, y: o.sy - r, w: 2 * r, h: 2 * r }; }
  return null;
}

const segDist = (p: Pt, a: Pt, b: Pt) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
// A point in the object's own (unturned) frame.
export function local(o: Obj, x: number, y: number): Pt {
  const f = frameOf(o), r = rotOf(o);
  if (!f || !r) return [x, y];
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2, a = (-r * Math.PI) / 180;
  return [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)];
}

// Whether (x, y) picks the object; `tol` in picture pixels.
export function hit(o: Obj, x: number, y: number, tol: number): boolean {
  if (o.hidden) return false;
  switch (o.kind) {
    case "patch": return false;
    case "line": case "arrow": {
      let prev = o.a;
      for (let i = 1; i <= 16; i++) { const p = along(o, i / 16); if (segDist([x, y], prev, p) <= o.sw / 2 + tol) return true; prev = p; }
      return false;
    }
    case "pen": case "marker": {
      for (let i = 1; i < o.pts.length; i++) if (segDist([x, y], o.pts[i - 1], o.pts[i]) <= o.sw / 2 + tol) return true;
      return o.pts.length === 1 && Math.hypot(x - o.pts[0][0], y - o.pts[0][1]) <= o.sw / 2 + tol;
    }
    case "step": case "lens": return Math.hypot(x - o.x, y - o.y) <= o.r + tol;
    case "spot": return inRect(o, x, y, tol) && !inRect(o, x, y, -tol * 2);
    case "ellipse": {
      const [u, v] = local(o, x, y), rx = o.w / 2, ry = o.h / 2, cx = o.x + rx, cy = o.y + ry;
      const k = ((u - cx) / (rx + tol)) ** 2 + ((v - cy) / (ry + tol)) ** 2;
      if (o.fill) return k <= 1;
      const inner = ((u - cx) / Math.max(1, rx - o.sw - tol)) ** 2 + ((v - cy) / Math.max(1, ry - o.sw - tol)) ** 2;
      return k <= 1 && inner >= 1;
    }
    case "rect": {
      const [u, v] = local(o, x, y);
      if (!inRect(o, u, v, tol)) return false;
      return !!o.fill || !inRect(o, u, v, -(o.sw / 2 + tol));
    }
    case "text": {
      if (o.orig !== undefined && o.text === o.orig) return false;
      return textHit(o, x, y, tol);
    }
    default: { const [u, v] = local(o, x, y); return inRect(frameOf(o)!, u, v, tol); }
  }
}

export function textHit(o: TextO, x: number, y: number, tolerance: number): boolean {
  if (!o.arc) return inRect(textBox(o), ...local(o, x, y), tolerance);
  const L = layout(o);
  const [u, v] = unbend(o, x, y, L);
  return inRect({ ...L.box, x: L.box.x + o.x, y: L.box.y + o.y }, u, v, Math.min(tolerance, o.size / 4));
}

// The handles of a selected object, in picture pixels: name → point.
export function handles(o: Obj): Record<string, Pt> {
  if (o.kind === "line" || o.kind === "arrow") return { a: o.a, b: o.b, c: o.c ?? along(o, 0.5) };
  if (o.kind === "pen" || o.kind === "marker" || o.kind === "patch") return {};
  if (o.kind === "step") return {};
  if (o.kind === "lens") return { r: [o.x + o.r * 0.7071, o.y + o.r * 0.7071], src: [o.sx, o.sy] };
  const f = frameOf(o)!, r = rotOf(o);
  const pts: Record<string, Pt> = o.kind === "text" || o.kind === "sticker"
    ? { e: [f.x + f.w, f.y + f.h / 2], se: [f.x + f.w, f.y + f.h] }
    : { nw: [f.x, f.y], n: [f.x + f.w / 2, f.y], ne: [f.x + f.w, f.y], e: [f.x + f.w, f.y + f.h / 2], se: [f.x + f.w, f.y + f.h], s: [f.x + f.w / 2, f.y + f.h], sw: [f.x, f.y + f.h], w: [f.x, f.y + f.h / 2] };
  if (o.kind !== "blur" && o.kind !== "spot") pts.rot = [f.x + f.w / 2, f.y - 24];
  if (!r) return pts;
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2, a = (r * Math.PI) / 180;
  return Object.fromEntries(Object.entries(pts).map(([k, [x, y]]) => [k, [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)] as Pt]));
}

// The first line's text width, for a caret at the end (used by the panel's live size readout).
export const textWidth = (o: Obj) => (o.kind === "text" ? layout(o).width : 0);
