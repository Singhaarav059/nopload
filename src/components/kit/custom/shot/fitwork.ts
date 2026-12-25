// Where a line's font is matched (retype.ts): in the worker when it draws every candidate font
// exactly as this page does, else here. Checked by fingerprints (fit-job.ts print) of each
// candidate, drawn here and there with the line's own words; one differing pixel keeps the
// matching on the page. The answer is kept per set of fonts and words.
import { servedSources, type FaceSource } from "@/lib/kit/lib/fonts";
import { print, type Draw } from "./fit-job";
import { fitEnv, fitLine, type Fit, type FitEnv } from "./retype";
import type { Vision } from "./vision";

// The site's own fonts as the page's stylesheets add them, for the families the search tries.
function siteSources(env: FitEnv): FaceSource[] {
  const out: FaceSource[] = [];
  if (typeof document === "undefined") return out;
  const names = env.cands.map((c) => c.family).join(",");
  for (const sheet of Array.from(document.styleSheets)) {
    let top: CSSRuleList;
    try { top = sheet.cssRules; } catch { continue; }
    // (Font faces can sit inside layers, media or supports rules.)
    const rules: CSSRule[] = [], walk = (l: CSSRuleList) => { for (const r of Array.from(l)) { rules.push(r); if ("cssRules" in r) walk((r as CSSGroupingRule).cssRules); } };
    walk(top);
    for (const r of rules) {
      if (!(r instanceof CSSFontFaceRule)) continue;
      const st = r.style, family = st.getPropertyValue("font-family").replace(/^["']|["']$/g, "").trim();
      if (!family || !names.includes(family)) continue;
      const base = sheet.href ?? location.href;
      const src = st.getPropertyValue("src").replace(/url\((["']?)([^"')]+)\1\)/g, (_, q, u) => `url(${q}${new URL(u, base).href}${q})`);
      const v = (p: string) => st.getPropertyValue(p).trim() || undefined;
      const desc: FontFaceDescriptors = { weight: v("font-weight"), style: v("font-style"), unicodeRange: v("unicode-range"), display: v("font-display") as FontDisplay | undefined, ascentOverride: v("ascent-override"), descentOverride: v("descent-override"), lineGapOverride: v("line-gap-override"), sizeAdjust: v("size-adjust") } as FontFaceDescriptors;
      for (const k of Object.keys(desc) as (keyof FontFaceDescriptors)[]) if (desc[k] === undefined) delete desc[k];
      out.push({ family, src, desc });
    }
  }
  return out;
}

const calibration = new WeakMap<Vision, Map<string, Promise<boolean>>>();
const MAX_CALIBRATIONS = 32;
let where: "worker" | "page" | null = null, differ: string[] = [];
// Where the last line was matched, and the fonts the worker last drew differently (tests read them).
export const fitWhere = () => ({ where, differ });

async function agrees(vision: Vision, env: FitEnv, sources: FaceSource[], text: string): Promise<boolean> {
  const draws: Draw[] = [];
  for (const c of env.cands) for (const weight of [400, 700]) for (const size of [13, 40]) for (const legible of env.E.legible ? [false, true] : [false]) draws.push({ family: c.family, weight, size, italic: false, legible });
  // The page's fonts are loaded for the words first (the worker loads its own the same way).
  if (typeof document !== "undefined") await Promise.all(env.cands.flatMap((c) => [400, 700].map((w) => document.fonts.load(`${w} 40px ${c.family}`, text).catch(() => []))));
  const here = draws.map((d) => print(d, text));
  try {
    const there = await vision.fit<number[]>({ op: "probe", sources, text, draws });
    differ = [...new Set(draws.filter((d, i) => there[i] !== here[i]).map((d) => `${d.family} ${d.weight} ${d.size}${d.legible ? " legible" : ""}`))];
    return there.length === here.length && !differ.length;
  } catch { return false; }
}

export async function fitAnywhere(vision: Vision | null, cover: Float32Array, w: number, h: number, text: string, opts: { top: number; base: number; ink?: string; faces?: [string, string][] }): Promise<Fit> {
  const env = fitEnv(opts.faces), words = text.trim();
  if (vision?.canFit()) {
    const sources = [...servedSources(), ...siteSources(env)];
    let matches = calibration.get(vision);
    if (!matches) calibration.set(vision, matches = new Map());
    const key = JSON.stringify([env.cands, env.E.legible, sources, words]);
    const ok = matches.get(key) ?? agrees(vision, env, sources, words);
    matches.delete(key);
    matches.set(key, ok);
    if (matches.size > MAX_CALIBRATIONS) {
      const oldest = matches.keys().next();
      if (!oldest.done) matches.delete(oldest.value);
    }
    if (await ok) {
      try {
        const r = await vision.fit<Fit>({ op: "fit", sources, text, cover, w, h, opts, env });
        where = "worker";
        return r;
      } catch { /* matched here instead */ }
    }
  }
  where = "page";
  return fitLine(cover, w, h, text, opts, env);
}
