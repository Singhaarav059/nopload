import { type KitTool, type Out, fmt, sel, tog, nm, tx, bytes } from "./types";
import { openPdf, closePdf, pageSet } from "../pdf/common";
import type { PDFDocument as PdfDoc } from "pdf-lib";

const ACCEPT = ".pdf,application/pdf";
const p = (x: Omit<KitTool, "family" | "input" | "accept"> & Partial<Pick<KitTool, "input" | "accept">>): KitTool => ({ family: "pdf", input: "file", accept: ACCEPT, ...x });
const base = (n: string) => n.replace(/\.pdf$/i, "");
const lib = () => import("pdf-lib");

// Undoes PNG row filters (None, Sub, Up, Average, Paeth): each row starts with
// its filter byte. 8 bits per component, `bpp` bytes per pixel.
function unpredictPng(src: Uint8Array, w: number, h: number, bpp: number): Uint8Array {
  const row = w * bpp, out = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    const f = src[y * (row + 1)], s = y * (row + 1) + 1, o = y * row;
    for (let x = 0; x < row; x++) {
      const a = x >= bpp ? out[o + x - bpp] : 0, b = y ? out[o - row + x] : 0, c = x >= bpp && y ? out[o - row + x - bpp] : 0, v = src[s + x] ?? 0;
      let p = 0;
      if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[o + x] = (v + p) & 255;
    }
  }
  return out;
}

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
  catch (e) { if (/encrypt/i.test(String(e))) throw new Error("This PDF is password-protected. Unlock it first with Unlock PDF."); throw new Error(`Couldn't read this PDF: ${(e as Error).message}`); }
  // Every tool here works on pages; a PDF without any would crash them one by one.
  if (!doc.getPageCount()) throw new Error("This PDF has no pages.");
  return doc;
}
const save = async (doc: PdfDoc, name: string, note?: string): Promise<Out> => { const b = await doc.save(); return { pdf: new Blob([b as BlobPart], { type: "application/pdf" }), name, note: note ?? bytes(b.length) }; };

const PAPER: [string, number, number][] = [["A0", 841, 1189], ["A1", 594, 841], ["A2", 420, 594], ["A3", 297, 420], ["A4", 210, 297], ["A5", 148, 210], ["A6", 105, 148], ["B4", 250, 353], ["B5", 176, 250], ["Letter", 215.9, 279.4], ["Legal", 215.9, 355.6], ["Tabloid", 279.4, 431.8], ["Executive", 184.2, 266.7]];
const paperName = (wmm: number, hmm: number) => { const [a, b] = [Math.min(wmm, hmm), Math.max(wmm, hmm)]; const hit = PAPER.find(([, x, y]) => Math.abs(x - a) < 2 && Math.abs(y - b) < 2); return hit ? `${hit[0]} ${wmm > hmm ? "landscape" : "portrait"}` : "Custom"; };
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

type Raw = { dict: { get(k: unknown): unknown; lookup?(k: unknown): unknown }; contents?: Uint8Array };
async function objects(doc: PdfDoc) {
  const { PDFName, PDFRawStream, PDFDict } = await lib();
  const N = (s: string) => PDFName.of(s);
  const all = doc.context.enumerateIndirectObjects();
  return { all, N, PDFRawStream, PDFDict };
}

