// ── Editing anything on a page
// Every top-level object of a page through PDFium: text, paths (lines,
// shapes, fills), images, shadings and form XObjects (grouped content, often
// a logo or a whole imported page). Each can be moved, resized, rotated,
// recoloured, put in front or behind, or deleted; an image can be replaced;
// the text of a paragraph (several text objects, line by line) can be set
// again, wrapped to its width in its own font. All changes to a file are
// made in one pass: every target is found by index and checked against what
// was listed before anything changes, so one change can't move another's
// target. FPDFPage_GenerateContent then writes each changed page's content
// again, so nothing removed or replaced is left in it.

import {
  canSetText, fontCovers, fontInfo, geomOf, hugeImage, openDoc, saveDoc, textObjectAt, values, withWide,
  type Box, type Fallback, type FallbackRun, type Mem, type PageGeom,
} from "./pdfium";

export type ObjKind = "text" | "path" | "image" | "shading" | "form";
const KINDS: Record<number, ObjKind> = { 1: "text", 2: "path", 3: "image", 4: "shading", 5: "form" };
export type RGBA = [number, number, number, number];

export type PageObject = {
  index: number; // among the page's top-level objects, back to front
  kind: ObjKind;
  bounds: Box; // user space
  matrix: number[]; // a b c d e f
  // What it was listed as: a change whose target no longer matches is refused.
  sig: string;
  fill: RGBA | null; // text and filled paths
  stroke: RGBA | null; // stroked paths and outlined text
  strokeWidth: number;
  pixels?: [number, number]; // images
  text?: { text: string; font: string; size: number; bold: boolean; italic: boolean; mode: number };
};

const sigOf = (kind: ObjKind, b: Box) => `${kind}:${[b.x0, b.y0, b.x1, b.y1].map((v) => v.toFixed(1)).join(",")}`;

function readObject(x: Mem, page: number, textPage: number, index: number): (PageObject & { handle: number }) | null {
  const { m } = x;
  const o = m.FPDFPage_GetObject(page, index);
  const kind = o ? KINDS[m.FPDFPageObj_GetType(o) as number] : undefined;
  if (!o || !kind) return null;
  const b = values(x, 4, "float", (p) => m.FPDFPageObj_GetBounds(o, p, p + 4, p + 8, p + 12)) ?? [0, 0, 0, 0];
  const bounds = { x0: b[0], y0: b[1], x1: b[2], y1: b[3] };
  const color = (get: (o: number, r: number, g: number, b: number, a: number) => unknown) => values(x, 4, "i32", (p) => get(o, p, p + 4, p + 8, p + 12)) as RGBA | null;
  let fill: RGBA | null = null, stroke: RGBA | null = null;
  if (kind === "text" || kind === "path") {
    fill = color(m.FPDFPageObj_GetFillColor);
    stroke = color(m.FPDFPageObj_GetStrokeColor);
  }
  if (kind === "path") {
    // Fill mode 0 is none; the stroke flag says whether it's outlined.
    const mode = values(x, 2, "i32", (p) => m.FPDFPath_GetDrawMode(o, p, p + 4));
    if (mode && !mode[0]) fill = null;
    if (mode && !mode[1]) stroke = null;
  }
  const obj: PageObject & { handle: number } = {
    handle: o, index, kind, bounds, sig: sigOf(kind, bounds), fill, stroke,
    matrix: values(x, 6, "float", (p) => m.FPDFPageObj_GetMatrix(o, p)) ?? [1, 0, 0, 1, 0, 0],
    strokeWidth: values(x, 1, "float", (p) => m.FPDFPageObj_GetStrokeWidth(o, p))?.[0] ?? 0,
  };
  if (kind === "image") {
    const px = values(x, 2, "i32", (p) => m.FPDFImageObj_GetImagePixelSize(o, p, p + 4));
    if (px) obj.pixels = [px[0] >>> 0, px[1] >>> 0];
  }
  if (kind === "text") {
    const t = textObjectAt(x, page, textPage, index);
    if (t) obj.text = { text: t.text, font: t.font, size: t.size, bold: t.bold, italic: t.italic, mode: m.FPDFTextObj_GetTextRenderMode(o) as number };
  }
  return obj;
}

// The page's objects, back to front, with its geometry. Text objects with no
// visible characters and objects with no area are left out.
export async function pageObjects(bytes: Uint8Array, pageIndex: number): Promise<{ geom: PageGeom; objects: PageObject[] }> {
  const { x, doc, close } = await openDoc(bytes);
  const { m } = x;
  try {
    const page = m.FPDF_LoadPage(doc, pageIndex);
    if (!page) throw new Error(`PDFium could not load page ${pageIndex + 1}`);
    const textPage = m.FPDFText_LoadPage(page);
    try {
      const objects: PageObject[] = [];
      const n = m.FPDFPage_CountObjects(page) as number;
      for (let i = 0; i < n; i++) {
        const o = readObject(x, page, textPage, i);
        if (!o) continue;
        if (o.kind === "text" && !o.text?.text.trim()) continue;
        if (o.bounds.x1 - o.bounds.x0 <= 0 && o.bounds.y1 - o.bounds.y0 <= 0) continue;
        const { handle: _h, ...rest } = o; // eslint-disable-line @typescript-eslint/no-unused-vars
        objects.push(rest);
      }
      return { geom: geomOf(x, page), objects };
    } finally {
      m.FPDFText_ClosePage(textPage);
      m.FPDF_ClosePage(page);
    }
  } finally {
    close();
  }
}

// Whether PDFium opens the file and its first page.
export async function pdfiumOpens(bytes: Uint8Array): Promise<boolean> {
  try {
    const { x, doc, close } = await openDoc(bytes);
    try {
      const page = x.m.FPDF_LoadPage(doc, 0);
      if (!page) return false;
      x.m.FPDF_ClosePage(page);
      return true;
    } finally {
      close();
    }
  } catch {
    return false;
  }
}

// ── Changes

export type Target = { index: number; sig: string };
// A replacement picture: a JPEG goes in as it is; anything else as pixels
// (BGRA, which keeps transparency).
export type NewImage = { jpeg: Uint8Array; width: number; height: number } | { bgra: Uint8Array; width: number; height: number };

export type ObjectChange = Target & {
  page: number;
  remove?: boolean;
  transform?: number[]; // user space, applied on top of the object's own matrix
  fill?: RGBA;
  stroke?: RGBA;
  strokeWidth?: number;
  image?: NewImage;
  // A picture cut down to this box (user space, before `transform`).
  crop?: Box;
  order?: "front" | "back";
};

// New text for one text object, in place: the object keeps its font, spacing
// and position when the font has the glyphs, else it is replaced by objects
// in bundled fonts. "" deletes it.
export type TextChange = Target & { page: number; text: string; move?: number[]; fill?: RGBA; was?: string };

// New text for a paragraph: its text objects are replaced by lines set in
// the first object's font (or bundled fonts where it lacks glyphs), wrapped
// to the paragraph's width, at its line spacing and alignment. `width` (user
// space points) re-wraps it to a new width; `scale` scales the type; `move`
// (user space) shifts it; "\n" starts a new line.
export type ParagraphChange = {
  page: number;
  parts: Target[];
  text: string;
  move?: number[];
  scale?: number;
  width?: number;
  fill?: RGBA;
  align?: Align;
  // The text as listed, where each part's text sits in it ([start, end)) and
  // which line each part is on: with these, a change of text alone is made
  // where it was typed and the rest of the paragraph left as it is
  // (editInPlace); without, the whole paragraph is set again.
  was?: string;
  spans?: [number, number][];
  rows?: number[];
  // Letters [from, to) of `text` in a colour of their own, or bold.
  marks?: { from: number; to: number; fill?: RGBA; bold?: boolean }[];
};
export type Align = "left" | "center" | "right" | "justify";

export type ContentResult = {
  page: number;
  index: number;
  font?: string;
  fallback?: string[]; // bundled fonts used instead of `font`
  error?: "changed" | "script" | "glyphs" | "page" | "image";
};

// What's the same whatever the text: a paragraph's frame, read from its objects.
export type Frame = {
  // Unit vectors along the baseline and up from it, user space.
  dir: [number, number];
  up: [number, number];
  // The first line's baseline at the paragraph's left edge, user space.
  origin: [number, number];
  width: number; // along the baseline
  gap: number; // between baselines
  align: Align;
  scale: number; // the text matrix's scale: user points per text-space point
};

