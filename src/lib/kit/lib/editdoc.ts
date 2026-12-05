// The image editor's document and the changes to the whole picture (turn, flip, crop,
// resize, canvas size, straighten, background), carrying every layer along.
import { canvas, ctx, draw, resample, type Cv } from "./img";
import { fit, isLine, turns, type Box, type Hole, type Layer, type Pts } from "./layers";
import { NO_ADJ, type Adj } from "./filters";

// The background taken away (on-device AI or a colour): `mask` is the subject (alpha, the
// picture's size); behind it: nothing, a colour, the picture blurred, or another picture.
export type Cut = { mask: Cv; mode: "clear" | "color" | "blur" | "image"; color: string; blur: number; img?: Cv };
export type Doc = { base: Cv; layers: Layer[]; adj: Adj; cut?: Cut };
export const newDoc = (base: Cv): Doc => ({ base, layers: [], adj: { ...NO_ADJ } });

// The picture as shown: adjusted (done by the caller), its background swapped.
export function withCut(pic: Cv, cut?: Cut): Cv {
  if (!cut) return pic;
  const w = pic.width, h = pic.height, out = canvas(w, h), g = ctx(out);
  g.drawImage(pic, 0, 0);
  g.globalCompositeOperation = "destination-in";
  g.drawImage(cut.mask, 0, 0, w, h);
  g.globalCompositeOperation = "destination-over";
  if (cut.mode === "color") { g.fillStyle = cut.color; g.fillRect(0, 0, w, h); }
  else if (cut.mode === "blur") { g.filter = `blur(${Math.max(1, (cut.blur * w) / Math.max(1, cut.mask.width))}px)`; g.drawImage(pic, 0, 0); g.filter = "none"; }
  else if (cut.mode === "image" && cut.img) {
    const k = Math.max(w / cut.img.width, h / cut.img.height), iw = cut.img.width * k, ih = cut.img.height * k;
    g.drawImage(cut.img, (w - iw) / 2, (h - ih) / 2, iw, ih);
  }
  return out;
}

type Map2 = (x: number, y: number) => [number, number];
const boxOf = (m: Map2, b: Box): Box => { const [ax, ay] = m(b.x, b.y), [bx, by] = m(b.x + b.w, b.y + b.h); return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) }; };
// A freehand outline in box `b`, carried into the box `nb` it maps to.
const ptsOf = (m: Map2, b: Box, nb: Box, pts?: Pts): Pts | undefined => pts?.map(([px, py]) => { const [ax, ay] = m(b.x + px * b.w, b.y + py * b.h); return [(ax - nb.x) / (nb.w || 1), (ay - nb.y) / (nb.h || 1)]; });
// `orient`: how a mask (box-relative) turns or mirrors with the picture.
type Orient = (c: Cv) => Cv;
const holeOf = (m: Map2, h: Hole, orient?: Orient): Hole => { const nb = boxOf(m, h); return { ...h, ...nb, pts: ptsOf(m, h, nb, h.pts), mask: h.mask && orient ? orient(h.mask) : h.mask }; };

function carry(layers: Layer[], m: Map2, turn: number, mirror: "h" | "v" | null, orient?: Orient): Layer[] {
  return layers.map((l) => {
    if (isLine(l)) { const [ax, ay] = m(l.x, l.y), [bx, by] = m(l.x + l.w, l.y + l.h); return { ...l, x: ax, y: ay, w: bx - ax, h: by - ay }; }
    if (l.kind === "erase" || l.kind === "recolor") { const nb = boxOf(m, l); return { ...l, ...nb, pts: ptsOf(m, l, nb, l.pts), mask: l.mask && orient ? orient(l.mask) : l.mask }; }
    if (l.kind === "clone") {
      const nb = boxOf(m, l), [dx, dy] = m(l.dx, l.dy), [zx, zy] = m(0, 0);
      return { ...l, ...nb, pts: ptsOf(m, l, nb, l.pts)!, dx: dx - zx, dy: dy - zy };
    }
    const cover = l.kind === "text" && l.cover ? holeOf(m, l.cover, orient) : undefined;
    if (!turns(l)) return { ...l, ...boxOf(m, l) };
    const [cx, cy] = m(l.x + l.w / 2, l.y + l.h / 2);
    const rot = mirror ? -l.rot : l.rot + turn;
    const next = { ...l, x: cx - l.w / 2, y: cy - l.h / 2, rot: ((rot % 360) + 360) % 360 } as Layer;
    if (next.kind === "pen" && mirror) next.pts = next.pts.map(([px, py]) => (mirror === "h" ? [1 - px, py] : [px, 1 - py]));
    if (next.kind === "image" && mirror) { const c = canvas(next.src.width, next.src.height), g = ctx(c); g.translate(mirror === "h" ? c.width : 0, mirror === "v" ? c.height : 0); g.scale(mirror === "h" ? -1 : 1, mirror === "v" ? -1 : 1); g.drawImage(next.src, 0, 0); next.src = c; }
    if (next.kind === "text" && cover) next.cover = cover;
    if (next.kind === "image" && next.hole) next.hole = holeOf(m, next.hole, orient);
    return next;
  });
}

const turnCv = (c: Cv, dir: 1 | -1) => { const W = c.width, H = c.height, o = canvas(H, W), g = ctx(o); g.translate(H / 2, W / 2); g.rotate((dir * Math.PI) / 2); g.drawImage(c, -W / 2, -H / 2); return o; };
const flipCv = (c: Cv, h: boolean) => { const W = c.width, H = c.height, o = canvas(W, H), g = ctx(o); g.translate(h ? W : 0, h ? 0 : H); g.scale(h ? -1 : 1, h ? 1 : -1); g.drawImage(c, 0, 0); return o; };
const cutWith = (cut: Cut | undefined, f: (c: Cv) => Cv): Cut | undefined => (cut ? { ...cut, mask: f(cut.mask) } : undefined);

