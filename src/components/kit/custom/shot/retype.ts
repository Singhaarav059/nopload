// Matching a line of text in the picture so it can be retyped and look original.
//
// The worker gives the line's background (rebuilt under the letters) and each pixel's ink
// coverage, un-mixed from it, and the ink colour from the letters' solid cores. Here every
// candidate font and weight is drawn with the words as read, sized from the letters' height and
// spaced from their width, and scored by least squares against that coverage. The best few are
// refined over size, letter spacing and a sub-pixel origin (coordinate descent with shrinking
// steps), the weight is tried either side, and last the anti-alias curve (coverage^gamma) that
// makes the drawn edges as soft or as hard as the original's. Drawing uses the same code as the
// editor's text (text.ts), so what was matched is what is drawn.
//
// Where it runs: in the site's worker (fit-job.ts) when the worker draws every candidate font
// exactly as the page does (checked once, pixel for pixel; the site's and the served fonts are
// handed to it), else here on the page, giving the page back every few milliseconds. What the
// page alone can tell (engine.ts's answers, which fonts the device has) is measured here and
// passed along as a FitEnv, so both places search the same candidates the same way.
//
// What depends on how this browser draws text (when its canvas's default drawing differs from
// its pages', whether fonts change shape with size, letter spacing, bounding boxes, scaled
// drawing) is measured in this browser (engine.ts), not assumed from Chrome.
import { MORE_FONTS, installed } from "@/lib/kit/lib/editfonts";
import { engine, legibleFrom, opsz, type Engine } from "./engine";
import { JOINED, setFont } from "./text";

export type Fit = { font: string; family: string; italic: boolean; size: number; weight: number; ls: number; ox: number; oy: number; gamma: number; legible: boolean; dpr: number; score: number };

export type Cand = { font: string; family: string; italic?: boolean };
// What the search needs to know of this browser, measured on the page.
export type FitEnv = { E: Engine; cands: Cand[]; leg: Record<string, number>; op: Record<string, boolean> };
let fams: Cand[] | null = null;
function candidates(): Cand[] {
  if (fams) return fams;
  const out: Cand[] = [];
  for (const [key, , css] of MORE_FONTS) {
    if (key === "sys-comic" || key === "sys-impact") continue;
    let family = css;
    if (css.startsWith("var:")) {
      const v = typeof document !== "undefined" ? getComputedStyle(document.body).getPropertyValue(css.slice(4)).trim() : "";
      if (!v) continue;
      family = v;
    } else if (!installed(family)) continue;
    // One family each, as the browser resolves it: the same face twice is checked once.
    if (!out.some((c) => c.family === family)) out.push({ font: key, family });
  }
  return (fams = out);
}

// Async: the search gives the page back every few milliseconds, so typing in the line (opened at
// once with a first guess, quickFit) never waits on it.
// The device's fonts and the served ones (fonts.ts matchFaces), which every device has. A served
// clone only where the device has no font of its kind: a phone without Times or Georgia gets
// the serif clones; a computer with them matches its own.
const KIND: Record<string, string[]> = { tinos: ['"Times New Roman"', "Georgia"], caladea: ['"Times New Roman"', "Georgia", "Cambria"], arimo: ["Arial", "Helvetica"], carlito: ["Arial", "Helvetica", "Calibri"], cousine: ['"Courier New"', "Menlo", "Consolas"] };
export function fitEnv(faces: [string, string][] = []): FitEnv {
  const cands = [...candidates(), ...faces.filter(([k, f]) => !candidates().some((c) => c.family === f) && !(KIND[k] ?? []).some((o) => installed(o))).map(([font, family]) => ({ font, family }))];
  return { E: engine(), cands, leg: Object.fromEntries(cands.map((c) => [c.family, legibleFrom(c.family)])), op: Object.fromEntries(cands.map((c) => [c.family, opsz(c.family)])) };
}