type Live = { handle: number; matrix: number[]; size: number; font: number; fill: RGBA; stroke: RGBA | null; mode: number; text: string; bounds: Box };


const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1];

// The paragraph's frame from its objects (at least one). `size` is the first
// object's font size, for the line spacing of a one-line paragraph.
export function frameOf(parts: { matrix: number[]; bounds: Box; size?: number }[]): Frame {
  const [a, b, c, d] = parts[0].matrix;
  const scale = Math.hypot(a, b) || 1;
  const dir: [number, number] = [a / scale, b / scale];
  // Up is perpendicular to the baseline, on the side the text's y axis points.
  const cross = a * d - b * c;
  const up: [number, number] = cross >= 0 ? [-dir[1], dir[0]] : [dir[1], -dir[0]];
  // Each object's baseline origin and extent along the baseline.
  const lines = parts.map((p) => {
    const corners = [[p.bounds.x0, p.bounds.y0], [p.bounds.x1, p.bounds.y0], [p.bounds.x0, p.bounds.y1], [p.bounds.x1, p.bounds.y1]];
    const along = corners.map((q) => dot(q, dir));
    return { base: dot([p.matrix[4], p.matrix[5]], up), left: Math.min(...along), right: Math.max(...along) };
  });
  // Objects on one baseline make one line.
  const sorted = [...lines].sort((p, q) => q.base - p.base);
  const rows: { base: number; left: number; right: number }[] = [];
  for (const l of sorted) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.base - l.base) < 2) {
      row.left = Math.min(row.left, l.left);
      row.right = Math.max(row.right, l.right);
    } else rows.push({ ...l });
  }
  const left = Math.min(...rows.map((r) => r.left));
  const right = Math.max(...rows.map((r) => r.right));
  const gaps = rows.slice(1).map((r, i) => rows[i].base - r.base).sort((p, q) => p - q);
  const size = (parts[0].size ?? 12) * scale;
  const gap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
  // Alignment: which edge the lines share (the last line is often short).
  const body = rows.length > 2 ? rows.slice(0, -1) : rows;
  const tol = 1.5;
  const sameLeft = body.every((r) => Math.abs(r.left - left) < tol);
  const sameRight = body.every((r) => Math.abs(r.right - right) < tol);
  const mids = body.map((r) => (r.left + r.right) / 2);
  const sameMid = mids.every((v) => Math.abs(v - (left + right) / 2) < tol);
  const align: Align = rows.length < 2 ? "left" : sameLeft && sameRight && rows.length > 2 ? "justify" : sameLeft ? "left" : sameRight ? "right" : sameMid ? "center" : "left";
  const top = rows[0].base;
  return {
    dir, up, scale, align, width: right - left,
    gap: gap || size * 1.2,
    origin: [dir[0] * left + up[0] * top, dir[1] * left + up[1] * top],
  };
}

// Lines of `text` no wider than `width`: words at spaces, and anywhere in
// scripts written without them. `w` measures a string.
export function wrap(text: string, width: number, w: (s: string) => number): string[][] {
  const out: string[][] = [];
  for (const para of text.split("\n")) {
    const words = para.match(/[⺀-鿿가-힯豈-﫿＀-￯]|[^\s⺀-鿿가-힯豈-﫿＀-￯]+/g) ?? [];
    let line: string[] = [];
    const flush = () => {
      out.push(line);
      line = [];
    };
    for (let word of words) {
      // A word longer than the line is cut where it must be.
      while (w(word) > width && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && w(word.slice(0, n)) > width) n--;
        if (line.length) flush();
        line.push(word.slice(0, n));
        flush();
        word = word.slice(n);
      }
      const next = [...line, word];
      if (line.length && w(joinWords(next)) > width) flush();
      line.push(word);
    }
    flush();
    // A paragraph's end is marked for justification (its last line isn't justified).
    (out[out.length - 1] as string[] & { last?: boolean }).last = true;
  }
  return out;
}

const CJK = /[⺀-鿿가-힯豈-﫿＀-￯]/;
// Words of a line joined as they'll be shown: a space between words, none
// next to a CJK character.
export const joinWords = (words: string[]) => words.reduce((s, w, i) => (i && !CJK.test(w[0]) && !CJK.test(words[i - 1].slice(-1)) ? `${s} ${w}` : s + w), "");

// What sets new lines of text for a paragraph: in `first`'s font (bundled
// fonts for characters it lacks: a character always gets the same font, so
// a map is enough), its size, colour, stroke and render mode, along `dir`.
// `measure` gives a string's advance in user space; `put` draws one at a
// baseline point; `made` collects the new objects.
type Setter = { measure: (s: string) => number; put: (s: string, at: [number, number]) => boolean; made: number[]; used?: string[] };
async function setterFor(
  x: Mem, doc: number, first: Live, size: number, scale: number, dir: [number, number], fill: RGBA, text: string,
  covers: (t: string) => boolean, fallback: Fallback, loadFont: (run: FallbackRun) => Promise<number>,
): Promise<Setter | null> {
  const { m } = x;
  const charFont = new Map<string, number>();
  let used: string[] | undefined;
  const plain = text.replace(/\n/g, " ");
  if (!covers(plain)) {
    // Only the characters the font lacks: the rest stay in it.
    const missing = [...new Set(Array.from(plain))].filter((ch) => !/\s/.test(ch) && !covers(ch));
    const runs = await fallback(missing.length ? missing.join("") : plain, fontInfo(x, first.font));
    if (!runs) return null;
    for (const r of runs) {
      const f = await loadFont(r);
      if (!f) return null;
      for (const ch of Array.from(r.text)) charFont.set(ch, f);
    }
    used = [...new Set(runs.map((r) => r.name))];
  }
  const advance = (font: number, ch: string) => (values(x, 1, "float", (p) => m.FPDFFont_GetGlyphWidth(font, ch.codePointAt(0)!, size, p))?.[0] ?? size * 0.5) * scale;
  // Widths by character and font: the wrap measures many substrings.
  const cache = new Map<string, number>();
  const measure = (s: string) => {
    let total = 0;
    for (const ch of Array.from(s)) {
      const f = charFont.get(ch) ?? first.font;
      const k = `${f}:${ch}`;
      let v = cache.get(k);
      if (v === undefined) cache.set(k, (v = advance(f, ch)));
      total += v;
    }
    return total;
  };
  const matrix = first.matrix.slice(0, 4);
  const made: number[] = [];
  const put = (s: string, at: [number, number]) => {
    // Runs of one font, each its own object.
    let pos = at;
    let run = "";
    let runFont = -1;
    const emit = () => {
      if (!run) return true;
      const obj = m.FPDFPageObj_CreateTextObj(doc, runFont, size) as number;
      if (!obj || !withWide(x, run, (p) => m.FPDFText_SetText(obj, p))) {
        if (obj) m.FPDFPageObj_Destroy(obj);
        return false;
      }
      const mp = x.malloc(24);
      [...matrix, pos[0], pos[1]].forEach((v, i) => m.pdfium.setValue(mp + 4 * i, v, "float"));
      m.FPDFPageObj_SetMatrix(obj, mp);
      x.free(mp);
      m.FPDFPageObj_SetFillColor(obj, ...fill);
      if (first.stroke) m.FPDFPageObj_SetStrokeColor(obj, ...first.stroke);
      if (first.mode >= 0) m.FPDFTextObj_SetTextRenderMode(obj, first.mode);
      made.push(obj);
      const wv = measure(run);
      pos = [pos[0] + dir[0] * wv, pos[1] + dir[1] * wv];
      run = "";
      return true;
    };
    for (const ch of Array.from(s)) {
      const f = charFont.get(ch) ?? first.font;
      if (f !== runFont && run) if (!emit()) return false;
      runFont = f;
      run += ch;
    }
    return emit();
  };
  return { measure, put, made, used };
}

