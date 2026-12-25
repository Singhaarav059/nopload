// Print and scan helpers (P2-10):
//   nUp          any number of pages on each sheet (2, 4 and 9 are presets)
//   booklet      pages in saddle-stitch order, two to a side, to fold in half
//   removeBlank  pages with (almost) no ink dropped, judged from a rendering
//   mix          two or more files interleaved, for double-sided scans
//   resize       every page scaled onto A4, Letter, another paper size or a custom one
// Sheets are built from form XObjects (pdf-lib's embedPage), which keep the
// pages' text and vectors as they are.

import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, degrees, rgb, type PDFEmbeddedPage, type PDFObject, type PDFPage } from "pdf-lib";
import { baseName, bytesOf, closePdf, openPdf, pdfBlob, renderPage, yieldToPage, type Output, type Progress } from "./common";
import { isolate, viewBox, visualFrame } from "./edit";
import { buildFromPlan, loadPdf, nameTree } from "./organize";
import { PdfError } from "./errors";

// Paper sizes in points, portrait.
export const PAPER: Record<string, [number, number]> = {
  a4: [595.28, 841.89], letter: [612, 792], a3: [841.89, 1190.55], a5: [419.53, 595.28], legal: [612, 1008],
};

// A paper by name, or a custom size in millimetres ("210x297mm", as
// src/lib/pdf/run.ts passes it); undefined for anything else (the pages' own size).
// PDF viewers handle pages up to 14,400 pt (200 inches) a side.
export function paperSize(paper: string): [number, number] | undefined {
  if (PAPER[paper]) return PAPER[paper];
  const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)mm$/.exec(paper);
  if (!m) return undefined;
  const pt = (mm: string) => Math.min(14400, Math.max(10, (Number(mm) / 25.4) * 72));
  return [pt(m[1]), pt(m[2])];
}

const save = async (doc: PDFDocument) => pdfBlob(await doc.save({ useObjectStreams: true, addDefaultPage: false }));

// A page as it is shown: its visible box embedded, and the size and turn it is seen at.
// `only`: these pages (0-based), in this order, rather than every page.
export type Shown = { form: PDFEmbeddedPage; w: number; h: number; rot: number };
export async function shownPages(src: PDFDocument, out: PDFDocument, only?: number[]): Promise<Shown[]> {
  const all = src.getPages();
  const pages = only ? only.map((i) => all[i]) : all;
  // A valid blank page may not have a content stream yet. Embedding needs one.
  for (const page of pages) if (!page.node.Contents()) page.pushOperators();
  const boxes = pages.map((p) => {
    const b = viewBox(p);
    return { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height };
  });
  const forms = await out.embedPages(pages, boxes);
  return pages.map((p, i) => {
    const { vw, vh, rot } = visualFrame(p);
    return { form: forms[i], w: vw, h: vh, rot };
  });
}

// Draws a page into the box (x, y, w, h) on a sheet, as large as fits, centred.
export function place(sheet: PDFPage, p: Shown, x: number, y: number, w: number, h: number, frame = false) {
  const s = Math.min(w / p.w, h / p.h);
  const dw = p.w * s, dh = p.h * s;
  const x0 = x + (w - dw) / 2, y0 = y + (h - dh) / 2;
  // The form is drawn unrotated at its own size (fw × fh) and turned clockwise
  // by the page's /Rotate; each turn moves its corner back into the box.
  const fw = p.form.width * s, fh = p.form.height * s;
  const at: Record<number, [number, number]> = { 0: [x0, y0], 90: [x0, y0 + fw], 180: [x0 + fw, y0 + fh], 270: [x0 + fh, y0] };
  const [px, py] = at[p.rot] ?? at[0];
  sheet.drawPage(p.form, { x: px, y: py, xScale: s, yScale: s, rotate: degrees(-p.rot) });
  if (frame) sheet.drawRectangle({ x: x0, y: y0, width: dw, height: dh, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.5 });
}

