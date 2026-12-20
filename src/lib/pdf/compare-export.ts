// Compare's differences, to keep or send on (src/components/workspace/CompareView.tsx):
// - annotatedCopy: the revised file with a highlight over every changed
//   passage (its note says what it replaced), a note where text was removed
//   and on each page the original doesn't have.
// - changeReport: one HTML file listing the changed figures, then every
//   changed page, words added and removed marked, that opens anywhere
//   without loading anything.
// - figuresCsv: the changed figures table, for a spreadsheet.
// - changedPages: a PDF of only the pages that differ (as iLovePDF's Compare
//   gives), their changes painted on in the on-screen colours: blue behind
//   added words, red behind removed ones. Either the revised pages alone,
//   with a red mark where words were taken out, or each original page beside
//   its revised one.
// All read the rows textDiff returned (src/lib/pdf/compare.ts).

import { BlendMode, PDFArray, PDFDocument, PDFHexString, PDFName, PDFString, rgb, type PDFPage, type RGB } from "pdf-lib";
import type { PageViewport, PDFDocumentProxy } from "pdfjs-dist";
import type { Change } from "diff";
import { baseName, closePdf, openPdf, pdfBlob, type Output } from "./common";
import { charBox, lineChars, pageText, type PageText } from "./text";
import type { FigureChange, PageDiff } from "./compare";

/** The page's language: a string by key, as useI18n's t(). */
export type Say = (key: string, vars?: Record<string, string | number>) => string;

// What changed on the revised page, as character ranges of its text (the
// lines joined with "\n", as textDiff compared it). A removal followed by an
// addition is one replacement; changes in spacing alone aren't changes.
type Mark = { kind: "added" | "replaced" | "removed"; from: number; to: number; old: string };

export function marks(changes: Change[]): Mark[] {
  const out: Mark[] = [];
  let at = 0;
  let removed = "";
  const flush = () => {
    if (removed) out.push({ kind: "removed", from: at, to: at, old: removed });
    removed = "";
  };
  for (const c of changes) {
    if (c.removed) {
      if (c.value.trim()) removed = removed ? `${removed} ${c.value.trim()}` : c.value.trim();
      continue;
    }
    if (c.added && c.value.trim()) {
      const lead = c.value.length - c.value.trimStart().length;
      const trail = c.value.length - c.value.trimEnd().length;
      out.push({ kind: removed ? "replaced" : "added", from: at + lead, to: at + c.value.length - trail, old: removed });
      removed = "";
    } else if (!c.added && c.value.trim()) {
      flush();
    }
    at += c.value.length;
  }
  flush();
  return out;
}

type Box = { x: number; y: number; w: number; h: number };

// The boxes around characters [from, to) of a page's text, one per line.
function boxes(pt: PageText, from: number, to: number): Box[] {
  const out: Box[] = [];
  let start = 0;
  for (const line of pt.lines) {
    const end = start + line.text.length;
    const a = Math.max(from, start);
    const b = Math.min(to, end);
    if (a < b) {
      const { from: at } = lineChars(line.runs);
      const parts: Box[] = [];
      for (let i = a - start; i < b - start; i++) {
        const f = at[i];
        if (f) parts.push(charBox(line.runs[f[0]], f[1], f[1] + 1));
      }
      if (parts.length) {
        const x0 = Math.min(...parts.map((p) => p.x));
        const y0 = Math.min(...parts.map((p) => p.y));
        out.push({ x: x0, y: y0, w: Math.max(...parts.map((p) => p.x + p.w)) - x0, h: Math.max(...parts.map((p) => p.y + p.h)) - y0 });
      }
    }
    start = end + 1; // the "\n" between lines
  }
  return out;
}

// Where character `at` of a page's text starts (the end of the text when past it).
// `h`: that character's height.
function pointAt(pt: PageText, at: number): { x: number; y: number; h: number } {
  let start = 0;
  let last: { x: number; y: number; h: number } | null = null;
  for (const line of pt.lines) {
    const { from } = lineChars(line.runs);
    for (let i = 0; i < from.length; i++) {
      const f = from[i];
      if (!f) continue;
      const box = charBox(line.runs[f[0]], f[1], f[1] + 1);
      if (start + i >= at) return { x: box.x, y: box.y, h: box.h };
      last = { x: box.x + box.w, y: box.y, h: box.h };
    }
    start += line.text.length + 1;
  }
  return last ?? { x: 12, y: 12, h: 12 };
}

const YELLOW = [1, 0.84, 0.1];

