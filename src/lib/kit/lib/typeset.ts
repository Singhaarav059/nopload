// A small typesetter for plain text and Markdown, on the site's bundled fonts
// (Arimo, Tinos, Cousine, plus Noto for other scripts), so any language works.
import type { PDFDocument, PDFPage } from "pdf-lib";
import { layoutText, type Family } from "../../pdf/fonts";
import { km } from "../msg";

// A piece of inline Markdown: bold, italic, code, struck through, or a link.
export type Span = { text: string; b?: boolean; i?: boolean; code?: boolean; s?: boolean; href?: string };
export type TBlock = { kind: "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p" | "li" | "code" | "quote" | "hr" | "pre"; text: string; bullet?: string; depth?: number; spans?: Span[] };
export type TOpts = { size: [number, number]; margin: number; font: Family; fontSize: number; lineHeight: number; pageNumbers: boolean; title?: string };

const inline = (s: string) => s
  .replace(/!\[([^\]]*)\]\([^)]*\)/g, "[$1]")
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, t: string, u: string) => (t === u ? t : `${t} (${u})`))
  .replace(/(\*\*|__)(.+?)\1/g, "$2").replace(/(\*|_)(?=\S)(.+?)(?<=\S)\1/g, "$2").replace(/~~(.+?)~~/g, "$1").replace(/`([^`]+)`/g, "$1")
  .replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) => s.replace(/&(nbsp|amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e]);
// Links that can be followed from a PDF; others are kept as plain text.
const followable = (u: string) => /^(https?:\/\/|mailto:)/i.test(u);

// Inline Markdown as styled pieces. Images become "[alt]"; HTML tags are dropped.
export function inlineSpans(src: string, st: Omit<Span, "text"> = {}): Span[] {
  const out: Span[] = [];
  let buf = "";
  const flush = () => { if (buf) { out.push({ ...st, text: decode(buf) }); buf = ""; } };
  for (let i = 0; i < src.length; ) {
    const rest = src.slice(i), prev = src[i - 1] ?? " ";
    let m: RegExpMatchArray | null;
    if (rest[0] === "\\" && /[\\`*_{}[\]()#+\-.!~|<>]/.test(rest[1] ?? "")) { buf += rest[1]; i += 2; continue; }
    if ((m = rest.match(/^(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/))) { flush(); out.push({ ...st, code: true, text: m[2].trim() || m[2] }); i += m[0].length; continue; }
    if ((m = rest.match(/^!\[([^\]]*)\]\([^)]*\)/))) { buf += `[${m[1]}]`; i += m[0].length; continue; }
    if ((m = rest.match(/^\[([^\]]+)\]\(\s*<?([^)\s>]+)>?(?:\s+["'(][^)]*["')])?\s*\)/))) { flush(); out.push(...inlineSpans(m[1], followable(m[2]) ? { ...st, href: m[2] } : st)); i += m[0].length; continue; }
    if ((m = rest.match(/^<((?:https?:\/\/|mailto:)[^>\s]+)>/))) { flush(); out.push({ ...st, href: m[1], text: m[1].replace(/^mailto:/i, "") }); i += m[0].length; continue; }
    if (!st.href && /[\s(]/.test(prev) && (m = rest.match(/^https?:\/\/[^\s<]*[^\s<.,;:!?)'"]/))) { flush(); out.push({ ...st, href: m[0], text: m[0] }); i += m[0].length; continue; }
    if ((m = rest.match(/^<\/?[a-zA-Z][^>]*>/))) { i += m[0].length; continue; }
    if ((m = rest.match(/^(\*\*\*|___)(?=\S)([\s\S]*?\S)\1/)) && (m[1] === "***" || !/\w/.test(prev))) { flush(); out.push(...inlineSpans(m[2], { ...st, b: true, i: true })); i += m[0].length; continue; }
    if ((m = rest.match(/^(\*\*|__)(?=\S)([\s\S]*?\S)\1/)) && (m[1] === "**" || !/\w/.test(prev))) { flush(); out.push(...inlineSpans(m[2], { ...st, b: true })); i += m[0].length; continue; }
    if ((m = rest.match(/^~~(?=\S)([\s\S]*?\S)~~/))) { flush(); out.push(...inlineSpans(m[1], { ...st, s: true })); i += m[0].length; continue; }
    if ((m = rest.match(/^([*_])(?=[^\s*_])([\s\S]*?[^\s\\])\1(?![*_])/)) && (m[1] === "*" || (!/\w/.test(prev) && !/\w/.test(src[i + m[0].length] ?? " ")))) { flush(); out.push(...inlineSpans(m[2], { ...st, i: true })); i += m[0].length; continue; }
    buf += src[i]; i++;
  }
  flush();
  // Neighbours with the same style are one piece.
  return out.reduce<Span[]>((a, x) => { const l = a[a.length - 1]; if (l && styleKey(l) === styleKey(x)) l.text += x.text; else a.push({ ...x }); return a; }, []);
}
const styleKey = (x: Omit<Span, "text">) => `${x.b ? 1 : 0}${x.i ? 1 : 0}${x.code ? 1 : 0}${x.s ? 1 : 0}${x.href ?? ""}`;
const rich = (src: string): Pick<TBlock, "text" | "spans"> => { const spans = inlineSpans(src); return { text: spans.map((x) => x.text).join(""), spans }; };

export function parseMarkdown(md: string): TBlock[] {
  const out: TBlock[] = [], lines = md.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ kind: "p", ...rich(para.join(" ")) }); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fence = l.match(/^\s*(```|~~~)/);
    if (fence) { flush(); const body: string[] = []; for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i]); out.push({ kind: "code", text: body.join("\n") }); continue; }
    if (!l.trim()) { flush(); continue; }
    let m: RegExpMatchArray | null;
    if ((m = l.match(/^(#{1,6})\s+(.*?)\s*#*$/))) { flush(); out.push({ kind: `h${m[1].length}` as TBlock["kind"], ...rich(m[2]) }); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push({ kind: "hr", text: "" }); continue; }
    if ((m = l.match(/^(\s*)([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?(.*)$/))) { flush(); const task = m[3] ? (/x/i.test(m[3]) ? "☑" : "☐") : ""; out.push({ kind: "li", ...rich(m[4]), bullet: task || (/\d/.test(m[2]) ? m[2].replace(")", ".") : "•"), depth: Math.floor(m[1].replace(/\t/g, "    ").length / 2) }); continue; }
    if ((m = l.match(/^\s*>\s?(.*)$/))) { flush(); out.push({ kind: "quote", ...rich(m[1]) }); continue; }
    if (/^\s*\|/.test(l)) { flush(); const rows: string[][] = []; for (; i < lines.length && /^\s*\|/.test(lines[i]); i++) if (!/^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim()))); i--; const w = rows[0]?.map((_, c) => Math.max(...rows.map((r) => [...(r[c] ?? "")].length))) ?? []; out.push({ kind: "pre", text: rows.map((r) => r.map((c, k) => c.padEnd(w[k])).join("  ")).join("\n") }); continue; }
    if (/^( {4}|\t)/.test(l) && !para.length) { const body: string[] = []; for (; i < lines.length && (/^( {4}|\t)/.test(lines[i]) || !lines[i].trim()); i++) body.push(lines[i].replace(/^( {4}|\t)/, "")); i--; out.push({ kind: "code", text: body.join("\n").trimEnd() }); continue; }
    para.push(l.trim());
  }
  flush();
  return out;
}

export async function typeset(doc: PDFDocument, blocks: TBlock[], o: TOpts, progress?: (p: number) => void) {
  const { rgb, degrees, PDFString } = await import("pdf-lib");
  const [W, H] = o.size, m = o.margin, maxW = W - 2 * m;
  const widths = new Map<string, number>();
  const measure = async (t: string, size: number, bold: boolean, fam: Family) => {
    const k = `${fam}|${size}|${bold ? 1 : 0}|${t}`;
    let w = widths.get(k);
    if (w === undefined) { w = (await layoutText(doc, t, size, bold, fam))?.width ?? size * 0.55 * [...t].length; widths.set(k, w); }
    return w;
  };
  // Greedy word wrap; words longer than a line are split by character.
  const wrap = async (text: string, size: number, bold: boolean, fam: Family, width: number) => {
    const out: string[] = [];
    for (const para of text.split("\n")) {
      const words = para.split(/(\s+)/).filter((x) => x !== "");
      let line = "";
      for (const w of words) {
        const cand = line + w;
        if (!line || (await measure(cand.trimEnd(), size, bold, fam)) <= width) { line = cand; continue; }
        out.push(line.trimEnd()); line = /^\s+$/.test(w) ? "" : w;
        while ((await measure(line, size, bold, fam)) > width && [...line].length > 1) {
          const cs = [...line]; let k = cs.length - 1;
          while (k > 1 && (await measure(cs.slice(0, k).join(""), size, bold, fam)) > width) k = Math.floor(k * 0.8);
          out.push(cs.slice(0, k).join("")); line = cs.slice(k).join("");
        }
      }
      out.push(line.trimEnd());
    }
    return out;
  };

  let page: PDFPage = doc.addPage([W, H]), y = H - m;
  const pages = [page];
  const newPage = () => { page = doc.addPage([W, H]); pages.push(page); y = H - m; };
  const draw = async (t: string, x: number, size: number, bold: boolean, fam: Family, color = rgb(0.11, 0.11, 0.1)) => {
    const lay = await layoutText(doc, t, size, bold, fam);
    if (!lay) { page.drawText(t.replace(/[^\x20-\x7e]/g, "?"), { x, y, size, color }); return; }
    for (const r of lay.runs) page.drawText(r.text, { x: x + r.x, y, size, font: r.font, color });
  };

  // Inline styles: words keep their piece's style; a line is drawn piece by piece.
  type Word = Span & { w: number; space: boolean };
  const famOf = (x: Span, fam: Family): Family => (x.code ? "cousine" : fam);
  const words = async (spans: Span[], size: number, bold: boolean, fam: Family, width: number) => {
    const out: Word[] = [];
    for (const x of spans) for (const t of x.text.split(/(\s+)/)) {
      if (!t) continue;
      const space = /^\s+$/.test(t), text = space ? " " : t;
      const w = await measure(text, size, bold || !!x.b, famOf(x, fam));
      if (space || w <= width) { out.push({ ...x, text, w, space }); continue; }
      // A word longer than the line is cut by characters.
      let cur = "";
      for (const c of t) {
        if (cur && (await measure(cur + c, size, bold || !!x.b, famOf(x, fam))) > width) { out.push({ ...x, text: cur, w: await measure(cur, size, bold || !!x.b, famOf(x, fam)), space: false }); cur = ""; }
        cur += c;
      }
      if (cur) out.push({ ...x, text: cur, w: await measure(cur, size, bold || !!x.b, famOf(x, fam)), space: false });
    }
    const lines: Word[][] = [[]];
    let lw = 0;
    for (const w of out) {
      const line = lines[lines.length - 1];
      if (w.space) { if (line.length) { line.push(w); lw += w.w; } continue; }
      if (line.some((x) => !x.space) && lw + w.w > width) {
        while (line.length && line[line.length - 1].space) line.pop();
        lines.push([w]); lw = w.w; continue;
      }
      line.push(w); lw += w.w;
    }
    for (const l of lines) while (l.length && l[l.length - 1].space) l.pop();
    return lines;
  };
  const LINK = rgb(0.1, 0.32, 0.72);
  const drawWords = async (line: Word[], x: number, size: number, bold: boolean, fam: Family, color = rgb(0.11, 0.11, 0.1)) => {
    // Neighbouring words of one style are drawn together, so scripts that join letters shape across them.
    const runs = line.reduce<Word[]>((a, w) => { const l = a[a.length - 1]; if (l && styleKey(l) === styleKey(w)) { l.text += w.text; l.w += w.w; } else a.push({ ...w }); return a; }, []);
    for (const r of runs) {
      const f = famOf(r, fam), b0 = bold || !!r.b;
      const w = await measure(r.text, size, b0, f);
      if (r.code && r.text.trim()) page.drawRectangle({ x: x - 1, y: y - size * 0.25, width: w + 2, height: size * 1.1, color: rgb(0.94, 0.94, 0.92) });
      const ink = r.href ? LINK : color;
      const lay = await layoutText(doc, r.text, size, b0, f);
      const skew = r.i ? { ySkew: degrees(12) } : {}; // slanted: the bundled families have no italic face
      if (!lay) page.drawText(r.text.replace(/[^\x20-\x7e]/g, "?"), { x, y, size, color: ink, ...skew });
      else for (const run of lay.runs) page.drawText(run.text, { x: x + run.x, y, size, font: run.font, color: ink, ...skew });
      if (r.s) page.drawLine({ start: { x, y: y + size * 0.3 }, end: { x: x + w, y: y + size * 0.3 }, thickness: size / 16, color: ink });
      if (r.href && r.text.trim()) {
        page.drawLine({ start: { x, y: y - size * 0.12 }, end: { x: x + w, y: y - size * 0.12 }, thickness: size / 20, color: ink });
        const uri = r.href.replace(/[^\x20-\x7e]/g, encodeURIComponent);
        const annot = doc.context.obj({ Type: "Annot", Subtype: "Link", Rect: [x, y - size * 0.3, x + w, y + size * 0.9], Border: [0, 0, 0], A: { Type: "Action", S: "URI", URI: PDFString.of(uri.replace(/[\\()]/g, "\\$&")) } });
        page.node.addAnnot(doc.context.register(annot));
      }
      x += w;
    }
  };

  if (o.title) blocks = [{ kind: "h1", text: o.title }, ...blocks];
  for (let bi = 0; bi < blocks.length; bi++) {
    const b = blocks[bi], fs = o.fontSize;
    const style = b.kind === "h1" ? { size: fs * 1.9, bold: true, before: fs * 1.2, after: fs * 0.6 } : b.kind === "h2" ? { size: fs * 1.45, bold: true, before: fs * 1.1, after: fs * 0.45 } : b.kind === "h3" ? { size: fs * 1.18, bold: true, before: fs * 0.9, after: fs * 0.35 } : b.kind === "h4" ? { size: fs * 1.06, bold: true, before: fs * 0.8, after: fs * 0.3 } : b.kind === "h5" || b.kind === "h6" ? { size: fs * (b.kind === "h5" ? 1 : 0.92), bold: true, before: fs * 0.7, after: fs * 0.25 } : b.kind === "code" || b.kind === "pre" ? { size: fs * 0.86, bold: false, before: fs * 0.5, after: fs * 0.8 } : { size: fs, bold: false, before: 0, after: b.kind === "li" ? fs * 0.25 : fs * 0.7 };
    const fam: Family = b.kind === "code" || b.kind === "pre" ? "cousine" : o.font, lh = style.size * (b.kind === "code" ? 1.35 : o.lineHeight);
    if (b.kind === "hr") { if (y - fs < m) newPage(); y -= fs * 0.6; page.drawLine({ start: { x: m, y }, end: { x: W - m, y }, thickness: 0.75, color: rgb(0.8, 0.8, 0.78) }); y -= fs * 0.9; continue; }
    if (y < H - m) y -= style.before;
    const indent = b.kind === "li" ? fs * 1.4 * (1 + (b.depth ?? 0)) : b.kind === "quote" ? fs * 1.2 : b.kind === "code" || b.kind === "pre" ? fs * 0.8 : 0;
    const width = maxW - indent - (b.kind === "code" || b.kind === "pre" ? fs * 0.8 : 0);
    // Right-to-left text keeps the one-piece layout, which orders it correctly.
    const styled = b.spans?.some((x) => x.b || x.i || x.code || x.s || x.href) && !/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(b.text);
    const lines: (string | Word[])[] = styled ? await words(b.spans!, style.size, style.bold, fam, width) : await wrap(b.kind === "code" ? b.text.replace(/\t/g, "    ") : b.text, style.size, style.bold, fam, width);
    // Keep a heading with the first lines that follow it.
    if (b.kind.startsWith("h") && y - lh * 3 < m) newPage();
    let first = true;
    for (const ln of lines) {
      if (y - lh < m - style.size * 0.3) newPage();
      y -= first && y === H - m ? style.size : lh;
      if (b.kind === "code" || b.kind === "pre") page.drawRectangle({ x: m, y: y - style.size * 0.35, width: maxW, height: lh, color: rgb(0.955, 0.953, 0.94) });
      if (b.kind === "quote") page.drawRectangle({ x: m, y: y - style.size * 0.3, width: 2.5, height: lh, color: rgb(0.75, 0.73, 0.85) });
      if (b.kind === "li" && first) {
        // Task boxes are drawn, not typed: the bundled fonts have no ☐ glyph.
        if (b.bullet === "☐" || b.bullet === "☑") {
          const s0 = fs * 0.72, bx = m + indent - fs * 1.15, by = y - fs * 0.05, ink = rgb(0.3, 0.3, 0.28);
          page.drawRectangle({ x: bx, y: by, width: s0, height: s0, borderColor: ink, borderWidth: 0.8 });
          if (b.bullet === "☑") { page.drawLine({ start: { x: bx + s0 * 0.18, y: by + s0 * 0.5 }, end: { x: bx + s0 * 0.42, y: by + s0 * 0.22 }, thickness: 1.2, color: ink }); page.drawLine({ start: { x: bx + s0 * 0.42, y: by + s0 * 0.22 }, end: { x: bx + s0 * 0.85, y: by + s0 * 0.82 }, thickness: 1.2, color: ink }); }
        } else await draw(b.bullet ?? "•", m + indent - fs * 1.1, style.size, false, o.font);
      }
      const color = b.kind === "quote" ? rgb(0.35, 0.35, 0.33) : undefined;
      if (typeof ln === "string") await draw(ln, m + indent, style.size, style.bold, fam, color);
      else await drawWords(ln, m + indent, style.size, style.bold, fam, color);
      first = false;
    }
    y -= style.after;
    progress?.((bi + 1) / blocks.length);
  }
  if (o.pageNumbers && pages.length > 1) for (let i = 0; i < pages.length; i++) { page = pages[i]; y = m / 2; const t = `${i + 1} / ${pages.length}`; await draw(t, W / 2 - (await measure(t, 9, false, o.font)) / 2, 9, false, o.font, rgb(0.5, 0.5, 0.48)); }
  return pages.length;
}

export const PAPER: Record<string, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008], a5: [419.53, 595.28], a3: [841.89, 1190.55] };
// A paper by name, or "W x H" in millimetres ("210x99", "100 × 150 mm"), 50 to 2,000 mm a side.
export function paperOf(v: unknown): [number, number] {
  const name = String(v ?? "").trim().toLowerCase();
  if (PAPER[name]) return PAPER[name];
  const m = /^(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(mm)?$/.exec(name);
  if (!m) throw new Error(km("\"{size}\" isn't a paper size: type width x height in mm, like 210x99.", { size: String(v) }));
  const pt = (mm: string) => (Math.min(2000, Math.max(50, Number(mm))) / 25.4) * 72;
  return [pt(m[1]), pt(m[2])];
}