// The sheet for `per` pages of size (w, h): the paper asked for, or the page's
// own size; turned so the grid's cells match the pages' shape.
function sheetFor(per: number, w: number, h: number, paper: string) {
  const portrait = h >= w;
  const size = paperSize(paper);
  if (![2, 4, 9].includes(per)) return gridFor(per, w, h, size);
  const [cols, rows] = per === 2 ? (portrait ? [2, 1] : [1, 2]) : per === 9 ? [3, 3] : [2, 2];
  let [sw, sh] = size ?? [w, h];
  if (!size && per === 2) [sw, sh] = [h, w];
  // Two portrait pages side by side want a landscape sheet, and the reverse.
  const landscape = per === 2 ? portrait : !portrait;
  if (landscape !== sw > sh) [sw, sh] = [sh, sw];
  return { sw, sh, cols, rows };
}

// Any other count: the grid and sheet turn that draw the pages largest. With
// no paper asked for, the sheet is one page's size, as for 4 and 9.
function gridFor(per: number, w: number, h: number, size?: [number, number]) {
  const [a, b] = size ?? [w, h];
  let best = { sw: a, sh: b, cols: 1, rows: per, s: 0 };
  for (const [sw, sh] of [[a, b], [b, a]]) {
    for (let cols = 1; cols <= per; cols++) {
      const rows = Math.ceil(per / cols);
      // Leave out grids with a whole empty row.
      if ((rows - 1) * cols >= per) continue;
      const s = Math.min(sw / cols / w, sh / rows / h);
      if (s > best.s + 1e-9) best = { sw, sh, cols, rows, s };
    }
  }
  return { sw: best.sw, sh: best.sh, cols: best.cols, rows: best.rows };
}

// The page size most pages have (by whole points), the first page's on a tie.
function commonShape(pages: Shown[]): { w: number; h: number } {
  const count = new Map<string, number>();
  let best = pages[0], most = 0;
  for (const p of pages) {
    const k = `${Math.round(p.w)}x${Math.round(p.h)}`;
    const n = (count.get(k) ?? 0) + 1;
    count.set(k, n);
    if (n > most) [best, most] = [p, n];
  }
  return { w: best.w, h: best.h };
}

const MARGIN = 0.03;
// Many pages to a sheet: a thinner margin, so the pages keep their room.
const marginFor = (per: number) => (per > 16 ? MARGIN / Math.sqrt(per / 16) : MARGIN);

// `order`: "rows" (across, then down; the default), "columns" (down, then
// across) or "rtl" (right to left, then down). `margin`: "auto", "none" or
// millimetres, up to a quarter of the sheet's short side.
export async function nUp(file: File, o: { per: number; paper: string; frame: boolean; order?: string; margin?: string }, progress?: Progress): Promise<Output[]> {
  const src = await loadPdf(file, file.name);
  const out = await PDFDocument.create();
  const pages = await shownPages(src, out);
  // Any whole number from 1; 2, 4 and 9 are the presets.
  const per = Number.isFinite(o.per) && o.per >= 1 ? Math.min(Math.round(o.per), 1024) : 2;
  if (!pages.length) throw new PdfError("damaged", file.name);
  // The grid fits the most common page shape (a cover or a fold-out doesn't decide it).
  const first = commonShape(pages);
  const { sw, sh, cols, rows } = sheetFor(per, first.w, first.h, o.paper);
  const mm = Number(o.margin);
  const m = o.margin === "none" ? 0
    : o.margin && o.margin !== "auto" && Number.isFinite(mm) && mm >= 0 ? Math.min((mm / 25.4) * 72, Math.min(sw, sh) / 4)
    : Math.min(sw, sh) * marginFor(per);
  const cw = (sw - 2 * m) / cols, ch = (sh - 2 * m) / rows;
  // Keep the requested outer margin, but cap the internal gutter to the
  // cell size. Dense grids used to get negative placement scales with a
  // wide margin, turning every page upside down on the downloaded sheet.
  const inset = Math.min(m / 4, cw / 4, ch / 4);
  for (let i = 0; i < pages.length; i += per) {
    progress?.(i, pages.length);
    const sheet = out.addPage([sw, sh]);
    for (let k = 0; k < per && i + k < pages.length; k++) {
      // Left to right, top to bottom; or down the columns; or right to left.
      const [c, r] = o.order === "columns" ? [Math.floor(k / rows), k % rows]
        : o.order === "rtl" ? [cols - 1 - (k % cols), Math.floor(k / cols)]
        : [k % cols, Math.floor(k / cols)];
      place(sheet, pages[i + k], m + c * cw + inset, sh - m - (r + 1) * ch + inset, cw - 2 * inset, ch - 2 * inset, o.frame);
    }
  }
  return [{ name: `${baseName(file.name)}-${per}-up.pdf`, blob: await save(out) }];
}