// One wrapped line set at `base` (its baseline at the paragraph's left
// edge), `width` wide, aligned; a justified line's words share the spare
// width, except a paragraph's last line.
function setLine(st: Setter, words: string[], base: [number, number], dir: [number, number], width: number, align: Align): boolean {
  const at = (offset: number): [number, number] => [base[0] + dir[0] * offset, base[1] + dir[1] * offset];
  const last = (words as string[] & { last?: boolean }).last;
  if (align === "justify" && !last && words.length > 1) {
    const total = words.reduce((n, w) => n + st.measure(w), 0);
    const space = (width - total) / (words.length - 1);
    let offset = 0;
    for (const w of words) {
      if (!st.put(w, at(offset))) return false;
      offset += st.measure(w) + space;
    }
    return true;
  }
  const s = joinWords(words);
  const lw = st.measure(s);
  return st.put(s, at(align === "center" ? (width - lw) / 2 : align === "right" ? width - lw : 0));
}

// Sets the change's text as new objects in the paragraph's place.
async function typeset(
  x: Mem, doc: number, page: number, parts: Live[], c: ParagraphChange, frame: Frame,
  fonts: { font: number; name: string; covers: (t: string) => boolean }, fallback: Fallback, loadFont: (run: FallbackRun) => Promise<number>,
): Promise<{ made: number[]; fallback?: string[] } | null> {
  const { m } = x;
  const first = parts[0];
  const width = c.width ?? frame.width;
  const gap = frame.gap * (c.scale ?? 1);
  const align = c.align ?? frame.align;
  const text = c.text.replace(/\r/g, "");
  const st = await setterFor(x, doc, first, first.size * (c.scale ?? 1), frame.scale, frame.dir, c.fill ?? first.fill, text, fonts.covers, fallback, loadFont);
  if (!st) return null;
  const lines = wrap(text, width, st.measure);
  const [ox, oy] = c.move ? [frame.origin[0] + c.move[0], frame.origin[1] + c.move[1]] : frame.origin;
  for (const [li, words] of lines.entries()) {
    if (!words.length) continue;
    const base: [number, number] = [ox - frame.up[0] * gap * li, oy - frame.up[1] * gap * li];
    if (!setLine(st, words, base, frame.dir, width, align)) return st.made.splice(0).forEach((h) => m.FPDFPageObj_Destroy(h)), null;
  }
  return { made: st.made, fallback: st.used };
}

// New text for a paragraph, changed where the user typed and the rest of it
// left exactly as it was. The new text is compared with the old: the lines
// before the change keep their objects untouched. A change inside one text
// object is set in that object (its font, spacing and matrix kept), the
// objects after it on the line moving along by the difference in width, as
// long as the line still fits the paragraph and the next line's first word
// still doesn't fit after it (the paragraph wraps the same way). Otherwise
// the text from the changed line on is wrapped again at the paragraph's
// width, in that line's font, until the rest matches the old lines from a
// line boundary: those old lines stay as they were, moved up or down by
// whole lines if the wrapped text took fewer or more. Null when the change
// can't be placed this way (the caller sets the whole paragraph again).
async function editInPlace(
  x: Mem, doc: number, page: number, ps: Live[], c: ParagraphChange, frame: Frame,
  covers: (font: number, t: string) => boolean, fallback: Fallback, loadFont: (run: FallbackRun) => Promise<number>, drop: (handle: number) => void,
): Promise<{ handles: number[]; made: number[]; fallback?: string[] } | null> {
  const { m } = x;
  const was = c.was ?? "", now = c.text.replace(/\r/g, "");
  const spans = c.spans, rowOf = c.rows;
  if (!spans || !rowOf || spans.length !== ps.length || rowOf.length !== ps.length || !now.trim()) return null;
  // Lines broken by hand are listed with "\n" between them: as many as before, or the whole paragraph is set again.
  if ((now.match(/\n/g)?.length ?? 0) !== (was.match(/\n/g)?.length ?? 0)) return null;
  const nRows = Math.max(...rowOf) + 1;
  const rowParts: number[][] = Array.from({ length: nRows }, () => []);
  rowOf.forEach((r, k) => rowParts[r]?.push(k));
  if (rowParts.some((r) => !r.length)) return null;
  const rowStart = rowParts.map((r) => Math.min(...r.map((k) => spans[k][0])));
  const rowEnd = rowParts.map((r) => Math.max(...r.map((k) => spans[k][1])));
  let a = 0;
  while (a < was.length && a < now.length && was[a] === now[a]) a++;
  let s = 0;
  while (s < was.length - a && s < now.length - a && was[was.length - 1 - s] === now[now.length - 1 - s]) s++;
  const b = was.length - s, ins = now.slice(a, now.length - s);
  if (a === b && !ins) return null;

  const { dir, up } = frame;
  const bounds = (h: number) => {
    const v = values(x, 4, "float", (p) => m.FPDFPageObj_GetBounds(h, p, p + 4, p + 8, p + 12)) ?? [0, 0, 0, 0];
    const along = [[v[0], v[1]], [v[2], v[1]], [v[0], v[3]], [v[2], v[3]]].map((q) => dot(q, dir));
    return { min: Math.min(...along), max: Math.max(...along) };
  };
  const shift = (handles: number[], d: number) => {
    if (Math.abs(d) > 1e-6) for (const h of handles) m.FPDFPageObj_Transform(h, 1, 0, 0, 1, dir[0] * d, dir[1] * d);
  };
  const left = Math.min(...ps.map((p) => bounds(p.handle).min));
  const right = left + frame.width;
  // Where the lines' pens start (a letter's side bearing aside).
  const pen = Math.min(...rowParts.map((r) => dot([ps[r[0]].matrix[4], ps[r[0]].matrix[5]], dir)));
  const tol = 1;
  const align = frame.align;
  const found = rowEnd.findIndex((e) => e >= a);
  const r1 = found < 0 ? nRows - 1 : found;
  const widthIn = (o: Live, t: string) =>
    Array.from(t).reduce((n, ch) => n + (values(x, 1, "float", (p) => m.FPDFFont_GetGlyphWidth(o.font, ch.codePointAt(0)!, o.size, p))?.[0] ?? o.size * 0.5), 0) * frame.scale;

  // 1. Inside one object: set there.
  const k = rowParts[r1].find((j) => spans[j][0] <= a && b <= spans[j][1]);
  if (k !== undefined) {
    const o = ps[k];
    const core = was.slice(spans[k][0], spans[k][1]);
    const at = o.text.indexOf(core);
    const lead = at >= 0 ? o.text.slice(0, at) : "", trail = at >= 0 ? o.text.slice(at + core.length) : "";
    const next = lead + core.slice(0, a - spans[k][0]) + ins + core.slice(b - spans[k][0]) + trail;
    if (at >= 0 && /^[\s-]*$/.test(lead + trail) && next.trim() && canSetText(next) && covers(o.font, next)) {
      const row = rowParts[r1].map((j) => ps[j].handle);
      const after = rowParts[r1].slice(rowParts[r1].indexOf(k) + 1).map((j) => ps[j].handle);
      // The difference in advance, which the rest of the line moves by.
      const delta = widthIn(o, next) - widthIn(o, o.text);
      if (withWide(x, next, (p) => m.FPDFText_SetText(o.handle, p))) {
        // Right-aligned and centred lines keep their edge or middle.
        const back = align === "right" ? -delta : align === "center" ? -delta / 2 : 0;
        shift(after, delta);
        shift(row, back);
        const ext = row.map(bounds);
        const lo = Math.min(...ext.map((e) => e.min)), hi = Math.max(...ext.map((e) => e.max));
        const fits = nRows === 1 || (lo >= left - tol && hi <= right + tol);
        let pulls = false;
        // (A line broken by hand doesn't take words from the next.)
        if (fits && r1 < nRows - 1 && align !== "justify" && was[rowStart[r1 + 1] - 1] !== "\n") {
          const word = was.slice(rowStart[r1 + 1], rowEnd[r1 + 1]).match(/^\S+/)?.[0];
          if (word && !/-$/.test(o.text)) pulls = hi + widthIn(ps[rowParts[r1 + 1][0]], ` ${word}`) <= right + tol;
        }
        if (fits && !pulls) return { handles: ps.map((p) => p.handle), made: [] };
        // Back as it was: wrapped again below.
        shift(row, -back);
        shift(after, -delta);
        withWide(x, o.text, (p) => m.FPDFText_SetText(o.handle, p));
      }
    }
  }

  // 2. From the changed line on: wrapped again until the rest is as it was.
  const rest = now.slice(Math.min(a, rowStart[r1])).trim();
  const first = ps[rowParts[r1][0]];
  const st = await setterFor(x, doc, first, first.size, frame.scale, dir, c.fill ?? first.fill, rest, (t) => covers(first.font, t), fallback, loadFont);
  if (!st) return null;
  const lines = wrap(rest, right - pen, st.measure).filter((l) => l.length);
  if (!lines.length) return null;
  const norm = (t: string) => t.replace(/\s+/g, " ").trim();
  const tails = new Map<string, number>();
  for (let q = nRows - 1; q > r1; q--) tails.set(norm(was.slice(rowStart[q])), q);
  let stop = { j: lines.length - 1, q: nRows };
  for (let j = 0; j < lines.length - 1; j++) {
    const q = tails.get(norm(lines.slice(j + 1).map(joinWords).join(" ")));
    if (q !== undefined) {
      stop = { j, q };
      break;
    }
  }
  const base0 = dot([first.matrix[4], first.matrix[5]], up);
  for (let j = 0; j <= stop.j; j++) {
    const bv = base0 - frame.gap * j;
    // A line followed by kept lines isn't the paragraph's last.
    const words = Object.assign([...lines[j]], { last: stop.q < nRows && j === stop.j ? false : (lines[j] as string[] & { last?: boolean }).last });
    if (!setLine(st, words, [dir[0] * pen + up[0] * bv, dir[1] * pen + up[1] * bv], dir, right - pen, align)) {
      st.made.splice(0).forEach((h) => m.FPDFPageObj_Destroy(h));
      return null;
    }
  }
  const removed = rowParts.slice(r1, stop.q).flat();
  const at = Math.min(...removed.map((j) => indexOf(x, page, ps[j].handle)).filter((i) => i >= 0));
  for (const j of removed) drop(ps[j].handle);
  st.made.forEach((obj, n) => m.FPDFPage_InsertObjectAtIndex(page, obj, Math.max(0, at) + n));
  // The lines after, kept, moved by the lines gained or lost.
  const moved = (r1 + stop.j + 1 - stop.q) * frame.gap;
  if (moved) for (const j of rowParts.slice(stop.q).flat()) m.FPDFPageObj_Transform(ps[j].handle, 1, 0, 0, 1, -up[0] * moved, -up[1] * moved);
  const kept = ps.filter((_, j) => !removed.includes(j)).map((p) => p.handle);
  return { handles: [...kept, ...st.made], made: st.made, fallback: st.used };
}