function annotate(doc: PDFDocument, page: PDFPage, fields: Record<string, unknown>) {
  const ctx = doc.context;
  const ref = ctx.register(ctx.obj({ Type: "Annot", F: 4, C: YELLOW, T: PDFHexString.fromText("Compare"), M: PDFString.fromDate(new Date()), P: page.ref, ...fields } as never));
  let list = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  if (!list) {
    list = ctx.obj([]);
    page.node.set(PDFName.of("Annots"), list);
  }
  list.push(ref);
}

// A highlight over `quads` (in PDF space, four corners each: top left, top
// right, bottom left, bottom right), drawn in multiply mode so the text
// shows through. Its appearance is included for viewers that don't draw one.
function highlight(doc: PDFDocument, page: PDFPage, quads: number[][], note: string) {
  const xs = quads.flatMap((q) => [q[0], q[2], q[4], q[6]]);
  const ys = quads.flatMap((q) => [q[1], q[3], q[5], q[7]]);
  const rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const r = (n: number) => +n.toFixed(2);
  const paths = quads.map((q) => `${r(q[0])} ${r(q[1])} m ${r(q[2])} ${r(q[3])} l ${r(q[6])} ${r(q[7])} l ${r(q[4])} ${r(q[5])} l h f`).join("\n");
  const ctx = doc.context;
  const appearance = ctx.register(ctx.stream(`/G gs ${YELLOW.join(" ")} rg\n${paths}`, {
    Type: "XObject", Subtype: "Form", BBox: rect,
    Resources: { ExtGState: { G: { Type: "ExtGState", BM: "Multiply" } } },
  } as never));
  annotate(doc, page, { Subtype: "Highlight", Rect: rect, QuadPoints: quads.flat().map(r), Contents: PDFHexString.fromText(note), AP: { N: appearance } });
}

// A note icon at `point` (PDF space), its top left corner there.
function note(doc: PDFDocument, page: PDFPage, point: number[], text: string) {
  const [x, y] = point;
  annotate(doc, page, { Subtype: "Text", Name: "Comment", Rect: [x, y - 20, x + 20, y], Contents: PDFHexString.fromText(text), F: 4 | 8 | 16 });
}

export async function annotatedCopy(b: File, rows: PageDiff[], t: Say): Promise<Output> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const pages = doc.getPages();
  const view = await openPdf(bytes);
  try {
    for (const row of rows) {
      if (row.b === null || row.status === "same" || row.b >= pages.length) continue;
      const pdfPage = await view.getPage(row.b + 1);
      const viewport = pdfPage.getViewport({ scale: 1 });
      // Page coordinates (top left origin, as pageText reads them) to PDF space.
      const pdf = (x: number, y: number) => viewport.convertToPdfPoint(x, y) as number[];
      const page = pages[row.b];
      if (row.status === "added") {
        note(doc, page, pdf(12, 12), t("cmp.notePageAdded"));
        continue;
      }
      const pt = await pageText(pdfPage);
      for (const m of marks(row.changes)) {
        if (m.kind === "removed") {
          const p = pointAt(pt, m.from);
          note(doc, page, pdf(p.x, p.y), t("cmp.noteRemoved", { old: m.old }));
          continue;
        }
        const quads = boxes(pt, m.from, m.to).map((q) => [...pdf(q.x, q.y), ...pdf(q.x + q.w, q.y), ...pdf(q.x, q.y + q.h), ...pdf(q.x + q.w, q.y + q.h)]);
        if (quads.length) highlight(doc, page, quads, m.kind === "replaced" ? t("cmp.noteReplaced", { old: m.old }) : t("cmp.noteAdded"));
      }
      pdfPage.cleanup();
    }
  } finally {
    await closePdf(view);
  }
  const out = await doc.save();
  return { name: `${baseName(b.name)}-changes.pdf`, blob: new Blob([out as BlobPart], { type: "application/pdf" }) };
}

// ── Only the changed pages

// The on-screen colours (CompareView): behind added and removed words, and the legend's.
const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const ADDED = { back: hex("#dbeafe"), line: hex("#2563eb") };
const REMOVED = { back: hex("#fee2e2"), line: hex("#dc2626") };
type Ink = typeof ADDED;

// The character ranges one side of a page's diff changed, counted as `marks`
// counts them: on the original, the words removed; on the revised page, those added.
export function spans(changes: Change[], side: "a" | "b"): [number, number][] {
  const out: [number, number][] = [];
  let at = 0;
  for (const c of changes) {
    if (side === "a" ? c.added : c.removed) continue;
    if ((side === "a" ? c.removed : c.added) && c.value.trim()) {
      const lead = c.value.length - c.value.trimStart().length;
      const trail = c.value.length - c.value.trimEnd().length;
      out.push([at + lead, at + c.value.length - trail]);
    }
    at += c.value.length;
  }
  return out;
}

