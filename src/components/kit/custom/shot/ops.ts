// Whole-picture changes: turning, flipping and resizing. The picture's own changes (patches,
// the background under retyped lines) are baked into a new picture; everything drawn on it
// (text, shapes, arrows, moved parts) stays editable and is carried across.
import { asset, keep } from "./assets";
import type { Doc, Obj, Pt, Rect } from "./doc";
import { frameOf } from "./geom";
import { draws, drawObj } from "./render";

type Map2 = (x: number, y: number) => Pt;

// The picture with its own changes, as one bitmap.
function baked(d: Doc): OffscreenCanvas {
  const c = new OffscreenCanvas(d.w, d.h), g = c.getContext("2d")!;
  g.drawImage(asset(d.base), 0, 0);
  for (const o of d.objects) {
    if (o.kind === "patch") drawObj(g, c, o, d);
    else if (o.kind === "text" && o.under && draws(o)) g.drawImage(asset(o.under.asset), o.under.x, o.under.y);
  }
  return c;
}

function carry(d: Doc, m: Map2, turn: number, mirror: boolean, k: number): Obj[] {
  const out: Obj[] = [];
  const centre = (f: Rect) => m(f.x + f.w / 2, f.y + f.h / 2);
  for (const o of d.objects) {
    if (o.kind === "patch") continue;
    if (o.kind === "text" && o.orig !== undefined) {
      // Unchanged retypes drew nothing: the picture has those words. Changed ones become text.
      if (!draws(o)) continue;
    }
    switch (o.kind) {
      case "line": case "arrow": out.push({ ...o, a: m(...o.a), b: m(...o.b), c: o.c && m(...o.c), sw: o.sw * k }); break;
      case "pen": case "marker": out.push({ ...o, pts: o.pts.map((p) => m(...p)), sw: o.sw * k }); break;
      case "step": { const [x, y] = m(o.x, o.y); out.push({ ...o, x, y, r: o.r * k }); break; }
      case "lens": { const [x, y] = m(o.x, o.y), [sx, sy] = m(o.sx, o.sy); out.push({ ...o, x, y, sx, sy, r: o.r * k }); break; }
      case "sticker": { const [x, y] = m(o.x, o.y); out.push({ ...o, x, y, size: o.size * k, rot: norm(mirror ? -o.rot : o.rot + turn) }); break; }
      case "text": {
        const f = frameOf(o)!, [cx, cy] = centre(f);
        const t = { ...o, size: o.size * k, ls: o.ls * k, pad: o.pad * k, w: o.w * k, orig: undefined, under: undefined, rot: norm(mirror ? -o.rot : o.rot + turn) };
        // The origin sits where it was relative to the box's middle.
        const nf = frameOf(t)!, ox = t.x - (nf.x + nf.w / 2), oy = t.y - (nf.y + nf.h / 2);
        out.push({ ...t, x: cx + ox, y: cy + oy });
        break;
      }
      case "blur": case "spot": {
        // Upright boxes: their corners carried.
        const [ax, ay] = m(o.x, o.y), [bx, by] = m(o.x + o.w, o.y + o.h);
        const box = { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
        out.push(o.kind === "blur" ? { ...o, ...box, amt: Math.max(2, o.amt * k) } : { ...o, ...box });
        break;
      }
      default: {
        // Boxes that turn (images, rectangles, ellipses): the middle carried, the turn added.
        const f = frameOf(o)!, [cx, cy] = centre(f), w = f.w * k, h = f.h * k;
        const n = { ...o, x: cx - w / 2, y: cy - h / 2, w, h, rot: norm(mirror ? -o.rot : o.rot + turn) } as Obj;
        if (n.kind === "image" && mirror) n.flip = !n.flip;
        if ((n.kind === "rect" || n.kind === "ellipse") && k !== 1) { n.sw *= k; n.radius *= k; }
        out.push(n);
      }
    }
  }
  return out;
}
const norm = (deg: number) => ((deg % 360) + 360) % 360;

export function turnDoc(d: Doc, dir: 1 | -1): Doc {
  const src = baked(d), W = d.w, H = d.h, c = new OffscreenCanvas(H, W), g = c.getContext("2d")!;
  g.translate(H / 2, W / 2); g.rotate((dir * Math.PI) / 2); g.drawImage(src, -W / 2, -H / 2);
  const m: Map2 = dir === 1 ? (x, y) => [H - y, x] : (x, y) => [y, W - x];
  const crop = d.crop && (() => { const [ax, ay] = m(d.crop.x, d.crop.y), [bx, by] = m(d.crop.x + d.crop.w, d.crop.y + d.crop.h); return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) }; })();
  // (Protection is let go: the turned picture has its protected pixels baked in.)
  return { ...d, w: H, h: W, base: keep(c), objects: carry(d, m, dir * 90, false, 1), crop, protect: undefined };
}
export function flipDoc(d: Doc, horizontal: boolean): Doc {
  const src = baked(d), W = d.w, H = d.h, c = new OffscreenCanvas(W, H), g = c.getContext("2d")!;
  g.translate(horizontal ? W : 0, horizontal ? 0 : H); g.scale(horizontal ? -1 : 1, horizontal ? 1 : -1); g.drawImage(src, 0, 0);
  const m: Map2 = horizontal ? (x, y) => [W - x, y] : (x, y) => [x, H - y];
  // Everything mirrored keeps reading the right way up; a moved part is mirrored with the picture
  // (a vertical mirror is a horizontal one turned half round).
  const objs = carry(d, m, 0, true, 1);
  const crop = d.crop && (horizontal ? { ...d.crop, x: W - d.crop.x - d.crop.w } : { ...d.crop, y: H - d.crop.y - d.crop.h });
  return { ...d, base: keep(c), objects: horizontal ? objs : objs.map((o) => (o.kind === "image" ? { ...o, rot: norm(o.rot + 180) } : o)), crop, protect: undefined };
}
export function resizeDoc(d: Doc, w: number, h: number): Doc {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  const src = baked(d), c = new OffscreenCanvas(w, h), g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(src, 0, 0, w, h);
  const fx = w / d.w, fy = h / d.h, k = Math.sqrt(fx * fy);
  const crop = d.crop && { x: d.crop.x * fx, y: d.crop.y * fy, w: d.crop.w * fx, h: d.crop.h * fy };
  return { ...d, w, h, base: keep(c), objects: carry(d, (x, y) => [x * fx, y * fy], 0, false, k), crop, protect: undefined };
}
