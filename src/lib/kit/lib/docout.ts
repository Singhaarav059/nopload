// Documents written from HTML in the browser, for Convert Text Formats: Word
// (.docx, through the Document Editor's writer), Rich Text (.rtf, written here)
// and EPUB 3 (a zip, written here). Each takes the body's HTML and a title.

// Word: the HTML laid out off screen (the writer reads each word's computed style), then written.
export async function docxOf(html: string, title: string): Promise<Blob> {
  const { toDocx, clean } = await import("./docs");
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = "position:fixed;left:-20000px;top:0;width:700px;font:11pt/1.4 Calibri,Carlito,Arial,sans-serif;color:#000;background:#fff";
  host.innerHTML = clean(html);
  document.body.append(host);
  try { return await toDocx(host, { size: "a4", land: false, margin: 25 }, title); }
  finally { host.remove(); }
}

// Rich Text: headings, paragraphs, lists, quotes, code, bold, italic, underline, links and tables (cells by tabs).
export function rtfOf(html: string, title: string): Blob {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const esc = (s: string) => s.replace(/[\\{}]/g, "\\$&").replace(/\t/g, "\\tab ").replace(/[^\x20-\x7e]/g, (c) => { const n = c.charCodeAt(0); return `\\u${n > 32767 ? n - 65536 : n}?`; });
  const HEAD: Record<string, number> = { H1: 40, H2: 32, H3: 28, H4: 24, H5: 22, H6: 22 };
  const inline = (n: Node): string => {
    if (n.nodeType === 3) return esc((n.textContent ?? "").replace(/\s+/g, " "));
    if (n.nodeType !== 1) return "";
    const el = n as Element, tag = el.tagName, kids = [...el.childNodes].map(inline).join("");
    if (tag === "BR") return "\\line ";
    if (tag === "B" || tag === "STRONG") return `{\\b ${kids}}`;
    if (tag === "I" || tag === "EM") return `{\\i ${kids}}`;
    if (tag === "U" || tag === "INS") return `{\\ul ${kids}}`;
    if (tag === "S" || tag === "DEL" || tag === "STRIKE") return `{\\strike ${kids}}`;
    if (tag === "CODE") return `{\\f1 ${kids}}`;
    if (tag === "SUP") return `{\\super ${kids}}`;
    if (tag === "SUB") return `{\\sub ${kids}}`;
    if (tag === "A") { const href = el.getAttribute("href") ?? ""; return /^(https?:|mailto:)/i.test(href) ? `{\\field{\\*\\fldinst{HYPERLINK "${href.replace(/["\\{}]/g, "")}"}}{\\fldrslt{\\ul\\cf1 ${kids}}}}` : kids; }
    if (tag === "IMG") return esc(el.getAttribute("alt") ?? "");
    return kids;
  };
  const out: string[] = [];
  const block = (el: Element, depth = 0) => {
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 3) { const t = (n.textContent ?? "").trim(); if (t) out.push(`\\pard\\sa160 ${esc(t)}\\par`); continue; }
      if (n.nodeType !== 1) continue;
      const c = n as Element, tag = c.tagName;
      if (tag in HEAD) out.push(`\\pard\\sb240\\sa120\\keepn\\b\\fs${HEAD[tag]} ${inline(c)}\\b0\\fs22\\par`);
      else if (tag === "P") out.push(`\\pard\\sa160 ${inline(c)}\\par`);
      else if (tag === "UL" || tag === "OL") [...c.children].forEach((li, i) => {
        const sub = [...li.children].filter((x) => x.tagName === "UL" || x.tagName === "OL");
        const own = [...li.childNodes].filter((x) => !sub.includes(x as Element)).map(inline).join("").trim();
        out.push(`\\pard\\fi-300\\li${360 * (depth + 1)}\\sa60 ${tag === "OL" ? `${i + 1}.` : "\\bullet"}\\tab ${own}\\par`);
        for (const s of sub) block({ childNodes: [s] } as unknown as Element, depth + 1);
      });
      else if (tag === "BLOCKQUOTE") for (const p of c.children.length ? [...c.children] : [c]) out.push(`\\pard\\li720\\ri360\\sa160\\i ${inline(p)}\\i0\\par`);
      else if (tag === "PRE") out.push(`\\pard\\sa160{\\f1\\fs20 ${esc(c.textContent ?? "").replace(/\r?\n/g, "\\line ")}}\\par`);
      else if (tag === "HR") out.push("\\pard\\brdrb\\brdrs\\brdrw10\\brsp20\\sa160\\par");
      else if (tag === "TABLE") for (const tr of c.querySelectorAll("tr")) out.push(`\\pard\\sa60 ${[...tr.children].map((td) => (td.tagName === "TH" ? `{\\b ${inline(td)}}` : inline(td))).join("\\tab ")}\\par`);
      else if (tag === "SCRIPT" || tag === "STYLE") continue;
      else if (/^(DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|BODY|FIGURE)$/.test(tag)) block(c, depth);
      else out.push(`\\pard\\sa160 ${inline(c)}\\par`);
    }
  };
  block(doc.body);
  const info = title ? `{\\info{\\title ${esc(title)}}}` : "";
  const rtf = `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Calibri;}{\\f1\\fmodern Courier New;}}{\\colortbl;\\red5\\green99\\blue193;}${info}\\viewkind4\\uc1\\f0\\fs22\n${out.join("\n")}\n}`;
  return new Blob([rtf], { type: "application/rtf" });
}

