// The fonts a page's text is drawn in, for Edit PDF's text box: while a paragraph is being
// typed in, its letters are set in the PDF's own embedded font (the very glyphs the page
// draws), not a look-alike, so nothing changes shape when typing starts.
//
// pdf.js hands each font over already made into an OpenType file (fontExtraProperties keeps its
// bytes); each becomes a FontFace of its own. A font only qualifies when typed letters reach its
// glyphs: subsets drawn by glyph number (Identity-H CID fonts) and Type 3 fonts don't, which a
// line of the page's own text, measured in the face and compared with the width the PDF gives
// it, shows. The text box lists the bundled stand-in after it, for letters a subset lacks.

import type { FracRect } from "./edit";

export type RunFont = { box: FracRect; family: string; bold: boolean; italic: boolean };

type FontObj = { data?: Uint8Array; isType3Font?: boolean; bold?: boolean; black?: boolean; italic?: boolean; name?: string; loadedName?: string };

let n = 0;
const made = new WeakMap<object, Promise<string | null>>();
const byDoc = new WeakMap<object, Map<string, Promise<string | null>>>();
let measure: CanvasRenderingContext2D | null = null;

async function faceFor(key: object, font: FontObj): Promise<string | null> {
  let p = made.get(key);
  if (!p) {
    p = (async () => {
      if (font.isType3Font || typeof FontFace === "undefined") return null;
      // Not embedded (Helvetica, Times): the face pdf.js made for it from the device's own fonts, if it drew the page here.
      if (!font.data?.length) {
        const name = font.loadedName;
        return name && [...document.fonts].some((f) => f.family.replace(/"/g, "") === name) ? name : null;
      }
      const family = `AllKit PDF ${++n}`;
      const face = new FontFace(family, font.data.slice());
      await face.load();
      document.fonts.add(face);
      return family;
    })().catch(() => null);
    made.set(key, p);
  }
  return p;
}

export async function pageFonts(file: Blob, pageIndex: number): Promise<RunFont[]> {
  const { docFor } = await import("./thumbs");
  const doc = await docFor(file);
  const page = await doc.getPage(pageIndex + 1);
  // Drawing operators first: they bring every font of the page across from the worker.
  await page.getOperatorList();
  const tc = await page.getTextContent();
  const vp = page.getViewport({ scale: 1 });
  let fonts = byDoc.get(doc);
  if (!fonts) { fonts = new Map(); byDoc.set(doc, fonts); }
  const out: RunFont[] = [];
  measure ??= document.createElement("canvas").getContext("2d");
  for (const it of tc.items) {
    if (!("str" in it) || !it.str.trim() || !it.fontName || !page.commonObjs.has(it.fontName)) continue;
    const font = page.commonObjs.get(it.fontName) as FontObj;
    let fam = fonts.get(it.fontName);
    if (!fam) { fam = faceFor(font, font); fonts.set(it.fontName, fam); }
    const family = await fam;
    if (!family || !measure) continue;
    const [a, b, c, d, e, f] = it.transform as number[];
    const size = Math.hypot(c, d) || Math.hypot(a, b);
    if (!size) continue;
    // Typed letters reach this face's glyphs: the page's own words measure as wide in it as drawn.
    const chars = [...it.str].length;
    if (chars >= 3 && it.width > 0) {
      measure.font = `100px "${family}"`;
      const ratio = (measure.measureText(it.str).width * size) / 100 / it.width;
      if (!(ratio > 0.9 && ratio < 1.1)) continue;
    } else if (chars < 3) continue;
    const corners = [[e, f + size * 0.85], [e + it.width, f + size * 0.85], [e, f - size * 0.25], [e + it.width, f - size * 0.25]].map(([x, y]) => vp.convertToViewportPoint(x, y));
    const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
    out.push({
      box: { x: Math.min(...xs) / vp.width, y: Math.min(...ys) / vp.height, w: (Math.max(...xs) - Math.min(...xs)) / vp.width, h: (Math.max(...ys) - Math.min(...ys)) / vp.height },
      family, bold: Boolean(font.bold || font.black), italic: Boolean(font.italic),
    });
  }
  return out;
}

// The embedded face of the text inside a box (the one covering most of it), if any qualifies.
export function fontIn(runs: RunFont[] | null | undefined, b: FracRect): RunFont | null {
  let best: RunFont | null = null, area = 0;
  for (const r of runs ?? []) {
    const ix = Math.min(r.box.x + r.box.w, b.x + b.w) - Math.max(r.box.x, b.x), iy = Math.min(r.box.y + r.box.h, b.y + b.h) - Math.max(r.box.y, b.y);
    if (ix <= 0 || iy <= 0 || ix * iy <= area) continue;
    area = ix * iy; best = r;
  }
  return best;
}