// Styles part of a paragraph, once its text is in place: `handles` are its objects, `text` what
// they say. An object wholly in one style is recoloured as it is; one partly marked is replaced
// by pieces in its own font, each starting exactly where its first letter stood (a new piece
// also starts wherever the letters were spaced by hand), so nothing on the line moves.
// Bold is the font's own letters with an outline in their colour: no second font is needed and
// the widths stay. False when a marked letter can't be found or set again.
function paintMarks(x: Mem, doc: number, page: number, handles: number[], text: string, marks: NonNullable<ParagraphChange["marks"]>, frame: Frame): boolean {
  const { m } = x;
  type Glyph = { ch: string; at: [number, number]; mark: number };
  const of = new Map<number, Glyph[]>(handles.map((h) => [h, []]));
  const tp = m.FPDFText_LoadPage(page);
  if (!tp) return false;
  const live = new Map<number, { font: number; size: number; matrix: number[]; fill: RGBA; stroke: RGBA | null; mode: number }>();
  try {
    const n = m.FPDFText_CountChars(tp) as number, p = x.malloc(16);
    for (let i = 0; i < n; i++) {
      const list = of.get(m.FPDFText_GetTextObject(tp, i) as number);
      if (!list || m.FPDFText_IsGenerated(tp, i) === 1) continue;
      if (!m.FPDFText_GetCharOrigin(tp, i, p, p + 8)) continue;
      list.push({ ch: String.fromCodePoint(m.FPDFText_GetUnicode(tp, i) || 32), at: [m.pdfium.getValue(p, "double"), m.pdfium.getValue(p + 8, "double")], mark: -1 });
    }
    x.free(p);
    for (const h of handles) {
      const at = indexOf(x, page, h), raw = at >= 0 ? textObjectAt(x, page, tp, at) : null, o = at >= 0 ? readObject(x, page, tp, at) : null;
      if (raw && o) live.set(h, { font: raw.fontHandle, size: raw.size, matrix: raw.matrix, fill: raw.fill, stroke: o.stroke, mode: o.text?.mode ?? 0 });
    }
  } finally {
    m.FPDFText_ClosePage(tp);
  }
  // The paragraph read line by line, and its letters matched to the text's (spaces aside: lines
  // and gaps stand for some of them; a hyphen at a line's end isn't in the text).
  const order = handles.filter((h) => of.get(h)!.length && live.has(h)).map((h) => { const g = of.get(h)![0].at; return { h, base: dot(g, frame.up), along: dot(g, frame.dir) }; });
  order.sort((p, q) => (Math.abs(p.base - q.base) > frame.gap * 0.4 ? q.base - p.base : p.along - q.along));
  const letters: { ch: string; mark: number }[] = [];
  let pos = 0;
  for (const ch of Array.from(text)) {
    if (!/\s/.test(ch)) letters.push({ ch, mark: marks.findIndex((k) => k.from <= pos && pos < k.to) });
    pos += ch.length;
  }
  let k = 0, matched = 0;
  for (const { h } of order) {
    let last = -1;
    for (const g of of.get(h)!) {
      if (/\s/.test(g.ch)) { g.mark = last; continue; }
      if (letters[k]?.ch !== g.ch) {
        if (/[-\u00ad\u2010\u0002\ufffe]/.test(g.ch)) { g.mark = last; continue; }
        // Lost the place (a glyph that reads as something else): found again a few letters on, or not at all.
        const ahead = letters.slice(k, k + 6).findIndex((l) => l.ch === g.ch);
        if (ahead < 0) continue;
        k += ahead;
      }
      g.mark = last = letters[k].mark;
      if (g.mark >= 0) matched++;
      k++;
    }
  }
  if (matched < letters.filter((l) => l.mark >= 0).length) return false;

  const style = (h: number, mark: number, o: { size: number; fill: RGBA; stroke: RGBA | null; mode: number }) => {
    const s = mark >= 0 ? marks[mark] : undefined, fill = s?.fill ?? o.fill;
    m.FPDFPageObj_SetFillColor(h, ...fill);
    if (s?.bold && o.mode === 0) {
      m.FPDFTextObj_SetTextRenderMode(h, 2);
      m.FPDFPageObj_SetStrokeColor(h, ...fill);
      m.FPDFPageObj_SetStrokeWidth(h, o.size * frame.scale * 0.035);
    } else {
      if (o.stroke) m.FPDFPageObj_SetStrokeColor(h, ...o.stroke);
      m.FPDFTextObj_SetTextRenderMode(h, o.mode);
    }
  };
  for (const { h } of order) {
    const gs = of.get(h)!, o = live.get(h)!;
    const solid = gs.filter((g) => g.ch.trim());
    if (!solid.some((g) => g.mark >= 0)) continue;
    if (solid.every((g) => g.mark === solid[0].mark)) { style(h, solid[0].mark, o); continue; }
    if (!fontCovers(x, doc, page, o.font, gs.map((g) => g.ch).join(""))) return false;
    const advance = (ch: string) => (values(x, 1, "float", (p) => m.FPDFFont_GetGlyphWidth(o.font, ch.codePointAt(0)!, o.size, p))?.[0] ?? o.size * 0.5) * frame.scale;
    const runs: { text: string; at: [number, number]; mark: number }[] = [];
    let pen = NaN;
    for (const g of gs) {
      const along = dot(g.at, frame.dir), run = runs[runs.length - 1];
      if (run && run.mark === g.mark && Math.abs(along - pen) < o.size * frame.scale * 0.01) run.text += g.ch;
      else { runs.push({ text: g.ch, at: g.at, mark: g.mark }); pen = along; }
      pen += advance(g.ch);
    }
    const made: number[] = [];
    for (const r of runs) {
      if (!r.text.trim()) continue;
      const obj = m.FPDFPageObj_CreateTextObj(doc, o.font, o.size) as number;
      if (!obj || !withWide(x, r.text, (p) => m.FPDFText_SetText(obj, p))) {
        if (obj) m.FPDFPageObj_Destroy(obj);
        made.forEach((q) => m.FPDFPageObj_Destroy(q));
        return false;
      }
      const mp = x.malloc(24);
      [...o.matrix.slice(0, 4), r.at[0], r.at[1]].forEach((v, i) => m.pdfium.setValue(mp + 4 * i, v, "float"));
      m.FPDFPageObj_SetMatrix(obj, mp);
      x.free(mp);
      style(obj, r.mark, o);
      made.push(obj);
    }
    const at = indexOf(x, page, h);
    m.FPDFPage_RemoveObject(page, h);
    m.FPDFPageObj_Destroy(h);
    made.forEach((obj, i) => m.FPDFPage_InsertObjectAtIndex(page, obj, Math.max(0, at) + i));
  }
  return true;
}

