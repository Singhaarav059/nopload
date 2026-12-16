// The Document Editor's file work: cleaning HTML that comes in (opened files, pastes),
// and writing the page out as Word (.docx), Markdown or plain text. The page is
// ordinary HTML in a contenteditable box; Word files are written by walking it and
// reading each word's computed style, so whatever markup made a word bold or red,
// the .docx says the same.

// head and foot: a line of text at the top and bottom of every page; num: page numbers in the
// footer (centred, at the right, or "Page 2 of 5").
export type Paper = { size: "a4" | "letter" | "legal" | "a5"; land: boolean; margin: number /* mm */; head?: string; foot?: string; num?: "" | "c" | "r" | "of" };
// Width and height in millimetres.
export const PAPERS: Record<Paper["size"], [number, number, string]> = { a4: [210, 297, "A4"], letter: [215.9, 279.4, "Letter"], legal: [215.9, 355.6, "Legal"], a5: [148, 210, "A5"] };
export const mmPx = (mm: number) => (mm * 96) / 25.4;
export const pageSize = (p: Paper) => { const [w, h] = PAPERS[p.size]; return p.land ? { w: h, h: w } : { w, h }; };

// Word's own font names; the page draws them with metric-twin fonts (office/faces.ts) where missing.
export const FONTS: [string, string][] = [["Calibri", "Calibri"], ["Arial", "Arial"], ["Times New Roman", "Times New Roman"], ["Cambria", "Cambria"], ["Courier New", "Courier New"]];
export const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];

// ---------- cleaning ----------

const BLOCKS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "BLOCKQUOTE", "PRE", "HR", "DIV", "FIGURE", "FIGCAPTION", "CAPTION", "COLGROUP", "COL"]);
const INLINE = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "INS", "SUB", "SUP", "SPAN", "FONT", "A", "BR", "IMG", "CODE", "MARK", "SMALL", "BIG"]);
const STYLES = new Set(["font-weight", "font-style", "text-decoration", "text-decoration-line", "color", "background-color", "font-size", "font-family", "text-align", "line-height", "margin-left", "padding-left", "text-indent", "vertical-align", "width", "border", "border-collapse", "list-style-type", "page-break-before", "break-before", "direction", "unicode-bidi", "float", "display", "margin-right", "margin-top", "margin-bottom"]);