// Saddle-stitch order for n pages (a multiple of 4): each sheet's front and
// back, left page then right page, 1-based. 8 pages: [8,1],[2,7],[6,3],[4,5].
export function bookletOrder(n: number): [number, number][] {
  const sides: [number, number][] = [];
  for (let i = 0; i < n / 4; i++) {
    sides.push([n - 2 * i, 2 * i + 1]);
    sides.push([2 * i + 2, n - 2 * i - 1]);
  }
  return sides;
}

// `sheets`: sheets folded together into each signature (0 = all in one). A
// thick book is several signatures, stacked after folding: each has 4 pages a
// sheet, and only the last is padded with blank pages.
export async function booklet(file: File, o: { paper: string; binding: string; sheets?: number; creepMm?: number }, progress?: Progress): Promise<Output[]> {
  const src = await loadPdf(file, file.name);
  const out = await PDFDocument.create();
  const pages = await shownPages(src, out);
  if (!pages.length) throw new PdfError("damaged", file.name);
  const n = Math.ceil(pages.length / 4) * 4;
  // Booklets always fold along a vertical center line, unlike ordinary 2-up.
  const [w, h] = paperSize(o.paper) ?? [pages[0].w, pages[0].h];
  const [sw, sh] = [Math.max(w, h), Math.min(w, h)];
  const half = sw / 2;
  const m = Math.min(sw, sh) * MARGIN;
  const per = o.sheets && o.sheets > 0 ? Math.floor(o.sheets) * 4 : n;
  const mm = o.creepMm ?? 0;
  if (!Number.isFinite(mm) || Math.abs(mm) > 20) throw new PdfError("bad_creep", file.name);
  const maxShift = Math.abs(mm) * 36 / 25.4; // half of the total spread creep, in points
  const cell = half - 1.5 * m;
  if (n > 4 && per > 4 && maxShift > cell / 3) throw new PdfError("bad_creep", file.name);
  const order: { l: number; r: number; reserve: number; shift: number }[] = [];
  for (let start = 0; start < n; start += per) {
    const size = Math.min(per, n - start);
    const steps = size / 4 - 1;
    const reserve = steps ? maxShift : 0;
    bookletOrder(size).forEach(([l, r], k) => {
      const depth = Math.floor(k / 2); // front and back share the same sheet shift
      const shift = steps ? reserve * (mm < 0 ? depth : steps - depth) / steps : 0;
      order.push({ l: l + start, r: r + start, reserve, shift });
    });
  }
  for (const [k, side] of order.entries()) {
    progress?.(k, order.length);
    const sheet = out.addPage([sw, sh]);
    // Bound on the right (right-to-left scripts), each side reads the other way round.
    const [l, r] = o.binding === "right" ? [side.r, side.l] : [side.l, side.r];
    // Pages past the end are left blank; the gutter is the sheet's middle.
    // Reserve travel in both page cells before shifting. Content stays inside
    // the original page slots at every depth, on both sides of the sheet.
    const leftInset = mm < 0 ? side.shift : side.reserve - side.shift;
    const rightInset = mm < 0 ? side.reserve - side.shift : side.shift;
    if (pages[l - 1]) place(sheet, pages[l - 1], m + leftInset, m, cell - side.reserve, sh - 2 * m);
    if (pages[r - 1]) place(sheet, pages[r - 1], half + m / 2 + rightInset, m, cell - side.reserve, sh - 2 * m);
  }
  return [{ name: `${baseName(file.name)}-booklet.pdf`, blob: await save(out) }];
}

