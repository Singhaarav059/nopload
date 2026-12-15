// Drawing a document: the same code paints the screen (only the part that changed) and the
// saved file (all of it, then crop and frame).
import { asset } from "./assets";
import type { BlurO, Doc, LensO, LineO, Obj, PenO, Pt, Rect } from "./doc";
import { along, bounds, ctrl, frameOf, grow, meets, reads, union } from "./geom";
import { tile } from "./text";

type G = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Cv = HTMLCanvasElement | OffscreenCanvas;

// Whether an object draws anything (a retype whose words are unchanged doesn't).
export const draws = (o: Obj) => !o.hidden && !(o.kind === "text" && o.orig !== undefined && o.text === o.orig);

function turn(g: G, f: Rect, deg: number, flip = false) {
  const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
  g.translate(cx, cy);
  if (deg) g.rotate((deg * Math.PI) / 180);
  if (flip) g.scale(-1, 1);
  g.translate(-cx, -cy);
}

// An arrow head at `tip` pointing along (dx, dy): a sharp triangle with a slightly hollow back.
function head(g: G, tip: Pt, dx: number, dy: number, sw: number) {
  const l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, L = Math.max(9, sw * 3.4), W = L * 0.52;
  const bx = tip[0] - ux * L, by = tip[1] - uy * L;
  g.beginPath();
  g.moveTo(tip[0], tip[1]);
  g.lineTo(bx - uy * W, by + ux * W);
  g.quadraticCurveTo(tip[0] - ux * L * 0.72, tip[1] - uy * L * 0.72, bx + uy * W, by - ux * W);
  g.closePath();
  g.fill();
}

function line(g: G, o: LineO) {
  g.strokeStyle = o.color; g.fillStyle = o.color; g.lineWidth = o.sw; g.lineCap = "round"; g.lineJoin = "round";
  if (o.dash) g.setLineDash([o.sw * 2.2, o.sw * 1.8]);
  const L = Math.max(9, o.sw * 3.4) * 0.8;
  // The shaft stops short of a head so its round end doesn't show past the point.
  const tB = o.kind === "arrow" ? along(o, 0.985) : o.b, tA = o.kind === "arrow" && o.head === "both" ? along(o, 0.015) : o.a;
  const endB: Pt = o.kind === "arrow" ? (() => { const dx = o.b[0] - tB[0], dy = o.b[1] - tB[1], l = Math.hypot(dx, dy) || 1; return [o.b[0] - (dx / l) * L, o.b[1] - (dy / l) * L]; })() : o.b;
  const endA: Pt = o.kind === "arrow" && o.head === "both" ? (() => { const dx = o.a[0] - tA[0], dy = o.a[1] - tA[1], l = Math.hypot(dx, dy) || 1; return [o.a[0] - (dx / l) * L, o.a[1] - (dy / l) * L]; })() : o.a;
  g.beginPath();
  g.moveTo(endA[0], endA[1]);
  if (o.c) { const q = ctrl(o); g.quadraticCurveTo(q[0], q[1], endB[0], endB[1]); } else g.lineTo(endB[0], endB[1]);
  g.stroke();
  g.setLineDash([]);
  if (o.kind === "arrow") {
    head(g, o.b, o.b[0] - tB[0], o.b[1] - tB[1], o.sw);
    if (o.head === "both") head(g, o.a, o.a[0] - tA[0], o.a[1] - tA[1], o.sw);
  }
}

function pen(g: G, o: PenO) {
  g.save();
  g.strokeStyle = o.color; g.lineWidth = o.sw; g.lineCap = "round"; g.lineJoin = "round";
  if (o.kind === "marker") { g.globalCompositeOperation = "multiply"; g.lineCap = "butt"; }
  const p = o.pts;
  g.beginPath();
  g.moveTo(p[0][0], p[0][1]);
  if (p.length === 1) g.lineTo(p[0][0] + 0.01, p[0][1]);
  for (let i = 1; i < p.length - 1; i++) g.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
  if (p.length > 1) g.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
  g.stroke();
  g.restore();
}