// Where a point of the page as pdf.js shows it (top left origin, scale 1) lands on the output page.
type ToOut = (x: number, y: number) => number[];

// A box of the shown page as a rectangle on the output page (any quarter turn
// of the page keeps it axis-aligned).
function rectOf(b: Box, to: ToOut) {
  const [p, q] = [to(b.x, b.y), to(b.x + b.w, b.y + b.h)];
  return { x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), width: Math.abs(q[0] - p[0]), height: Math.abs(q[1] - p[1]) };
}

// Colour behind each box, multiplied in so the text shows through as on
// screen, with a line in the stronger colour along its foot.
function paint(page: PDFPage, list: Box[], to: ToOut, ink: Ink) {
  for (const b of list) {
    page.drawRectangle({ ...rectOf(b, to), color: ink.back, blendMode: BlendMode.Multiply });
    const foot = Math.max(0.6, b.h * 0.07);
    page.drawRectangle({ ...rectOf({ x: b.x, y: b.y + b.h - foot, w: b.w, h: foot }, to), color: ink.line });
  }
}

// A page only one file has: a frame round it in that side's colour.
function frame(page: PDFPage, vp: PageViewport, to: ToOut, ink: Ink) {
  const r = rectOf({ x: 0, y: 0, w: vp.width, h: vp.height }, to);
  page.drawRectangle({ x: r.x + 1.5, y: r.y + 1.5, width: r.width - 3, height: r.height - 3, borderColor: ink.line, borderWidth: 3 });
}

// A changed page's words: removed ones on the original, added ones on the
// revised page. `caret`: on a revised page shown alone, a red bar where words
// were taken out (or replaced), since the original isn't beside it.
function markChanges(page: PDFPage, pt: PageText, changes: Change[], side: "a" | "b", to: ToOut, caret: boolean) {
  for (const [from, end] of spans(changes, side)) paint(page, boxes(pt, from, end), to, side === "a" ? REMOVED : ADDED);
  if (!caret) return;
  for (const m of marks(changes)) {
    if (m.kind === "added") continue;
    const p = pointAt(pt, m.from);
    page.drawRectangle({ ...rectOf({ x: p.x - 0.75, y: p.y, w: 1.5, h: p.h }, to), color: REMOVED.line });
  }
}

// A line of text in the page's language, in a font that has its letters (nothing if none does).
async function label(doc: PDFDocument, page: PDFPage, text: string, x: number, y: number, size: number, color: RGB) {
  const { layoutText } = await import("./fonts");
  const laid = await layoutText(doc, text, size).catch(() => null);
  for (const r of laid?.runs ?? []) page.drawText(r.text, { x: x + r.x, y, size, font: r.font, color });
}

// The page as pdf.js shows it, and its text as textDiff read it.
async function shown(view: PDFDocumentProxy, index: number) {
  const page = await view.getPage(index + 1);
  const vp = page.getViewport({ scale: 1 });
  const pt = await pageText(page);
  page.cleanup();
  return { vp, pt };
}

