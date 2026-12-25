import { type KitTool, type Out, fmt, sel, tog, nm, num, tx, bytes, own, batchSome } from "./types";
import { openPdf, closePdf, pageSet } from "../pdf/common";
import type { PDFDocument as PdfDoc } from "pdf-lib";
import { km } from "./msg";

const ACCEPT = ".pdf,application/pdf";
const p = (x: Omit<KitTool, "family" | "input" | "accept"> & Partial<Pick<KitTool, "input" | "accept">>): KitTool => ({ family: "pdf", input: "file", accept: ACCEPT, ...x });
const base = (n: string) => n.replace(/\.pdf$/i, "");
const lib = () => import("pdf-lib");


// A page as it is shown: its width and height after /Rotate, where a point
// measured from the shown bottom-left lands in the page's own coordinates, and
// the turn that keeps text upright. Without it, stamps on rotated pages land
// sideways in the wrong corner.
type Pg = { getRotation(): { angle: number }; getCropBox(): { x: number; y: number; width: number; height: number } };
function shown(pg: Pg) {
  const r = (((pg.getRotation().angle % 360) + 360) % 360) as 0 | 90 | 180 | 270, { x: bx, y: by, width: w, height: h } = pg.getCropBox();
  const at = (vx: number, vy: number) => (r === 90 ? { x: bx + w - vy, y: by + vx } : r === 180 ? { x: bx + w - vx, y: by + h - vy } : r === 270 ? { x: bx + vy, y: by + h - vx } : { x: bx + vx, y: by + vy });
  return { w: r % 180 ? h : w, h: r % 180 ? w : h, at, angle: r };
}
async function load(f: File): Promise<PdfDoc> {
  const { PDFDocument } = await lib();
  let doc: PdfDoc;
  try { doc = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: false, updateMetadata: false }); }
  catch (e) { if (/encrypt/i.test(String(e))) throw new Error(km("This PDF is password-protected. Unlock it first with Unlock PDF.")); throw new Error(km("Couldn't read this PDF: {why}", { why: (e as Error).message })); }
  // Every tool here works on pages; a PDF without any would crash them one by one.
  if (!doc.getPageCount()) throw new Error(km("This PDF has no pages."));
  return doc;
}
const save = async (doc: PdfDoc, name: string, note?: string): Promise<Out> => { const b = await doc.save(); return { pdf: new Blob([b as BlobPart], { type: "application/pdf" }), name, note: note ?? bytes(b.length) }; };

const PAPER: [string, number, number][] = [["A0", 841, 1189], ["A1", 594, 841], ["A2", 420, 594], ["A3", 297, 420], ["A4", 210, 297], ["A5", 148, 210], ["A6", 105, 148], ["B4", 250, 353], ["B5", 176, 250], ["Letter", 215.9, 279.4], ["Legal", 215.9, 355.6], ["Tabloid", 279.4, 431.8], ["Executive", 184.2, 266.7]];
const paperName = (wmm: number, hmm: number) => { const [a, b] = [Math.min(wmm, hmm), Math.max(wmm, hmm)]; const hit = PAPER.find(([, x, y]) => Math.abs(x - a) < 2 && Math.abs(y - b) < 2); return hit ? (wmm > hmm ? km("{paper} landscape", { paper: hit[0] }) : km("{paper} portrait", { paper: hit[0] })) : km("Custom"); };
const mm = (pt: number) => (pt / 72) * 25.4;

// Text of each page, lines rebuilt from pdf.js items.
async function pageTexts(f: File, progress?: (p: number) => void): Promise<string[]> {
  const doc = await openPdf(await f.arrayBuffer());
  try {
    const out: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i), tc = await page.getTextContent();
      let s = "", lastY: number | null = null;
      for (const it of tc.items as { str: string; transform: number[]; hasEOL?: boolean }[]) {
        const y = it.transform?.[5];
        if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2 && !s.endsWith("\n")) s += "\n";
        s += it.str; if (it.hasEOL) s += "\n";
        if (y !== undefined) lastY = y;
      }
      out.push(s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim());
      progress?.(i / doc.numPages);
    }
    return out;
  } finally { void closePdf(doc); }
}

