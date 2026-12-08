// What this browser does with text, measured once per session (and once per font) in the browser
// that's running, so matching a line's look (retype.ts) doesn't assume Chrome's habits. Each value
// replaces a constant the editor once had from Chrome on a Mac:
//
// - legibleFrom(family): the size from which this canvas's default drawing (textRendering and
//   fontKerning "auto") stops matching the page's own text, so the fit also tries the "legible"
//   drawing (optimizeLegibility, kerning on), which does. Was: 20 px for every font (Chrome's
//   switch for system-ui). Chrome: 20 px for the system font, every size for Arial; Safari:
//   never (its canvas draws as its pages do, and has neither knob).
// - opsz(family): whether the font's shapes change with size here (optical sizes: the system font
//   on Apple's systems). Where they don't, a candidate's size settles in one measurement instead of
//   three. Was: assumed everywhere.
// - letterSpacing: whether a canvas has letterSpacing. Without it the fit keeps spacing at 0, so
//   what's matched is what can be drawn. Was: assumed.
// - legible: whether a canvas has textRendering or fontKerning at all (Safari has neither: one
//   way of drawing only).
// - scaledSame: whether text set at s/2 and drawn scaled 2× is the same as text set at s. Where it
//   is, the pixel-ratio candidates (a 2× screenshot shaped at half size) are the same drawing and
//   aren't tried. Was: always tried. (Chrome and Safari: they differ.)
// - bbox: whether measureText's actualBoundingBox* agree with the ink drawn. Safari reports 0 for
//   the left and the advance for the right; there a candidate's extent is measured from its
//   pixels. Was: trusted.
//
// Tests force any of these with window.__shotEngine (set before the editor loads) to check the
// editor under another engine's answers.

export type Engine = { letterSpacing: boolean; legible: boolean; scaledSame: boolean; bbox: boolean };
type Over = Partial<Engine> & { legibleFrom?: number; opsz?: boolean };

// No page to measure in (a worker, Node): no assumption that skips work.
const SAFE: Engine = { letterSpacing: true, legible: true, scaledSame: false, bbox: true };
const over = (): Over => (typeof window !== "undefined" ? (window as unknown as { __shotEngine?: Over }).__shotEngine : undefined) ?? {};
const canMeasure = () => typeof document !== "undefined" && typeof OffscreenCanvas !== "undefined" && !!document.body;

type G = OffscreenCanvasRenderingContext2D & { textRendering?: string; fontKerning?: string };
let cur: Engine | null = null;
export function engine(): Engine {
  if (cur) return cur;
  let e = SAFE;
  if (canMeasure()) try { e = probe(); } catch { e = SAFE; }
  return (cur = { ...e, ...pick(over()) });
}
const pick = (o: Over): Partial<Engine> => Object.fromEntries(Object.entries(o).filter(([k]) => k in SAFE));

function probe(): Engine {
  const g = new OffscreenCanvas(8, 8).getContext("2d") as G;
  const legible = "textRendering" in g || "fontKerning" in g, letterSpacing = "letterSpacing" in g;
  // Scaled drawing: 26 px against 13 px drawn 2×, in the system font (where it would differ).
  const draw = (size: number, k: number) => {
    const c = new OffscreenCanvas(260, 40), d = c.getContext("2d")!;
    d.setTransform(k, 0, 0, k, 0, 0);
    d.font = `${size}px system-ui, -apple-system, sans-serif`;
    d.fillText("Hamburgefonstiv", 4 / k, 30 / k);
    return d.getImageData(0, 0, 260, 40).data;
  };
  const a = draw(26, 1), b = draw(13, 2);
  let diff = 0;
  for (let i = 3; i < a.length; i += 4) diff += Math.abs(a[i] - b[i]);
  const scaledSame = diff / (a.length / 4) < 0.05;
  // Bounding boxes against the ink (an H has room on its left).
  const c = new OffscreenCanvas(200, 120), d = c.getContext("2d", { willReadFrequently: true })!;
  d.font = "60px Arial, Helvetica, sans-serif";
  const m = d.measureText("Hxg");
  d.fillText("Hxg", 50, 80);
  const px = d.getImageData(0, 0, 200, 120).data;
  let x0 = 200, x1 = -1, y0 = 120, y1 = -1;
  for (let y = 0; y < 120; y++) for (let x = 0; x < 200; x++) if (px[(y * 200 + x) * 4 + 3] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const ok = (v: number, want: number) => Number.isFinite(v) && Math.abs(v - want) <= 1.5;
  const bbox = x1 > 0 && ok(m.actualBoundingBoxAscent, 80 - y0) && ok(m.actualBoundingBoxDescent, y1 + 1 - 80) && ok(m.actualBoundingBoxLeft, 50 - x0) && ok(m.actualBoundingBoxRight, x1 + 1 - 50);
  return { letterSpacing, legible, scaledSame, bbox };
}

// Per font, measured when it's first a candidate.
const SAMPLE = "AVAV To Wa office fluffy Yo. Account settings Welcome back 0123";
const fonts = new Map<string, { legibleFrom: number; opsz: boolean }>();
function font(family: string) {
  let f = fonts.get(family);
  if (f) return f;
  f = { legibleFrom: 20, opsz: true };
  if (canMeasure()) try { f = probeFont(family); } catch { /* the safe guess */ }
  fonts.set(family, f);
  return f;
}
function probeFont(family: string) {
  const g = new OffscreenCanvas(8, 8).getContext("2d") as G;
  const sizes: number[] = [];
  for (let s = 8; s <= 40; s++) sizes.push(s);
  // The page's widths, read in one layout.
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  box.style.cssText = "position:absolute;left:-10000px;top:0;visibility:hidden;contain:strict;width:1px;height:1px;overflow:hidden";
  const spans = sizes.map((s) => {
    const e = document.createElement("span");
    e.textContent = SAMPLE;
    e.style.cssText = "position:absolute;white-space:pre";
    e.style.font = `${s}px ${family}`;
    box.appendChild(e);
    return e;
  });
  document.body.appendChild(box);
  const page = spans.map((e) => e.getBoundingClientRect().width);
  box.remove();
  const canvas = sizes.map((s) => {
    g.font = `${s}px ${family}`;
    if ("textRendering" in g) g.textRendering = "auto";
    if ("fontKerning" in g) g.fontKerning = "auto";
    return g.measureText(SAMPLE).width;
  });
  // From the first size where the default stops matching, if no bigger one matches again.
  let legibleFrom = Infinity;
  if ("textRendering" in g || "fontKerning" in g) for (let i = sizes.length - 1; i >= 0 && Math.abs(canvas[i] - page[i]) > 0.3; i--) legibleFrom = sizes[i];
  if (legibleFrom === sizes[0]) legibleFrom = 0;
  // Optical sizes: width per pixel of size, small against big.
  const opsz = Math.abs(canvas[3] / sizes[3] / (canvas[canvas.length - 1] / sizes[sizes.length - 1]) - 1) > 0.004;
  return { legibleFrom, opsz };
}
export const legibleFrom = (family: string) => { const o = over(); return !engine().legible ? Infinity : o.legibleFrom ?? font(family).legibleFrom; };
export const opsz = (family: string) => over().opsz ?? font(family).opsz;