// EPUB 3: one chapter, a contents page from its headings, the title and language given.
export async function epubOf(html: string, title: string, lang = "en"): Promise<Blob> {
  const { strToU8, zipSync } = await import("fflate");
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  doc.querySelectorAll("script,style,iframe,object,embed,form").forEach((x) => x.remove());
  // External pictures can't travel in the book; their words stay.
  doc.querySelectorAll("img").forEach((x) => { if (!/^data:image\//.test(x.getAttribute("src") ?? "")) x.replaceWith(doc.createTextNode(x.getAttribute("alt") ?? "")); });
  const heads = [...doc.body.querySelectorAll("h1,h2,h3")];
  heads.forEach((h, i) => { if (!h.id) h.id = `s${i + 1}`; });
  const ser = new XMLSerializer(), body = [...doc.body.childNodes].map((n) => ser.serializeToString(n)).join("\n");
  const x = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const id = `urn:uuid:${crypto.randomUUID()}`, now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const page = (head: string, inner: string) => `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${x(lang)}" xml:lang="${x(lang)}">\n<head><meta charset="utf-8"/><title>${x(head)}</title><style>body{font-family:serif;line-height:1.5}pre,code{font-family:monospace}table{border-collapse:collapse}td,th{border:1px solid #999;padding:2px 6px}</style></head>\n<body>\n${inner}\n</body>\n</html>\n`;
  const nav = `<nav epub:type="toc" id="toc"><h1>${x(title)}</h1><ol>${(heads.length ? heads : [null]).map((h) => `<li><a href="chapter.xhtml${h ? `#${h.id}` : ""}">${x(h ? h.textContent?.trim() || title : title)}</a></li>`).join("")}</ol></nav>`;
  // EPUB readers require an uncompressed mimetype as the first entry.
  const zip: import("fflate").Zippable = { mimetype: [strToU8("application/epub+zip"), { level: 0 }] };
  const file = (name: string, contents: string) => { zip[name] = strToU8(contents); };
  file("META-INF/container.xml", `<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n`);
  file("OEBPS/content.opf", `<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${x(lang)}"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${id}</dc:identifier><dc:title>${x(title)}</dc:title><dc:language>${x(lang)}</dc:language><meta property="dcterms:modified">${now}</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ch1" href="chapter.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch1"/></spine></package>\n`);
  file("OEBPS/nav.xhtml", page(title, nav));
  file("OEBPS/chapter.xhtml", page(title, body));
  return new Blob([zipSync(zip).slice()], { type: "application/epub+zip" });
}

// The first heading's words, for a title.
export const headingOf = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").querySelector("h1,h2,h3")?.textContent?.trim() ?? "";