// ── Blank pages. A page is blank when the share of dark pixels in a small
// rendering, margins left out (scanner edges and punch holes), is under the
// level's limit.
// A short line of text is about 0.03% of a page; scanner specks at "lenient"
// stay under its limit.
const BLANK: Record<string, { ink: number; share: number }> = {
  strict: { ink: 240, share: 0.00001 },
  normal: { ink: 180, share: 0.00005 },
  lenient: { ink: 120, share: 0.0005 },
};

// `band`: the share of each side left out (4 %: scanner edges, punch holes; 0 counts the whole page).
export function inkShare(data: Uint8ClampedArray | Uint8Array, w: number, h: number, dark: number, band = 0.04) {
  const mx = Math.floor(w * band), my = Math.floor(h * band);
  let ink = 0, all = 0;
  for (let y = my; y < h - my; y++) {
    for (let x = mx; x < w - mx; x++) {
      const i = (y * w + x) * 4;
      const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      all++;
      if (l < dark) ink++;
    }
  }
  return all ? ink / all : 0;
}

// `level` is a preset, or "custom" with `custom`: the most ink, in % of the
// page, a page may have and still be blank (0.005 is "normal").
export async function blankPages(bytes: Uint8Array, level: string, progress?: Progress, signal?: AbortSignal, custom?: number, edges = true) {
  const { ink, share } = level === "custom" && Number.isFinite(custom) && custom! >= 0
    ? { ink: BLANK.normal.ink, share: custom! / 100 }
    : BLANK[level] ?? BLANK.normal;
  const pdf = await openPdf(bytes.slice());
  const blank: number[] = [];
  try {
    for (let i = 1; i <= pdf.numPages; i++) {
      signal?.throwIfAborted();
      progress?.(i - 1, pdf.numPages);
      const page = await pdf.getPage(i);
      // About 50 dpi: enough to see a line of text, small enough to be quick.
      const canvas = await renderPage(page, 50 / 72, "#ffffff", { signal });
      const img = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      // A page with no ink at all is blank at any limit, 0 included.
      const inked = inkShare(img.data, canvas.width, canvas.height, ink, edges ? 0.04 : 0);
      if (inked < share || inked === 0) blank.push(i - 1);
      canvas.width = canvas.height = 0;
      page.cleanup();
      await yieldToPage();
    }
  } finally {
    await closePdf(pdf);
  }
  return blank;
}

export async function removeBlank(file: File, o: { level: string; inkPercent?: number; edges?: boolean }, progress?: Progress, signal?: AbortSignal): Promise<Output[]> {
  const bytes = await bytesOf(file);
  const blank = new Set(await blankPages(bytes, o.level, progress, signal, o.inkPercent, o.edges ?? true));
  const name = `${baseName(file.name)}-no-blank-pages.pdf`;
  if (!blank.size) return [{ name, blob: pdfBlob(bytes), note: "blankNone" }];
  const total = (await loadPdf(file, file.name)).getPageCount();
  if (blank.size === total) throw new PdfError("all_blank", file.name);
  const plan = Array.from({ length: total }, (_, page) => ({ file: 0, page, rotate: 0 })).filter((p) => !blank.has(p.page));
  return [{ name, blob: await buildFromPlan([file], plan, { extract: true }), note: `blankRemoved:${blank.size}` }];
}