// A picture made small by halving step by step, so every pixel counts (one big bilinear step skips
// most of them, and fine stripes come through a pixelation as black and white blocks).
function shrink(c: OffscreenCanvas, w: number, h: number): OffscreenCanvas {
  let cur = c;
  while (cur.width / 2 >= w && cur.height / 2 >= h) {
    const n = new OffscreenCanvas(Math.max(1, Math.round(cur.width / 2)), Math.max(1, Math.round(cur.height / 2)));
    const g = n.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(cur, 0, 0, n.width, n.height); cur = n;
  }
  const s = new OffscreenCanvas(w, h), g = s.getContext("2d")!;
  g.imageSmoothingQuality = "high"; g.drawImage(cur, 0, 0, w, h);
  return s;
}

// Bound effect readback and CPU work on large selections; the existing
// high-quality half steps make any required coarser reduction first.
function samples(c: OffscreenCanvas): OffscreenCanvas {
  const limit = 1_048_576;
  const scale = Math.min(1, Math.sqrt(limit / (c.width * c.height)));
  return scale < 1 ? shrink(c, Math.max(1, Math.floor(c.width * scale)), Math.max(1, Math.floor(c.height * scale))) : c;
}

// Average every sample in a tile instead of using the canvas resize filter.
// Even after a resize, the sampler must not turn fine lines back into a sharp pattern.
function mosaic(c: OffscreenCanvas, w: number, h: number): OffscreenCanvas {
  const src = samples(c);
  const sw = src.width, sh = src.height, tw = Math.min(sw, w), th = Math.min(sh, h);
  const rgba = src.getContext("2d")!.getImageData(0, 0, sw, sh).data;
  const out = new OffscreenCanvas(tw, th), og = out.getContext("2d")!, image = og.createImageData(tw, th);
  for (let y = 0; y < th; y++) {
    const y0 = Math.floor(y * sh / th), y1 = Math.floor((y + 1) * sh / th);
    for (let x = 0; x < tw; x++) {
      const x0 = Math.floor(x * sw / tw), x1 = Math.floor((x + 1) * sw / tw);
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = y0; j < y1; j++) for (let i = 4 * (j * sw + x0), end = 4 * (j * sw + x1); i < end; i += 4) {
        const alpha = rgba[i + 3];
        r += rgba[i] * alpha; g += rgba[i + 1] * alpha; b += rgba[i + 2] * alpha; a += alpha;
      }
      const i = 4 * (y * tw + x);
      if (a) { image.data[i] = r / a; image.data[i + 1] = g / a; image.data[i + 2] = b / a; }
      image.data[i + 3] = a / ((x1 - x0) * (y1 - y0));
    }
  }
  og.putImageData(image, 0, 0);
  return out;
}

// One moving average through rows or columns of premultiplied RGBA. The
// resolution is bounded before this runs; the cost does not grow with radius.
function boxPass(inBytes: Uint8ClampedArray, outBytes: Uint8ClampedArray, w: number, h: number, r: number, column: boolean) {
  const lines = column ? w : h, length = column ? h : w, dx = 4 * (column ? w : 1), dy = 4 * (column ? 1 : w), n = 2 * r + 1;
  for (let line = 0; line < lines; line++) {
    const start = line * dy;
    let R = 0, G = 0, B = 0, A = 0;
    for (let i = -r; i <= r; i++) {
      const p = start + Math.max(0, Math.min(length - 1, i)) * dx;
      R += inBytes[p]; G += inBytes[p + 1]; B += inBytes[p + 2]; A += inBytes[p + 3];
    }
    for (let i = 0; i < length; i++) {
      const p = start + i * dx;
      outBytes[p] = R / n; outBytes[p + 1] = G / n; outBytes[p + 2] = B / n; outBytes[p + 3] = A / n;
      const add = start + Math.min(length - 1, i + r + 1) * dx, sub = start + Math.max(0, i - r) * dx;
      R += inBytes[add] - inBytes[sub]; G += inBytes[add + 1] - inBytes[sub + 1];
      B += inBytes[add + 2] - inBytes[sub + 2]; A += inBytes[add + 3] - inBytes[sub + 3];
    }
  }
}