// The part of the page that is seen, in user space.
function viewOf(g: PageGeom): Box {
  const m = g.media, c = g.crop;
  const n = (b: Box) => ({ x0: Math.min(b.x0, b.x1), y0: Math.min(b.y0, b.y1), x1: Math.max(b.x0, b.x1), y1: Math.max(b.y0, b.y1) });
  const mm = n(m);
  if (!c) return mm;
  const cc = n(c);
  const v = { x0: Math.max(cc.x0, mm.x0), y0: Math.max(cc.y0, mm.y0), x1: Math.min(cc.x1, mm.x1), y1: Math.min(cc.y1, mm.y1) };
  return v.x1 > v.x0 && v.y1 > v.y0 ? v : mm;
}

// When a text object (already set to its new text) runs past the seen page
// along its baseline: the width from its start to the page's edge, less a
// small margin, to wrap it in. Null when it fits, or when there's no room
// worth wrapping in.
function roomOnLine(x: Mem, page: number, o: Live, view: Box): number | null {
  const b = values(x, 4, "float", (p) => x.m.FPDFPageObj_GetBounds(o.handle, p, p + 4, p + 8, p + 12));
  if (!b) return null;
  const f = frameOf([o]);
  const corners = (q: Box) => [[q.x0, q.y0], [q.x1, q.y0], [q.x0, q.y1], [q.x1, q.y1]];
  const edge = Math.max(...corners(view).map((p) => dot(p, f.dir)));
  const end = Math.max(...corners({ x0: b[0], y0: b[1], x1: b[2], y1: b[3] }).map((p) => dot(p, f.dir)));
  if (end <= edge + 0.5) return null;
  const room = edge - dot(f.origin, f.dir) - Math.min(2, (edge - dot(f.origin, f.dir)) * 0.02);
  return room > o.size * f.scale ? room : null;
}

// The index of `handle` among the page's objects now, or -1.
function indexOf(x: Mem, page: number, handle: number) {
  const n = x.m.FPDFPage_CountObjects(page) as number;
  for (let i = 0; i < n; i++) if (x.m.FPDFPage_GetObject(page, i) === handle) return i;
  return -1;
}

// Calls `fn` with an FPDF_FILEACCESS that reads `data`, for PDFium functions
// that load a file through callbacks (a JPEG, here).
function withFileAccess<T>(x: Mem, data: Uint8Array, fn: (access: number) => T): T {
  const mod = x.m.pdfium as unknown as { addFunction: (f: (...a: number[]) => number, sig: string) => number; removeFunction: (p: number) => void };
  const buf = x.malloc(data.length);
  x.heap().set(data, buf);
  // int GetBlock(void* param, unsigned long position, unsigned char* pBuf, unsigned long size)
  const getBlock = mod.addFunction((_param: number, position: number, out: number, size: number) => {
    if (position + size > data.length) return 0;
    x.heap().copyWithin(out, buf + position, buf + position + size);
    return 1;
  }, "iiiii");
  // { unsigned long m_FileLen; GetBlock*; void* m_Param } in 32-bit WebAssembly.
  const access = x.malloc(12);
  x.m.pdfium.setValue(access, data.length, "i32");
  x.m.pdfium.setValue(access + 4, getBlock, "i32");
  x.m.pdfium.setValue(access + 8, 0, "i32");
  try {
    return fn(access);
  } finally {
    x.free(access);
    mod.removeFunction(getBlock);
    x.free(buf);
  }
}

function setImage(x: Mem, page: number, handle: number, image: NewImage): boolean {
  const { m } = x;
  const pages = x.malloc(4);
  m.pdfium.setValue(pages, page, "i32");
  try {
    if ("jpeg" in image) {
      if (withFileAccess(x, image.jpeg, (access) => m.FPDFImageObj_LoadJpegFileInline(pages, 1, handle, access))) return true;
      return false;
    }
    const stride = image.width * 4;
    const buf = x.malloc(image.bgra.length);
    x.heap().set(image.bgra, buf);
    // FPDFBitmap_BGRA is 4.
    const bmp = m.FPDFBitmap_CreateEx(image.width, image.height, 4, buf, stride);
    try {
      return Boolean(bmp && m.FPDFImageObj_SetBitmap(pages, 1, handle, bmp));
    } finally {
      if (bmp) m.FPDFBitmap_Destroy(bmp);
      x.free(buf);
    }
  } finally {
    x.free(pages);
  }
}

// An area to empty (White-out, a scan line being retyped): the text whose
// letters' centres lie in it is removed, pictures under it are painted
// `fill` (white unless given: a scan's paper), and shapes wholly inside it
// are removed. User space.
// `fill` "around": pictures are filled from the colours at the area's edges
// (the Eraser), blended across, so a plain or gently shaded background
// carries on through it.
export type Erase = { box: Box; fill?: RGBA | "around" };

export type ContentChanges = { objects?: ObjectChange[]; texts?: TextChange[]; paragraphs?: ParagraphChange[]; erase?: Erase[] };

const inside = (b: Box, x: number, y: number) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
const overlap = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const within = (a: Box, b: Box, tol = 0.5) => a.x0 >= b.x0 - tol && a.x1 <= b.x1 + tol && a.y0 >= b.y0 - tol && a.y1 <= b.y1 + tol;
// The most pixels a picture is repainted at; bigger ones are only covered.
const ERASE_PIXELS = 25e6; // a letter page at 500 dpi: 100 MB of pixels while it lasts

// Empties `areas` on the page (see Erase). Letters go through PDFium's
// redaction with a pinpoint at each letter's centre, so a letter that only
// touches an area stays; pictures are taken off the page meanwhile, as
// redaction would cut them, and repainted here instead, as JPEG again when
// they were (a scan stays a scan's size).
async function eraseAreas(x: Mem, page: number, areas: Erase[]) {
  const { m } = x;
  const boxes = areas.map((a) => a.box);
  // Letters.
  const tp = m.FPDFText_LoadPage(page);
  const quads: number[][] = [];
  try {
    const n = m.FPDFText_CountChars(tp) as number;
    const box = x.malloc(32);
    try {
      for (let i = 0; i < n; i++) {
        // left, right, bottom, top as doubles.
        if (!m.FPDFText_GetCharBox(tp, i, box, box + 8, box + 16, box + 24)) continue;
        const [l, r, b, t] = [0, 8, 16, 24].map((o) => m.pdfium.getValue(box + o, "double") as number);
        const cx = (l + r) / 2, cy = (b + t) / 2;
        if (r > l && t > b && boxes.some((bx) => inside(bx, cx, cy))) quads.push([cx, cy]);
      }
    } finally {
      x.free(box);
    }
  } finally {
    m.FPDFText_ClosePage(tp);
  }
  const objects = () => Array.from({ length: m.FPDFPage_CountObjects(page) as number }, (_, i) => m.FPDFPage_GetObject(page, i) as number);
  const boundsOf = (o: number): Box => {
    const b = values(x, 4, "float", (p) => m.FPDFPageObj_GetBounds(o, p, p + 4, p + 8, p + 12)) ?? [0, 0, 0, 0];
    return { x0: b[0], y0: b[1], x1: b[2], y1: b[3] };
  };
  if (quads.length) {
    // Pictures aside, each with the objects after it, to go back before the first still there.
    const all = objects();
    const aside = all.map((o, i) => ({ o, after: all.slice(i + 1) })).filter(({ o }) => m.FPDFPageObj_GetType(o) === 3);
    for (const { o } of aside) m.FPDFPage_RemoveObject(page, o);
    const q = x.malloc(32 * quads.length);
    const d = 0.05;
    quads.forEach(([cx, cy], i) => {
      [cx - d, cy + d, cx + d, cy + d, cx - d, cy - d, cx + d, cy - d].forEach((v, k) => m.pdfium.setValue(q + i * 32 + k * 4, v, "float"));
    });
    try {
      // Into form XObjects too, unless one holds a picture too big to decode safely (a decompression bomb).
      m.EPDFText_RedactInQuads(page, q, quads.length, !hugeImage(x, page), false);
    } finally {
      x.free(q);
      // Back to front, so a picture's later neighbours that are pictures are back first.
      for (const { o, after } of [...aside].reverse()) {
        const now = objects();
        const at = after.map((a) => now.indexOf(a)).find((i) => i >= 0) ?? -1;
        if (at >= 0) m.FPDFPage_InsertObjectAtIndex(page, o, at);
        else m.FPDFPage_InsertObject(page, o);
      }
    }
  }
  // Pictures under an area: repainted.
  for (const o of objects()) {
    if (m.FPDFPageObj_GetType(o) !== 3) continue;
    const mine = areas.filter((a) => overlap(a.box, boundsOf(o)));
    if (mine.length) await repaint(x, page, o, mine);
  }
  // Shapes, gradients and groups wholly inside an area.
  for (const o of objects()) {
    const type = m.FPDFPageObj_GetType(o);
    if ((type === 2 || type === 4 || type === 5) && boxes.some((b) => within(boundsOf(o), b))) {
      m.FPDFPage_RemoveObject(page, o);
      m.FPDFPageObj_Destroy(o);
    }
  }
}

