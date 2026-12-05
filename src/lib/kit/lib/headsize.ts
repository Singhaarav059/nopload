// Passport photos: where the head is in a picture (from the subject mask the
// on-device model makes) and whether its size fits a country's rule. Pure
// functions on a mask (a byte a pixel, 255 = person); nothing here loads a model.

// A rule is the chin-to-crown height as a share of the photo's height.
export type HeadRule = { min: number; max: number; who: string };
const mm = (lo: number, hi: number, of: number, who: string): HeadRule => ({ min: lo / of, max: hi / of, who });
export const GENERAL_RULE: HeadRule = { min: 0.7, max: 0.8, who: "ICAO guide, 70–80% of the photo's height" };
// Published head sizes for the sizes the tool offers. Sizes with no entry use the ICAO guide.
export const HEAD_RULES: Record<string, HeadRule> = {
  "35x45": mm(31.5, 36, 45, "ICAO 35×45 mm: EU and Schengen, India, Australia"),
  "51x51": mm(25.4, 34.9, 50.8, "US passport and visa: 1 to 1⅜ in"),
  "33x48": mm(28, 33, 48, "China visa: 28–33 mm"),
  "50x70": mm(31, 36, 70, "Canada passport: 31–36 mm"),
};
export const ruleFor = (size: string): HeadRule => HEAD_RULES[size.trim().toLowerCase().replace(/\s+/g, "").replace(/mm$/, "")] ?? GENERAL_RULE;

export type Head = { top: number; chin: number; method: "neck" | "proportion" }; // shares of the picture's height (0 = top)

// The crown is the first row the person reaches. The chin has no edge in a mask, so it is
// found from the neck: the head is widest near the top, the neck is the narrowest row below
// the jaw, and the chin is where the jaw has narrowed almost to that width. With no neck to see (a high collar, hair over
// the shoulders) the head is taken as about 1.35 times as tall as it is wide.
export function headOf(mask: Uint8Array, w: number, h: number): Head | null {
  const width = new Float32Array(h);
  for (let y = 0; y < h; y++) { let n = 0; for (let x = 0; x < w; x++) if (mask[y * w + x] > 127) n++; width[y] = n; }
  const floor = Math.max(3, w * 0.02);
  let top = 0;
  while (top < h && width[top] < floor) top++;
  if (top >= h - 4) return null;
  let bottom = h - 1;
  while (bottom > top && width[bottom] < floor) bottom--;
  const k = Math.max(1, Math.round(h * 0.01)), sm = new Float32Array(h);
  for (let y = 0; y < h; y++) { let s = 0, c = 0; for (let j = -k; j <= k; j++) { const v = width[y + j]; if (v !== undefined) { s += v; c++; } } sm[y] = s / c; }
  const span = bottom - top;
  // The widest row in the top part of the person: the head (or the hair).
  let yw = top, ww = 0;
  for (let y = top; y <= Math.min(bottom, top + span * 0.45); y++) if (sm[y] > ww) { ww = sm[y]; yw = y; }
  const lim = Math.min(bottom, Math.round(top + ww * 1.9));
  let yn = yw, wn = Infinity;
  for (let y = yw; y <= lim; y++) if (sm[y] < wn) { wn = sm[y]; yn = y; }
  if (yn > yw + ww * 0.25 && wn < ww * 0.85) {
    // The chin is where the jaw has narrowed to within 15% of the neck's width.
    let yc = yw;
    while (yc < yn && sm[yc] > wn + 0.15 * (ww - wn)) yc++;
    return { top: top / h, chin: Math.min(bottom, yc) / h, method: "neck" };
  }
  return { top: top / h, chin: Math.min(bottom, top + ww * 1.35) / h, method: "proportion" };
}

export type HeadCheck = { share: number; ok: boolean; low: boolean; high: boolean; inside: boolean };
// `top` and `chin` as shares of the photo's height (the photo as it will be cut).
export function checkHead(rule: HeadRule, top: number, chin: number): HeadCheck {
  const share = chin - top, eps = 0.003;
  const low = share < rule.min - eps, high = share > rule.max + eps, inside = top >= 0 && chin <= 1;
  return { share, ok: !low && !high && inside, low, high, inside };
}

// The zoom and lift that put the head in the middle of its range, centred a little above the
// photo's middle, without ever showing the picture's edge. The picture covers the photo at
// scale `max(pw/iw, ph/ih) × zoom` (as the tool draws it); `head` is in shares of its height.
export function fitHead(rule: HeadRule, head: Head, pw: number, ph: number, iw: number, ih: number): { zoom: number; up: number } {
  const target = (rule.min + rule.max) / 2, base = Math.max(pw / iw, ph / ih);
  const z = Math.max(1, (target * ph) / ((head.chin - head.top) * ih * base));
  const h = ih * base * z, yc = ((head.top + head.chin) / 2) * h;
  // y_photo = (ph - h)/2 - up × ph + yc; the head's centre goes to 47% of the photo.
  const up = ((ph - h) / 2 + yc - 0.47 * ph) / ph, lim = Math.max(0, (h - ph) / (2 * ph));
  return { zoom: z, up: Math.max(-lim, Math.min(lim, up)) };
}

// Where a head ends up in the photo for a given zoom and lift (shares of the photo's height).
export function headInPhoto(head: Head, pw: number, ph: number, iw: number, ih: number, zoom: number, up: number): { top: number; chin: number } {
  const h = ih * Math.max(pw / iw, ph / ih) * zoom, y0 = (ph - h) / 2 - up * ph;
  return { top: (y0 + head.top * h) / ph, chin: (y0 + head.chin * h) / ph };
}