// A real low-pass blur when the canvas filter is unavailable. Downsizing and
// stretching alone can keep the original high-contrast lines visible.
function soften(c: OffscreenCanvas, radius: number): OffscreenCanvas {
  const src = samples(c), w = src.width, h = src.height;
  const pic = src.getContext("2d")!.getImageData(0, 0, w, h), rgba = pic.data;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    rgba[i] *= a; rgba[i + 1] *= a; rgba[i + 2] *= a;
  }
  const avg = new Uint8ClampedArray(rgba.length);
  boxPass(rgba, avg, w, h, Math.max(1, Math.round(radius * w / c.width)), false);
  boxPass(avg, rgba, w, h, Math.max(1, Math.round(radius * h / c.height)), true);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    if (a) { rgba[i] /= a; rgba[i + 1] /= a; rgba[i + 2] /= a; }
  }
  const out = new OffscreenCanvas(w, h);
  out.getContext("2d")!.putImageData(pic, 0, 0);
  return out;
}

// What's under a box so far, copied out (the canvas being drawn reads itself).
function under(cv: Cv, r: Rect): OffscreenCanvas {
  const x = Math.floor(r.x), y = Math.floor(r.y), w = Math.max(1, Math.ceil(r.w)), h = Math.max(1, Math.ceil(r.h));
  const c = new OffscreenCanvas(w, h);
  c.getContext("2d")!.drawImage(cv, x, y, w, h, 0, 0, w, h);
  return c;
}
const canFilter = typeof OffscreenCanvas !== "undefined" && "filter" in (new OffscreenCanvas(1, 1).getContext("2d") ?? {});

function blur(g: G, cv: Cv, o: BlurO) {
  g.save();
  g.beginPath(); g.rect(o.x, o.y, o.w, o.h); g.clip();
  if (o.mode === "redact") { g.fillStyle = o.color; g.fillRect(o.x, o.y, o.w, o.h); g.restore(); return; }
  const m = o.mode === "blur" ? Math.ceil(o.amt * 3) : 0, q = grow(o, m);
  const x = Math.floor(q.x), y = Math.floor(q.y);
  const c = under(cv, { x, y, w: Math.ceil(q.x + q.w) - x, h: Math.ceil(q.y + q.h) - y });
  // Replace the clipped area; compositing translucent filtered pixels over
  // their unfiltered source would show details through the effect again.
  g.clearRect(o.x, o.y, o.w, o.h);
  if (o.mode === "pixel") {
    const k = Math.max(2, o.amt), sw = Math.max(1, Math.round(c.width / k)), sh = Math.max(1, Math.round(c.height / k));
    const s = mosaic(c, sw, sh);
    g.imageSmoothingEnabled = false;
    g.drawImage(s, x, y, c.width, c.height);
  } else if (canFilter) {
    g.filter = `blur(${o.amt}px)`;
    g.drawImage(c, x, y);
    g.filter = "none";
  } else {
    const s = soften(c, o.amt);
    g.imageSmoothingEnabled = true;
    g.drawImage(s, x, y, c.width, c.height);
  }
  g.restore();
}

function lens(g: G, cv: Cv, o: LensO) {
  const r = o.r / o.zoom, src = { x: o.sx - r, y: o.sy - r, w: 2 * r, h: 2 * r }, c = under(cv, src);
  g.save();
  g.shadowColor = "rgba(0,0,0,.35)"; g.shadowBlur = 14; g.shadowOffsetY = 4;
  g.beginPath(); g.arc(o.x, o.y, o.r, 0, Math.PI * 2); g.fillStyle = "#fff"; g.fill();
  g.shadowColor = "transparent";
  g.clip();
  g.imageSmoothingEnabled = o.zoom < 3;
  const fx = src.x - Math.floor(src.x), fy = src.y - Math.floor(src.y);
  g.drawImage(c, o.x - o.r - fx * o.zoom, o.y - o.r - fy * o.zoom, c.width * o.zoom, c.height * o.zoom);
  g.restore();
  g.save();
  g.beginPath(); g.arc(o.x, o.y, o.r, 0, Math.PI * 2);
  g.lineWidth = Math.max(2, o.r / 28); g.strokeStyle = "#fff"; g.stroke();
  g.restore();
}

