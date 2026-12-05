// The image editor's adjustments for the whole picture: light, colour, detail and effects,
// and one-click looks (presets). Pointwise changes run through one pass per pixel;
// sharpen, blur and the vignette work on neighbourhoods and positions.
import { canvas, ctx, type Cv } from "./img";
import { boxBlur3, type Tone } from "./layers";

// All −100…100 (0: unchanged), except gray, sepia, vig, sharp, blur, fade, grain: 0…100.
export type Adj = {
  b: number; c: number; s: number; exp: number; temp: number; tint: number; hue: number; vib: number;
  hi: number; sh: number; sharp: number; blur: number; vig: number; gray: number; sepia: number; fade: number; grain: number; invert: number;
};
export const NO_ADJ: Adj = { b: 0, c: 0, s: 0, exp: 0, temp: 0, tint: 0, hue: 0, vib: 0, hi: 0, sh: 0, sharp: 0, blur: 0, vig: 0, gray: 0, sepia: 0, fade: 0, grain: 0, invert: 0 };
export const isPlain = (a: Adj) => (Object.keys(NO_ADJ) as (keyof Adj)[]).every((k) => !a[k]);

// Looks: [key, name, settings].
export const PRESETS: [string, string, Partial<Adj>][] = [
  ["none", "Original", {}],
  ["vivid", "Vivid", { c: 15, s: 30, vib: 25, sharp: 15 }],
  ["warm", "Warm", { temp: 35, s: 8, exp: 4 }],
  ["cool", "Cool", { temp: -35, tint: -5 }],
  ["bw", "Black and white", { gray: 100, c: 12 }],
  ["noir", "Noir", { gray: 100, c: 45, exp: -8, vig: 40 }],
  ["sepia", "Sepia", { sepia: 85, c: 5 }],
  ["vintage", "Vintage", { sepia: 35, fade: 35, s: -15, vig: 30, grain: 15 }],
  ["fade", "Faded", { fade: 45, c: -15, s: -20 }],
  ["drama", "Drama", { c: 40, hi: -30, sh: 30, s: 10, vig: 25, sharp: 20 }],
  ["bright", "Bright and airy", { exp: 18, hi: -15, sh: 25, s: -5, temp: 5 }],
  ["invert", "Invert", { invert: 100 }],
];

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

// The pointwise part, in place. (x0, y0, W, H): where the pixels sit in the whole picture
// (for the vignette).
function pointwise(d: Uint8ClampedArray, w: number, h: number, a: Adj, x0: number, y0: number, W: number, H: number) {
  const ck = (259 * (a.c * 2.55 + 255)) / (255 * (259 - a.c * 2.55)), bk = a.b * 2.55, sk = 1 + a.s / 100;
  const ek = Math.pow(2, a.exp / 50), tk = a.temp * 0.6, ik = a.tint * 0.6, vk = a.vib / 100;
  const g = a.gray / 100, sp = a.sepia / 100, fd = a.fade / 100, inv = a.invert / 100;
  const hiK = a.hi / 100, shK = a.sh / 100;
  // Hue: a rotation about the grey axis.
  const th = (a.hue * Math.PI) / 100, cs = Math.cos(th), sn = Math.sin(th);
  const hm = [
    0.213 + cs * 0.787 - sn * 0.213, 0.715 - cs * 0.715 - sn * 0.715, 0.072 - cs * 0.072 + sn * 0.928,
    0.213 - cs * 0.213 + sn * 0.143, 0.715 + cs * 0.285 + sn * 0.14, 0.072 - cs * 0.072 - sn * 0.283,
    0.213 - cs * 0.213 - sn * 0.787, 0.715 - cs * 0.715 + sn * 0.715, 0.072 + cs * 0.928 + sn * 0.072,
  ];
  const vig = a.vig / 100, cxv = W / 2, cyv = H / 2, rmax = Math.hypot(cxv, cyv);
  let seed = 12345;
  const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff - 0.5; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let r = d[i], gg = d[i + 1], b = d[i + 2];
    if (a.exp) { r *= ek; gg *= ek; b *= ek; }
    if (a.b) { r += bk; gg += bk; b += bk; }
    if (a.hi || a.sh) {
      const l = (0.299 * r + 0.587 * gg + 0.114 * b) / 255;
      const lift = shK * (1 - l) * (1 - l) * 90 + hiK * l * l * 90;
      r += lift; gg += lift; b += lift;
    }
    if (a.c) { r = ck * (r - 128) + 128; gg = ck * (gg - 128) + 128; b = ck * (b - 128) + 128; }
    if (a.temp || a.tint) { r += tk; b -= tk; gg += ik; r -= ik * 0.3; b -= ik * 0.3; }
    if (a.hue) { const nr = hm[0] * r + hm[1] * gg + hm[2] * b, ng = hm[3] * r + hm[4] * gg + hm[5] * b, nb = hm[6] * r + hm[7] * gg + hm[8] * b; r = nr; gg = ng; b = nb; }
    if (a.s || a.vib) {
      const l = 0.299 * r + 0.587 * gg + 0.114 * b;
      const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), sat = mx ? (mx - mn) / mx : 0;
      const k = sk + vk * (1 - sat);
      r = l + (r - l) * k; gg = l + (gg - l) * k; b = l + (b - l) * k;
    }
    if (g) { const l = 0.299 * r + 0.587 * gg + 0.114 * b; r += (l - r) * g; gg += (l - gg) * g; b += (l - b) * g; }
    if (sp) {
      const nr = 0.393 * r + 0.769 * gg + 0.189 * b, ng = 0.349 * r + 0.686 * gg + 0.168 * b, nb = 0.272 * r + 0.534 * gg + 0.131 * b;
      r += (nr - r) * sp; gg += (ng - gg) * sp; b += (nb - b) * sp;
    }
    if (fd) { r = r * (1 - fd * 0.35) + 40 * fd; gg = gg * (1 - fd * 0.35) + 38 * fd; b = b * (1 - fd * 0.35) + 44 * fd; }
    if (vig) {
      const dd = Math.hypot(x + x0 - cxv, y + y0 - cyv) / rmax, f = 1 - vig * Math.pow(Math.max(0, dd - 0.35) / 0.65, 2) * 0.85;
      r *= f; gg *= f; b *= f;
    }
    if (inv) { r += (255 - 2 * r) * inv; gg += (255 - 2 * gg) * inv; b += (255 - 2 * b) * inv; }
    if (a.grain) { const n = noise() * a.grain * 0.9; r += n; gg += n; b += n; }
    d[i] = clamp(r); d[i + 1] = clamp(gg); d[i + 2] = clamp(b);
  }
}