async function repaint(x: Mem, page: number, o: number, areas: Erase[]) {
  const { m } = x;
  // The size from the image's dictionary, before anything is decoded (a decompression bomb stays shut).
  const [pw, ph] = values(x, 2, "i32", (p) => m.FPDFImageObj_GetImagePixelSize(o, p, p + 4)) ?? [0, 0];
  if (!pw || !ph || (pw >>> 0) * (ph >>> 0) > ERASE_PIXELS) return;
  const bmp = m.FPDFImageObj_GetBitmap(o) as number;
  if (!bmp) return;
  try {
    const w = m.FPDFBitmap_GetWidth(bmp) as number, h = m.FPDFBitmap_GetHeight(bmp) as number;
    if (!w || !h || w * h > ERASE_PIXELS) return;
    const format = m.FPDFBitmap_GetFormat(bmp) as number; // 1 grey, 2 BGR, 3 BGRx, 4 BGRA
    const stride = m.FPDFBitmap_GetStride(bmp) as number;
    const src = x.heap().slice(m.FPDFBitmap_GetBuffer(bmp) as number, (m.FPDFBitmap_GetBuffer(bmp) as number) + stride * h);
    const px = format === 1 ? 1 : format === 2 ? 3 : 4;
    const [a, b, c, d, e, f] = values(x, 6, "float", (p) => m.FPDFPageObj_GetMatrix(o, p)) ?? [1, 0, 0, 1, 0, 0];
    const det = a * d - b * c;
    if (!det) return;
    // User space → the picture's unit square → pixels (row 0 at the top).
    const toPixel = (ux: number, uy: number) => {
      const [dx, dy] = [ux - e, uy - f];
      const u = (d * dx - c * dy) / det, v = (-b * dx + a * dy) / det;
      return [u * w, (1 - v) * h];
    };
    let changed = false;
    for (const area of areas) {
      const { box } = area;
      const corners = [[box.x0, box.y0], [box.x1, box.y0], [box.x0, box.y1], [box.x1, box.y1]].map(([ux, uy]) => toPixel(ux, uy));
      const x0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[0])))), x1 = Math.min(w, Math.ceil(Math.max(...corners.map((p) => p[0]))));
      const y0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[1])))), y1 = Math.min(h, Math.ceil(Math.max(...corners.map((p) => p[1]))));
      // A pixel's colour as [r, g, b, a] (clamped to the picture).
      const at = (qx: number, qy: number): RGBA => {
        const i = Math.min(h - 1, Math.max(0, qy)) * stride + Math.min(w - 1, Math.max(0, qx)) * px;
        return px === 1 ? [src[i], src[i], src[i], 255] : [src[i + 2], src[i + 1], src[i], px === 4 && format === 4 ? src[i + 3] : 255];
      };
      // "around": the edges' colours, read before anything inside changes.
      const around = area.fill === "around";
      const left = around ? Array.from({ length: y1 - y0 }, (_, k) => at(x0 - 1, y0 + k)) : [];
      const right = around ? Array.from({ length: y1 - y0 }, (_, k) => at(x1, y0 + k)) : [];
      const top = around ? Array.from({ length: x1 - x0 }, (_, k) => at(x0 + k, y0 - 1)) : [];
      const bottom = around ? Array.from({ length: x1 - x0 }, (_, k) => at(x0 + k, y1)) : [];
      const plain = area.fill === "around" ? null : area.fill ?? ([255, 255, 255, 255] as RGBA);
      for (let py = y0; py < y1; py++) {
        for (let pxl = x0; pxl < x1; pxl++) {
          // The pixel's centre, back in user space.
          const u = (pxl + 0.5) / w, v = 1 - (py + 0.5) / h;
          if (!inside(box, a * u + c * v + e, b * u + d * v + f)) continue;
          let fill = plain;
          if (!fill) {
            // Across between the left and right edges, down between the top and bottom ones, the two averaged.
            const tx = (pxl - x0 + 0.5) / Math.max(1, x1 - x0), ty = (py - y0 + 0.5) / Math.max(1, y1 - y0);
            const [L, R, T, B] = [left[py - y0], right[py - y0], top[pxl - x0], bottom[pxl - x0]];
            fill = [0, 1, 2, 3].map((k) => Math.round(((L[k] * (1 - tx) + R[k] * tx) + (T[k] * (1 - ty) + B[k] * ty)) / 2)) as RGBA;
          }
          const grey = Math.round(0.299 * fill[0] + 0.587 * fill[1] + 0.114 * fill[2]);
          const i = py * stride + pxl * px;
          if (px === 1) src[i] = grey;
          else {
            src[i] = fill[2];
            src[i + 1] = fill[1];
            src[i + 2] = fill[0];
            if (px === 4) src[i + 3] = format === 4 ? fill[3] : 255;
          }
          changed = true;
        }
      }
    }
    if (!changed) return;
    await putPixels(x, page, o, src, { w, h, stride, px, format });
  } finally {
    m.FPDFBitmap_Destroy(bmp);
  }
}

// Pixels read from a picture's bitmap (rows of `stride` bytes, `px` bytes a
// pixel, PDFium's `format`) put back into it: as JPEG when it was one (and
// has no transparency to keep), else as pixels.
async function putPixels(x: Mem, page: number, o: number, src: Uint8Array, { w, h, stride, px, format }: { w: number; h: number; stride: number; px: number; format: number }) {
  const { m } = x;
  // Back as JPEG when it was one (and has no transparency to keep), else as pixels.
  const filters = Array.from({ length: m.FPDFImageObj_GetImageFilterCount(o) as number }, (_, i) => readAscii(x, (buf, len) => m.FPDFImageObj_GetImageFilter(o, i, buf, len) as number));
  if (filters.includes("DCTDecode") && format !== 4) {
    const { encodeJpeg } = await import("./jpeg");
    const ch = px === 1 ? 1 : 3;
    const data = new Uint8Array(w * h * ch);
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
      const i = y * stride + xx * px, j = (y * w + xx) * ch;
      if (ch === 1) data[j] = src[i];
      else [data[j], data[j + 1], data[j + 2]] = [src[i + 2], src[i + 1], src[i]];
    }
    const jpeg = await encodeJpeg({ w, h, ch, data }, 88);
    if (setImage(x, page, o, { jpeg, width: w, height: h })) return true;
  }
  const bgra = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    const i = y * stride + xx * px, j = (y * w + xx) * 4;
    if (px === 1) bgra.fill(src[i], j, j + 3);
    else [bgra[j], bgra[j + 1], bgra[j + 2]] = [src[i], src[i + 1], src[i + 2]];
    bgra[j + 3] = format === 4 ? src[i + 3] : 255;
  }
  return setImage(x, page, o, { bgra, width: w, height: h });
}