export function drawObj(g: G, cv: Cv, o: Obj, d: Doc) {
  if (!draws(o)) return;
  g.save();
  switch (o.kind) {
    case "patch": g.drawImage(asset(o.asset), o.x, o.y); break;
    case "image": {
      turn(g, o, o.rot, o.flip);
      g.globalAlpha = o.op / 100;
      const a = asset(o.asset);
      // At its own size and whole pixels, a part moved stays pixel-sharp.
      if (o.w === a.width && o.h === a.height && !o.rot && !o.flip) g.drawImage(a, Math.round(o.x), Math.round(o.y));
      else g.drawImage(a, o.x, o.y, o.w, o.h);
      break;
    }
    case "text": {
      const t = tile(o);
      if (o.rot) turn(g, frameOf(o)!, o.rot);
      g.drawImage(t.c, Math.floor(o.x) + t.x, Math.floor(o.y) + t.y);
      break;
    }
    case "rect": case "ellipse": {
      turn(g, o, o.rot);
      g.beginPath();
      if (o.kind === "rect") g.roundRect(o.x, o.y, o.w, o.h, Math.min(o.radius, o.w / 2, o.h / 2));
      else g.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2);
      if (o.fill) { g.fillStyle = o.fill; g.fill(); }
      if (o.sw > 0) { g.lineWidth = o.sw; g.strokeStyle = o.stroke; g.lineJoin = "round"; g.stroke(); }
      break;
    }
    case "line": case "arrow": line(g, o); break;
    case "pen": case "marker": pen(g, o); break;
    case "step": {
      g.shadowColor = "rgba(0,0,0,.28)"; g.shadowBlur = o.r * 0.35; g.shadowOffsetY = o.r * 0.08;
      g.beginPath(); g.arc(o.x, o.y, o.r, 0, Math.PI * 2); g.fillStyle = o.color; g.fill();
      g.shadowColor = "transparent";
      g.lineWidth = Math.max(1.5, o.r * 0.12); g.strokeStyle = "#fff"; g.stroke();
      g.fillStyle = "#fff"; g.font = `700 ${Math.round(o.r * (o.n > 9 ? 0.95 : 1.1))}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(String(o.n), o.x, o.y + o.r * 0.06);
      break;
    }
    case "blur": blur(g, cv, o); break;
    case "spot": {
      g.fillStyle = `rgba(0,0,0,${o.dim / 100})`;
      g.beginPath(); g.rect(0, 0, d.w, d.h);
      if (o.round) g.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2);
      else g.roundRect(o.x, o.y, o.w, o.h, 10);
      g.fill("evenodd");
      break;
    }
    case "lens": lens(g, cv, o); break;
    case "sticker": {
      turn(g, frameOf(o)!, o.rot);
      g.font = `${o.size * 0.86}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(o.ch, o.x, o.y + o.size * 0.04);
      break;
    }
  }
  g.restore();
}