// `c` adjusted (a new canvas; `c` itself if nothing changes). `k`: how big `c` is against the
// picture (blur and sharpen radii scale with it); (x0, y0, W, H): where it sits in the picture.
export function adjust(c: Cv, a: Adj, k = 1, at?: { x: number; y: number; W: number; H: number }): Cv {
  if (isPlain(a)) return c;
  const w = c.width, h = c.height, out = canvas(w, h), g = ctx(out);
  g.drawImage(c, 0, 0);
  const img = g.getImageData(0, 0, w, h), d = img.data;
  if (a.blur) boxBlur3(d, w, h, Math.max(1, Math.round((a.blur / 100) * 12 * k)));
  if (a.sharp) {
    // Unsharp mask: the difference from a blurred copy, added back.
    const soft = new Uint8ClampedArray(d);
    boxBlur3(soft, w, h, Math.max(1, Math.round(1.2 * k)));
    const amt = (a.sharp / 100) * 1.6;
    for (let i = 0; i < d.length; i += 4) for (let ch = 0; ch < 3; ch++) d[i + ch] = clamp(d[i + ch] + (d[i + ch] - soft[i + ch]) * amt);
  }
  const W = at?.W ?? w, H = at?.H ?? h;
  pointwise(d, w, h, a, at ? at.x * k : 0, at ? at.y * k : 0, W * (at ? k : 1), H * (at ? k : 1));
  g.putImageData(img, 0, 0);
  return out;
}

// The adjustment for pieces of a picture W × H (fills, parts lifted out): same look as the whole.
export function toneFor(a: Adj, W: number, H: number): Tone | undefined {
  if (isPlain(a)) return undefined;
  const memo = new WeakMap<Cv, Map<string, Cv>>();
  return (c, x, y) => {
    let m = memo.get(c);
    if (!m) memo.set(c, (m = new Map()));
    const key = `${Math.round(x)},${Math.round(y)}`;
    let v = m.get(key);
    if (!v) m.set(key, (v = adjust(c, a, 1, { x, y, W, H })));
    return v;
  };
}

// A small preview of a look on `thumb` (for the presets' buttons).
export function previewOf(thumb: Cv, a: Partial<Adj>): Cv {
  return adjust(thumb, { ...NO_ADJ, ...a }, thumb.width / 600);
}