export async function fitLine(cover: Float32Array, w: number, h: number, text: string, opts: { top: number; base: number; ink?: string; faces?: [string, string][] }, env: FitEnv = fitEnv(opts.faces)): Promise<Fit> {
  let due = performance.now() + 10;
  const breathe = async () => { if (performance.now() > due) { await new Promise((r) => setTimeout(r, 0)); due = performance.now() + 10; } };
  const words = text.trim();
  // (Letters that join, Devanagari and its kin, are never spaced: the search doesn't try it.)
  const E = JOINED.test(text) ? { ...env.E, letterSpacing: false } : env.E;
  const c = new OffscreenCanvas(w, h), g = c.getContext("2d", { willReadFrequently: true })!;
  // The observed letters' extent (coverage over half).
  let x0 = w, x1 = -1, y0 = h, y1 = -1, sum2 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = cover[y * w + x];
    sum2 += a * a;
    if (a > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) { x0 = 0; x1 = w - 1; y0 = opts.top; y1 = opts.base; }
  // Coverage that is solid in only a few places (a heading's ink unevenly shaded, as in a picture
  // made by a generator) gives a box far smaller than the letters: then the fainter coverage
  // says where they are, and the found top and baseline how tall.
  if (y1 - y0 + 1 < 0.6 * (opts.base - opts.top)) {
    let a0 = w, a1 = -1;
    for (let y = Math.max(0, Math.floor(opts.top)); y < Math.min(h, Math.ceil(opts.base)); y++) for (let x = 0; x < w; x++) if (cover[y * w + x] > 0.2) { if (x < a0) a0 = x; if (x > a1) a1 = x; }
    if (a1 >= 0) { x0 = Math.min(x0, a0); x1 = Math.max(x1, a1); }
    y0 = Math.min(y0, Math.round(opts.top)); y1 = Math.max(y1, Math.round(opts.base) - 1);
  }
  const obsW = x1 - x0 + 1, obsH = y1 - y0 + 1, n = [...words].length;
  // Big lettering is matched at a smaller size (its capitals ~64 px), where every try costs a
  // fraction: its shape is all there, and the answer scales back exactly.
  if (obsH > 96) {
    const f = 64 / obsH, sw = Math.max(1, Math.round(w * f)), sh = Math.max(1, Math.round(h * f)), small = new Float32Array(sw * sh);
    for (let j = 0; j < sh; j++) for (let i = 0; i < sw; i++) {
      let sum = 0, cnt = 0;
      for (let y = Math.floor(j / f); y < Math.min(h, Math.floor((j + 1) / f)); y++) for (let x = Math.floor(i / f); x < Math.min(w, Math.floor((i + 1) / f)); x++) { sum += cover[y * w + x]; cnt++; }
      small[j * sw + i] = cnt ? sum / cnt : 0;
    }
    const r = await fitLine(small, sw, sh, text, { ...opts, top: opts.top * f, base: opts.base * f }, env);
    return { ...r, size: r.size / f, ls: r.ls / f, ox: r.ox / f, oy: r.oy / f, dpr: 1 };
  }

  // `lg`: drawn the way pages draw text of 20 px and up (kerning and ligatures on).
  const render = (cand: Cand, weight: number, size: number, ls: number, ox: number, oy: number, lg: boolean, k = 1) => {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    setFont(g, { family: cand.family, weight, size, italic: !!cand.italic, ls, legible: lg, dpr: k });
    g.setTransform(k, 0, 0, k, 0, 0);
    // In the ink's own colour: the browser draws light text with different edges than dark.
    g.fillStyle = opts.ink ?? "#000";
    g.fillText(words, ox / k, oy / k);
    g.setTransform(1, 0, 0, 1, 0, 0);
    return g.getImageData(0, 0, w, h).data;
  };
  const cost = (a: Uint8ClampedArray, gamma = 1) => {
    let e = 0;
    if (gamma === 1) for (let i = 0; i < w * h; i++) { const d = a[i * 4 + 3] / 255 - cover[i]; e += d * d; }
    else for (let i = 0; i < w * h; i++) { const d = Math.pow(a[i * 4 + 3] / 255, gamma) - cover[i]; e += d * d; }
    return e / Math.max(1e-6, sum2);
  };
  // A first guess for a family and weight: size from height, spacing from width, origin from the
  // extent.
  // Measured at the size itself, not scaled from a big one: system fonts change their shapes
  // with size (optical sizes), so 100 px letters scaled down aren't 16 px letters.
  const metrics = (cand: Cand, weight: number, size: number, lg: boolean, k: number) => {
    setFont(g, { family: cand.family, weight, size, italic: !!cand.italic, ls: 0, legible: lg, dpr: k });
    const m = g.measureText(words);
    if (E.bbox) return { asc: m.actualBoundingBoxAscent * k, desc: m.actualBoundingBoxDescent * k, left: m.actualBoundingBoxLeft * k, right: m.actualBoundingBoxRight * k };
    return inkBox(cand, weight, size, lg, k, m.width * k);
  };
  // Where measureText's boxes can't be trusted (engine.ts): the extent of the drawn letters,
  // counted as the observed letters are (coverage over half).
  let ink: OffscreenCanvasRenderingContext2D | null = null;
  const inkBox = (cand: Cand, weight: number, size: number, lg: boolean, k: number, adv: number) => {
    const pad = Math.ceil(size) + 4, cw = Math.ceil(adv + 2 * pad), chh = Math.ceil(size * 3) + 8, base = Math.ceil(size * 2) + 4;
    if (!ink || ink.canvas.width < cw || ink.canvas.height < chh) ink = new OffscreenCanvas(Math.max(cw, ink?.canvas.width ?? 0), Math.max(chh, ink?.canvas.height ?? 0)).getContext("2d", { willReadFrequently: true })!;
    const d = ink;
    d.setTransform(1, 0, 0, 1, 0, 0);
    d.clearRect(0, 0, cw, chh);
    setFont(d, { family: cand.family, weight, size, italic: !!cand.italic, ls: 0, legible: lg, dpr: k });
    d.setTransform(k, 0, 0, k, 0, 0);
    d.fillStyle = "#000";
    d.fillText(words, pad / k, base / k);
    d.setTransform(1, 0, 0, 1, 0, 0);
    const px = d.getImageData(0, 0, cw, chh).data;
    let X0 = cw, X1 = -1, Y0 = chh, Y1 = -1;
    for (let y = 0; y < chh; y++) for (let x = 0; x < cw; x++) if (px[(y * cw + x) * 4 + 3] > 127) { if (x < X0) X0 = x; if (x > X1) X1 = x; if (y < Y0) Y0 = y; if (y > Y1) Y1 = y; }
    if (X1 < 0) return { asc: 0, desc: 0, left: 0, right: 0 };
    return { asc: base - Y0, desc: Y1 + 1 - base, left: pad - X0, right: X1 + 1 - pad };
  };
  const guess = (cand: Cand, weight: number, lg: boolean, k = 1) => {
    // Two readings: the size from the letters' height (the width's difference is spacing), and
    // from their width with no extra spacing; each settled over three measurements.
    let sizeH = obsH / 0.95, sizeW = sizeH;
    // A font without optical sizes scales exactly: one measurement settles it.
    for (let it = 0, its = (env.op[cand.family] ?? true) ? 3 : 1; it < its; it++) {
      const a = metrics(cand, weight, sizeH, lg, k), b = metrics(cand, weight, sizeW, lg, k);
      if (!(a.asc + a.desc > 0)) return null;
      sizeH *= obsH / (a.asc + a.desc);
      sizeW *= obsW / Math.max(1, b.left + b.right);
    }
    const at = (size: number, ls: number) => { const m = metrics(cand, weight, size, lg, k); return { cand, weight, lg, k, size, ls, ox: x0 + m.left, oy: y0 + m.asc }; };
    const mh = metrics(cand, weight, sizeH, lg, k);
    const lsH = n > 1 && E.letterSpacing ? Math.max(-0.12 * sizeH, Math.min(0.2 * sizeH, (obsW - (mh.left + mh.right)) / (n - 1))) : 0;
    const a = at(sizeH, lsH);
    if (!(Math.abs(sizeW - sizeH) < sizeH * 0.15)) return a;
    const b = at(sizeW, 0);
    return cost(render(cand, weight, b.size, b.ls, b.ox, b.oy, lg, k)) < cost(render(cand, weight, a.size, a.ls, a.ox, a.oy, lg, k)) ? b : a;
  };
  type P = NonNullable<ReturnType<typeof guess>> & { e: number };
  const score = (p: Omit<P, "e">): P => ({ ...p, e: cost(render(p.cand, p.weight, p.size, p.ls, p.ox, p.oy, p.lg, p.k ?? 1)) });

  const firsts: P[] = [];
  // The screen's pixel ratio (1×, 2×, 3×) as a candidate too, where the letters are big enough to
  // have come from one; the kerning mode only where the type could be 20 px or more.
  // (Where drawing at half size scaled up is the same drawing, the ratio isn't a choice.)
  const ks = E.scaledSame ? [1] : [1, 2, 3].filter((k) => k === 1 || obsH / k >= 7);
  // The "legible" drawing too where the type could be big enough for the canvas's default to
  // stop matching the page (engine.ts; a little under, as the size is still a guess).
  const mayLegible = (cand: Cand, size: number) => size >= (env.leg[cand.family] ?? 20) * 0.85;
  const cands = env.cands;
  const served = new Set((opts.faces ?? []).map(([k]) => k));
  // (Served faces come in 400 and 700 only: other weights would draw one of those again.)
  for (const cand of cands) for (const weight of served.has(cand.font) ? [400, 700] : [400, 500, 600, 700]) for (const [k, lg] of ks.flatMap((k) => (mayLegible(cand, (obsH * 1.15) / k) ? [[k, false], [k, true]] : [[k, false]]) as [number, boolean][])) {
    await breathe();
    const p = guess(cand, weight, lg, k);
    if (p) firsts.push(score(p));
  }
  if (!firsts.length) return { font: "sys-arial", family: "Arial, sans-serif", italic: false, size: obsH / 0.72, weight: 400, ls: 0, ox: x0, oy: y1, gamma: 1, legible: false, dpr: 1, score: 0 };
  firsts.sort((a, b) => a.e - b.e);

  // Refining: each parameter in turn, both ways, the step halved when neither helps.
  const refine = async (seed: P): Promise<P> => {
    let best = seed;
    const steps = { size: Math.max(0.05, seed.size * 0.02), ls: 0.25, ox: 0.5, oy: 0.5 };
    const perPx = obsW / Math.max(1, seed.size) / Math.max(1, n - 1);
    const axes = E.letterSpacing ? ["size", "ls", "ox", "oy", "both"] as const : ["size", "ox", "oy"] as const;
    const evaluated = new Map<string, P>();
    for (let round = 0; round < 60 && steps.ox > 0.03; round++) {
      await breathe();
      let moved = false;
      for (const k of axes) {
        for (const dir of [1, -1]) {
          const candidate = k === "both"
            ? { ...best, size: best.size + dir * steps.size, ls: best.ls - dir * steps.size * perPx }
            : { ...best, [k]: best[k] + dir * steps[k] };
          if (candidate.size < 0.7 * seed.size || candidate.size > 1.4 * seed.size) continue;
          const key = `${candidate.size}/${candidate.ls}/${candidate.ox}/${candidate.oy}`;
          const q = evaluated.get(key) ?? score(candidate);
          evaluated.set(key, q);
          if (q.e < best.e - 1e-7) { best = q; moved = true; break; }
        }
      }
      if (!moved) { steps.size /= 2; steps.ls /= 2; steps.ox /= 2; steps.oy /= 2; }
    }
    return best;
  };
  // Different families first: the best guess of each of the leading three families.
  const lead: P[] = [];
  for (const p of firsts) { if (!lead.some((q) => q.cand.family === p.cand.family)) lead.push(p); if (lead.length === 3) break; }
  const refined: P[] = [];
  for (const p of lead) refined.push(await refine(p));
  let best = refined.sort((a, b) => a.e - b.e)[0];
  // Slanted: the leading families in italic, where upright doesn't already match (a poster's
  // headings often are).
  if (best.e > 0.002) {
    // The leading text faces (scripts lean of themselves; their italic isn't a thing).
    const script = /cursive|Comic/i;
    const textLead: P[] = [];
    for (const p of firsts) { if (!script.test(p.cand.family) && !textLead.some((q) => q.cand.family === p.cand.family)) textLead.push(p); if (textLead.length === 3) break; }
    for (const p0 of textLead) for (const weight of [p0.weight, 700]) {
      const p = guess({ ...p0.cand, italic: true }, weight, p0.lg, p0.k);
      if (!p) continue;
      const q = await refine(score(p));
      if (q.e < best.e - 0.002) best = q;
    }
  }
  // The weights either side, for the best family.
  for (const weight of [best.weight - 100, best.weight + 100, best.weight - 200, best.weight + 200]) {
    if (weight < 300 || weight > 900) continue;
    const p = guess(best.cand, weight, best.lg, best.k);
    if (!p) continue;
    const q = await refine(score({ ...p, ox: best.ox, oy: best.oy, size: best.size }));
    if (q.e < best.e - 0.002) best = q;
  }
  // Screens set text in round sizes with no extra spacing, nearly always: a round size (whole,
  // then half pixels) with no spacing is taken when it fits about as well, with the origin refitted.
  const place = (p: P): P => {
    let b = p;
    const st = { ox: 0.5, oy: 0.5 };
    for (let r = 0; r < 40 && st.ox > 0.03; r++) {
      let moved = false;
      for (const k of ["ox", "oy"] as const) for (const dir of [1, -1]) {
        const q = score({ ...b, [k]: b[k] + dir * st[k] });
        if (q.e < b.e - 1e-7) { b = q; moved = true; break; }
      }
      if (!moved) { st.ox /= 2; st.oy /= 2; }
    }
    return b;
  };
  // Both ways of drawing are tried at the round sizes (kerning changes the width, which the
  // search may have made up with size or spacing).
  let snap = null as P | null;
  const sizes = [...new Set([Math.round(best.size), Math.floor(best.size), Math.ceil(best.size), Math.round(best.size * 2) / 2])].filter((z) => Math.abs(z - best.size) <= best.size * 0.04);
  outer: for (const size of sizes) {
    // And the pixel ratio (a 2× or 3× screenshot's letters are shaped at half or a third the
    // size), the kerning mode, and the weights either side: these trade off against size, so the
    // free search can settle on a near miss.
    for (const k of E.scaledSame ? [1] : [1, 2, 3]) {
      if (size / k < 6 || (k > 1 && Math.round((size / k) * 2) !== (size / k) * 2)) continue;
      for (const lg of mayLegible(best.cand, size / k) ? [best.lg, !best.lg] : [false]) for (const weight of [best.weight, best.weight + 100, best.weight - 100]) {
        if (weight < 100 || weight > 900) continue;
        await breathe();
        const q = place(score({ ...best, lg, k, size, weight, ls: 0 }));
        if (!snap || q.e < snap.e - 1e-6) snap = q;
        if (snap.e < 0.002) break outer;
      }
    }
  }
  if (snap && snap.e <= best.e * 1.04 + 1e-4) best = snap;
  // The anti-alias curve.
  const a = render(best.cand, best.weight, best.size, best.ls, best.ox, best.oy, best.lg, best.k);
  let gamma = 1, ge = cost(a);
  for (let k = 0.6; k <= 1.6001; k += 0.05) { const e = cost(a, k); if (e < ge) { ge = e; gamma = Math.round(k * 100) / 100; } }
  return { font: best.cand.font, family: best.cand.family, italic: !!best.cand.italic, size: best.size, weight: best.weight, ls: best.ls, ox: best.ox, oy: best.oy, gamma, legible: best.lg, dpr: best.k, score: 1 - ge };
}