// Only plain document markup survives: no scripts, handlers, frames, forms or remote pictures.
export function clean(html: string, keepTaskMarkers = false): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const walk = (el: Element) => {
    for (const c of [...el.children]) {
      // SVG and MathML elements keep lower-case names (svg, script inside it): compared in upper case,
      // so they go whole rather than leave their script's code behind as words.
      const tag = c.tagName.toUpperCase();
      if (keepTaskMarkers && tag === "INPUT" && c.getAttribute("type")?.toLowerCase() === "checkbox" && c.closest("li")) {
        c.replaceWith(doc.createTextNode(c.hasAttribute("checked") ? "☑ " : "☐ "));
        continue;
      }
      if (!BLOCKS.has(tag) && !INLINE.has(tag)) {
        // Unknown wrappers (article, section…) keep their words; dangerous ones go whole.
        if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|NOSCRIPT|TEMPLATE|SVG|MATH|FORM|INPUT|BUTTON|SELECT|TEXTAREA|LINK|META|TITLE|HEAD|VIDEO|AUDIO|CANVAS)$/.test(tag)) c.remove();
        else { walk(c); c.replaceWith(...c.childNodes); }
        continue;
      }
      for (const a of [...c.attributes]) {
        const n = a.name.toLowerCase(), v = a.value;
        const keep = n === "style" || (n === "href" && tag === "A" && /^(https?:|mailto:|tel:|#)/i.test(v.trim())) || (n === "src" && tag === "IMG" && /^data:image\/(png|jpe?g|gif|webp|bmp);/i.test(v)) ||
          ((n === "colspan" || n === "rowspan") && /^\d+$/.test(v)) || (n === "class" && /^(page-break|title|subtitle)$/.test(v)) || ((n === "width" || n === "height") && tag === "IMG" && /^\d+$/.test(v)) || (n === "face" || n === "color" || n === "size") && tag === "FONT" || n === "alt" || (n === "dir" && /^(ltr|rtl|auto)$/i.test(v));
        if (!keep) c.removeAttribute(a.name);
      }
      const st = (c as HTMLElement).style;
      if (st?.length) for (const p of [...st]) if (!STYLES.has(p) || /url\(|expression/i.test(st.getPropertyValue(p))) st.removeProperty(p);
      if (!st?.length) c.removeAttribute("style"); // nothing kept, or nothing the browser could read
      if (tag === "A") c.setAttribute("rel", "noopener noreferrer");
      walk(c);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

// Browsers' editing commands sometimes nest a list or table inside a paragraph (<p><ul>…</ul></p>):
// the paragraph goes, its contents stay.
export function tidy(page: HTMLElement) {
  for (const p of page.querySelectorAll("p, h1, h2, h3, h4, h5, h6")) {
    if (![...p.children].some((c) => /^(UL|OL|TABLE|P|DIV|H[1-6]|BLOCKQUOTE|PRE)$/.test(c.tagName))) continue;
    const parts: Node[] = [];
    let loose: Node[] = [];
    const flush = () => { if (loose.some((n) => (n.textContent ?? "").trim() || (n as Element).tagName === "IMG")) { const q = p.cloneNode(false) as Element; q.append(...loose); parts.push(q); } loose = []; };
    for (const n of [...p.childNodes]) { if (n instanceof Element && /^(UL|OL|TABLE|P|DIV|H[1-6]|BLOCKQUOTE|PRE)$/.test(n.tagName)) { flush(); parts.push(n); } else loose.push(n); }
    flush();
    p.replaceWith(...parts);
  }
}

// ---------- reading the page ----------

type Run = { text: string; bold: boolean; italic: boolean; under: boolean; strike: boolean; color?: string; bg?: string; size?: number; font?: string; sup: boolean; sub: boolean; href?: string; br?: boolean; img?: HTMLImageElement; rtl?: boolean };

const hex = (css: string) => { const m = css.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/); if (!m || (m[4] !== undefined && +m[4] === 0)) return undefined; return [m[1], m[2], m[3]].map((v) => (+v).toString(16).padStart(2, "0")).join("").toUpperCase(); };
const firstFont = (f: string) => f.split(",")[0].trim().replace(/^["']|["']$/g, "");

function runsOf(block: Element): Run[] {
  const out: Run[] = [];
  const visit = (n: Node, href?: string) => {
    if (n.nodeType === 3) {
      const el = n.parentElement!, cs = getComputedStyle(el), deco = cs.textDecorationLine || cs.textDecoration;
      // Words as the page shows them: runs of spaces and line ends are one space, except in
      // <pre>, whose lines stay lines. Characters XML can't hold (form feeds, other controls,
      // a lone half of an emoji) would leave a Word file Word won't open.
      const pre = /^pre/.test(cs.whiteSpace);
      const raw = (n.textContent ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, pre ? "" : " ");
      const lines = pre ? raw.replace(/\r/g, "").replace(/\t/g, "    ").split("\n") : [raw.replace(/[ \n\r\t\f]+/g, " ")];
      if (!lines.some(Boolean)) return;
      // Background colour of the nearest inline element (a highlight), not of the block.
      let bg: string | undefined;
      for (let p: Element | null = el; p && p !== block; p = p.parentElement) { const b = hex(getComputedStyle(p).backgroundColor); if (b) { bg = b; break; } }
      const color = hex(cs.color), size = parseFloat(cs.fontSize) * 0.75;
      lines.forEach((text, i) => {
        if (i) out.push({ text: "", bold: false, italic: false, under: false, strike: false, sup: false, sub: false, br: true });
        if (text) out.push({
          text, bold: +cs.fontWeight >= 600, italic: cs.fontStyle === "italic", under: /underline/.test(deco) || !!href, strike: /line-through/.test(deco),
          color: color && color !== "000000" ? color : undefined, bg, size: Math.round(size * 2) / 2,
          font: firstFont(cs.fontFamily), sup: cs.verticalAlign === "super", sub: cs.verticalAlign === "sub", href, rtl: cs.direction === "rtl",
        });
      });
      return;
    }
    if (!(n instanceof Element)) return;
    if (n.tagName === "BR") { out.push({ text: "", bold: false, italic: false, under: false, strike: false, sup: false, sub: false, br: true }); return; }
    if (n.tagName === "IMG") { out.push({ text: "", bold: false, italic: false, under: false, strike: false, sup: false, sub: false, img: n as HTMLImageElement }); return; }
    // A paragraph inside a list item (as Google Docs pastes a list) is the item's words.
    if (block.tagName === "LI" && /^(P|DIV|H[1-6]|BLOCKQUOTE|PRE|FIGURE)$/.test(n.tagName)) { if (out.length) out.push({ text: "", bold: false, italic: false, under: false, strike: false, sup: false, sub: false, br: true }); n.childNodes.forEach((c) => visit(c, href)); return; }
    if (BLOCKS.has(n.tagName) && n !== block) return; // nested blocks are their own paragraphs
    const link = n.tagName === "A" ? n.getAttribute("href") ?? undefined : href;
    n.childNodes.forEach((c) => visit(c, link));
  };
  block.childNodes.forEach((c) => visit(c));
  // As the page shows it: no space at the start or end of a line (source indentation).
  if (!/^pre/.test(getComputedStyle(block).whiteSpace)) {
    const edge = (list: Run[], trim: (t: string) => string) => { let at = true; for (const r of list) { if (r.br) at = true; else if (r.img) at = false; else if (at) { r.text = trim(r.text); if (r.text) at = false; } } };
    edge(out, (t) => t.replace(/^ +/, ""));
    edge([...out].reverse(), (t) => t.replace(/ +$/, ""));
  }
  return out.filter((r) => r.br || r.img || r.text);
}

const dataBytes = (src: string) => { const b = atob(src.split(",")[1] ?? ""); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const imgType = (src: string): "png" | "jpg" | "gif" | "bmp" => (/^data:image\/jpe?g/i.test(src) ? "jpg" : /^data:image\/gif/i.test(src) ? "gif" : /^data:image\/bmp/i.test(src) ? "bmp" : "png");

// WebP and others aren't Word pictures: drawn to PNG first.
async function wordPicture(img: HTMLImageElement): Promise<{ data: Uint8Array; type: "png" | "jpg" | "gif" | "bmp" }> {
  const src = img.getAttribute("src") ?? "";
  if (/^data:image\/(png|jpe?g|gif|bmp);base64,/i.test(src)) return { data: dataBytes(src), type: imgType(src) };
  const c = document.createElement("canvas"); c.width = img.naturalWidth || 1; c.height = img.naturalHeight || 1;
  c.getContext("2d")!.drawImage(img, 0, 0);
  return { data: dataBytes(c.toDataURL("image/png")), type: "png" };
}

// ---------- Word ----------

// `pageOf`: "Page {n} of {total}" in the page's language, for page numbers written that way.
export async function toDocx(page: HTMLElement, paper: Paper, title: string, pageOf = "Page {n} of {total}"): Promise<Blob> {
  const d = await import("docx");
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell, WidthType, ImageRun, ExternalHyperlink, LevelFormat, BorderStyle, ShadingType, PageOrientation, Header, Footer, PageNumber, HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom, HorizontalPositionAlign, TextWrappingType, TextWrappingSide } = d;
  const pageCs = getComputedStyle(page);
  let lists = 0;
  // start and end as the paragraph runs: right to left, start is the right.
  const align = (a: string, rtl = false) => (a === "center" ? AlignmentType.CENTER : a === "right" || (a === "end" && !rtl) || (a === "start" && rtl) ? AlignmentType.RIGHT : a === "justify" ? AlignmentType.JUSTIFIED : AlignmentType.LEFT);
  const twip = (px: number) => Math.round(px * 15);

  const inline = async (block: Element) => {
    const kids: (InstanceType<typeof TextRun> | InstanceType<typeof ImageRun> | InstanceType<typeof ExternalHyperlink>)[] = [];
    for (const r of runsOf(block)) {
      if (r.br) { kids.push(new TextRun({ break: 1 })); continue; }
      if (r.img) {
        const w = r.img.width || r.img.naturalWidth || 200, h = r.img.height || r.img.naturalHeight || 150;
        const pic = await wordPicture(r.img);
        // A picture with words flowing round it (float left or right on the page) floats in Word too.
        const side = getComputedStyle(r.img).float;
        const floating = side === "left" || side === "right" ? {
          horizontalPosition: { relative: HorizontalPositionRelativeFrom.COLUMN, align: side === "left" ? HorizontalPositionAlign.LEFT : HorizontalPositionAlign.RIGHT },
          verticalPosition: { relative: VerticalPositionRelativeFrom.PARAGRAPH, offset: 0 },
          wrap: { type: TextWrappingType.SQUARE, side: side === "left" ? TextWrappingSide.RIGHT : TextWrappingSide.LEFT },
          margins: { left: 114300, right: 114300, top: 0, bottom: 57150 },
        } : undefined;
        kids.push(new ImageRun({ type: pic.type, data: pic.data, transformation: { width: Math.round(w), height: Math.round(h) }, ...(floating ? { floating } : {}) } as ConstructorParameters<typeof ImageRun>[0]));
        continue;
      }
      const run = new TextRun({
        text: r.text, bold: r.bold, italics: r.italic, underline: r.under ? {} : undefined, strike: r.strike, color: r.href ? "0563C1" : r.color,
        shading: r.bg ? { type: ShadingType.CLEAR, color: "auto", fill: r.bg } : undefined, size: r.size ? Math.round(r.size * 2) : undefined,
        font: r.font, superScript: r.sup, subScript: r.sub, ...(r.rtl ? { rightToLeft: true } : {}),
      });
      kids.push(r.href && /^(https?:|mailto:|tel:)/i.test(r.href) ? new ExternalHyperlink({ link: r.href, children: [run] }) : run);
    }
    return kids;
  };

  const paraOpts = (el: Element) => {
    const cs = getComputedStyle(el), lh = parseFloat(cs.lineHeight), fs = parseFloat(cs.fontSize), rtl = cs.direction === "rtl";
    return {
      alignment: align(cs.textAlign, rtl),
      // Arabic, Hebrew, Persian, Urdu: a right-to-left paragraph, so Word orders its words and numbers.
      ...(rtl ? { bidirectional: true } : {}),
      spacing: { before: twip(parseFloat(cs.marginTop) || 0), after: twip(parseFloat(cs.marginBottom) || 0), ...(Number.isFinite(lh) && fs ? { line: Math.round((lh / fs / 1.15) * 240) } : {}) },
      indent: parseFloat(cs.marginLeft) + parseFloat(cs.paddingLeft) > 1 && !/^(LI)$/.test(el.tagName) ? { left: twip(parseFloat(cs.marginLeft) + parseFloat(cs.paddingLeft)) } : undefined,
    };
  };
  const HEAD: Record<string, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = { H1: HeadingLevel.HEADING_1, H2: HeadingLevel.HEADING_2, H3: HeadingLevel.HEADING_3, H4: HeadingLevel.HEADING_4, H5: HeadingLevel.HEADING_5, H6: HeadingLevel.HEADING_6 };

  type Child = InstanceType<typeof Paragraph> | InstanceType<typeof Table>;
  const blocks = async (root: Element, level = 0, list?: { ordered: boolean; inst: number }): Promise<Child[]> => {
    const out: Child[] = [];
    // Loose words and inline markup between blocks make one paragraph.
    let loose: Node[] = [];
    const flush = async () => {
      if (!loose.some((n) => (n.textContent ?? "").trim() || (n as Element).tagName === "IMG" || (n as Element).querySelector?.("img"))) { loose = []; return; }
      const wrap = document.createElement("p");
      root.insertBefore(wrap, loose[0]);
      loose.forEach((n) => wrap.appendChild(n));
      // Styled as a paragraph in its place, not as its container (the page's margin, a cell's padding).
      out.push(new Paragraph({ children: await inline(wrap), ...paraOpts(wrap) }));
      wrap.replaceWith(...wrap.childNodes);
      loose = [];
    };
    for (const n of [...root.childNodes]) {
      const el = n instanceof Element ? n : null;
      if (!el || !BLOCKS.has(el.tagName)) { loose.push(n); continue; }
      await flush();
      const tag = el.tagName;
      if (tag === "HR" && el.classList.contains("page-break")) { out.push(new Paragraph({ children: [], pageBreakBefore: true })); continue; }
      if (tag === "HR") { out.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "999999", space: 1 } } })); continue; }
      if (tag === "UL" || tag === "OL") { out.push(...(await blocks(el, list ? level + 1 : 0, { ordered: tag === "OL", inst: tag === "OL" ? ++lists : 0 }))); continue; }
      if (tag === "LI") {
        const nested = [...el.children].filter((c) => c.tagName === "UL" || c.tagName === "OL");
        // inline() ignores nested lists already. Do not detach and reattach
        // their nodes: each mutation invalidates styles while Word is reading them.
        out.push(new Paragraph({ children: await inline(el), ...paraOpts(el), ...(list?.ordered ? { numbering: { reference: "num", level: Math.min(level, 8), instance: list.inst } } : { bullet: { level: Math.min(level, 8) } }) }));
        for (const c of nested) out.push(...(await blocks(c, level + 1, { ordered: c.tagName === "OL", inst: c.tagName === "OL" ? ++lists : 0 })));
        continue;
      }
      if (tag === "TABLE") {
        const rows: InstanceType<typeof TableRow>[] = [];
        for (const tr of el.querySelectorAll(":scope > tr, :scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr")) {
          const cells: InstanceType<typeof TableCell>[] = [];
          for (const td of tr.querySelectorAll(":scope > td, :scope > th")) {
            const flat = ![...td.children].some((node) => BLOCKS.has(node.tagName));
            // A plain table cell is one paragraph. Creating a temporary <p>
            // per cell invalidates layout on every style read in a long table.
            const opts = flat ? paraOpts(td) : null;
            const kids = opts ? [new Paragraph({ ...opts, children: await inline(td), spacing: { ...opts.spacing, before: 0, after: 0 } })] : await blocks(td);
            const bg = hex(getComputedStyle(td).backgroundColor);
            cells.push(new TableCell({ children: kids.length ? kids : [new Paragraph("")], columnSpan: +(td.getAttribute("colspan") ?? 1) || 1, rowSpan: +(td.getAttribute("rowspan") ?? 1) || 1, shading: bg ? { type: ShadingType.CLEAR, color: "auto", fill: bg } : undefined }));
          }
          if (cells.length) rows.push(new TableRow({ children: cells, tableHeader: tr.parentElement?.tagName === "THEAD" }));
        }
        if (rows.length) out.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }));
        continue;
      }
      // A paragraph or box holding lists, tables or paragraphs: its parts, one by one.
      if ([...el.children].some((c) => BLOCKS.has(c.tagName))) { out.push(...(await blocks(el, level, list))); continue; }
      const heading = HEAD[tag], isTitle = el.classList.contains("title");
      out.push(new Paragraph({ children: await inline(el), ...paraOpts(el), ...(isTitle ? { heading: HeadingLevel.TITLE } : heading ? { heading } : {}) }));
    }
    await flush();
    return out;
  };

  // A working copy, laid out like the page (the walk reads computed styles).
  const copy = page.cloneNode(true) as HTMLElement;
  copy.removeAttribute("contenteditable");
  copy.style.cssText += ";position:absolute;left:-99999px;top:0;visibility:hidden";
  page.parentElement!.appendChild(copy);
  let children: Child[];
  try { children = await blocks(copy); } finally { copy.remove(); }

  const { w, h } = pageSize(paper), m = Math.round((paper.margin / 25.4) * 1440);
  const levels = Array.from({ length: 9 }, (_, i) => ({ level: i, format: [LevelFormat.DECIMAL, LevelFormat.LOWER_LETTER, LevelFormat.LOWER_ROMAN][i % 3], text: `%${i + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (i + 1), hanging: 360 } } } }));
  const doc = new Document({
    title, creator: "AllKit",
    styles: { default: { document: { run: { font: firstFont(pageCs.fontFamily) || "Calibri", size: Math.round(parseFloat(pageCs.fontSize) * 0.75 * 2) } } } },
    numbering: { config: [{ reference: "num", levels }] },
    sections: [{
      properties: { page: { size: { width: Math.round((w / 25.4) * 1440), height: Math.round((h / 25.4) * 1440), orientation: paper.land ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: m, right: m, bottom: m, left: m, header: Math.round(m / 2), footer: Math.round(m / 2) } } },
      ...(paper.head?.trim() ? { headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: paper.head.trim(), color: "666666", size: 18 })] })] }) } } : {}),
      ...(paper.foot?.trim() || paper.num ? { footers: { default: new Footer({ children: [new Paragraph({
        alignment: paper.num === "r" ? AlignmentType.RIGHT : AlignmentType.CENTER,
        children: [
          ...(paper.foot?.trim() ? [new TextRun({ text: paper.foot.trim() + (paper.num ? "  ·  " : ""), color: "666666", size: 18 })] : []),
          ...(paper.num === "of" ? [new TextRun({ children: pageOf.split(/(\{n\}|\{total\})/).filter(Boolean).map((x) => (x === "{n}" ? PageNumber.CURRENT : x === "{total}" ? PageNumber.TOTAL_PAGES : x)), color: "666666", size: 18 })] : paper.num ? [new TextRun({ children: [PageNumber.CURRENT], color: "666666", size: 18 })] : []),
        ],
      })] }) } } : {}),
      children: children.length ? children : [new Paragraph("")],
    }],
  });
  return Packer.toBlob(doc);
}

// ---------- text ----------

export function toText(page: HTMLElement): string {
  const out: string[] = [];
  const walk = (el: Element, prefix = "") => {
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { out.push(n.textContent ?? ""); continue; }
      if (!(n instanceof Element)) continue;
      const t = n.tagName;
      if (t === "BR") { out.push("\n"); continue; }
      if (t === "LI") { out.push(`\n${prefix}• `); walk(n, prefix + "  "); continue; }
      if (t === "TD" || t === "TH") { walk(n, prefix); out.push("\t"); continue; }
      if (BLOCKS.has(t)) { out.push("\n"); walk(n, prefix); out.push("\n"); continue; }
      walk(n, prefix);
    }
  };
  walk(page);
  return out.join("").replace(/\t\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export function counts(text: string) {
  const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
  return { words, chars: text.replace(/\s/g, "").length, charsAll: text.length };
}

// The header and footer lines of a Word file (its first section's default ones) and whether
// the footer numbers the pages, for the page setup (the page itself comes from mammoth,
// which leaves them out).
export async function docxHeadFoot(data: Uint8Array): Promise<Pick<Paper, "head" | "foot" | "num">> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(data);
  const doc = (await zip.file("word/document.xml")?.async("string")) ?? "", rels = (await zip.file("word/_rels/document.xml.rels")?.async("string")) ?? "";
  const part = async (kind: "header" | "footer") => {
    const refs = [...doc.matchAll(new RegExp(`<w:${kind}Reference\\b[^>]*>`, "g"))].map((m) => m[0]);
    const ref = refs.find((r) => /w:type="default"/.test(r)) ?? refs[0];
    const id = ref?.match(/r:id="([^"]+)"/)?.[1];
    const rel = id ? [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => r.includes(`Id="${id}"`)) : undefined;
    const target = rel?.match(/Target="([^"]+)"/)?.[1];
    return target ? (await zip.file(`word/${target.replace(/^\/?word\//, "")}`)?.async("string")) ?? "" : "";
  };
  const unxml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  // The words, without the page number fields' own (a number frozen when it was saved).
  const words = (xml: string) => unxml([...xml.replace(/<w:fldSimple\b[\s\S]*?<\/w:fldSimple>/g, "").replace(/<w:fldChar[^>]*w:fldCharType="begin"[\s\S]*?<w:fldChar[^>]*w:fldCharType="end"[^>]*\/>/g, "").matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("")).replace(/\s+/g, " ").trim();
  const h = await part("header"), f = await part("footer");
  const paged = /\bPAGE\b/.test(f), total = /\bNUMPAGES\b/.test(f), right = /<w:jc w:val="(right|end)"/.test(f);
  let foot = words(f);
  // "Page  of " left once the numbers are taken out says nothing on its own.
  if (paged && foot.split(" ").length <= 3 && foot.length <= 16) foot = "";
  return { head: words(h) || undefined, foot: foot || undefined, num: paged ? (total ? "of" : right ? "r" : "c") : undefined };
}