// The pages that differ, in the order of the comparison. Alone, a page is the
// revised one (or the original's, for a page the revision dropped) at its own
// size, text and all. Side by side, each row is one wide page: the original
// on the left, the revised page on the right, a caption over each.
export async function changedPages(a: File, b: File, rows: PageDiff[], t: Say, sideBySide = false): Promise<Output> {
  const { openForEdit } = await import("./open");
  const { place, shownPages } = await import("./impose");
  const [ba, bb] = [new Uint8Array(await a.arrayBuffer()), new Uint8Array(await b.arrayBuffer())];
  const [oa, ob] = [await openForEdit(ba, a.name), await openForEdit(bb, b.name)];
  // A page pdf.js and pdf-lib don't both have is left out.
  const has = (i: number | null, side: "a" | "b"): i is number => i !== null && i < (side === "a" ? oa : ob).doc.getPageCount();
  const changed = rows.filter((d) => d.status !== "same" && (has(d.a, "a") || has(d.b, "b")));
  // pdf.js reads the files as textDiff did, so the text matches the rows character for character.
  const va = await openPdf(ba);
  const out = await PDFDocument.create();
  try {
    const vb = await openPdf(bb);
    try {
      if (!sideBySide) {
        const fromA = changed.flatMap((d) => (!has(d.b, "b") && has(d.a, "a") ? [d.a] : []));
        const fromB = changed.flatMap((d) => (has(d.b, "b") ? [d.b] : []));
        const [ca, cb] = [await out.copyPages(oa.doc, fromA), await out.copyPages(ob.doc, fromB)];
        for (const d of changed) {
          const revised = has(d.b, "b");
          const index = revised ? d.b! : d.a!;
          const page = out.addPage(revised ? cb[fromB.indexOf(index)] : ca[fromA.indexOf(index)]);
          const { vp, pt } = await shown(revised ? vb : va, index);
          // The copy keeps the page's own coordinates, which the viewport maps to.
          const to: ToOut = (x, y) => vp.convertToPdfPoint(x, y) as number[];
          if (d.status === "changed" && revised) markChanges(page, pt, d.changes, "b", to, true);
          else frame(page, vp, to, revised ? ADDED : REMOVED);
        }
      } else {
        const needA = changed.flatMap((d) => (has(d.a, "a") ? [d.a] : []));
        const needB = changed.flatMap((d) => (has(d.b, "b") ? [d.b] : []));
        const [sa, sb] = [await shownPages(oa.doc, out, needA), await shownPages(ob.doc, out, needB)];
        const M = 24, GAP = 24, HEAD = 20, SIZE = 9, GREY = rgb(0.42, 0.42, 0.4);
        for (const d of changed) {
          const pa = has(d.a, "a") ? sa[needA.indexOf(d.a)] : undefined;
          const pb = has(d.b, "b") ? sb[needB.indexOf(d.b)] : undefined;
          // A missing side keeps the other's size, as an empty outline.
          const [wa, ha] = [(pa ?? pb)!.w, (pa ?? pb)!.h];
          const [wb, hb] = [(pb ?? pa)!.w, (pb ?? pa)!.h];
          const [w0, h0] = [2 * M + GAP + wa + wb, 2 * M + HEAD + Math.max(ha, hb)];
          // PDF viewers take pages up to 14,400 pt a side.
          const k = Math.min(1, 14400 / w0, 14400 / h0);
          const sheet = out.addPage([w0 * k, h0 * k]);
          const top = (h0 - M - HEAD) * k;
          const cells = [
            { side: "a" as const, form: pa, index: d.a, view: va, x: M * k, w: wa * k, h: ha * k, name: t("cmp.original"), ink: REMOVED },
            { side: "b" as const, form: pb, index: d.b, view: vb, x: (M + wa + GAP) * k, w: wb * k, h: hb * k, name: t("cmp.revised"), ink: ADDED },
          ];
          for (const c of cells) {
            const caption = `${c.name} · ${c.form ? t("ws.page", { n: c.index! + 1 }) : t("cmp.noPage")}`;
            await label(out, sheet, caption, c.x, top + 7 * k, SIZE * k, GREY);
            if (!c.form) {
              sheet.drawRectangle({ x: c.x, y: top - c.h, width: c.w, height: c.h, borderColor: rgb(0.8, 0.8, 0.78), borderWidth: 1, borderDashArray: [4, 4] });
              continue;
            }
            place(sheet, c.form, c.x, top - c.h, c.w, c.h);
            const { vp, pt } = await shown(c.view, c.index!);
            const to: ToOut = (x, y) => [c.x + x * (c.w / vp.width), top - y * (c.h / vp.height)];
            if (d.visualBox) {
              const [x0, y0, x1, y1] = d.visualBox;
              sheet.drawRectangle({ x: c.x + x0 * c.w, y: top - y1 * c.h, width: (x1 - x0) * c.w, height: (y1 - y0) * c.h, borderWidth: 1.2 * k, borderColor: c.ink.line });
            } else if (d.status === "changed") markChanges(sheet, pt, d.changes, c.side, to, false);
            else frame(sheet, vp, to, c.ink);
          }
        }
      }
    } finally {
      await closePdf(vb);
    }
  } finally {
    await closePdf(va);
  }
  return { name: `${baseName(b.name)}-changed-pages.pdf`, blob: pdfBlob(await out.save({ useObjectStreams: true })) };
}

