import { diffArrays, diffWordsWithSpace, type Change } from "diff";
import { closePdf, openPdf, renderPage } from "./common";
import { fileError } from "./errors";
import { documentText, plainText } from "./text";

// One row of the comparison: a page of the original (`a`) and the page of
// the revised file (`b`) it lines up with. A page only one file has gets
// null on the other side.
export type PagePair = { a: number | null; b: number | null };
export type PageDiff = PagePair & {
  status: "same" | "changed" | "added" | "removed";
  changes: Change[];
  added: number;
  removed: number;
  // The numbers, amounts and dates that changed on this row (figureChanges).
  figures: FigureChange[];
  visualBox?: [number, number, number, number];
};

// ── Changed figures: every number, amount, percentage and date that differs
// between the two versions, paired up ("₹12,000 → ₹15,000"). Words are
// compared as a list, so text that only re-wrapped (new line breaks, other
// spacing) changes nothing, and a figure written with the same digits another
// way ("12000" for "12,000") isn't a change.

export type FigureKind = "money" | "date" | "percent" | "number";
export type FigureChange = { kind: FigureKind; before: string | null; after: string | null; context: string; a: number | null; b: number | null };
export type Figure = { text: string; kind: FigureKind };

const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const NUM = String.raw`[-−+]?\d{1,3}(?:[,  ']\d{3})+(?:\.\d+)?|[-−+]?\d+(?:[.,]\d+)?`;
const CUR = String.raw`(?:[$€£¥₹₩₽¢]|Rs\.?|INR|USD|EUR|GBP|AUD|CAD|JPY|CHF|AED|SGD)`;
const SCALE = String.raw`(?:\s?(?:k|m|bn|mn|cr|crores?|lakhs?|lacs?|million|billion|thousand)(?![\p{L}\p{N}]))?`;
const DATE = [
  String.raw`\d{4}-\d{1,2}-\d{1,2}`,
  String.raw`\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})`,
  String.raw`\d{1,2}(?:st|nd|rd|th)?\s${MONTH}\.?,?\s\d{4}`,
  String.raw`${MONTH}\.?\s\d{1,2}(?:st|nd|rd|th)?,?\s\d{4}`,
  String.raw`${MONTH}\.?\s\d{4}`,
].join("|");
const FIGURE = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:(?<date>${DATE})|(?<money>${CUR}\s?(?:${NUM})${SCALE}(?:\/-)?|(?:${NUM})\s?${CUR}(?:\/-)?)|(?<percent>(?:${NUM})\s?%)|(?<number>${NUM}))(?![\p{L}\p{N}])`,
  "giu",
);

// The figures in a stretch of text, in order.
export function figuresIn(text: string): Figure[] {
  const out: Figure[] = [];
  for (const m of text.matchAll(FIGURE)) {
    const g = m.groups ?? {};
    const kind: FigureKind = g.date ? "date" : g.money ? "money" : g.percent ? "percent" : "number";
    out.push({ text: m[0].replace(/\s+/g, " ").trim(), kind });
  }
  return out;
}

// Two ways of writing the same figure are one figure: spacing, thousands separators, the minus sign.
const figureKey = (f: Figure) => `${f.kind}:${f.text.toLowerCase().replace(/[\s,  ']/g, "").replace(/−/g, "-")}`;
// Words compare without the punctuation around them.
const tokenKey = (t: string) => t.toLowerCase().replace(/^[("'“‘[«]+|[)"'”’\],.;:!?»]+$/g, "");

// Figures in `side` that `other` doesn't have (each as many times as it has it).
function without(side: Figure[], other: Figure[]) {
  const left = new Map<string, number>();
  for (const f of other) left.set(figureKey(f), (left.get(figureKey(f)) ?? 0) + 1);
  return side.filter((f) => {
    const k = figureKey(f), n = left.get(k) ?? 0;
    if (n) left.set(k, n - 1);
    return !n;
  });
}

// The changed figures between one page's text and its counterpart's. Each
// stretch of changed words is read with a few unchanged words on each side,
// so "12 March 2026" → "15 March 2026" reads as two dates, not as 12 → 15.
export function figureChanges(textA: string, textB: string): Omit<FigureChange, "a" | "b">[] {
  const ta = textA.split(/\s+/).filter(Boolean);
  const tb = textB.split(/\s+/).filter(Boolean);
  const parts = diffArrays(ta.map(tokenKey), tb.map(tokenKey));
  const out: Omit<FigureChange, "a" | "b">[] = [];
  const PAD = 4;
  let ia = 0, ib = 0;
  // Unchanged words just before this stretch: the window never reaches into the last one.
  let same = 0;
  for (let p = 0; p < parts.length; p++) {
    if (!parts[p].added && !parts[p].removed) {
      same = parts[p].count ?? parts[p].value.length;
      ia += same;
      ib += same;
      continue;
    }
    // One stretch of change: the removed and added words up to the next unchanged run.
    let removed = 0, added = 0;
    for (; p < parts.length && (parts[p].added || parts[p].removed); p++) {
      const n = parts[p].count ?? parts[p].value.length;
      if (parts[p].removed) removed += n;
      else added += n;
    }
    // ...nor into the next one.
    const next = Math.min(PAD, p < parts.length ? parts[p].count ?? parts[p].value.length : 0);
    p--;
    const before = ta.slice(ia - Math.min(PAD, same), ia);
    same = 0;
    const fa = figuresIn([...before, ...ta.slice(ia, ia + removed + next)].join(" "));
    const fb = figuresIn([...before, ...tb.slice(ib, ib + added + next)].join(" "));
    const ra = without(fa, fb);
    const rb = without(fb, fa);
    // What the figure is: the words just before the change ("Total due"), figures left out.
    const lead = ta.slice(Math.max(0, ia - 6), ia).filter((w) => !figuresIn(w).length);
    const context = (lead.length ? lead : tb.slice(ib + added, ib + added + 6).filter((w) => !figuresIn(w).length)).join(" ").replace(/[\s:–—-]+$/, "");
    ia += removed;
    ib += added;
    // Paired in order, each with one of its own kind where there is one.
    const used = new Set<number>();
    for (const f of ra) {
      let j = rb.findIndex((g, k) => !used.has(k) && g.kind === f.kind);
      if (j < 0) j = rb.findIndex((_, k) => !used.has(k));
      if (j >= 0) used.add(j);
      out.push({ kind: f.kind, before: f.text, after: j >= 0 ? rb[j].text : null, context });
    }
    rb.forEach((g, k) => !used.has(k) && out.push({ kind: g.kind, before: null, after: g.text, context }));
  }
  return out;
}

// Every row's changed figures. A figure that left one page and turned up on
// another (a paragraph moved) isn't a change.
export function changedFigures(pairs: PagePair[], ta: string[], tb: string[]): FigureChange[][] {
  const rows = pairs.map((pair) =>
    figureChanges(pair.a === null ? "" : ta[pair.a], pair.b === null ? "" : tb[pair.b]).map((f): FigureChange => ({ ...f, a: pair.a, b: pair.b })));
  const gone = new Map<string, FigureChange[]>();
  for (const row of rows) for (const f of row) if (f.before !== null && f.after === null) {
    const k = figureKey({ text: f.before, kind: f.kind });
    gone.set(k, [...(gone.get(k) ?? []), f]);
  }
  const moved = new Set<FigureChange>();
  for (const row of rows) for (const f of row) if (f.after !== null && f.before === null) {
    const twin = gone.get(figureKey({ text: f.after, kind: f.kind }))?.find((g) => !moved.has(g) && (g.a !== f.a || g.b !== f.b));
    if (twin) {
      moved.add(twin);
      moved.add(f);
    }
  }
  return rows.map((row) => row.filter((f) => !moved.has(f)));
}

const wordSet = (text: string) => new Set(text.toLowerCase().split(/\s+/).filter(Boolean));

// The same page, edited: at least half the words either page uses are on
// both (Jaccard >= 0.5, so shared >= (x + y) / 3). Stops as soon as the
// answer is known; most pairs of a long document are far apart.
function samePage(x: Set<string>, y: Set<string>) {
  if (!x.size || !y.size) return x.size === y.size;
  const need = (x.size + y.size) / 3;
  const [small, large] = x.size < y.size ? [x, y] : [y, x];
  let shared = 0;
  let left = small.size;
  for (const w of small) {
    if (large.has(w)) shared++;
    if (shared >= need) return true;
    if (shared + --left < need) return false;
  }
  return false;
}

// Lines pages up by content (a longest common subsequence over "similar
// enough" pages, Jaccard of word sets), so inserting or deleting a page
// doesn't shift every page after it. Unmatched pages between two matches
// pair up in order, as pages rewritten in place; the rest were added or
// removed.
export function alignPages(ta: string[], tb: string[]): PagePair[] {
  const wa = ta.map(wordSet);
  const wb = tb.map(wordSet);
  const parts = diffArrays(ta.map((_, i) => i), tb.map((_, i) => i), {
    comparator: (i: number, j: number) => samePage(wa[i], wb[j]),
  });
  const out: PagePair[] = [];
  let ia = 0;
  let ib = 0;
  let gapA: number[] = [];
  let gapB: number[] = [];
  const flush = () => {
    const n = Math.max(gapA.length, gapB.length);
    for (let k = 0; k < n; k++) out.push({ a: gapA[k] ?? null, b: gapB[k] ?? null });
    gapA = [];
    gapB = [];
  };
  for (const part of parts) {
    const count = part.count ?? part.value.length;
    if (part.removed) for (let k = 0; k < count; k++) gapA.push(ia++);
    else if (part.added) for (let k = 0; k < count; k++) gapB.push(ib++);
    else {
      flush();
      for (let k = 0; k < count; k++) out.push({ a: ia++, b: ib++ });
    }
  }
  flush();
  return out;
}

const words = (changes: Change[], side: "added" | "removed") =>
  changes.filter((c) => c[side]).reduce((s, c) => s + c.value.trim().split(/\s+/).filter(Boolean).length, 0);

// Runs one file's part, so a failure names the file it's about and says
// which side it was (two files can share a name).
async function onSide<T>(file: File, side: "a" | "b", work: () => Promise<T>) {
  try {
    return await work();
  } catch (e) {
    throw Object.assign(await fileError(e, file), { side });
  }
}

// Each file is opened on its own, the original first.
async function openBoth(a: File, b: File) {
  const da = await onSide(a, "a", async () => openPdf(await a.arrayBuffer()));
  try {
    return [da, await onSide(b, "b", async () => openPdf(await b.arrayBuffer()))] as const;
  } catch (e) {
    await closePdf(da);
    throw e;
  }
}

export async function textDiff(a: File, b: File): Promise<PageDiff[]> {
  const [da, db] = await openBoth(a, b);
  try {
    const [pa, pb] = await Promise.all([onSide(a, "a", () => documentText(da)), onSide(b, "b", () => documentText(db))]);
    const ta = pa.map(plainText);
    const tb = pb.map(plainText);
    const pairs = alignPages(ta, tb);
    const figures = changedFigures(pairs, ta, tb);
    return pairs.map((pair, i) => {
      const changes = diffWordsWithSpace(pair.a === null ? "" : ta[pair.a], pair.b === null ? "" : tb[pair.b]);
      const added = words(changes, "added");
      const removed = words(changes, "removed");
      const status = pair.a === null ? "added" : pair.b === null ? "removed" : added || removed ? "changed" : "same";
      return { ...pair, status, changes, added, removed, figures: figures[i] };
    });
  } finally {
    await Promise.all([closePdf(da), closePdf(db)]);
  }
}

// One aligned row drawn over itself: the original in red, the revised page
// in blue, ink they share in dark grey. A missing side is a blank page.
export async function visualOverlay(a: File, b: File, pair: PagePair, width: number) {
  const [da, db] = await openBoth(a, b);
  try {
    const get = async (d: typeof da, index: number | null) => {
      if (index === null || index >= d.numPages) return null;
      const page = await d.getPage(index + 1);
      const v = page.getViewport({ scale: 1 });
      return renderPage(page, width / v.width);
    };
    const [ca, cb] = await Promise.all([onSide(a, "a", () => get(da, pair.a)), onSide(b, "b", () => get(db, pair.b))]);
    const w = Math.max(ca?.width ?? 0, cb?.width ?? 0);
    const h = Math.max(ca?.height ?? 0, cb?.height ?? 0);
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    const ctx = out.getContext("2d")!;
    const read = (c: HTMLCanvasElement | null) => {
      if (!c) return null;
      const t = document.createElement("canvas");
      t.width = w;
      t.height = h;
      const tc = t.getContext("2d")!;
      tc.fillStyle = "#fff";
      tc.fillRect(0, 0, w, h);
      tc.drawImage(c, 0, 0);
      return tc.getImageData(0, 0, w, h).data;
    };
    const pa = read(ca);
    const pb = read(cb);
    const img = ctx.createImageData(w, h);
    let changed = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      const ga = pa ? (pa[i] + pa[i + 1] + pa[i + 2]) / 3 : 255;
      const gb = pb ? (pb[i] + pb[i + 1] + pb[i + 2]) / 3 : 255;
      const inkA = ga < 200;
      const inkB = gb < 200;
      if (inkA && inkB) img.data.set([90, 96, 110, 255], i);
      else if (inkA) { img.data.set([220, 38, 38, 255], i); changed++; }
      else if (inkB) { img.data.set([37, 99, 235, 255], i); changed++; }
      else img.data.set([255, 255, 255, 255], i);
    }
    ctx.putImageData(img, 0, 0);
    return { canvas: out, changed };
  } finally {
    await Promise.all([closePdf(da), closePdf(db)]);
  }
}


// Bounded visual scan. Match page 1 to page 1, never through text alignment.
export async function visualPageDiff(a: File, b: File, signal: AbortSignal): Promise<PageDiff[] | null> {
  const [da, db] = await openBoth(a, b);
  try {
    const count = Math.max(da.numPages, db.numPages);
    if (count > 80) return null;
    const rows: PageDiff[] = [];
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      const ia = i < da.numPages ? i : null;
      const ib = i < db.numPages ? i : null;
      const row: PageDiff = { a: ia, b: ib, status: ia === null ? "added" : ib === null ? "removed" : "same", changes: [], added: 0, removed: 0, figures: [] };
      rows.push(row);
      if (ia === null || ib === null) continue;
      const [pa, pb] = await Promise.all([onSide(a, "a", () => da.getPage(i + 1)), onSide(b, "b", () => db.getPage(i + 1))]);
      const va = pa.getViewport({ scale: 1 });
      const vb = pb.getViewport({ scale: 1 });
      if (Math.abs(va.width - vb.width) > 0.01 || Math.abs(va.height - vb.height) > 0.01) {
        row.status = "changed"; row.visualBox = [0, 0, 1, 1];
        continue;
      }
      const scale = 640 / Math.max(va.width, va.height, vb.width, vb.height);
      const get = async (page: typeof pa) => {
        const canvas = await renderPage(page, scale, "#ffffff", { signal, pixels: 410000 });
        try {
          const { width: w, height: h } = canvas;
          return { w, h, rgba: canvas.getContext("2d")!.getImageData(0, 0, w, h).data };
        } finally { canvas.width = canvas.height = 0; }
      };
      const ca = await onSide(a, "a", () => get(pa));
      const cb = await onSide(b, "b", () => get(pb));
      signal.throwIfAborted();
      if (ca.w !== cb.w || ca.h !== cb.h) {
        row.status = "changed"; row.visualBox = [0, 0, 1, 1];
        continue;
      }
      let x0 = ca.w, y0 = ca.h, x1 = -1, y1 = -1;
      for (let p = 0; p < ca.rgba.length; p += 4) {
        if (Math.max(Math.abs(ca.rgba[p] - cb.rgba[p]), Math.abs(ca.rgba[p + 1] - cb.rgba[p + 1]), Math.abs(ca.rgba[p + 2] - cb.rgba[p + 2])) <= 16) continue;
        const x = (p / 4) % ca.w, y = Math.floor(p / 4 / ca.w);
        x0 = Math.min(x0, x); y0 = Math.min(y0, y);
        x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
      if (x1 >= 0) {
        row.status = "changed";
        row.visualBox = [x0 / ca.w, y0 / ca.h, (x1 + 1) / ca.w, (y1 + 1) / ca.h];
      }
    }
    return rows;
  } finally { await Promise.all([closePdf(da), closePdf(db)]); }
}