export function rotateDoc(d: Doc, dir: 1 | -1): Doc {
  const W = d.base.width, H = d.base.height;
  const m: Map2 = dir === 1 ? (x, y) => [H - y, x] : (x, y) => [y, W - x];
  return { ...d, base: turnCv(d.base, dir), cut: cutWith(d.cut, (c) => turnCv(c, dir)), layers: carry(d.layers, m, dir * 90, null, (c) => turnCv(c, dir)) };
}
export function flipDoc(d: Doc, h: boolean): Doc {
  const W = d.base.width, H = d.base.height;
  return { ...d, base: flipCv(d.base, h), cut: cutWith(d.cut, (c) => flipCv(c, h)), layers: carry(d.layers, h ? (x, y) => [W - x, y] : (x, y) => [x, H - y], 0, h ? "h" : "v", (c) => flipCv(c, h)) };
}
// A new picture `base` whose (0, 0) is (dx, dy) in the old one's frame (crop, canvas size).
export function shiftDoc(d: Doc, base: Cv, dx: number, dy: number, cutMask?: (c: Cv) => Cv): Doc {
  return { ...d, base, cut: cutMask ? cutWith(d.cut, cutMask) : d.cut, layers: carry(d.layers, (x, y) => [x + dx, y + dy], 0, null) };
}
export function cropDoc(d: Doc, b: Box): Doc {
  const x = Math.round(b.x), y = Math.round(b.y), w = Math.max(1, Math.round(b.w)), h = Math.max(1, Math.round(b.h));
  const crop = (c: Cv) => { const o = canvas(w, h); ctx(o).drawImage(c, -x, -y); return o; };
  const c = canvas(w, h);
  ctx(c).drawImage(d.base, -x, -y);
  return shiftDoc(d, c, -x, -y, crop);
}
// The canvas made w × h, the picture placed by `anchor` (0–1 across and down), the new space filled.
export function canvasSize(d: Doc, w: number, h: number, ax: number, ay: number, fill: string): Doc {
  const W = d.base.width, H = d.base.height, dx = Math.round((w - W) * ax), dy = Math.round((h - H) * ay);
  const place = (src: Cv, bg?: string) => { const c = canvas(w, h), g = ctx(c); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); } g.drawImage(src, dx, dy); return c; };
  return shiftDoc(d, place(d.base, fill || undefined), dx, dy, (m) => { const c = canvas(w, h), g = ctx(c); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.clearRect(dx, dy, W, H); g.drawImage(m, dx, dy); return c; });
}
export function scaleDoc(d: Doc, w: number, h: number): Doc {
  const fx = w / d.base.width, fy = h / d.base.height, f = Math.sqrt(fx * fy);
  const layers = carry(d.layers, (x, y) => [x * fx, y * fy], 0, null).map((l) => {
    const s = { ...l } as Layer;
    if (!isLine(s) && turns(s)) { const cx = s.x + s.w / 2, cy = s.y + s.h / 2; s.w *= fx; s.h *= fy; s.x = cx - s.w / 2; s.y = cy - s.h / 2; }
    if (s.kind === "text") { s.size *= f; s.ow *= f; s.ls *= f; return fit(s); }
    if (s.kind === "rect" || s.kind === "ellipse" || s.kind === "polygon" || s.kind === "star" || s.kind === "bubble") { s.sw *= f; s.radius *= f; }
    if (s.kind === "arrow" || s.kind === "line" || s.kind === "pen" || s.kind === "clone") s.sw *= f;
    if (s.kind === "blur") s.amt *= f;
    if (s.kind === "step") s.h = s.w;
    return s;
  });
  return { ...d, base: resample(d.base, w, h), cut: cutWith(d.cut, (c) => draw(c, w, h)), layers };
}
// Turned by `deg` about the middle and cropped to the largest upright box inside, the same
// shape as before (straightening a tilted photo).
export function straightenDoc(d: Doc, deg: number): Doc {
  if (!deg) return d;
  const W = d.base.width, H = d.base.height, a = (deg * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  // The scale at which the turned picture still covers the original frame.
  const k = Math.max((W * c + H * s) / W, (W * s + H * c) / H);
  const turn = (src: Cv) => { const o = canvas(W, H), g = ctx(o); g.imageSmoothingQuality = "high"; g.translate(W / 2, H / 2); g.rotate(a); g.scale(k, k); g.drawImage(src, -W / 2, -H / 2, W, H); return o; };
  const m: Map2 = (x, y) => { const dx = (x - W / 2) * k, dy = (y - H / 2) * k; return [W / 2 + dx * Math.cos(a) - dy * Math.sin(a), H / 2 + dx * Math.sin(a) + dy * Math.cos(a)]; };
  const layers = carry(d.layers, m, deg, null).map((l) => {
    const t = { ...l } as Layer;
    if (!isLine(t) && turns(t)) { const cx = t.x + t.w / 2, cy = t.y + t.h / 2; t.w *= k; t.h *= k; t.x = cx - t.w / 2; t.y = cy - t.h / 2; if (t.kind === "text") { t.size *= k; return fit(t); } }
    return t;
  });
  return { ...d, base: turn(d.base), cut: cutWith(d.cut, turn), layers };
}
