// Colour parsing and conversion: hex, rgb, hsl, hwb, hsv, cmyk, CIE Lab/LCH
// (D50, as CSS uses) and OKLab/OKLCH, plus WCAG and APCA contrast and
// colour-vision simulation. RGB channels are 0–255, alpha 0–1.

export type RGB = { r: number; g: number; b: number; a: number };

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const n = (s: string, scale = 1) => (s.endsWith("%") ? (parseFloat(s) / 100) * scale : parseFloat(s));
const hue = (s: string) => { const v = parseFloat(s); return s.endsWith("turn") ? v * 360 : s.endsWith("rad") ? (v * 180) / Math.PI : s.endsWith("grad") ? v * 0.9 : v; };

export const toLin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const fromLin = (c: number) => 255 * clamp(c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360;
  const k = (m: number) => (m + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (m: number) => 255 * (l - a * Math.max(-1, Math.min(k(m) - 3, 9 - k(m), 1)));
  return [f(0), f(8), f(4)];
}
export function rgbToHsl({ r, g, b }: RGB) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return { h, s, l };
}
export function rgbToHsv({ r, g, b }: RGB) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const { h } = rgbToHsl({ r: r * 255, g: g * 255, b: b * 255, a: 1 });
  return { h, s: max ? d / max : 0, v: max };
}