// A picture cut down to the part of it inside `box` (user space): its
// pixels outside are dropped from the file, not just hidden, and what's
// left stays exactly where it was on the page.
async function cropImage(x: Mem, page: number, o: number, box: Box): Promise<boolean> {
  const { m } = x;
  const [pw, ph] = values(x, 2, "i32", (p) => m.FPDFImageObj_GetImagePixelSize(o, p, p + 4)) ?? [0, 0];
  if (!pw || !ph || (pw >>> 0) * (ph >>> 0) > ERASE_PIXELS) return false;
  const mat = values(x, 6, "float", (p) => m.FPDFPageObj_GetMatrix(o, p));
  if (!mat) return false;
  const [a, b, c, d, e, f] = mat;
  const det = a * d - b * c;
  if (!det) return false;
  // The box in the picture's unit square (u across, v up), clamped to it.
  const unit = [[box.x0, box.y0], [box.x1, box.y0], [box.x0, box.y1], [box.x1, box.y1]].map(([ux, uy]) => {
    const [dx, dy] = [ux - e, uy - f];
    return [(d * dx - c * dy) / det, (-b * dx + a * dy) / det];
  });
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const u0 = clamp(Math.min(...unit.map((p) => p[0]))), u1 = clamp(Math.max(...unit.map((p) => p[0])));
  const v0 = clamp(Math.min(...unit.map((p) => p[1]))), v1 = clamp(Math.max(...unit.map((p) => p[1])));
  if (u1 - u0 < 1e-3 || v1 - v0 < 1e-3) return false;
  if (u0 < 1e-4 && v0 < 1e-4 && u1 > 1 - 1e-4 && v1 > 1 - 1e-4) return true; // nothing to cut
  const bmp = m.FPDFImageObj_GetBitmap(o) as number;
  if (!bmp) return false;
  try {
    const w = m.FPDFBitmap_GetWidth(bmp) as number, h = m.FPDFBitmap_GetHeight(bmp) as number;
    if (!w || !h) return false;
    const format = m.FPDFBitmap_GetFormat(bmp) as number;
    const stride = m.FPDFBitmap_GetStride(bmp) as number;
    const px = format === 1 ? 1 : format === 2 ? 3 : 4;
    const buf = m.FPDFBitmap_GetBuffer(bmp) as number;
    const all = x.heap().subarray(buf, buf + stride * h);
    // Whole pixels: row 0 is the top (v = 1).
    // (Within a hundredth of a pixel counts as on the line: the matrix is in floats.)
    const x0 = Math.floor(u0 * w + 0.01), x1 = Math.min(w, Math.max(x0 + 1, Math.ceil(u1 * w - 0.01)));
    const y0 = Math.floor((1 - v1) * h + 0.01), y1 = Math.min(h, Math.max(y0 + 1, Math.ceil((1 - v0) * h - 0.01)));
    const cw = x1 - x0, ch = y1 - y0, cs = cw * px;
    const out = new Uint8Array(cs * ch);
    for (let y = 0; y < ch; y++) out.set(all.subarray((y0 + y) * stride + x0 * px, (y0 + y) * stride + x1 * px), y * cs);
    if (!(await putPixels(x, page, o, out, { w: cw, h: ch, stride: cs, px, format }))) return false;
    // The unit square onto the part kept: [du 0 0 dv u v] then the old matrix.
    const [su, sv] = [x0 / w, 1 - y1 / h], [du, dv] = [cw / w, ch / h];
    const next = [du * a, du * b, dv * c, dv * d, su * a + sv * c + e, su * b + sv * d + f];
    const mp = x.malloc(24);
    try {
      next.forEach((v, i) => m.pdfium.setValue(mp + 4 * i, v, "float"));
      return Boolean(m.FPDFPageObj_SetMatrix(o, mp));
    } finally {
      x.free(mp);
    }
  } finally {
    m.FPDFBitmap_Destroy(bmp);
  }
}

function readAscii(x: Mem, fn: (buf: number, len: number) => number) {
  const len = fn(0, 0);
  if (!len) return "";
  const buf = x.malloc(len);
  try {
    fn(buf, len);
    return String.fromCharCode(...x.heap().subarray(buf, buf + len - 1));
  } finally {
    x.free(buf);
  }
}