// ── Alternate and mix: page 1 of each file, then page 2 of each, and so on;
// a file that runs out is skipped. `step` takes that many pages from each file
// at a time (the second file's own step from `step2`). `reverse` takes the
// second file back to front, as a stack of back sides comes out of a scanner;
// `reverseFirst` the first.
export async function mix(files: File[], o: { reverse: boolean; reverseFirst?: boolean; step?: number; step2?: number }): Promise<Output[]> {
  const counts: number[] = [];
  for (const f of files) counts.push((await loadPdf(f, f.name)).getPageCount());
  // The named controls apply to precisely the first two files. PDFs later in
  // the list still contribute one page per round.
  const steps = files.map((_, fi) => Math.max(1, Math.floor((fi === 0 ? o.step : fi === 1 ? o.step2 : 1) ?? 1)));
  const back = (fi: number) => (fi === 0 ? !!o.reverseFirst : fi === 1 && o.reverse);
  const next = files.map(() => 0);
  const plan: { file: number; page: number; rotate: number }[] = [];
  while (next.some((n, fi) => n < counts[fi])) {
    for (let fi = 0; fi < files.length; fi++) {
      for (let k = 0; k < steps[fi] && next[fi] < counts[fi]; k++, next[fi]++) {
        plan.push({ file: fi, page: back(fi) ? counts[fi] - 1 - next[fi] : next[fi], rotate: 0 });
      }
    }
  }
  return [{ name: `${baseName(files[0].name)}-mixed.pdf`, blob: await buildFromPlan(files, plan) }];
}

// ── Resize: each page's content scaled to fit the paper, centred, turned
// the way the page is shown (landscape pages on landscape paper). Links and
// other annotations move with it.
export async function resize(file: File, o: { paper: string; orientation?: string; margin?: number; noUp?: boolean }): Promise<Output[]> {
  const doc = await loadPdf(file, file.name);
  const size = paperSize(o.paper);
  const exact = size !== undefined && !Object.hasOwn(PAPER, o.paper);
  const [pw, ph] = size ?? PAPER.a4;
  // A margin in mm on every side, never more than leaves an inch of room.
  const margin = Math.max(0, Math.min((o.margin ?? 0) * (72 / 25.4), (Math.min(pw, ph) - 72) / 2));
  const placements = new Map<string, Placement>();
  for (const page of doc.getPages()) {
    const box = viewBox(page);
    const { vw, vh, rot } = visualFrame(page);
    // Target in the page's own (unrotated) axes.
    const landscape = o.orientation === "landscape" ? true : o.orientation === "portrait" ? false : vw > vh;
    // Custom width × height is exact. The orientation setting only applies to named paper.
    let [tw, th] = exact || !landscape ? [pw, ph] : [ph, pw];
    if (rot === 90 || rot === 270) [tw, th] = [th, tw];
    const fit = Math.min((tw - 2 * margin) / box.width, (th - 2 * margin) / box.height);
    const s = o.noUp ? Math.min(1, fit) : fit;
    const dx = (tw - box.width * s) / 2 - box.x * s;
    const dy = (th - box.height * s) / 2 - box.y * s;
    placements.set(page.ref.toString(), { s, dx, dy });
    isolate(page);
    const ctx = doc.context;
    const pre = ctx.register(ctx.stream(`q ${s} 0 0 ${s} ${dx} ${dy} cm ${box.x} ${box.y} ${box.width} ${box.height} re W n`));
    const post = ctx.register(ctx.stream("Q"));
    page.node.wrapContentStreams(pre, post);
    for (const k of ["CropBox", "BleedBox", "TrimBox", "ArtBox"]) page.node.delete(PDFName.of(k));
    page.node.set(PDFName.of("MediaBox"), ctx.obj([0, 0, tw, th]));
    page.setCropBox(0, 0, tw, th);
    const map = (x: number, y: number) => [x * s + dx, y * s + dy];
    for (const a of page.node.Annots()?.asArray() ?? []) {
      const d = ctx.lookup(a);
      if (!(d instanceof PDFDict)) continue;
      for (const key of ["Rect", "QuadPoints", "L", "Vertices", "CL"]) {
        const arr = d.lookup(PDFName.of(key));
        if (arr instanceof PDFArray) movePoints(arr, map);
      }
      const ink = d.lookup(PDFName.of("InkList"));
      if (ink instanceof PDFArray) for (const path of ink.asArray()) { const p = ctx.lookup(path); if (p instanceof PDFArray) movePoints(p, map); }
      // An appearance drawn for the old size is scaled by the viewer to the new /Rect.
    }
  }
  resizeDestinations(doc, placements);
  return [{ name: `${baseName(file.name)}-${o.paper}.pdf`, blob: await save(doc) }];
}