// OKLab (Björn Ottosson).
export function rgbToOklab({ r, g, b }: RGB) {
  const [R, G, B] = [toLin(r), toLin(g), toLin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return { L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, A: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s };
}
export function oklabToLinear(L: number, A: number, B: number): [number, number, number] {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
export function rgbToOklch(c: RGB) { const { L, A, B } = rgbToOklab(c); let h = (Math.atan2(B, A) * 180) / Math.PI; if (h < 0) h += 360; return { L, C: Math.hypot(A, B), h }; }
// OKLCH to sRGB, lowering chroma until it fits the gamut.
export function oklchToRgb(L: number, C: number, h: number, a = 1): RGB {
  const rad = (h * Math.PI) / 180;
  let c = C;
  for (let i = 0; i < 30; i++) {
    const lin = oklabToLinear(L, c * Math.cos(rad), c * Math.sin(rad));
    if (lin.every((x) => x >= -0.0005 && x <= 1.0005) || c < 0.0005) return { r: fromLin(lin[0]), g: fromLin(lin[1]), b: fromLin(lin[2]), a };
    c *= 0.93;
  }
  const lin = oklabToLinear(L, 0, 0);
  return { r: fromLin(lin[0]), g: fromLin(lin[1]), b: fromLin(lin[2]), a };
}

// CIE Lab D50 via Bradford-adapted XYZ (what CSS lab() uses).
export function rgbToLab(c: RGB) {
  const [R, G, B] = [toLin(c.r), toLin(c.g), toLin(c.b)];
  const X = 0.4360747 * R + 0.3850649 * G + 0.1430804 * B, Y = 0.2225045 * R + 0.7168786 * G + 0.0606169 * B, Z = 0.0139322 * R + 0.0971045 * G + 0.7141733 * B;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(X / 0.96422), fy = f(Y), fz = f(Z / 0.82521);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}
function labToRgb(L: number, a: number, b: number, alpha = 1): RGB {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
  const X = inv(fx) * 0.96422, Y = inv(fy), Z = inv(fz) * 0.82521;
  const R = 3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z, G = -0.9787684 * X + 1.9161415 * Y + 0.033454 * Z, B = 0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z;
  return { r: fromLin(R), g: fromLin(G), b: fromLin(B), a: alpha };
}

let ctx2d: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
function viaCanvas(s: string): RGB | null {
  if (typeof document === "undefined" && typeof OffscreenCanvas === "undefined") return null;
  ctx2d ??= typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(1, 1).getContext("2d") : document.createElement("canvas").getContext("2d");
  if (!ctx2d) return null;
  ctx2d.fillStyle = "#010203";
  ctx2d.fillStyle = s;
  const v = String(ctx2d.fillStyle);
  if (v === "#010203" && !/^#?010203$/i.test(s.trim())) return null;
  return v.startsWith("#") ? parseColor(v) : null;
}

export function parseColor(input: string): RGB | null {
  const s = input.trim().toLowerCase();
  let m = s.match(/^#?([0-9a-f]{3,8})$/);
  if (m && [3, 4, 6, 8].includes(m[1].length)) {
    let h = m[1];
    if (h.length < 5) h = [...h].map((c) => c + c).join("");
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1 };
  }
  m = s.match(/^([a-z]+)\(\s*([^)]*)\)$/);
  if (m) {
    const parts = m[2].replace(/\s*\/\s*/, " / ").split(/[\s,]+/).filter(Boolean);
    const slash = parts.indexOf("/");
    const alphaS = slash >= 0 ? parts[slash + 1] : parts[3];
    const p = slash >= 0 ? parts.slice(0, slash) : parts.slice(0, 3);
    const a = alphaS === undefined ? 1 : clamp(n(alphaS));
    const f = m[1];
    if (p.length < 3) return null;
    if (f === "rgb" || f === "rgba") return { r: clamp(n(p[0], 255), 0, 255), g: clamp(n(p[1], 255), 0, 255), b: clamp(n(p[2], 255), 0, 255), a };
    if (f === "hsl" || f === "hsla") { const [r, g, b] = hslToRgb(hue(p[0]), clamp(n(p[1]) / (p[1].endsWith("%") ? 1 : 100)), clamp(n(p[2]) / (p[2].endsWith("%") ? 1 : 100))); return { r, g, b, a }; }
    if (f === "hwb") { const w = clamp(n(p[1]) / (p[1].endsWith("%") ? 1 : 100)), bl = clamp(n(p[2]) / (p[2].endsWith("%") ? 1 : 100)); const [r, g, b] = hslToRgb(hue(p[0]), 1, 0.5); const k = w + bl >= 1 ? null : 1 - w - bl; return k === null ? { r: (255 * w) / (w + bl), g: (255 * w) / (w + bl), b: (255 * w) / (w + bl), a } : { r: r * k + 255 * w, g: g * k + 255 * w, b: b * k + 255 * w, a }; }
    if (f === "oklch") return oklchToRgb(n(p[0]), p[1].endsWith("%") ? (parseFloat(p[1]) / 100) * 0.4 : parseFloat(p[1]), hue(p[2]), a);
    if (f === "oklab") { const lin = oklabToLinear(n(p[0]), p[1].endsWith("%") ? (parseFloat(p[1]) / 100) * 0.4 : parseFloat(p[1]), p[2].endsWith("%") ? (parseFloat(p[2]) / 100) * 0.4 : parseFloat(p[2])); return { r: fromLin(lin[0]), g: fromLin(lin[1]), b: fromLin(lin[2]), a }; }
    if (f === "lab") return labToRgb(n(p[0], 100), parseFloat(p[1]), parseFloat(p[2]), a);
    if (f === "lch") { const h = (hue(p[2]) * Math.PI) / 180, C = parseFloat(p[1]); return labToRgb(n(p[0], 100), C * Math.cos(h), C * Math.sin(h), a); }
  }
  return viaCanvas(s);
}

const h2 = (x: number) => Math.round(clamp(x, 0, 255)).toString(16).padStart(2, "0");
export const hex = (c: RGB, alpha = true) => `#${h2(c.r)}${h2(c.g)}${h2(c.b)}${alpha && c.a < 1 ? h2(c.a * 255) : ""}`;
const r1 = (x: number, d = 1) => +x.toFixed(d);
const al = (c: RGB) => (c.a < 1 ? ` / ${r1(c.a, 2)}` : "");

export function formats(c: RGB): [string, string][] {
  const hsl = rgbToHsl(c), hsv = rgbToHsv(c), lab = rgbToLab(c), ok = rgbToOklch(c);
  const k = 1 - Math.max(c.r, c.g, c.b) / 255;
  const cmy = (x: number) => (k === 1 ? 0 : Math.round(((1 - x / 255 - k) / (1 - k)) * 100));
  const lch = { C: Math.hypot(lab.a, lab.b), h: ((Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360) % 360 };
  const w = Math.min(c.r, c.g, c.b) / 255, bl = 1 - Math.max(c.r, c.g, c.b) / 255;
  return [
    ["HEX", hex(c)],
    ["RGB", `rgb(${Math.round(c.r)} ${Math.round(c.g)} ${Math.round(c.b)}${al(c)})`],
    ["HSL", `hsl(${Math.round(hsl.h)} ${Math.round(hsl.s * 100)}% ${Math.round(hsl.l * 100)}%${al(c)})`],
    ["HWB", `hwb(${Math.round(hsl.h)} ${Math.round(w * 100)}% ${Math.round(bl * 100)}%${al(c)})`],
    ["HSV / HSB", `${Math.round(hsv.h)}°, ${Math.round(hsv.s * 100)}%, ${Math.round(hsv.v * 100)}%`],
    ["OKLCH", `oklch(${r1(ok.L * 100, 1)}% ${r1(ok.C, 3)} ${r1(ok.h, 1)}${al(c)})`],
    ["Lab", `lab(${r1(lab.L, 1)}% ${r1(lab.a, 1)} ${r1(lab.b, 1)}${al(c)})`],
    ["LCH", `lch(${r1(lab.L, 1)}% ${r1(lch.C, 1)} ${r1(lch.h, 1)}${al(c)})`],
    ["CMYK", `${cmy(c.r)}%, ${cmy(c.g)}%, ${cmy(c.b)}%, ${Math.round(k * 100)}%`],
    ["Android ARGB", `0x${h2(c.a * 255)}${h2(c.r)}${h2(c.g)}${h2(c.b)}`.toUpperCase().replace("0X", "0x")],
    ["Swift", `UIColor(red: ${r1(c.r / 255, 3)}, green: ${r1(c.g / 255, 3)}, blue: ${r1(c.b / 255, 3)}, alpha: ${r1(c.a, 2)})`],
  ];
}

export const luminance = (c: RGB) => 0.2126 * toLin(c.r) + 0.7152 * toLin(c.g) + 0.0722 * toLin(c.b);
// Text over a background: alpha is flattened first.
export const flatten = (fg: RGB, bg: RGB): RGB => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
export function wcag(fg: RGB, bg: RGB) { const a = luminance(flatten(fg, bg)) + 0.05, b = luminance(bg) + 0.05; return a > b ? a / b : b / a; }
// APCA (SAPC 0.0.98G-4g) lightness contrast, Lc.
export function apca(fg: RGB, bg: RGB) {
  const y = (c: RGB) => { let v = 0.2126729 * (c.r / 255) ** 2.4 + 0.7151522 * (c.g / 255) ** 2.4 + 0.072175 * (c.b / 255) ** 2.4; if (v < 0.022) v += (0.022 - v) ** 1.414; return v; };
  const t = y(flatten(fg, bg)), b = y(bg);
  if (Math.abs(b - t) < 0.0005) return 0;
  if (b > t) { const s = (b ** 0.56 - t ** 0.57) * 1.14; return s < 0.1 ? 0 : (s - 0.027) * 100; }
  const s = (b ** 0.65 - t ** 0.62) * 1.14; return s > -0.1 ? 0 : (s + 0.027) * 100;
}

// Machado, Oliveira & Fernandes (2009), full severity, in linear RGB.
const CVD: Record<string, number[]> = {
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
export const CVD_TYPES = ["protanopia", "deuteranopia", "tritanopia", "achromatopsia"] as const;
export function simulate(c: RGB, type: string, severity = 1): RGB {
  const [R, G, B] = [toLin(c.r), toLin(c.g), toLin(c.b)];
  let out: number[];
  if (type === "achromatopsia") { const y = 0.2126 * R + 0.7152 * G + 0.0722 * B; out = [y, y, y]; }
  else { const m = CVD[type]; out = [m[0] * R + m[1] * G + m[2] * B, m[3] * R + m[4] * G + m[5] * B, m[6] * R + m[7] * G + m[8] * B]; }
  const mix = out.map((v, i) => [R, G, B][i] * (1 - severity) + v * severity);
  return { r: fromLin(mix[0]), g: fromLin(mix[1]), b: fromLin(mix[2]), a: c.a };
}
// For a whole canvas: a lookup per channel keeps it fast.
export function simulatePixels(d: Uint8ClampedArray, type: string, severity = 1) {
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) lin[i] = toLin(i);
  const m = CVD[type];
  for (let i = 0; i < d.length; i += 4) {
    const R = lin[d[i]], G = lin[d[i + 1]], B = lin[d[i + 2]];
    let o: number[];
    if (!m) { const y = 0.2126 * R + 0.7152 * G + 0.0722 * B; o = [y, y, y]; }
    else o = [m[0] * R + m[1] * G + m[2] * B, m[3] * R + m[4] * G + m[5] * B, m[6] * R + m[7] * G + m[8] * B];
    d[i] = fromLin(R * (1 - severity) + o[0] * severity);
    d[i + 1] = fromLin(G * (1 - severity) + o[1] * severity);
    d[i + 2] = fromLin(B * (1 - severity) + o[2] * severity);
  }
}

// Text colour (black or white) that reads best on a background.
export const onColor = (bg: RGB) => (wcag({ r: 0, g: 0, b: 0, a: 1 }, bg) >= wcag({ r: 255, g: 255, b: 255, a: 1 }, bg) ? "#000000" : "#ffffff");

// The smallest lightness change (in OKLCH) that reaches a target WCAG ratio.
export function fixContrast(fg: RGB, bg: RGB, target: number): RGB | null {
  const { C, h } = rgbToOklch(fg), L0 = rgbToOklch(fg).L;
  let best: RGB | null = null, bestD = 9;
  for (let i = 0; i <= 200; i++) {
    const L = i / 200;
    const c = oklchToRgb(L, C, h, 1);
    if (wcag(c, bg) >= target && Math.abs(L - L0) < bestD) { best = c; bestD = Math.abs(L - L0); }
  }
  return best;
}

// A 50–950 scale around one colour, even in perceived lightness.
export const SCALE_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const SCALE_L = [0.975, 0.94, 0.885, 0.81, 0.71, 0.62, 0.53, 0.45, 0.38, 0.31, 0.22];
export function scale(c: RGB): RGB[] {
  const { C, h } = rgbToOklch(c);
  return SCALE_L.map((L, i) => oklchToRgb(L, C * (i === 0 ? 0.2 : i === 1 ? 0.4 : i === 2 ? 0.65 : i === 10 ? 0.75 : 1), h));
}

export function mix(a: RGB, b: RGB, t: number, space: "srgb" | "oklab" | "linear" = "oklab"): RGB {
  const alpha = a.a + (b.a - a.a) * t;
  if (space === "srgb") return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, a: alpha };
  if (space === "linear") { const f = (x: number, y: number) => fromLin(toLin(x) + (toLin(y) - toLin(x)) * t); return { r: f(a.r, b.r), g: f(a.g, b.g), b: f(a.b, b.b), a: alpha }; }
  const A = rgbToOklab(a), B = rgbToOklab(b);
  const lin = oklabToLinear(A.L + (B.L - A.L) * t, A.A + (B.A - A.A) * t, A.B + (B.B - A.B) * t);
  return { r: fromLin(lin[0]), g: fromLin(lin[1]), b: fromLin(lin[2]), a: alpha };
}

export const rotate = (c: RGB, deg: number) => { const { L, C, h } = rgbToOklch(c); return oklchToRgb(L, C, h + deg, c.a); };