// Tall isolated stems with a foot and a cap identify serif display capitals even
// when hand-set letter spacing makes whole-line matching ambiguous.
export function displaySerifs(cover: Float32Array, w: number, h: number, rise: number): boolean {
  if (rise < 48) return false;
  const cols = new Uint16Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (cover[y * w + x] > 0.5) cols[x]++;
  let stems = 0;
  for (let a = 0; a < w;) {
    if (!cols[a]) { a++; continue; }
    let b = a + 1;
    while (b < w && cols[b]) b++;
    if (b - a >= rise * 0.18 && b - a <= rise * 0.62) {
      const rows = Array.from({ length: h }, (_, y) => {
        let n = 0;
        for (let x = a; x < b; x++) if (cover[y * w + x] > 0.5) n++;
        return n;
      });
      const top = rows.findIndex((n) => n >= 3), bottom = h - 1 - [...rows].reverse().findIndex((n) => n >= 3);
      const len = bottom - top + 1;
      if (len >= rise * 0.7) {
        const stem = Math.max(...rows.slice(top + Math.floor(len * 0.26), top + Math.floor(len * 0.74)));
        const head = Math.max(...rows.slice(top, top + Math.ceil(len * 0.18)));
        const foot = Math.max(...rows.slice(bottom - Math.ceil(len * 0.18), bottom + 1));
        if (stem > 0 && Math.min(head, foot) >= stem * 1.4 && ++stems >= 2) return true;
      }
    }
    a = b;
  }
  return false;
}