export const PDF_EXTRA_TOOLS: KitTool[] = [
  p({ slug: "pdf-viewer", name: "PDF Viewer", desc: "Open and read a PDF right here; it never leaves your device", featured: true, run: async ({ files }) => { const doc = await openPdf(await files[0].arrayBuffer()); const n = doc.numPages; void closePdf(doc); return { pdf: files[0], name: files[0].name, note: `${n} pages · ${bytes(files[0].size)}` }; } }),
  p({ slug: "pdf-slideshow", name: "PDF Slideshow", desc: "Present a PDF full screen like slides: keys, clicks, auto-advance and a clock", keywords: "presentation present fullscreen slides deck", input: "none", custom: "slides" }),
  p({ slug: "pdf-to-text", name: "PDF to Text", desc: "All the text of a PDF, page by page, as plain text", featured: true, pdfTool: "ocr-pdf", opts: [tog("marks", "Mark page breaks", true)], run: async ({ files, o, progress }) => {
    const pages = await pageTexts(files[0], progress), text = pages.map((t, i) => (o.marks ? `--- Page ${i + 1} ---\n${t}` : t)).join("\n\n");
    const empty = pages.filter((t) => !t.trim()).length;
    return { parts: [{ stats: [["Pages", pages.length], ["Words", fmt(text.split(/\s+/).filter(Boolean).length, 0)], ["Pages without text", empty ? `${empty} (scanned? try OCR PDF)` : "0"]] }, { text, name: `${base(files[0].name)}.txt` }] };
  } }),
  p({ slug: "pdf-to-html", name: "PDF to HTML", desc: "The text of a PDF as a simple, clean web page", pdfTool: "pdf-to-word", run: async ({ files, progress }) => {
    const pages = await pageTexts(files[0], progress), esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
    const html = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(base(files[0].name))}</title>\n<style>body{font:17px/1.6 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#222}section{border-bottom:1px solid #ddd;padding-bottom:1rem;margin-bottom:2rem}h2{font-size:.8rem;color:#888;text-transform:none}</style>\n</head>\n<body>\n${pages.map((t, i) => `<section id="page-${i + 1}">\n<h2>Page ${i + 1}</h2>\n${t.split(/\n{2,}/).map((para) => `<p>${esc(para).replace(/\n/g, "<br>")}</p>`).join("\n")}\n</section>`).join("\n")}\n</body>\n</html>`;
    return { parts: [{ html, name: `${base(files[0].name)}.html` }, { text: html, lang: "html", name: `${base(files[0].name)}.html` }] };
  } }),
  p({ slug: "pdf-inspector", name: "PDF Inspector", desc: "Version, metadata, security, fonts, forms, attachments, JavaScript and more", featured: true, run: async ({ files }) => {
    const buf = new Uint8Array(await files[0].arrayBuffer()), head = new TextDecoder("latin1").decode(buf.subarray(0, 1024)), tail = new TextDecoder("latin1").decode(buf.subarray(Math.max(0, buf.length - 4096)));
    const version = head.match(/%PDF-(\d\.\d)/)?.[1] ?? "?", encrypted = /\/Encrypt\b/.test(tail) || /\/Encrypt\b/.test(new TextDecoder("latin1").decode(buf.subarray(0, Math.min(buf.length, 200000))));
    const pdfjsDoc = await openPdf(buf).catch(() => null);
    const meta = pdfjsDoc ? await pdfjsDoc.getMetadata().catch(() => null) : null;
    const info = (meta?.info ?? {}) as Record<string, unknown>;
    const rows: [string, string | number][] = [["PDF version", version], ["Pages", pdfjsDoc?.numPages ?? "—"], ["File size", bytes(files[0].size)], ["Encrypted", encrypted ? "Yes" : "No"], ["Linearised (fast web view)", /\/Linearized/.test(head) ? "Yes" : "No"], ["Incremental updates", String(Math.max(0, (new TextDecoder("latin1").decode(buf).match(/%%EOF/g)?.length ?? 1) - 1))]];
    for (const k of ["Title", "Author", "Subject", "Keywords", "Creator", "Producer", "CreationDate", "ModDate"]) if (info[k]) rows.push([k, String(info[k]).replace(/^D:(\d{4})(\d\d)(\d\d)(\d\d)?(\d\d)?.*/, (_, y, m, d, h, mi) => `${y}-${m}-${d}${h ? ` ${h}:${mi ?? "00"}` : ""}`)]);
    if (pdfjsDoc) {
      const [att, js, outline, perms, forms] = await Promise.all([pdfjsDoc.getAttachments().catch(() => null), pdfjsDoc.getJSActions().catch(() => null), pdfjsDoc.getOutline().catch(() => null), pdfjsDoc.getPermissions().catch(() => null), pdfjsDoc.getFieldObjects().catch(() => null)]);
      const marks = await pdfjsDoc.getMarkInfo().catch(() => null);
      rows.push(["Tagged (accessible)", marks?.Marked ? "Yes" : "No"], ["Bookmarks", outline?.length ? `${outline.length} top-level` : "None"], ["Form fields", forms ? Object.keys(forms).length : 0], ["Attachments", att ? Object.keys(att).length : 0], ["Document JavaScript", js && Object.keys(js).length ? "⚠ Yes" : "None"], ["Restrictions", perms?.size ? `${perms.size} actions restricted` : "None"]);
      rows.push(["PDF/A claim", /pdfaid:part/.test(String(meta?.metadata ? (meta.metadata as { getRaw?: () => string }).getRaw?.() ?? "" : "")) ? "Yes" : "No"]);
      void closePdf(pdfjsDoc);
    }
    if (!encrypted) {
      try {
        const doc = await load(files[0]), { all, N } = await objects(doc);
        const fonts = new Map<string, string>(); let images = 0, sigs = 0;
        for (const [, obj] of all) {
          const d = (obj as unknown as Raw).dict ?? (obj as unknown as Raw["dict"]);
          const type = typeof d?.get === "function" ? String(d.get(N("Type")) ?? "") : "", sub = typeof d?.get === "function" ? String(d.get(N("Subtype")) ?? "") : "";
          if (type === "/Font" && sub !== "/Type0") { const bf = String(d.get(N("BaseFont")) ?? "?").replace(/^\//, ""), desc = d.lookup?.(N("FontDescriptor")) as Raw["dict"] | undefined; const emb = desc && (desc.get(N("FontFile")) || desc.get(N("FontFile2")) || desc.get(N("FontFile3"))); fonts.set(bf, `${sub.replace("/", "")}${emb ? " · embedded" : " · not embedded"}`); }
          if (sub === "/Image") images++;
          if (type === "/Sig" || String(d?.get?.(N("FT")) ?? "") === "/Sig") sigs++;
        }
        rows.push(["Images", images], ["Signatures", sigs], ["Fonts", fonts.size]);
        return { parts: [{ stats: rows }, fonts.size ? { table: { head: ["Font", "Type"], rows: [...fonts].map(([k, v]) => [k.replace(/^[A-Z]{6}\+/, ""), v]) } } : "No fonts (image-only or scanned PDF)."] };
      } catch { /* fall through with what we have */ }
    }
    return { stats: rows };
  } }),
  p({ slug: "pdf-page-counter", name: "PDF Page Counter", desc: "Count pages in many PDFs at once, with a total", input: "files", run: async ({ files, progress }) => {
    const rows: (string | number)[][] = []; let total = 0;
    for (let i = 0; i < files.length; i++) { try { const d = await openPdf(await files[i].arrayBuffer()); rows.push([files[i].name, d.numPages, bytes(files[i].size)]); total += d.numPages; void closePdf(d); } catch { rows.push([files[i].name, "Locked or broken", bytes(files[i].size)]); } progress((i + 1) / files.length); }
    return { parts: [{ stats: [["Files", files.length], ["Total pages", total], ["Printing double-sided", `${Math.ceil(total / 2)} sheets`]] }, { table: { head: ["File", "Pages", "Size"], rows } }] };
  } }),
  p({ slug: "pdf-page-size", name: "PDF Page Size Checker", desc: "Size of every page in mm, inches and points, with paper names", run: async ({ files }) => {
    const d = await openPdf(await files[0].arrayBuffer()), rows: (string | number)[][] = [], kinds = new Map<string, number>();
    for (let i = 1; i <= d.numPages; i++) { const pg = await d.getPage(i), vp = pg.getViewport({ scale: 1 }), w = vp.width, h = vp.height, name = paperName(mm(w), mm(h)); kinds.set(name, (kinds.get(name) ?? 0) + 1); rows.push([i, `${fmt(mm(w), 1)} × ${fmt(mm(h), 1)} mm`, `${fmt(w / 72, 2)} × ${fmt(h / 72, 2)} in`, `${fmt(w, 1)} × ${fmt(h, 1)} pt`, name, pg.rotate ? `${pg.rotate}°` : "—"]); }
    void closePdf(d);
    return { parts: [{ stats: [...kinds].map(([k, n]) => [k, `${n} page${n > 1 ? "s" : ""}`] as [string, string]) }, { table: { head: ["Page", "Millimetres", "Inches", "Points", "Paper", "Rotation"], rows } }] };
  } }),
  p({ slug: "pdf-word-counter", name: "PDF Word Counter", desc: "Words and characters in a PDF, page by page", run: async ({ files, progress }) => {
    const pages = await pageTexts(files[0], progress), wc = (s: string) => s.split(/\s+/).filter(Boolean).length, all = pages.join("\n");
    return { parts: [{ stats: [["Words", fmt(wc(all), 0)], ["Characters", fmt([...all.replace(/\s/g, "")].length, 0)], ["Pages", pages.length], ["Reading time", `${Math.max(1, Math.round(wc(all) / 230))} min`]] }, { table: { head: ["Page", "Words", "Characters"], rows: pages.map((t, i) => [i + 1, wc(t), [...t.replace(/\s/g, "")].length]) } }] };
  } }),
  p({ slug: "search-in-pdf", name: "Search in PDF", desc: "Find every match of a word or phrase, with page numbers and context", input: "files", opts: [tx("q", "Find", "privacy"), tog("case", "Match case"), tog("word", "Whole words")], run: async ({ files, o, progress }) => {
    const q = String(o.q).trim(); if (!q) return { error: "Type something to find." };
    const re = new RegExp(`${o.word ? "\\b" : ""}${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${o.word ? "\\b" : ""}`, o.case ? "g" : "gi");
    const rows: (string | number)[][] = [];
    for (let f = 0; f < files.length; f++) { const pages = await pageTexts(files[f]); pages.forEach((t, i) => { const flat = t.replace(/\s+/g, " "); for (const m of flat.matchAll(re)) rows.push([files[f].name, i + 1, `…${flat.slice(Math.max(0, m.index! - 50), m.index!)}【${m[0]}】${flat.slice(m.index! + m[0].length, m.index! + m[0].length + 50)}…`]); }); progress((f + 1) / files.length); }
    return { parts: [{ stats: [["Matches", rows.length], ["Pages with matches", new Set(rows.map((r) => `${r[0]}#${r[1]}`)).size]] }, rows.length ? { table: { head: ["File", "Page", "Context"], rows } } : "No matches. Scanned PDFs need OCR first."] };
  } }),
  p({ slug: "pdf-link-extractor", name: "PDF Link Extractor", desc: "Every web link and email address in a PDF, with page numbers", run: async ({ files }) => {
    const d = await openPdf(await files[0].arrayBuffer()), rows: (string | number)[][] = [], seen = new Set<string>();
    for (let i = 1; i <= d.numPages; i++) { const pg = await d.getPage(i); for (const a of (await pg.getAnnotations()) as { url?: string; unsafeUrl?: string }[]) { const u = a.url ?? a.unsafeUrl; if (u) { rows.push([i, u, "Link"]); seen.add(u); } } const t = (await pg.getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" "); for (const m of t.matchAll(/https?:\/\/[^\s)>\]]+|[\w.+-]+@[\w-]+\.[\w.]+/g)) if (!seen.has(m[0])) { rows.push([i, m[0], m[0].includes("@") ? "Email (in text)" : "URL (in text)"]); seen.add(m[0]); } }
    void closePdf(d);
    return rows.length ? { table: { head: ["Page", "Address", "Kind"], rows } } : { stats: [["Links", "None found"]] };
  } }),
  p({ slug: "pdf-image-extractor", name: "Extract Images from PDF", desc: "Save the original photos and pictures inside a PDF, without re-rendering", featured: true, pdfTool: "pdf-to-jpg", run: async ({ files, progress }) => {
    const doc = await load(files[0]), { all, N, PDFRawStream } = await objects(doc), { unzlibSync } = await import("fflate");
    const out: { name: string; blob: Blob }[] = []; let skipped = 0, k = 0;
    for (const [, obj] of all) {
      if (!(obj instanceof PDFRawStream)) continue;
      const d = obj.dict; if (String(d.get(N("Subtype"))) !== "/Image") continue;
      const filter = String(d.get(N("Filter")) ?? ""), w = Number(String(d.get(N("Width")))), h = Number(String(d.get(N("Height")))), bpc = Number(String(d.get(N("BitsPerComponent")) ?? 8)), cs = String(d.get(N("ColorSpace")) ?? "");
      k++;
      try {
        if (filter.includes("DCTDecode") && !filter.includes("Flate")) { out.push({ name: `image-${k}.jpg`, blob: new Blob([obj.contents as BlobPart], { type: "image/jpeg" }) }); continue; }
        if (filter.includes("JPXDecode")) { out.push({ name: `image-${k}.jp2`, blob: new Blob([obj.contents as BlobPart], { type: "image/jp2" }) }); continue; }
        if ((filter === "/FlateDecode" || filter === "") && bpc === 8 && (cs === "/DeviceRGB" || cs === "/DeviceGray") && w * h < 60e6) {
          const ch = cs === "/DeviceRGB" ? 3 : 1, parms = d.lookup(N("DecodeParms")), pred = parms && "get" in parms ? Number(String((parms as { get(n: unknown): unknown }).get(N("Predictor")) ?? 1)) : 1;
          let raw = filter ? unzlibSync(obj.contents) : obj.contents;
          // Word, Ghostscript and others store rows with PNG (10+) or TIFF (2) predictors.
          if (pred >= 10) raw = unpredictPng(raw, w, h, ch);
          else if (pred === 2) { raw = raw.slice(); for (let y = 0; y < h; y++) for (let x = ch; x < w * ch; x++) raw[y * w * ch + x] = (raw[y * w * ch + x] + raw[y * w * ch + x - ch]) & 255; }
          else if (pred !== 1) { skipped++; continue; }
          if (raw.length < w * h * ch) { skipped++; continue; }
          const id = new ImageData(w, h); for (let i = 0; i < w * h; i++) { id.data[i * 4] = raw[i * ch]; id.data[i * 4 + 1] = raw[i * ch + (ch === 3 ? 1 : 0)]; id.data[i * 4 + 2] = raw[i * ch + (ch === 3 ? 2 : 0)]; id.data[i * 4 + 3] = 255; }
          const c = new OffscreenCanvas(w, h); c.getContext("2d")!.putImageData(id, 0, 0);
          out.push({ name: `image-${k}.png`, blob: await c.convertToBlob({ type: "image/png" }) }); continue;
        }
        skipped++;
      } catch { skipped++; }
      progress(Math.min(0.99, out.length / Math.max(1, k)));
    }
    if (!out.length) return { error: skipped ? `Found ${skipped} images in formats this tool can't save directly. PDF to JPG renders whole pages instead.` : "This PDF has no embedded images." };
    return { files: out, zip: `${base(files[0].name)}-images.zip`, note: `${out.length} saved${skipped ? `, ${skipped} skipped (masks or unusual formats)` : ""}` };
  } }),
  p({ slug: "pdf-size-analyzer", name: "PDF Size Analyzer", desc: "What makes a PDF big: images, fonts, page content or other data", pdfTool: "compress-pdf", run: async ({ files }) => {
    const doc = await load(files[0]), { all, N, PDFRawStream } = await objects(doc), sums: Record<string, number> = { Images: 0, Fonts: 0, "Page content": 0, "Other streams": 0 };
    let biggest: [string, number][] = [];
    for (const [ref, obj] of all) {
      if (!(obj instanceof PDFRawStream)) continue;
      const d = obj.dict, sub = String(d.get(N("Subtype")) ?? ""), len = obj.contents.length;
      const kind = sub === "/Image" ? "Images" : d.get(N("Length1")) || d.get(N("Length2")) || /Type1C|CIDFontType0C|OpenType/.test(sub) ? "Fonts" : d.get(N("Type")) || sub ? "Other streams" : "Page content";
      sums[kind] += len;
      if (sub === "/Image") biggest.push([`Image ${ref.objectNumber} (${String(d.get(N("Width")))}×${String(d.get(N("Height")))}, ${String(d.get(N("Filter")) ?? "raw").replace("/", "")})`, len]);
    }
    biggest = biggest.sort((a, b) => b[1] - a[1]).slice(0, 10);
    const known = Object.values(sums).reduce((a, x) => a + x, 0), total = files[0].size;
    sums["Structure and metadata"] = Math.max(0, total - known);
    return { parts: [{ table: { head: ["Part", "Size", "Share"], rows: Object.entries(sums).sort((a, b) => b[1] - a[1]).map(([k0, v]) => [k0, bytes(v), `${fmt((v / total) * 100, 1)}%`]) } }, ...(biggest.length ? [{ table: { head: ["Largest images", "Size"], rows: biggest.map(([n, v]) => [n, bytes(v)]) } } as Out] : []), { stats: [["Tip", sums.Images / total > 0.5 ? "Images are most of the file: Compress PDF will help a lot." : sums.Fonts / total > 0.3 ? "Fonts are a big share: subsetting (Compress PDF) helps." : "Mostly text and structure: already lean."]] }] };
  } }),
  p({ slug: "pdf-odd-even-pages", name: "Extract Odd or Even Pages", desc: "Keep only odd or even pages, for manual double-sided printing", pdfTool: "extract-pages", opts: [sel("k", "Keep", [["odd", "Odd pages (1, 3, 5…)"], ["even", "Even pages (2, 4, 6…)"]]), tog("rev", "Reverse order (for the second pass)")], run: async ({ files, o }) => {
    const { PDFDocument } = await lib(), src = await load(files[0]), idx = src.getPageIndices().filter((i) => (o.k === "odd" ? i % 2 === 0 : i % 2 === 1));
    if (o.rev) idx.reverse();
    const out = await PDFDocument.create(); (await out.copyPages(src, idx)).forEach((pg) => out.addPage(pg));
    return save(out, `${base(files[0].name)}-${o.k}.pdf`, `${idx.length} pages`);
  } }),
  p({ slug: "reverse-pdf", name: "Reverse PDF Pages", desc: "Flip the page order: last page first", pdfTool: "organize-pdf", run: async ({ files }) => { const { PDFDocument } = await lib(), src = await load(files[0]), out = await PDFDocument.create(); (await out.copyPages(src, src.getPageIndices().reverse())).forEach((pg) => out.addPage(pg)); return save(out, `${base(files[0].name)}-reversed.pdf`); } }),
  p({ slug: "duplicate-pdf-pages", name: "Duplicate PDF Pages", desc: "Repeat each page, chosen pages, or the whole document", opts: [nm("n", "Copies", 2, 2, 50), sel("mode", "Repeat", [["each", "Each page in place (1,1,2,2…)"], ["whole", "The whole document (1,2,1,2…)"]]), tx("pages", "Only these pages (empty = all)", "")], run: async ({ files, o }) => {
    const { PDFDocument } = await lib(), src = await load(files[0]), total = src.getPageCount(), only = pageSet(String(o.pages), total), n = +o.n;
    const order: number[] = o.mode === "each" ? src.getPageIndices().flatMap((i) => (only.has(i) ? Array(n).fill(i) : [i])) : Array.from({ length: n }, () => src.getPageIndices().filter((i) => only.has(i))).flat();
    const out = await PDFDocument.create(); (await out.copyPages(src, order)).forEach((pg) => out.addPage(pg));
    return save(out, `${base(files[0].name)}-x${n}.pdf`, `${total} → ${order.length} pages`);
  } }),
  p({ slug: "insert-blank-pages", name: "Insert Blank Pages", desc: "Add empty pages after every page, at the end, or after chosen pages", opts: [sel("where", "Where", [["every", "After every page"], ["end", "At the end"], ["start", "At the start"], ["after", "After these pages"], ["toEven", "Pad to an even page count"]]), { ...tx("pages", "Pages", "1, 3"), when: { key: "where", is: ["after"] } }, nm("n", "How many each time", 1, 1, 20)], run: async ({ files, o }) => {
    const { PDFDocument } = await lib(), src = await load(files[0]), out = await PDFDocument.create(), total = src.getPageCount(), after = pageSet(String(o.pages), total), copies = await out.copyPages(src, src.getPageIndices());
    const blank = (ref: { getSize(): { width: number; height: number } }) => { for (let k = 0; k < +o.n; k++) out.addPage([ref.getSize().width, ref.getSize().height]); };
    if (o.where === "start") blank(copies[0]);
    copies.forEach((pg, i) => { out.addPage(pg); if (o.where === "every" || (o.where === "after" && after.has(i))) blank(pg); });
    if (o.where === "end") blank(copies[copies.length - 1]);
    if (o.where === "toEven" && out.getPageCount() % 2) out.addPage([copies[copies.length - 1].getSize().width, copies[copies.length - 1].getSize().height]);
    return save(out, `${base(files[0].name)}-blanks.pdf`, `${total} → ${out.getPageCount()} pages`);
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
    return save(out, `${base(files[0].name)}-halves.pdf`, `${src.getPageCount()} → ${out.getPageCount()} pages`);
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
  p({ slug: "add-date-to-pdf", name: "Add Date Stamp to PDF", desc: "Stamp today's (or any) date and a label on pages", pdfTool: "add-header-footer", opts: [tx("label", "Label", "Received"), { key: "date", label: "Date", type: "date", default: "" }, sel("fmt", "Format", [["d MMM yyyy", "3 Dec 2026"], ["dd/mm/yyyy", "03/12/2026"], ["mm/dd/yyyy", "12/03/2026"], ["yyyy-mm-dd", "2026-12-03"]]), sel("pos", "Position", [["tr", "Top right"], ["tl", "Top left"], ["br", "Bottom right"], ["bl", "Bottom left"]]), tx("pages", "Pages (empty = all)", "1"), { key: "color", label: "Colour", type: "color", default: "#c81e1e" }, tog("box", "Stamp border", true)], run: async ({ files, o }) => {
    const { StandardFonts, rgb, degrees } = await lib(), doc = await load(files[0]), font = await doc.embedFont(StandardFonts.HelveticaBold);
    const d = o.date ? new Date(`${o.date}T12:00:00`) : new Date(), M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], p2 = (x: number) => String(x).padStart(2, "0");
    const ds = { "d MMM yyyy": `${d.getDate()} ${M[d.getMonth()]} ${d.getFullYear()}`, "dd/mm/yyyy": `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`, "mm/dd/yyyy": `${p2(d.getMonth() + 1)}/${p2(d.getDate())}/${d.getFullYear()}`, "yyyy-mm-dd": `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}` }[String(o.fmt) as "yyyy-mm-dd"];
    const text = `${String(o.label).trim() ? `${String(o.label).trim().toUpperCase()} ` : ""}${ds}`.replace(/[^\x20-\x7e]/g, "?");
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(String(o.color).slice(i, i + 2), 16) / 255), col = rgb(r, g, b), pages = pageSet(String(o.pages), doc.getPageCount());
    doc.getPages().forEach((pg, i) => {
      if (!pages.has(i)) return;
      const s = 11, tw = font.widthOfTextAtSize(text, s), v = shown(pg), m = 28, rotate = degrees(v.angle);
      const x = String(o.pos).endsWith("l") ? m : v.w - tw - m, y = String(o.pos).startsWith("t") ? v.h - m - s : m;
      if (o.box) pg.drawRectangle({ ...v.at(x - 6, y - 5), width: tw + 12, height: s + 10, borderColor: col, borderWidth: 1.5, opacity: 0, borderOpacity: 1, rotate });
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
      rows.push([bf.replace(/^[A-Z]{6}\+/, ""), sub, emb ? "Yes" : /^(Helvetica|Times|Courier|Symbol|ZapfDingbats)/.test(bf) ? "No (standard 14)" : "No ⚠", /^[A-Z]{6}\+/.test(bf) ? "Subset" : emb ? "Full" : "—"]);
    }
    const missing = rows.filter((r) => r[2] === "No ⚠").length;
    return rows.length ? { parts: [{ stats: [["Fonts", rows.length], ["Not embedded", missing], ["Print-ready", missing ? "Not quite: embed fonts (PDF to PDF/A does)" : "Yes ✓"]] }, { table: { head: ["Font", "Type", "Embedded", "Subset"], rows } }] } : { stats: [["Fonts", "None: image-only or scanned PDF"]] };
  } }),
  p({ slug: "text-to-pdf", name: "Text to PDF", desc: "Turn plain text or a .txt file into a clean, searchable PDF in any language", featured: true, keywords: "txt to pdf notes", input: "text", accept: undefined, sample: "Meeting notes, 3 December\n\nTopics\n- Launch checklist\n- नमस्ते and こんにちは render with real fonts\n\nThe text stays selectable and searchable in the PDF.", opts: [sel("paper", "Paper", [["a4", "A4"], ["letter", "Letter"], ["legal", "Legal"], ["a5", "A5"]]), sel("font", "Font", [["arimo", "Sans (Arial-like)"], ["tinos", "Serif (Times-like)"], ["cousine", "Monospace (Courier-like)"]]), nm("size", "Font size", 11, 6, 32, 0.5, "pt"), nm("margin", "Margins", 20, 5, 50, 1, "mm"), tog("num", "Page numbers", true)], run: async ({ text, o, progress }) => {
    if (!text.trim()) return { error: "Type or paste some text." };
    const { PDFDocument } = await lib(), doc = await PDFDocument.create();
    const { typeset, PAPER } = await import("./lib/typeset");
    const n = await typeset(doc, text.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((t) => ({ kind: "p" as const, text: t })), { size: PAPER[String(o.paper)], margin: (+o.margin / 25.4) * 72, font: o.font as "arimo", fontSize: +o.size, lineHeight: 1.45, pageNumbers: !!o.num }, progress);
    return save(doc, "text.pdf", `${n} page${n === 1 ? "" : "s"}`);
  } }),
  p({ slug: "markdown-to-pdf", name: "Markdown to PDF", desc: "Headings, lists, quotes, tables and code blocks typeset into a tidy PDF", featured: true, keywords: "md to pdf readme", input: "text", accept: undefined, sample: "# Project notes\n\nA short **Markdown** document, typeset with real fonts.\n\n## To do\n\n- [x] Write the outline\n- [ ] Review with the team\n  - Check numbers\n\n> Quotes get a rule on the left.\n\n| Item | Cost |\n|---|---:|\n| Hosting | 12 |\n| Domain | 9 |\n\n```js\nconsole.log(\"code keeps its spacing\");\n```\n", opts: [sel("paper", "Paper", [["a4", "A4"], ["letter", "Letter"], ["legal", "Legal"], ["a5", "A5"]]), sel("font", "Body font", [["arimo", "Sans"], ["tinos", "Serif"]]), nm("size", "Font size", 11, 7, 20, 0.5, "pt"), nm("margin", "Margins", 22, 5, 50, 1, "mm"), tog("num", "Page numbers", true)], run: async ({ text, o, progress }) => {
    if (!text.trim()) return { error: "Type or paste some Markdown." };
    const { PDFDocument } = await lib(), doc = await PDFDocument.create();
    const { typeset, parseMarkdown, PAPER } = await import("./lib/typeset"), blocks = parseMarkdown(text);
    const title = blocks.find((b) => b.kind === "h1")?.text;
    if (title) doc.setTitle(title);
    const n = await typeset(doc, blocks, { size: PAPER[String(o.paper)], margin: (+o.margin / 25.4) * 72, font: o.font as "arimo", fontSize: +o.size, lineHeight: 1.5, pageNumbers: !!o.num }, progress);
    return save(doc, `${(title ?? "document").replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "document"}.pdf`, `${n} page${n === 1 ? "" : "s"}`);
  } }),
];