// Soft line breaks inside paragraphs joined; hyphenated words at line ends rejoined.
const unwrap = (t: string) => t.replace(/(\p{L})-\n(\p{Ll})/gu, "$1$2").replace(/([^\n.!?:;])\n(?=[\p{Ll}\d(“"'])/gu, "$1 ");
// The pages a tool should read, as 0-based indexes in order.
const pick = (spec: unknown, total: number) => [...pageSet(String(spec ?? ""), total)].sort((a, b) => a - b);

type Raw = { dict: { get(k: unknown): unknown; lookup?(k: unknown): unknown }; contents?: Uint8Array };
async function objects(doc: PdfDoc) {
  const { PDFName, PDFRawStream, PDFDict } = await lib();
  const N = (s: string) => PDFName.of(s);
  const all = doc.context.enumerateIndirectObjects();
  return { all, N, PDFRawStream, PDFDict };
}

const pdfTools: KitTool[] = [
  // No viewer here: /pdf-viewer is the main PDF Viewer (src/lib/tools.ts, id "view").
  p({ slug: "pdf-slideshow", name: "PDF Slideshow", desc: "Present a PDF full screen like slides: keys, clicks, auto-advance and a clock", keywords: "presentation present fullscreen slides deck", input: "none", custom: "slides" }),
  p({ slug: "pdf-to-text", name: "PDF to Text", desc: "All the text of a PDF, or chosen pages, as plain text or Markdown, with lines joined into paragraphs", featured: true, pdfTool: "ocr-pdf", opts: [tx("pages", "Pages (blank = all)", "", "1-3, 5"), sel("marks", "Between pages", [["line", "--- Page 3 ---"], ["md", "## Page 3 (Markdown heading)"], ["ff", "Form feed (for printers)"], ["none", "Nothing"]]), tog("unwrap", "Join broken lines into paragraphs", true), tog("dehead", "Drop lines repeated on most pages (headers, footers)")], run: async ({ files, o, progress }) => {
    const all = await pageTexts(files[0], progress), idx = pick(o.pages, all.length);
    if (!idx.length) return { error: km("This PDF has {n|one:# page|other:# pages}; none matched “{pages}”.", { n: all.length, pages: String(o.pages) }) };
    let pages = idx.map((i) => all[i]);
    if (o.dehead && pages.length > 2) { const count = new Map<string, number>(); for (const t of pages) for (const l of new Set(t.split("\n").map((x) => x.trim().replace(/\d+/g, "#")).filter(Boolean))) count.set(l, (count.get(l) ?? 0) + 1); const rep = new Set([...count].filter(([, n]) => n >= Math.max(3, pages.length * 0.6)).map(([l]) => l)); pages = pages.map((t) => t.split("\n").filter((l) => !rep.has(l.trim().replace(/\d+/g, "#"))).join("\n")); }
    if (o.unwrap) pages = pages.map(unwrap);
    const sep = (i: number) => (o.marks === "line" ? `--- Page ${i + 1} ---\n` : o.marks === "md" ? `## Page ${i + 1}\n\n` : "");
    const text = pages.map((t, k) => sep(idx[k]) + t).join(o.marks === "ff" ? "\n\f\n" : "\n\n");
    const empty = pages.filter((t) => !t.trim()).length;
    return { parts: [{ stats: [[km("Pages"), km("{n} of {total}", { n: idx.length, total: all.length })], [km("Words"), fmt(text.split(/\s+/).filter(Boolean).length, 0)], [km("Pages without text"), empty ? km("{n} (scanned? try OCR PDF)", { n: empty }) : "0"]] }, { text, name: `${base(files[0].name)}.${o.marks === "md" ? "md" : "txt"}` }] };
  } }),
  p({ slug: "pdf-to-html", name: "PDF to HTML", desc: "The text of a PDF as a simple, clean web page you can restyle", pdfTool: "pdf-to-word", opts: [tx("pages", "Pages (blank = all)", "", "1-3, 5"), tog("unwrap", "Join broken lines into paragraphs", true), tog("sections", "Keep page sections and numbers", true), sel("font", "Font", [["system-ui,sans-serif", "Sans serif"], ["Georgia,serif", "Serif"], ["ui-monospace,monospace", "Monospace"]])], run: async ({ files, o, progress }) => {
    const all = await pageTexts(files[0], progress), idx = pick(o.pages, all.length);
    if (!idx.length) return { error: km("This PDF has {n|one:# page|other:# pages}; none matched “{pages}”.", { n: all.length, pages: String(o.pages) }) };
    const pages = idx.map((k) => (o.unwrap ? unwrap(all[k]) : all[k]));
    const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
    const html = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(base(files[0].name))}</title>\n<style>body{font:17px/1.6 ${o.font};max-width:46rem;margin:2rem auto;padding:0 1rem;color:#222}section{border-bottom:1px solid #ddd;padding-bottom:1rem;margin-bottom:2rem}h2{font-size:.8rem;color:#888;text-transform:none}</style>\n</head>\n<body>\n${pages.map((t, k) => { const body = t.split(/\n{2,}/).filter((x) => x.trim()).map((para) => `<p>${esc(para).replace(/\n/g, "<br>")}</p>`).join("\n"); return o.sections ? `<section id="page-${idx[k] + 1}">\n<h2>Page ${idx[k] + 1}</h2>\n${body}\n</section>` : body; }).join("\n")}\n</body>\n</html>`;
    return { parts: [{ html, name: `${base(files[0].name)}.html` }, { text: html, lang: "html", name: `${base(files[0].name)}.html` }] };
  } }),
  p({ slug: "pdf-inspector", name: "PDF Inspector", desc: "Version, metadata, security, fonts, forms, attachments, JavaScript and print preflight", featured: true, keywords: "preflight print bleed trim box dpi cmyk rgb fonts embedded transparency print shop", opts: [
    { ...tog("preflight", "Print preflight (pass or fail for a print shop)", true), group: "Print preflight" },
    { ...nm("dpi", "Smallest picture resolution", 300, 50, 1200, 10, "dpi"), when: { key: "preflight", is: [true] } },
    { ...nm("bleed", "Bleed needed (0 = don't check)", 3, 0, 20, 0.5, "mm"), when: { key: "preflight", is: [true] } },
    { ...tog("cmyk", "The shop needs CMYK pictures", false), when: { key: "preflight", is: [true] } },
  ], run: async ({ files, o }) => {
    const buf = new Uint8Array(await files[0].arrayBuffer()), head = new TextDecoder("latin1").decode(buf.subarray(0, 1024)), tail = new TextDecoder("latin1").decode(buf.subarray(Math.max(0, buf.length - 4096)));
    const version = head.match(/%PDF-(\d\.\d)/)?.[1] ?? "?", encrypted = /\/Encrypt\b/.test(tail) || /\/Encrypt\b/.test(new TextDecoder("latin1").decode(buf.subarray(0, Math.min(buf.length, 200000))));
    const pdfjsDoc = await openPdf(buf).catch(() => null);
    const meta = pdfjsDoc ? await pdfjsDoc.getMetadata().catch(() => null) : null;
    const info = (meta?.info ?? {}) as Record<string, unknown>;
    const rows: [string, string | number][] = [[km("PDF version"), version], [km("Pages"), pdfjsDoc?.numPages ?? "—"], [km("File size"), bytes(files[0].size)], [km("Encrypted"), encrypted ? km("Yes") : km("No")], [km("Linearised (fast web view)"), /\/Linearized/.test(head) ? km("Yes") : km("No")], [km("Incremental updates"), String(Math.max(0, (new TextDecoder("latin1").decode(buf).match(/%%EOF/g)?.length ?? 1) - 1))]];
    for (const k of ["Title", "Author", "Subject", "Keywords", "Creator", "Producer", "CreationDate", "ModDate"]) if (info[k]) rows.push([({ Title: km("Title"), Author: km("Author"), Subject: km("Subject"), Keywords: km("Keywords"), Creator: km("Creator"), Producer: km("Producer") } as Record<string, string>)[k] ?? k, String(info[k]).replace(/^D:(\d{4})(\d\d)(\d\d)(\d\d)?(\d\d)?.*/, (_, y, m, d, h, mi) => `${y}-${m}-${d}${h ? ` ${h}:${mi ?? "00"}` : ""}`)]);
    if (pdfjsDoc) {
      const [att, js, outline, perms, forms] = await Promise.all([pdfjsDoc.getAttachments().catch(() => null), pdfjsDoc.getJSActions().catch(() => null), pdfjsDoc.getOutline().catch(() => null), pdfjsDoc.getPermissions().catch(() => null), pdfjsDoc.getFieldObjects().catch(() => null)]);
      const marks = await pdfjsDoc.getMarkInfo().catch(() => null);
      rows.push([km("Tagged (accessible)"), marks?.Marked ? km("Yes") : km("No")], [km("Bookmarks"), outline?.length ? km("{n} top-level", { n: outline.length }) : km("None")], [km("Form fields"), forms ? Object.keys(forms).length : 0], [km("Attachments"), att ? Object.keys(att).length : 0], [km("Document JavaScript"), js && Object.keys(js).length ? km("⚠ Yes") : km("None")], [km("Restrictions"), perms?.size ? km("{n|one:# action restricted|other:# actions restricted}", { n: perms.size }) : km("None")]);
      rows.push([km("PDF/A claim"), /pdfaid:part/.test(String(meta?.metadata ? (meta.metadata as { getRaw?: () => string }).getRaw?.() ?? "" : "")) ? km("Yes") : km("No")]);
    }
    // The print check reads the same file again for boxes, picture sizes, colours, fonts and transparency.
    const printParts = async (): Promise<Out[]> => {
      if (!o.preflight) return [];
      const { inspectPrint, judge, overall } = await import("./lib/preflight");
      let doc: PdfDoc | null = null;
      try { doc = await load(files[0]); } catch { /* locked or damaged: report what pdf.js sees */ }
      const { OPS } = await import("../pdf/common").then((m) => m.pdfjs());
      const facts = await inspectPrint(buf, doc, pdfjsDoc, OPS as unknown as Record<string, number>);
      const checks = judge(facts, { minDpi: +o.dpi || 300, bleedMm: +o.bleed || 0, needCmyk: !!o.cmyk }, km);
      const v = overall(checks), mark = { pass: km("Pass"), warn: km("Pass with warnings"), fail: km("Fail") };
      const dpiRows = [...facts.placed].sort((a, b) => Math.min(...a.dpi) - Math.min(...b.dpi)).slice(0, 40).map((x) => [x.page, `${x.px[0]} × ${x.px[1]} px`, `${fmt((x.pt[0] / 72) * 25.4, 0)} × ${fmt((x.pt[1] / 72) * 25.4, 0)} mm`, `${Math.round(Math.min(...x.dpi))} dpi`]);
      return [
        { stats: [[km("Print preflight"), mark[v]], ...checks.map((c) => [c.name, `${c.verdict === "pass" ? "✓" : c.verdict === "warn" ? "!" : "✗"} ${c.detail}`] as [string, string])], note: km("Checked on this device from the file itself. Ask your shop for its exact specification.") },
        ...(dpiRows.length ? [{ table: { head: [km("Page"), km("Picture"), km("Printed at"), km("Resolution")], rows: dpiRows } }] : []),
      ];
    };
    if (!encrypted) {
      try {
        const doc = await load(files[0]), { all, N } = await objects(doc);
        const fonts = new Map<string, string>(); let images = 0, sigs = 0;
        for (const [, obj] of all) {
          const d = (obj as unknown as Raw).dict ?? (obj as unknown as Raw["dict"]);
          const type = typeof d?.get === "function" ? String(d.get(N("Type")) ?? "") : "", sub = typeof d?.get === "function" ? String(d.get(N("Subtype")) ?? "") : "";
          if (type === "/Font" && sub !== "/Type0") { const bf = String(d.get(N("BaseFont")) ?? "?").replace(/^\//, ""), desc = d.lookup?.(N("FontDescriptor")) as Raw["dict"] | undefined; const emb = desc && (desc.get(N("FontFile")) || desc.get(N("FontFile2")) || desc.get(N("FontFile3"))); fonts.set(bf, emb ? km("{type} · embedded", { type: sub.replace("/", "") }) : km("{type} · not embedded", { type: sub.replace("/", "") })); }
          if (sub === "/Image") images++;
          if (type === "/Sig" || String(d?.get?.(N("FT")) ?? "") === "/Sig") sigs++;
        }
        rows.push([km("Images"), images], [km("Signatures"), sigs], [km("Fonts"), fonts.size]);
        const print = await printParts().catch(() => [] as Out[]);
        if (pdfjsDoc) void closePdf(pdfjsDoc);
        return { parts: [...print, { stats: rows }, fonts.size ? { table: { head: [km("Font"), km("Type")], rows: [...fonts].map(([k, v]) => [k.replace(/^[A-Z]{6}\+/, ""), v]) } } : km("No fonts (image-only or scanned PDF).")] };
      } catch { /* fall through with what we have */ }
    }
    const print = await printParts().catch(() => [] as Out[]);
    if (pdfjsDoc) void closePdf(pdfjsDoc);
    return print.length ? { parts: [...print, { stats: rows }] } : { stats: rows };
  } }),
  p({ slug: "pdf-page-counter", name: "PDF Page Counter", desc: "Count pages in many PDFs at once, with a total", input: "files", run: async ({ files, progress }) => {
    const rows: (string | number)[][] = []; let total = 0;
    for (let i = 0; i < files.length; i++) { try { const d = await openPdf(await files[i].arrayBuffer()); rows.push([files[i].name, d.numPages, bytes(files[i].size)]); total += d.numPages; void closePdf(d); } catch { rows.push([files[i].name, km("Locked or broken"), bytes(files[i].size)]); } progress((i + 1) / files.length); }
    return { parts: [{ stats: [[km("Files"), files.length], [km("Total pages"), total], [km("Printing double-sided"), km("{n|one:# sheet|other:# sheets}", { n: Math.ceil(total / 2) })]] }, { table: { head: [km("File"), km("Pages"), km("Size")], rows } }] };
  } }),
  p({ slug: "pdf-page-size", name: "PDF Page Size Checker", desc: "Size of every page in mm, inches and points, with paper names", run: async ({ files }) => {
    const d = await openPdf(await files[0].arrayBuffer()), rows: (string | number)[][] = [], kinds = new Map<string, number>();
    for (let i = 1; i <= d.numPages; i++) { const pg = await d.getPage(i), vp = pg.getViewport({ scale: 1 }), w = vp.width, h = vp.height, name = paperName(mm(w), mm(h)); kinds.set(name, (kinds.get(name) ?? 0) + 1); rows.push([i, `${fmt(mm(w), 1)} × ${fmt(mm(h), 1)} mm`, `${fmt(w / 72, 2)} × ${fmt(h / 72, 2)} in`, `${fmt(w, 1)} × ${fmt(h, 1)} pt`, name, pg.rotate ? `${pg.rotate}°` : "—"]); }
    void closePdf(d);
    return { parts: [{ stats: [...kinds].map(([k, n]) => [k, km("{n|one:# page|other:# pages}", { n })] as [string, string]) }, { table: { head: [km("Page"), km("Millimetres"), km("Inches"), km("Points"), km("Paper"), km("Rotation")], rows } }] };
  } }),
  p({ slug: "pdf-word-counter", name: "PDF Word Counter", desc: "Words, characters, sentences and reading time of a PDF, page by page", opts: [tx("pages", "Pages (blank = all)", "", "1-3, 5"), nm("wpm", "Reading speed", 230, 50, 1000, 10, "words/min"), tog("dehead", "Skip lines repeated on most pages (headers, footers)")], run: async ({ files, o, progress }) => {
    const all = await pageTexts(files[0], progress), idx = pick(o.pages, all.length);
    if (!idx.length) return { error: km("This PDF has {n|one:# page|other:# pages}; none matched “{pages}”.", { n: all.length, pages: String(o.pages) }) };
    let pages = idx.map((i) => all[i]);
    if (o.dehead && pages.length > 2) { const count = new Map<string, number>(); for (const t of pages) for (const l of new Set(t.split("\n").map((x) => x.trim().replace(/\d+/g, "#")).filter(Boolean))) count.set(l, (count.get(l) ?? 0) + 1); const rep = new Set([...count].filter(([, n]) => n >= Math.max(3, pages.length * 0.6)).map(([l]) => l)); pages = pages.map((t) => t.split("\n").filter((l) => !rep.has(l.trim().replace(/\d+/g, "#"))).join("\n")); }
    const wc = (s: string) => s.split(/\s+/).filter(Boolean).length, cc = (s: string) => [...s.replace(/\s/g, "")].length, sc = (s: string) => (s.match(/[.!?]+(\s|$)/g) ?? []).length, joined = pages.join("\n"), words = wc(joined);
    return { parts: [{ stats: [[km("Words"), fmt(words, 0)], [km("Characters (no spaces)"), fmt(cc(joined), 0)], [km("Characters"), fmt([...joined].length, 0)], [km("Sentences"), fmt(sc(joined), 0)], [km("Pages"), km("{n} of {total}", { n: idx.length, total: all.length })], [km("Words per page"), fmt(words / Math.max(1, idx.length), 0)], [km("Reading time"), km("{n} min", { n: Math.max(1, Math.round(words / num(o.wpm, 230))) })]] }, { table: { head: [km("Page"), km("Words"), km("Characters"), km("Sentences")], rows: pages.map((t, k) => [idx[k] + 1, wc(t), cc(t), sc(t)]) }, csv: true }] };
  } }),
  p({ slug: "search-in-pdf", name: "Search in PDF", desc: "Find every match of a word or phrase, with page numbers and context", input: "files", opts: [tx("q", "Find", "privacy"), tog("case", "Match case"), tog("word", "Whole words")], run: async ({ files, o, progress }) => {
    const q = String(o.q).trim(); if (!q) return { error: km("Type something to find.") };
    const re = new RegExp(`${o.word ? "\\b" : ""}${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${o.word ? "\\b" : ""}`, o.case ? "g" : "gi");
    const rows: (string | number)[][] = [];
    for (let f = 0; f < files.length; f++) { const pages = await pageTexts(files[f]); pages.forEach((t, i) => { const flat = t.replace(/\s+/g, " "); for (const m of flat.matchAll(re)) rows.push([files[f].name, i + 1, `…${flat.slice(Math.max(0, m.index! - 50), m.index!)}【${m[0]}】${flat.slice(m.index! + m[0].length, m.index! + m[0].length + 50)}…`]); }); progress((f + 1) / files.length); }
    return { parts: [{ stats: [[km("Matches"), rows.length], [km("Pages with matches"), new Set(rows.map((r) => `${r[0]}#${r[1]}`)).size]] }, rows.length ? { table: { head: [km("File"), km("Page"), km("Context")], rows } } : km("No matches. Scanned PDFs need OCR first.")] };
  } }),
  p({ slug: "pdf-link-extractor", name: "PDF Link Extractor", desc: "Every web link, email address and phone number in a PDF, with page numbers, as a table or a plain list", opts: [sel("kind", "Find", [["all", "Links, emails and phone numbers"], ["web", "Web links only"], ["mail", "Email addresses only"], ["tel", "Phone numbers only"]]), tog("text", "Also look in the text (not only clickable links)", true), tog("uniq", "Each address once", true), sel("as", "Show as", [["table", "Table with pages"], ["list", "Plain list"]])], run: async ({ files, o, progress }) => {
    const d = await openPdf(await files[0].arrayBuffer()), rows: [number, string, string][] = [], seen = new Set<string>();
    const kindOf = (u: string) => (/^mailto:|@/.test(u) ? "Email" : /^tel:/.test(u) || /^\+?[\d\s().-]{7,}$/.test(u) ? "Phone" : "Web link");
    const want = (k: string) => o.kind === "all" || (o.kind === "web" && k === "Web link") || (o.kind === "mail" && k === "Email") || (o.kind === "tel" && k === "Phone");
    const KIND: Record<string, string> = { Email: km("Email"), Phone: km("Phone"), "Web link": km("Web link") }; const add = (page: number, u0: string, inText: boolean) => { const u = u0.replace(/^mailto:/i, "").replace(/^tel:/i, "").replace(/[.,;:]+$/, ""); const k = kindOf(u0); if (!want(k)) return; if (o.uniq && seen.has(u.toLowerCase())) return; seen.add(u.toLowerCase()); rows.push([page, u, inText ? km("{kind} (in text)", { kind: KIND[k] }) : KIND[k]]); };
    try {
      for (let i = 1; i <= d.numPages; i++) {
        const pg = await d.getPage(i);
        for (const a of (await pg.getAnnotations()) as { url?: string; unsafeUrl?: string }[]) { const u = a.url ?? a.unsafeUrl; if (u) add(i, u, false); }
        if (o.text) { const t = (await pg.getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" "); for (const m of t.matchAll(/https?:\/\/[^\s)>\]"]+|www\.[^\s)>\]"]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\+?\d[\d ().-]{7,}\d/g)) add(i, m[0], true); }
        progress(i / d.numPages);
      }
    } finally { void closePdf(d); }
    if (!rows.length) return { stats: [[km("Found"), km("Nothing")], [km("Tip"), o.text ? km("Scanned PDFs need OCR first.") : km("Turn on “Also look in the text”.")]] };
    return o.as === "list" ? { text: rows.map((r) => r[1]).join("\n"), name: `${base(files[0].name)}-links.txt` } : { parts: [{ stats: [[km("Found"), rows.length], [km("Pages"), new Set(rows.map((r) => r[0])).size]] }, { table: { head: [km("Page"), km("Address"), km("Kind")], rows }, csv: true }] };
  } }),
  p({ slug: "pdf-image-extractor", name: "Extract Images from PDF", desc: "Save the original photos and pictures inside a PDF, without re-rendering; skip icons and lines", featured: true, pdfTool: "pdf-to-jpg", opts: [{ ...own(sel("min", "Skip pictures smaller than", [["0", "Keep everything"], ["64", "64 px (icons, bullets)"], ["200", "200 px (logos)"], ["600", "600 px (keep only photos)"]]), { kind: "number", min: 0, max: 10000, unit: "px", default: "300" }), help: "Measured on the longer side." }], run: async ({ files, o, progress }) => {
    // The same extraction as the Extract images tool: JPEGs byte for byte, everything else
    // (JPEG 2000, JBIG2, CCITT, CMYK, palettes, 16-bit, Lab, soft masks as alpha) as PNG, each picture once.
    const { extractImages } = await import("../pdf/convert");
    progress(0.1);
    try {
      const out = await extractImages(files[0], undefined, num(o.min, 0));
      return { files: out.map((o) => ({ name: o.name, blob: o.blob })), zip: `${base(files[0].name)}-images.zip`, note: km("{n} saved", { n: out.length }) };
    } catch (e) {
      if ((e as { code?: string }).code === "no_images") return { error: num(o.min, 0) ? km("No pictures at least {n} px were found. Try a smaller limit.", { n: num(o.min, 0) }) : km("This PDF has no embedded images.") };
      throw e;
    }
  } }),
  p({ slug: "pdf-size-analyzer", name: "PDF Size Analyzer", desc: "What makes a PDF big: images, fonts, page content or other data", pdfTool: "compress-pdf", run: async ({ files }) => {
    const doc = await load(files[0]), { all, N, PDFRawStream } = await objects(doc), sums: Record<string, number> = { Images: 0, Fonts: 0, "Page content": 0, "Other streams": 0 };
    let biggest: [string, number][] = [];
    for (const [ref, obj] of all) {
      if (!(obj instanceof PDFRawStream)) continue;
      const d = obj.dict, sub = String(d.get(N("Subtype")) ?? ""), len = obj.contents.length;
      const kind = sub === "/Image" ? "Images" : d.get(N("Length1")) || d.get(N("Length2")) || /Type1C|CIDFontType0C|OpenType/.test(sub) ? "Fonts" : d.get(N("Type")) || sub ? "Other streams" : "Page content";
      sums[kind] += len;
      if (sub === "/Image") biggest.push([km("Image {n} ({w}×{h}, {filter})", { n: ref.objectNumber, w: String(d.get(N("Width"))), h: String(d.get(N("Height"))), filter: String(d.get(N("Filter")) ?? "raw").replace("/", "") }), len]);
    }
    biggest = biggest.sort((a, b) => b[1] - a[1]).slice(0, 25);
    const known = Object.values(sums).reduce((a, x) => a + x, 0), total = files[0].size;
    sums["Structure and metadata"] = Math.max(0, total - known);
    return { parts: [{ table: { head: [km("Part"), km("Size"), km("Share")], rows: Object.entries(sums).sort((a, b) => b[1] - a[1]).map(([k0, v]) => [({ Images: km("Images"), Fonts: km("Fonts"), "Page content": km("Page content"), "Other streams": km("Other streams"), "Structure and metadata": km("Structure and metadata") } as Record<string, string>)[k0] ?? k0, bytes(v), `${fmt((v / total) * 100, 1)}%`]) } }, ...(biggest.length ? [{ table: { head: [km("Largest images"), km("Size")], rows: biggest.map(([n, v]) => [n, bytes(v)]) } } as Out] : []), { stats: [[km("Tip"), sums.Images / total > 0.5 ? km("Images are most of the file: Compress PDF will help a lot.") : sums.Fonts / total > 0.3 ? km("Fonts are a big share: subsetting (Compress PDF) helps.") : km("Mostly text and structure: already lean.")]] }] };
  } }),
  p({ slug: "pdf-odd-even-pages", name: "Extract Odd or Even Pages", desc: "Keep only odd or even pages, for manual double-sided printing", pdfTool: "extract-pages", opts: [sel("k", "Keep", [["odd", "Odd pages (1, 3, 5…)"], ["even", "Even pages (2, 4, 6…)"]]), tog("rev", "Reverse order (for the second pass)")], run: async ({ files, o }) => {
    const { PDFDocument } = await lib(), src = await load(files[0]), idx = src.getPageIndices().filter((i) => (o.k === "odd" ? i % 2 === 0 : i % 2 === 1));
    if (o.rev) idx.reverse();
    const out = await PDFDocument.create(); (await out.copyPages(src, idx)).forEach((pg) => out.addPage(pg));
    return save(out, `${base(files[0].name)}-${o.k}.pdf`, km("{n|one:# page|other:# pages}", { n: idx.length }));
  } }),
  p({ slug: "reverse-pdf", name: "Reverse PDF Pages", desc: "Flip the page order: last page first, for the whole file or only some pages", pdfTool: "organize-pdf", opts: [{ ...tx("pages", "Only these pages (empty = all)", "", "e.g. 3-8"), help: "Reverses just this run of pages; the rest stay where they are." }], run: async ({ files, o }) => {
    const { PDFDocument } = await lib(), src = await load(files[0]), out = await PDFDocument.create(), n = src.getPageCount();
    let order = src.getPageIndices().reverse();
    const r = String(o.pages ?? "").trim();
    if (r) {
      const m = r.match(/^(\d+)\s*[-–]\s*(\d+|end)?$/i);
      if (!m) return { error: km("Type one run of pages, like 3-8.") };
      const a = Math.max(1, +m[1]), b = Math.min(n, m[2] && !/end/i.test(m[2]) ? +m[2] : n);
      if (a >= b) return { error: km("Choose at least two pages between 1 and {n}.", { n }) };
      order = src.getPageIndices();
      order.splice(a - 1, b - a + 1, ...order.slice(a - 1, b).reverse());
    }
    (await out.copyPages(src, order)).forEach((pg) => out.addPage(pg));
    return save(out, `${base(files[0].name)}-reversed.pdf`);
  } }),
  p({ slug: "duplicate-pdf-pages", name: "Duplicate PDF Pages", desc: "Repeat each page, chosen pages, or the whole document", opts: [nm("n", "Copies", 2, 2, 50), sel("mode", "Repeat", [["each", "Each page in place (1,1,2,2…)"], ["whole", "The whole document (1,2,1,2…)"]]), tx("pages", "Only these pages (empty = all)", "")], run: async ({ files, o }) => {
    const { PDFDocument } = await lib(), src = await load(files[0]), total = src.getPageCount(), only = pageSet(String(o.pages), total), n = +o.n;
    const order: number[] = o.mode === "each" ? src.getPageIndices().flatMap((i) => (only.has(i) ? Array(n).fill(i) : [i])) : Array.from({ length: n }, () => src.getPageIndices().filter((i) => only.has(i))).flat();
    const out = await PDFDocument.create(); (await out.copyPages(src, order)).forEach((pg) => out.addPage(pg));
    return save(out, `${base(files[0].name)}-x${n}.pdf`, km("{from} → {n|one:# page|other:# pages}", { from: total, n: order.length }));
  } }),
  p({ slug: "insert-blank-pages", name: "Insert Blank Pages", desc: "Add empty pages after every page, at the end, or after chosen pages", opts: [sel("where", "Where", [["every", "After every page"], ["end", "At the end"], ["start", "At the start"], ["after", "After these pages"], ["toEven", "Pad to an even page count"]]), { ...tx("pages", "Pages", "1, 3"), when: { key: "where", is: ["after"] } }, nm("n", "How many each time", 1, 1, 20)], run: async ({ files, o }) => {
    const { PDFDocument } = await lib(), src = await load(files[0]), out = await PDFDocument.create(), total = src.getPageCount(), after = pageSet(String(o.pages), total), copies = await out.copyPages(src, src.getPageIndices());
    const blank = (ref: { getSize(): { width: number; height: number } }) => { for (let k = 0; k < +o.n; k++) out.addPage([ref.getSize().width, ref.getSize().height]); };
    if (o.where === "start") blank(copies[0]);
    copies.forEach((pg, i) => { out.addPage(pg); if (o.where === "every" || (o.where === "after" && after.has(i))) blank(pg); });
    if (o.where === "end") blank(copies[copies.length - 1]);
    if (o.where === "toEven" && out.getPageCount() % 2) out.addPage([copies[copies.length - 1].getSize().width, copies[copies.length - 1].getSize().height]);
    return save(out, `${base(files[0].name)}-blanks.pdf`, km("{from} → {n|one:# page|other:# pages}", { from: total, n: out.getPageCount() }));
  } }),
  p({ slug: "split-pdf-pages-in-half", name: "Split PDF Pages in Half", desc: "Cut two-page scans and spreads into single pages", keywords: "split scanned book spread", opts: [sel("dir", "Cut", [["v", "Down the middle (left | right)"], ["h", "Across (top / bottom)"]]), tog("rtl", "Right page first (right-to-left books)")], run: async ({ files, o }) => {
    const { PDFDocument } = await lib(), src = await load(files[0]), out = await PDFDocument.create();
    for (const i of src.getPageIndices()) {
      // Halves of the page as shown (after /Rotate), turned into the page's own coordinates.
      const [a, b] = await out.copyPages(src, [i, i]), v = shown(a), w = v.w, h = v.h;
      const halves: [typeof a, number, number, number, number][] = o.dir === "v" ? [[a, 0, 0, w / 2, h], [b, w / 2, 0, w / 2, h]] : [[a, 0, h / 2, w, h / 2], [b, 0, 0, w, h / 2]];
      if (o.rtl) halves.reverse();
      for (const [pg, vx, vy, vw, vh] of halves) {
        const p1 = v.at(vx, vy), p2 = v.at(vx + vw, vy + vh), cx = Math.min(p1.x, p2.x), cy = Math.min(p1.y, p2.y), cw = Math.abs(p2.x - p1.x), ch = Math.abs(p2.y - p1.y);
        pg.setCropBox(cx, cy, cw, ch); pg.setMediaBox(cx, cy, cw, ch); out.addPage(pg);
      }
    }
    return save(out, `${base(files[0].name)}-halves.pdf`, km("{from} → {n|one:# page|other:# pages}", { from: src.getPageCount(), n: out.getPageCount() }));
  } }),
  p({ slug: "bates-numbering", name: "Bates Numbering", desc: "Legal Bates stamps (ABC000001) on every page, across many files", input: "files", featured: true, keywords: "legal bates stamp discovery", opts: [tx("prefix", "Prefix", "ABC"), tx("suffix", "Suffix", ""), nm("start", "Start at", 1, 0), nm("digits", "Digits", 6, 1, 12), sel("pos", "Position", [["br", "Bottom right"], ["bc", "Bottom centre"], ["bl", "Bottom left"], ["tr", "Top right"], ["tl", "Top left"]]), nm("size", "Font size", 10, 5, 36, 1, "pt"), tog("box", "White box behind", true)], run: async ({ files, o, progress }) => {
    const { StandardFonts, rgb, degrees } = await lib(), out: { name: string; blob: Blob }[] = [];
    let n = +o.start; const log: string[] = [];
    for (let f = 0; f < files.length; f++) {
      const doc = await load(files[f]), font = await doc.embedFont(StandardFonts.HelveticaBold), first = n;
      for (const pg of doc.getPages()) {
        const label = `${o.prefix}${String(n++).padStart(+o.digits, "0")}${o.suffix}`.replace(/[^\x20-\x7e]/g, "?"), s = +o.size, tw = font.widthOfTextAtSize(label, s), v = shown(pg), w = v.w, h = v.h, m = 18, rotate = degrees(v.angle);
        const x = o.pos === "bl" || o.pos === "tl" ? m : o.pos === "bc" ? (w - tw) / 2 : w - tw - m, y = String(o.pos).startsWith("t") ? h - m - s : m;
        if (o.box) pg.drawRectangle({ ...v.at(x - 3, y - 3), width: tw + 6, height: s + 5, color: rgb(1, 1, 1), rotate });
        pg.drawText(label, { ...v.at(x, y), size: s, font, color: rgb(0, 0, 0), rotate });
      }
      log.push(`${files[f].name}: ${o.prefix}${String(first).padStart(+o.digits, "0")}–${o.prefix}${String(n - 1).padStart(+o.digits, "0")}`);
      const b = await doc.save(); out.push({ name: `${base(files[f].name)}-bates.pdf`, blob: new Blob([b as BlobPart], { type: "application/pdf" }) });
      progress((f + 1) / files.length);
    }
    return out.length === 1 ? { pdf: out[0].blob, name: out[0].name, note: log[0] } : { files: out, zip: "bates.zip", note: log.join(" · ") };
  } }),
  p({ slug: "add-date-to-pdf", name: "Add Date Stamp to PDF", desc: "Stamp today's (or any) date and a label on pages", pdfTool: "add-header-footer", opts: [tx("label", "Label", "Received"), { key: "date", label: "Date", type: "date", default: "" }, own(sel("fmt", "Format", [["d MMM yyyy", "3 Dec 2026"], ["dd/mm/yyyy", "03/12/2026"], ["mm/dd/yyyy", "12/03/2026"], ["yyyy-mm-dd", "2026-12-03"]]), { kind: "text", placeholder: "d dd m mm MMM MMMM yy yyyy EEE EEEE", default: "EEEE, d MMMM yyyy" }), sel("pos", "Position", [["tr", "Top right"], ["tl", "Top left"], ["br", "Bottom right"], ["bl", "Bottom left"]]), tx("pages", "Pages (empty = all)", "1"), { key: "color", label: "Colour", type: "color", default: "#c81e1e" }, tog("box", "Stamp border", true), nm("size", "Text size", 11, 4, 96, 0.5, "pt"), nm("margin", "Distance from the edge", 28, 0, 1000, 1, "pt")], run: async ({ files, o }) => {
    const { StandardFonts, rgb, degrees } = await lib(), doc = await load(files[0]), font = await doc.embedFont(StandardFonts.HelveticaBold);
    const d = o.date ? new Date(`${o.date}T12:00:00`) : new Date(), M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], p2 = (x: number) => String(x).padStart(2, "0");
    // d/dd day, m/mm month number, MMM/MMMM month name, yy/yyyy year, EEE/EEEE weekday; anything else is kept as typed.
    const MM = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"], W = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const tok: Record<string, string> = { yyyy: String(d.getFullYear()), yy: p2(d.getFullYear() % 100), MMMM: MM[d.getMonth()], MMM: M[d.getMonth()], mm: p2(d.getMonth() + 1), m: String(d.getMonth() + 1), dd: p2(d.getDate()), d: String(d.getDate()), EEEE: W[d.getDay()], EEE: W[d.getDay()].slice(0, 3) };
    const ds = (String(o.fmt).trim() || "d MMM yyyy").replace(/yyyy|yy|MMMM|MMM|mm|m|dd|d|EEEE|EEE/g, (t) => tok[t]);
    const text = `${String(o.label).trim() ? `${String(o.label).trim().toUpperCase()} ` : ""}${ds}`.replace(/[^\x20-\x7e]/g, "?");
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(String(o.color).slice(i, i + 2), 16) / 255), col = rgb(r, g, b), pages = pageSet(String(o.pages), doc.getPageCount());
    doc.getPages().forEach((pg, i) => {
      if (!pages.has(i)) return;
      const s = Math.min(96, Math.max(4, num(o.size, 11))), tw = font.widthOfTextAtSize(text, s), v = shown(pg), rotate = degrees(v.angle);
      const m = Math.min(Math.max(0, num(o.margin, 28)), Math.max(0, Math.min(v.w - tw, v.h - s) / 2));
      const x = String(o.pos).endsWith("l") ? m : v.w - tw - m, y = String(o.pos).startsWith("t") ? v.h - m - s : m;
      if (o.box) pg.drawRectangle({ ...v.at(x - s * 0.55, y - s * 0.45), width: tw + s * 1.1, height: s * 1.9, borderColor: col, borderWidth: Math.max(1, s * 0.14), opacity: 0, borderOpacity: 1, rotate });
      pg.drawText(text, { ...v.at(x, y), size: s, font, color: col, rotate });
    });
    return save(doc, `${base(files[0].name)}-dated.pdf`);
  } }),
  p({ slug: "pdf-margins", name: "Add Margins to PDF", desc: "Extra white space around pages, for binding, notes or printing", opts: [nm("all", "Margin", 15, 0, 200, 0.5, "mm"), nm("bind", "Extra on the binding side", 0, 0, 100, 0.5, "mm"), sel("side", "Binding side", [["left", "Left"], ["alternate", "Alternate (double-sided)"], ["top", "Top"]]), tog("scale", "Keep the page size (shrink the content)")], run: async ({ files, o }) => {
    const doc = await load(files[0]), pt = (x: number) => (x / 25.4) * 72, m = pt(+o.all), bind = pt(+o.bind);
    doc.getPages().forEach((pg, i) => {
      const { width: w, height: h } = pg.getSize(), l = m + (o.side === "left" || (o.side === "alternate" && i % 2 === 0) ? bind : 0), r = m + (o.side === "alternate" && i % 2 === 1 ? bind : 0), t = m + (o.side === "top" ? bind : 0), b = m;
      if (o.scale) { const s = Math.min((w - l - r) / w, (h - t - b) / h); pg.scaleContent(s, s); pg.translateContent(l + (w - l - r - w * s) / 2, b + (h - t - b - h * s) / 2); }
      else { const mb = pg.getMediaBox(); pg.setMediaBox(mb.x - l, mb.y - b, mb.width + l + r, mb.height + t + b); pg.setCropBox(mb.x - l, mb.y - b, mb.width + l + r, mb.height + t + b); }
    });
    return save(doc, `${base(files[0].name)}-margins.pdf`);
  } }),
  p({ slug: "pdf-fonts", name: "PDF Font Checker", desc: "Which fonts a PDF uses and whether each is embedded (print-ready check)", run: async ({ files }) => {
    const doc = await load(files[0]), { all, N } = await objects(doc), rows: string[][] = [];
    for (const [, obj] of all) {
      const d = (obj as unknown as Raw).dict ?? (obj as unknown as Raw["dict"]); if (typeof d?.get !== "function" || String(d.get(N("Type"))) !== "/Font") continue;
      const sub = String(d.get(N("Subtype")) ?? "").replace("/", ""); if (sub === "Type0") continue;
      const bf = String(d.get(N("BaseFont")) ?? "?").replace(/^\//, ""), desc = d.lookup?.(N("FontDescriptor")) as Raw["dict"] | undefined;
      const emb = desc && (desc.get(N("FontFile")) || desc.get(N("FontFile2")) || desc.get(N("FontFile3")));
      rows.push([bf.replace(/^[A-Z]{6}\+/, ""), sub, emb ? km("Yes") : /^(Helvetica|Times|Courier|Symbol|ZapfDingbats)/.test(bf) ? km("No (standard 14)") : km("No ⚠"), /^[A-Z]{6}\+/.test(bf) ? km("Subset") : emb ? km("Full") : "—"]);
    }
    const missing = rows.filter((r) => r[2] === km("No ⚠")).length;
    return rows.length ? { parts: [{ stats: [[km("Fonts"), rows.length], [km("Not embedded"), missing], [km("Print-ready"), missing ? km("Not quite: embed fonts (PDF to PDF/A does)") : km("Yes ✓")]] }, { table: { head: [km("Font"), km("Type"), km("Embedded"), km("Subset")], rows } }] } : { stats: [[km("Fonts"), km("None: image-only or scanned PDF")]] };
  } }),
  p({ slug: "text-to-pdf", name: "Text to PDF", desc: "Turn plain text or a .txt file into a clean, searchable PDF in any language", featured: true, keywords: "txt to pdf notes", input: "text", accept: undefined, sample: "Meeting notes, 3 December\n\nTopics\n- Launch checklist\n- नमस्ते and こんにちは render with real fonts\n\nThe text stays selectable and searchable in the PDF.", opts: [own(sel("paper", "Paper", [["a4", "A4"], ["letter", "Letter"], ["legal", "Legal"], ["a5", "A5"], ["a3", "A3"]]), { kind: "text", placeholder: "W x H in mm, like 210x99", default: "210x99" }), sel("font", "Font", [["arimo", "Sans (Arial-like)"], ["tinos", "Serif (Times-like)"], ["cousine", "Monospace (Courier-like)"]]), nm("size", "Font size", 11, 6, 32, 0.5, "pt"), nm("margin", "Margins", 20, 5, 50, 1, "mm"), tog("num", "Page numbers", true)], run: async ({ text, o, progress }) => {
    if (!text.trim()) return { error: km("Type or paste some text.") };
    const { PDFDocument } = await lib(), doc = await PDFDocument.create();
    const { typeset, paperOf } = await import("./lib/typeset");
    const n = await typeset(doc, text.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((t) => ({ kind: "p" as const, text: t })), { size: paperOf(o.paper), margin: (+o.margin / 25.4) * 72, font: o.font as "arimo", fontSize: +o.size, lineHeight: 1.45, pageNumbers: !!o.num }, progress);
    return save(doc, "text.pdf", km("{n|one:# page|other:# pages}", { n }));
  } }),
  p({ slug: "markdown-to-pdf", name: "Markdown to PDF", desc: "Headings, lists, quotes, tables and code blocks typeset into a tidy PDF", featured: true, keywords: "md to pdf readme", input: "text", accept: undefined, sample: "# Project notes\n\nA short **Markdown** document, typeset with real fonts.\n\n## To do\n\n- [x] Write the outline\n- [ ] Review with the team\n  - Check numbers\n\n> Quotes get a rule on the left.\n\n| Item | Cost |\n|---|---:|\n| Hosting | 12 |\n| Domain | 9 |\n\n```js\nconsole.log(\"code keeps its spacing\");\n```\n", opts: [own(sel("paper", "Paper", [["a4", "A4"], ["letter", "Letter"], ["legal", "Legal"], ["a5", "A5"], ["a3", "A3"]]), { kind: "text", placeholder: "W x H in mm, like 210x99", default: "210x99" }), sel("font", "Body font", [["arimo", "Sans"], ["tinos", "Serif"], ["cousine", "Monospace"]]), nm("size", "Font size", 11, 7, 20, 0.5, "pt"), nm("margin", "Margins", 22, 5, 50, 1, "mm"), tog("num", "Page numbers", true)], run: async ({ text, o, progress }) => {
    if (!text.trim()) return { error: km("Type or paste some Markdown.") };
    const { PDFDocument } = await lib(), doc = await PDFDocument.create();
    const { typeset, parseMarkdown, paperOf } = await import("./lib/typeset"), blocks = parseMarkdown(text);
    const title = blocks.find((b) => b.kind === "h1")?.text;
    if (title) doc.setTitle(title);
    const n = await typeset(doc, blocks, { size: paperOf(o.paper), margin: (+o.margin / 25.4) * 72, font: o.font as "arimo", fontSize: +o.size, lineHeight: 1.5, pageNumbers: !!o.num }, progress);
    return save(doc, `${(title ?? "document").replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "document"}.pdf`, km("{n|one:# page|other:# pages}", { n }));
  } }),
];
// One-file tools that make files take many: each is done on its own with the same settings.
batchSome(pdfTools, ["pdf-to-text", "pdf-to-html", "pdf-image-extractor", "pdf-odd-even-pages", "reverse-pdf", "duplicate-pdf-pages", "insert-blank-pages", "split-pdf-pages-in-half", "add-date-to-pdf", "pdf-margins"]);

// Pair pages run inside the text converter. Partition once at the source
// so hot-reloading that converter never mutates an imported registry.
const pairs = new Set(["pdf-to-text", "pdf-to-html", "text-to-pdf", "markdown-to-pdf"]);
export const PDF_DOCUMENT_PAIRS = Object.fromEntries(pdfTools.filter(t => pairs.has(t.slug)).map(t => [t.slug, t]));
export const PDF_EXTRA_TOOLS = pdfTools.filter(t => !pairs.has(t.slug));