// A first guess at a line's look, at once: its letters' height gives the size (in the family the
// line is most likely set in: the one matched last in this picture, else the system's), their
// density the weight, the first inked column the start. fitLine refines it afterwards.
export function quickFit(cover: Float32Array, w: number, h: number, opts: { top: number; base: number; family?: string; font?: string }): Fit {
  const top = Math.max(0, Math.floor(opts.top)), base = Math.min(h, Math.ceil(opts.base));
  let x0 = w, sum = 0, n = 0;
  for (let y = top; y < base; y++) for (let x = 0; x < w; x++) { const a = cover[y * w + x]; if (a > 0.5 && x < x0) x0 = x; }
  let x1 = 0;
  for (let y = top; y < base; y++) for (let x = w - 1; x > x1; x--) if (cover[y * w + x] > 0.5) { x1 = x; break; }
  for (let y = top; y < base; y++) for (let x = x0; x <= x1; x++) { sum += cover[y * w + x]; n++; }
  const density = n ? sum / n : 0.3;
  const family = opts.family ?? "system-ui, -apple-system, BlinkMacSystemFont, sans-serif";
  // The family's capital height per pixel of size, measured.
  let cap = 0.72;
  if (meterQ) { meterQ.font = `700 100px ${family}`; const m = meterQ.measureText("H"); if (m.actualBoundingBoxAscent > 0) cap = m.actualBoundingBoxAscent / 100; }
  const size = Math.max(6, (opts.base - opts.top) / cap);
  return { font: opts.font ?? "sys-ui", family, italic: false, size, weight: density > 0.42 ? 700 : density > 0.3 ? 600 : 400, ls: 0, ox: x0 < w ? x0 : 0, oy: opts.base, gamma: 1, legible: size >= 20, dpr: 1, score: 0 };
}
const meterQ = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(1, 1).getContext("2d") : null;