// The heading CompareView gives a row.
export function rowTitle(d: PageDiff, t: Say) {
  return d.a === null ? t("cmp.pageAdded", { n: d.b! + 1 })
    : d.b === null ? t("cmp.pageRemoved", { n: d.a + 1 })
    : d.a === d.b ? t("ws.page", { n: d.a + 1 })
    : t("cmp.pageMoved", { a: d.a + 1, b: d.b + 1 });
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Where a changed figure is: its page in the revised file, or in the original when it was taken out.
export const figurePage = (f: FigureChange) => (f.b ?? f.a ?? 0) + 1;

// The figures table as CSV (UTF-8 with a byte-order mark, so Excel reads ₹ and €):
// what it is, before, after, the page in each file.
export function figuresCsv(b: File, rows: PageDiff[], t: Say): Output {
  const cell = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    // A leading =, +, - or @ would run as a formula in a spreadsheet.
    const safe = /^[=+\-@]/.test(s) && !/^[-+]?[\d.,\s]+%?$/.test(s) ? `'${s}` : s;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [[t("cmp.figContext"), t("cmp.original"), t("cmp.revised"), `${t("cmp.figPage")} (${t("cmp.original")})`, `${t("cmp.figPage")} (${t("cmp.revised")})`]];
  for (const f of rows.flatMap((r) => r.figures)) lines.push([f.context, f.before ?? "", f.after ?? "", f.a === null ? "" : String(f.a + 1), f.b === null ? "" : String(f.b + 1)]);
  const csv = "﻿" + lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n";
  return { name: `${baseName(b.name)}-changed-figures.csv`, blob: new Blob([csv], { type: "text/csv" }) };
}

export function changeReport(a: File, b: File, rows: PageDiff[], t: Say, when = new Date()): Output {
  const changed = rows.filter((d) => d.status !== "same");
  // The changed figures first, as on screen.
  const figures = rows.flatMap((r) => r.figures);
  const figureTable = figures.length ? `<h2>${escape(t("cmp.figures"))}</h2>
<table data-figures><thead><tr><th>${escape(t("cmp.figContext"))}</th><th>${escape(t("cmp.original"))}</th><th>${escape(t("cmp.revised"))}</th><th>${escape(t("cmp.figPage"))}</th></tr></thead><tbody>
${figures.map((f) => `<tr><td>${escape(f.context)}</td><td class="del">${escape(f.before ?? "—")}</td><td class="add">${escape(f.after ?? "—")}</td><td>${figurePage(f)}</td></tr>`).join("\n")}
</tbody></table>` : "";
  const date = when.toISOString().slice(0, 10);
  const sections = changed.map((d) => {
    const body = d.changes.map((c) => {
      // Long unchanged stretches are shortened, as on screen.
      const text = !c.added && !c.removed && c.value.length > 400 ? `${c.value.slice(0, 180)} … ${c.value.slice(-180)}` : c.value;
      return c.added ? `<ins>${escape(text)}</ins>` : c.removed ? `<del>${escape(text)}</del>` : escape(text);
    }).join("");
    return `<section data-change><h2>${escape(rowTitle(d, t))} <span class="n"><span class="add">+${d.added}</span> <span class="del">−${d.removed}</span></span></h2><p>${body}</p></section>`;
  });
  const title = t("cmp.reportTitle", { a: a.name, b: b.name });
  const html = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>
body{font:15px/1.6 system-ui,sans-serif;color:#1f1f1c;background:#fff;max-width:860px;margin:0 auto;padding:32px 20px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:15px;margin:0 0 8px}.meta{color:#6b6b66;margin:0 0 24px}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0 0 24px}dt{color:#6b6b66}dd{margin:0;overflow-wrap:anywhere}
section{border:1px solid #e4e4df;border-radius:10px;padding:16px 18px;margin:0 0 14px}
p{white-space:pre-wrap;margin:0}ins{background:#dbeafe;color:#1e40af;text-decoration:none}del{background:#fee2e2;color:#991b1b}
.n{font-weight:400;margin-inline-start:8px}.add{color:#2563eb}.del{color:#dc2626}
table{border-collapse:collapse;width:100%;margin:0 0 24px;font-variant-numeric:tabular-nums}th,td{text-align:start;padding:6px 10px;border-bottom:1px solid #e4e4df}th{color:#6b6b66;font-weight:500}
</style></head><body>
<h1>${escape(title)}</h1>
<p class="meta">${escape(t("cmp.reportMeta", { date, n: changed.length }))}</p>
<dl><dt>${escape(t("cmp.original"))}</dt><dd>${escape(a.name)}</dd><dt>${escape(t("cmp.revised"))}</dt><dd>${escape(b.name)}</dd></dl>
${figureTable}
${sections.join("\n") || `<p>${escape(t("cmp.noChanges"))}</p>`}
</body></html>
`;
  return { name: `${baseName(b.name)}-changes.html`, blob: new Blob([html], { type: "text/html" }) };
}