type Placement = { s: number; dx: number; dy: number };

// The clickable rectangle is on the link's source page, but a destination's
// coordinates belong to the target page. Adjust each only once, including
// shared named destinations. Whole-page fits and zoom values are unchanged.
function resizeDestinations(doc: PDFDocument, placements: ReadonlyMap<string, Placement>) {
  const { context: ctx, catalog } = doc;
  const key = (name: string) => PDFName.of(name);
  const seen = new Set<PDFArray>();
  const adjust = (value: PDFObject | undefined) => {
    const resolved = value && ctx.lookup(value);
    const dest = resolved instanceof PDFDict ? resolved.lookup(key("D")) : resolved;
    if (!(dest instanceof PDFArray) || dest.size() < 2 || seen.has(dest)) return;
    seen.add(dest);
    const placement = placements.get(dest.get(0).toString());
    if (!placement) return;
    const { s, dx, dy } = placement;
    const shift = (at: number, offset: number) => {
      if (at >= dest.size()) return;
      const n = dest.lookup(at);
      if (n instanceof PDFNumber) dest.set(at, PDFNumber.of(n.asNumber() * s + offset));
    };
    switch (dest.lookup(1)?.toString()) {
      case "/XYZ": shift(2, dx); shift(3, dy); break;
      case "/FitH": case "/FitBH": shift(2, dy); break;
      case "/FitV": case "/FitBV": shift(2, dx); break;
      case "/FitR": shift(2, dx); shift(3, dy); shift(4, dx); shift(5, dy); break;
    }
  };
  const action = (value: PDFObject | undefined) => {
    const object = value && ctx.lookup(value);
    if (object instanceof PDFDict && object.get(key("S")) === key("GoTo")) adjust(object.get(key("D")));
  };
  const item = (d: PDFDict) => { adjust(d.get(key("Dest"))); action(d.get(key("A"))); };

  const legacy = catalog.lookup(key("Dests"));
  if (legacy instanceof PDFDict) for (const [, value] of legacy.entries()) adjust(value);
  const names = catalog.lookup(key("Names"));
  if (names instanceof PDFDict) for (const [, value] of nameTree(doc, names.get(key("Dests")))) adjust(value);

  for (const page of doc.getPages()) for (const ref of page.node.Annots()?.asArray() ?? []) {
    const annotation = ctx.lookup(ref);
    if (annotation instanceof PDFDict) item(annotation);
  }

  const outlines = catalog.lookup(key("Outlines"));
  if (outlines instanceof PDFDict) {
    const pending = [outlines.get(key("First"))];
    const visited = new Set<PDFDict>();
    while (pending.length) {
      const ref = pending.pop();
      const entry = ref && ctx.lookup(ref);
      if (!(entry instanceof PDFDict) || visited.has(entry)) continue;
      visited.add(entry);
      item(entry);
      pending.push(entry.get(key("First")), entry.get(key("Next")));
    }
  }
  const open = catalog.lookup(key("OpenAction"));
  if (open instanceof PDFArray) adjust(open);
  else action(open);
}

function movePoints(arr: PDFArray, map: (x: number, y: number) => number[]) {
  for (let i = 0; i + 1 < arr.size(); i += 2) {
    const x = arr.lookup(i), y = arr.lookup(i + 1);
    if (!(x instanceof PDFNumber) || !(y instanceof PDFNumber)) continue;
    const [nx, ny] = map(x.asNumber(), y.asNumber());
    arr.set(i, PDFNumber.of(nx));
    arr.set(i + 1, PDFNumber.of(ny));
  }
}