// Paints `r` (all when null) of the document onto g: picture, patches, then objects in order.
export function paint(g: G, cv: Cv, d: Doc, r: Rect | null, skip?: string) {
  g.save();
  if (r) { g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip(); g.clearRect(r.x, r.y, r.w, r.h); }
  else g.clearRect(0, 0, d.w, d.h);
  g.imageSmoothingEnabled = true;
  if (r) g.drawImage(asset(d.base), r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
  else g.drawImage(asset(d.base), 0, 0);
  const objs = d.objects.filter((o) => o.id !== skip && (!r || meets(bounds(o, d), r)));
  // The picture's own changes first: patches, and the background under retyped lines.
  for (const o of objs) {
    if (o.kind === "patch") drawObj(g, cv, o, d);
    else if (o.kind === "text" && o.under && draws(o)) g.drawImage(asset(o.under.asset), o.under.x, o.under.y);
  }
  // Protected pixels: the picture's own, back over every change made to it.
  if (d.protect) g.drawImage(asset(d.protect.asset), d.protect.x, d.protect.y);
  for (const o of objs) if (o.kind !== "patch") drawObj(g, cv, o, d);
  g.restore();
}

// The area to redraw for a change between two docs: the bounds of every object that changed,
// both where it was and where it is, grown to take in whatever reads the pixels under it.
export function changed(a: Doc, b: Doc): Rect | null {
  if (a.base !== b.base || a.w !== b.w || a.h !== b.h) return { x: 0, y: 0, w: b.w, h: b.h };
  let r0: Rect | null = null;
  if (a.protect !== b.protect) { if (a.protect) r0 = union(r0, a.protect); if (b.protect) r0 = union(r0, b.protect); }
  const before = new Map(a.objects.map((o) => [o.id, o]));
  let r: Rect | null = r0;
  const seen = new Set<string>();
  b.objects.forEach((o, i) => {
    seen.add(o.id);
    const p = before.get(o.id);
    if (p === o && a.objects[i]?.id === o.id) return;
    r = union(r, bounds(o, b));
    if (p) r = union(r, bounds(p, a));
  });
  for (const o of a.objects) if (!seen.has(o.id)) r = union(r, bounds(o, a));
  return widen(b, r);
}
export function widen(d: Doc, r: Rect | null): Rect | null {
  if (!r) return null;
  // Readers (blur, magnifier, spotlight) touching the area are redrawn whole, with their sources.
  for (let k = 0; k < 3; k++) {
    let grew = false;
    for (const o of d.objects) {
      const b = bounds(o, d), src = reads(o);
      if ((meets(b, r!) || (src && meets(src, r!))) && (o.kind === "blur" || o.kind === "lens" || o.kind === "spot")) {
        const nr: Rect = union(union(r, b), src)!;
        if (nr.w !== r!.w || nr.h !== r!.h || nr.x !== r!.x || nr.y !== r!.y) { r = nr; grew = true; }
      }
    }
    if (!grew) break;
  }
  const x = Math.max(0, Math.floor(r!.x)), y = Math.max(0, Math.floor(r!.y));
  const w = Math.min(d.w, Math.ceil(r!.x + r!.w)) - x, h = Math.min(d.h, Math.ceil(r!.y + r!.h)) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

// The saved picture: everything, then cropped, then framed (beautify).
export const RAMPS: Record<string, [string, string]> = {
  sapphire: ["#1746A2", "#7DB2FF"], coral: ["#A52E36", "#FFB29D"], arctic: ["#104E6F", "#A9E4F7"], gold: ["#A66B2E", "#F2D7A4"],
  amethyst: ["#4B1E7A", "#D6B6F5"], steel: ["#1E2B3C", "#B4C3D6"], rose: ["#6E2D40", "#E7A9BA"], copper: ["#6A2E14", "#E8A067"],
};
export function output(d: Doc): OffscreenCanvas {
  const full = new OffscreenCanvas(d.w, d.h);
  paint(full.getContext("2d")!, full, d, null);
  const c = d.crop ?? { x: 0, y: 0, w: d.w, h: d.h };
  const cx = Math.round(c.x), cy = Math.round(c.y), cw = Math.max(1, Math.round(c.w)), ch = Math.max(1, Math.round(c.h));
  if (!d.frame.on) {
    if (!d.crop) return full;
    const o = new OffscreenCanvas(cw, ch);
    o.getContext("2d")!.drawImage(full, cx, cy, cw, ch, 0, 0, cw, ch);
    return o;
  }
  const f = d.frame, p = Math.round(f.pad), o = new OffscreenCanvas(cw + 2 * p, ch + 2 * p), g = o.getContext("2d")!;
  const [a, b] = RAMPS[f.bg] ?? RAMPS.sapphire;
  const grad = g.createLinearGradient(0, 0, o.width, o.height);
  grad.addColorStop(0, a); grad.addColorStop(1, b);
  g.fillStyle = grad; g.fillRect(0, 0, o.width, o.height);
  g.save();
  if (f.shadow) { g.shadowColor = `rgba(0,0,0,${f.shadow / 100 * 0.6})`; g.shadowBlur = p * 0.5; g.shadowOffsetY = p * 0.12; }
  g.beginPath(); g.roundRect(p, p, cw, ch, f.radius); g.fillStyle = "#fff"; g.fill();
  g.restore();
  g.save();
  g.beginPath(); g.roundRect(p, p, cw, ch, f.radius); g.clip();
  g.drawImage(full, cx, cy, cw, ch, p, p, cw, ch);
  g.restore();
  return o;
}