// Applies the changes to `pages`, in one pass. `forPage` gives each page's
// changes once its geometry is known (moves made on screen depend on its
// rotation and boxes). Results say which font each text change used, and
// why a change failed.
export async function editContent(
  bytes: Uint8Array, pages: number[], forPage: (page: number, geom: PageGeom) => ContentChanges, fallback: Fallback,
): Promise<{ bytes: Uint8Array; results: ContentResult[] }> {
  const { x, doc, close } = await openDoc(bytes);
  const { m } = x;
  const results: ContentResult[] = [];
  const buffers: number[] = [];
  const loaded = new Map<string, number>();
  const loadFont = async (run: FallbackRun) => {
    let f = loaded.get(run.key);
    if (f === undefined) {
      const data = await run.font();
      const p = x.malloc(data.length);
      x.heap().set(data, p);
      buffers.push(p);
      // FPDF_FONT_TRUETYPE, as a CID font so any character can be encoded.
      f = m.FPDFText_LoadFont(doc, p, data.length, 2, true) as number;
      loaded.set(run.key, f);
    }
    return f;
  };
  try {
    for (const pageIndex of [...new Set(pages)].sort((p, q) => p - q)) {
      const page = m.FPDF_LoadPage(doc, pageIndex);
      if (!page) {
        results.push({ page: pageIndex, index: -1, error: "page" });
        continue;
      }
      const geom = geomOf(x, page);
      const changes = forPage(pageIndex, geom);
      const mine = { objects: changes.objects ?? [], texts: changes.texts ?? [], paragraphs: changes.paragraphs ?? [], erase: changes.erase ?? [] };
      const all = [...mine.objects, ...mine.texts, ...mine.paragraphs.flatMap((c) => c.parts.map((p) => ({ ...p, page: c.page })))];
      const tp = m.FPDFText_LoadPage(page);
      try {
        // Every target, found before anything changes.
        const found = new Map<number, (PageObject & { handle: number }) | null>();
        for (const t of all) if (!found.has(t.index)) found.set(t.index, readObject(x, page, tp, t.index));
        const ok = (t: Target) => {
          const o = found.get(t.index);
          // An item from before signatures (listText) is checked by its text instead, where it's used.
          return o && (!t.sig || o.sig === t.sig) ? o : null;
        };
        const live = (t: Target): Live | null => {
          const o = ok(t);
          const raw = o && textObjectAt(x, page, tp, t.index);
          if (!o || !raw) return null;
          return { handle: o.handle, matrix: o.matrix, size: raw.size, font: raw.fontHandle, fill: raw.fill, stroke: o.stroke, mode: o.text?.mode ?? 0, text: raw.text, bounds: o.bounds };
        };
        const gone = new Set<number>();
        const drop = (handle: number) => {
          m.FPDFPage_RemoveObject(page, handle);
          m.FPDFPageObj_Destroy(handle);
          gone.add(handle);
        };

        // Paragraphs: new objects where the first part was, the parts removed.
        for (const c of mine.paragraphs) {
          const parts = c.parts.map(live);
          if (parts.some((p) => !p)) {
            for (const p of c.parts) results.push({ page: pageIndex, index: p.index, error: "changed" });
            continue;
          }
          const ps = parts as Live[];
          if (!canSetText(c.text.replace(/\n/g, " "))) {
            results.push({ page: pageIndex, index: c.parts[0].index, error: "script" });
            continue;
          }
          const frame = frameOf(ps);
          const font = { font: ps[0].font, name: fontInfo(x, ps[0].font).name, covers: (t: string) => fontCovers(x, doc, page, ps[0].font, t) };
          // A change of text alone: made where it was typed.
          // Its objects once changed, then the styles on parts of it.
          const marked = (handles: number[]) => !c.marks?.length || paintMarks(x, doc, page, handles, c.text, c.marks, frame);
          const unstyled = !c.width && (c.scale ?? 1) === 1 && (!c.align || c.align === frame.align);
          const local = unstyled && c.text.trim() && c.was === c.text
            ? { handles: ps.map((p) => p.handle), made: [] as number[], fallback: undefined }
            : unstyled && c.text.trim() && c.was !== undefined
            ? await editInPlace(x, doc, page, ps, c, frame, (f, t) => fontCovers(x, doc, page, f, t), fallback, loadFont, drop)
            : null;
          if (local) {
            const [dx, dy] = c.move ?? [0, 0];
            for (const h of local.handles) {
              if (dx || dy) m.FPDFPageObj_Transform(h, 1, 0, 0, 1, dx, dy);
              if (c.fill && !local.made.includes(h)) m.FPDFPageObj_SetFillColor(h, ...c.fill);
            }
            results.push({ page: pageIndex, index: c.parts[0].index, font: font.name, fallback: local.fallback, ...(marked(local.handles) ? {} : { error: "glyphs" as const }) });
            continue;
          }
          const set = c.text.trim() ? await typeset(x, doc, page, ps, c, frame, font, fallback, loadFont) : { made: [] as number[] };
          if (!set) {
            results.push({ page: pageIndex, index: c.parts[0].index, font: font.name, error: "glyphs" });
            continue;
          }
          const at = Math.min(...ps.map((p) => indexOf(x, page, p.handle)).filter((i) => i >= 0));
          for (const p of ps) drop(p.handle);
          set.made.forEach((obj, k) => m.FPDFPage_InsertObjectAtIndex(page, obj, Math.max(0, at) + k));
          results.push({ page: pageIndex, index: c.parts[0].index, font: font.name, fallback: set.fallback, ...(marked(set.made) ? {} : { error: "glyphs" as const }) });
        }

        // Text objects changed in place.
        for (const c of mine.texts) {
          const o = live(c);
          if (!o || gone.has(o.handle) || (c.was !== undefined && o.text !== c.was)) {
            results.push({ page: pageIndex, index: c.index, error: "changed" });
            continue;
          }
          const name = fontInfo(x, o.font).name;
          if (!c.text) {
            drop(o.handle);
            results.push({ page: pageIndex, index: c.index, font: name });
            continue;
          }
          if (!canSetText(c.text)) {
            results.push({ page: pageIndex, index: c.index, font: name, error: "script" });
            continue;
          }
          const [dx, dy] = c.move ?? [0, 0];
          if (c.text === o.text || fontCovers(x, doc, page, o.font, c.text)) {
            if (c.text !== o.text && !withWide(x, c.text, (p) => m.FPDFText_SetText(o.handle, p))) {
              results.push({ page: pageIndex, index: c.index, font: name, error: "glyphs" });
              continue;
            }
            // Longer text that would run off the page wraps instead, in the room left on the line.
            const room = c.text !== o.text ? roomOnLine(x, page, o, viewOf(geom)) : null;
            if (room) {
              withWide(x, o.text, (p) => m.FPDFText_SetText(o.handle, p));
              const set = await typeset(x, doc, page, [o], { page: pageIndex, parts: [c], text: c.text, move: c.move, fill: c.fill, width: room }, frameOf([o]),
                { font: o.font, name, covers: (t: string) => fontCovers(x, doc, page, o.font, t) }, fallback, loadFont);
              if (!set) {
                results.push({ page: pageIndex, index: c.index, font: name, error: "glyphs" });
                continue;
              }
              const at = indexOf(x, page, o.handle);
              drop(o.handle);
              set.made.forEach((obj, k) => m.FPDFPage_InsertObjectAtIndex(page, obj, Math.max(0, at) + k));
              results.push({ page: pageIndex, index: c.index, font: name, fallback: set.fallback });
              continue;
            }
            if (dx || dy) m.FPDFPageObj_Transform(o.handle, 1, 0, 0, 1, dx, dy);
            if (c.fill) m.FPDFPageObj_SetFillColor(o.handle, ...c.fill);
            results.push({ page: pageIndex, index: c.index, font: name });
            continue;
          }
          // New objects in bundled fonts, each run starting where the last one's advance ends.
          const runs = await fallback(c.text, fontInfo(x, o.font));
          if (!runs) {
            results.push({ page: pageIndex, index: c.index, font: name, error: "glyphs" });
            continue;
          }
          const [a, b, cc, d, e, f] = o.matrix;
          const made: number[] = [];
          let advance = 0;
          for (const run of runs) {
            const font = await loadFont(run);
            const obj = font ? (m.FPDFPageObj_CreateTextObj(doc, font, o.size) as number) : 0;
            if (!obj || !withWide(x, run.text, (p) => m.FPDFText_SetText(obj, p))) {
              if (obj) m.FPDFPageObj_Destroy(obj);
              made.splice(0).forEach((h) => m.FPDFPageObj_Destroy(h));
              break;
            }
            const mp = x.malloc(24);
            [a, b, cc, d, e + a * advance + dx, f + b * advance + dy].forEach((v, i) => m.pdfium.setValue(mp + 4 * i, v, "float"));
            m.FPDFPageObj_SetMatrix(obj, mp);
            x.free(mp);
            m.FPDFPageObj_SetFillColor(obj, ...(c.fill ?? o.fill));
            if (o.stroke) m.FPDFPageObj_SetStrokeColor(obj, ...o.stroke);
            if (o.mode >= 0) m.FPDFTextObj_SetTextRenderMode(obj, o.mode);
            for (const ch of run.text) advance += values(x, 1, "float", (p) => m.FPDFFont_GetGlyphWidth(font, ch.codePointAt(0)!, o.size, p))?.[0] ?? 0;
            made.push(obj);
          }
          if (made.length !== runs.length) {
            results.push({ page: pageIndex, index: c.index, font: name, error: "glyphs" });
            continue;
          }
          const at = indexOf(x, page, o.handle);
          drop(o.handle);
          made.forEach((obj, k) => m.FPDFPage_InsertObjectAtIndex(page, obj, Math.max(0, at) + k));
          results.push({ page: pageIndex, index: c.index, font: name, fallback: [...new Set(runs.map((r) => r.name))] });
        }

        // Any object: picture, colours, placement, order, removal.
        for (const c of mine.objects) {
          const o = ok(c);
          if (!o || gone.has(o.handle)) {
            results.push({ page: pageIndex, index: c.index, error: "changed" });
            continue;
          }
          if (c.remove) {
            drop(o.handle);
            results.push({ page: pageIndex, index: c.index });
            continue;
          }
          if (c.image) {
            if (o.kind !== "image" || !setImage(x, page, o.handle, c.image)) {
              results.push({ page: pageIndex, index: c.index, error: "image" });
              continue;
            }
          }
          if (c.crop && (o.kind !== "image" || !(await cropImage(x, page, o.handle, c.crop)))) {
            results.push({ page: pageIndex, index: c.index, error: "image" });
            continue;
          }
          if (c.fill) m.FPDFPageObj_SetFillColor(o.handle, ...c.fill);
          if (c.stroke) m.FPDFPageObj_SetStrokeColor(o.handle, ...c.stroke);
          if (c.strokeWidth !== undefined) m.FPDFPageObj_SetStrokeWidth(o.handle, c.strokeWidth);
          if (c.transform) {
            const [a, b, cc, d, e, f] = c.transform;
            m.FPDFPageObj_Transform(o.handle, a, b, cc, d, e, f);
            // A clipped object (a cropped picture) takes its clip along.
            m.FPDFPageObj_TransformClipPath(o.handle, a, b, cc, d, e, f);
          }
          if (c.order) {
            m.FPDFPage_RemoveObject(page, o.handle);
            if (c.order === "front") m.FPDFPage_InsertObject(page, o.handle);
            else m.FPDFPage_InsertObjectAtIndex(page, o.handle, 0);
          }
          results.push({ page: pageIndex, index: c.index });
        }

        // Areas emptied last: they change the page's objects, which every target above was found among.
        if (mine.erase.length) await eraseAreas(x, page, mine.erase);

        if (!m.FPDFPage_GenerateContent(page)) {
          for (const r of results) if (r.page === pageIndex && !r.error) r.error = "page";
        }
      } finally {
        m.FPDFText_ClosePage(tp);
        m.FPDF_ClosePage(page);
      }
    }
    return { bytes: saveDoc(x, doc), results };
  } finally {
    close();
    buffers.forEach((p) => x.free(p));
  }
}
