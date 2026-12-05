// Presentations for the Slides editor (components/kit/custom/SlidesEditor.tsx): the deck,
// its themes and layouts, PowerPoint (.pptx) out through pptxgenjs and in through the
// slide renderer of lib/office/html.ts, and the deck as an HTML page (for the PDF, and as
// a page that presents itself).
//
// A slide is 960 px wide (10 inches). 960 px is 720 pt, so text sizes in pt show at their
// real size relative to the slide, as in PowerPoint.

export type Shape = "rect" | "round" | "ellipse" | "triangle" | "arrow" | "star" | "line";
export type Align = "left" | "center" | "right";
export type El = {
  id: string; kind: "box" | "image";
  x: number; y: number; w: number; h: number; rot?: number;
  shape?: Shape; fill?: string; line?: string; lineW?: number;
  html?: string; size?: number; color?: string; font?: string; align?: Align; valign?: "top" | "middle" | "bottom";
  src?: string; ph?: "title" | "body"; list?: 1;
};
export type Slide = { id: string; bg?: string; els: El[]; notes?: string };
export type Deck = { w: number; h: number; theme: string; slides: Slide[] };
export type Theme = { id: string; name: string; bg: string; fg: string; title: string; accent: string; soft: string; head: string; body: string };

export const FONTS = ["Calibri", "Arial", "Cambria", "Times New Roman", "Courier New"];
export const THEMES: Theme[] = [
  { id: "clean", name: "Clean", bg: "#ffffff", fg: "#334155", title: "#0f172a", accent: "#2563eb", soft: "#dbeafe", head: "Calibri", body: "Calibri" },
  { id: "midnight", name: "Midnight", bg: "#0f172a", fg: "#cbd5e1", title: "#ffffff", accent: "#facc15", soft: "#1e293b", head: "Arial", body: "Arial" },
  { id: "paper", name: "Paper", bg: "#faf7f0", fg: "#44403c", title: "#1c1917", accent: "#c2410c", soft: "#fde7d4", head: "Cambria", body: "Calibri" },
  { id: "forest", name: "Forest", bg: "#14392c", fg: "#d6eadf", title: "#ffffff", accent: "#86efac", soft: "#1f4d3c", head: "Cambria", body: "Arial" },
  { id: "sun", name: "Sunshine", bg: "#fde047", fg: "#1c1917", title: "#000000", accent: "#000000", soft: "#fef08a", head: "Arial", body: "Arial" },
  { id: "mono", name: "Typewriter", bg: "#ffffff", fg: "#222222", title: "#000000", accent: "#000000", soft: "#eeeeee", head: "Courier New", body: "Arial" },
];
export const themeOf = (id: string) => THEMES.find((t) => t.id === id) ?? THEMES[0];

let seq = 0;
export const uid = () => `e${Date.now().toString(36)}${(seq++).toString(36)}`;

// Text with nothing to read (an empty paragraph, list item or line break).
export const blankHtml = (html?: string) => !html || !html.replace(/<[^>]*>/g, "").replace(/&nbsp;|\s/g, "");

// ---------- what comes in from outside ----------
// A deck from a file, the clipboard (any page can put "allkit-slides:…" there) or this browser's
// storage is checked before it is shown: numbers are numbers, names come from their lists,
// colours are hex, pictures are data, and text keeps only document markup (lib/kit/lib/docs.ts).
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const n = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const pick = <T extends string>(v: unknown, ok: readonly T[]): T | undefined => (ok.includes(v as T) ? (v as T) : undefined);
export function safeEl(x: unknown, clean: (html: string) => string): El | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const kind = pick(o.kind, ["box", "image"] as const);
  if (!kind) return null;
  const e: El = { id: typeof o.id === "string" ? o.id.slice(0, 40) : uid(), kind, x: n(o.x), y: n(o.y), w: Math.max(1, n(o.w, 100)), h: Math.max(1, n(o.h, 40)) };
  if (o.rot !== undefined) e.rot = n(o.rot);
  const shape = pick(o.shape, ["rect", "round", "ellipse", "triangle", "arrow", "star", "line"] as const); if (shape) e.shape = shape;
  for (const k of ["fill", "line", "color"] as const) if (typeof o[k] === "string" && HEX.test(o[k] as string)) e[k] = o[k] as string;
  if (o.lineW !== undefined) e.lineW = n(o.lineW, 1);
  if (o.size !== undefined) e.size = Math.min(400, Math.max(1, n(o.size, 20)));
  if (typeof o.font === "string" && FONTS.includes(o.font)) e.font = o.font;
  const align = pick(o.align, ["left", "center", "right"] as const); if (align) e.align = align;
  const valign = pick(o.valign, ["top", "middle", "bottom"] as const); if (valign) e.valign = valign;
  const ph = pick(o.ph, ["title", "body"] as const); if (ph) e.ph = ph;
  if (o.list === 1) e.list = 1;
  if (typeof o.html === "string") e.html = clean(o.html);
  if (kind === "image") { if (typeof o.src !== "string" || !/^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);/i.test(o.src)) return null; e.src = o.src; }
  return e;
}
export function safeDeck(x: unknown, clean: (html: string) => string): Deck | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (!Array.isArray(o.slides)) return null;
  const slides: Slide[] = o.slides.filter((s) => s && typeof s === "object").map((s) => {
    const sl = s as Record<string, unknown>;
    return {
      id: typeof sl.id === "string" ? sl.id.slice(0, 40) : uid(),
      ...(typeof sl.bg === "string" && HEX.test(sl.bg) ? { bg: sl.bg } : {}),
      ...(typeof sl.notes === "string" ? { notes: sl.notes } : {}),
      els: (Array.isArray(sl.els) ? sl.els : []).map((e) => safeEl(e, clean)).filter((e): e is El => !!e),
    };
  });
  if (!slides.length) return null;
  return { w: Math.max(100, n(o.w, 960)), h: Math.max(100, n(o.h, 540)), theme: themeOf(String(o.theme)).id, slides };
}

// ---------- layouts ----------
export const LAYOUTS = [["title", "Title"], ["content", "Title and text"], ["two", "Two columns"], ["section", "Section"], ["blank", "Blank"]] as const;
export type Layout = (typeof LAYOUTS)[number][0];

export function layout(kind: Layout, w: number, h: number, t: Theme): El[] {
  const m = 64;
  const box = (o: Partial<El>): El => ({ id: uid(), kind: "box", x: m, y: m, w: w - 2 * m, h: 100, html: "", ...o });
  switch (kind) {
    case "title": return [
      box({ ph: "title", y: h * 0.3, h: 130, size: 48, align: "center", valign: "bottom" }),
      box({ ph: "body", y: h * 0.3 + 140, h: 70, size: 22, align: "center" }),
    ];
    case "content": return [
      box({ ph: "title", h: 90, size: 36, valign: "bottom" }),
      box({ ph: "body", y: m + 110, h: h - 2 * m - 110, size: 22, list: 1 }),
    ];
    case "two": return [
      box({ ph: "title", h: 90, size: 36, valign: "bottom" }),
      box({ ph: "body", y: m + 110, w: (w - 2 * m - 32) / 2, h: h - 2 * m - 110, size: 20, list: 1 }),
      box({ ph: "body", x: m + (w - 2 * m + 32) / 2, y: m + 110, w: (w - 2 * m - 32) / 2, h: h - 2 * m - 110, size: 20, list: 1 }),
    ];
    case "section": return [
      { id: uid(), kind: "box", shape: "rect", x: m, y: h * 0.42 - 20, w: 72, h: 8, fill: t.accent },
      box({ ph: "title", y: h * 0.42, h: 110, size: 44 }),
      box({ ph: "body", y: h * 0.42 + 110, h: 60, size: 20 }),
    ];
    default: return [];
  }
}
export const newSlide = (kind: Layout, deck: Deck): Slide => ({ id: uid(), els: layout(kind, deck.w, deck.h, themeOf(deck.theme)) });

// Starting decks.
const p = (...lines: string[]) => lines.map((l) => `<p>${l}</p>`).join("");
const ul = (...items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
function filled(kind: Layout, deck: Deck, ...html: string[]): Slide {
  const s = newSlide(kind, deck);
  let i = 0;
  for (const e of s.els) if (e.ph) e.html = html[i++] ?? "";
  return s;
}
export const TEMPLATES: [string, string, () => Deck][] = [
  ["blank", "Blank", () => { const d: Deck = { w: 960, h: 540, theme: "clean", slides: [] }; d.slides.push(newSlide("title", d)); return d; }],
  ["pitch", "Pitch", () => {
    const d: Deck = { w: 960, h: 540, theme: "midnight", slides: [] };
    d.slides.push(
      filled("title", d, p("Your company"), p("One line on what you do")),
      filled("content", d, p("The problem"), ul("Who has it", "How often it happens", "What it costs them today")),
      filled("content", d, p("Our answer"), ul("What we built", "Why it works better", "What customers say")),
      filled("two", d, p("Traction"), ul("Users or revenue", "Growth each month"), ul("Partners", "Next milestone")),
      filled("section", d, p("Thank you"), p("name@company.com")),
    );
    return d;
  }],
  ["lesson", "Lesson", () => {
    const d: Deck = { w: 960, h: 540, theme: "paper", slides: [] };
    d.slides.push(
      filled("title", d, p("Topic of the lesson"), p("Class · teacher")),
      filled("content", d, p("Today we will"), ul("Learn the key idea", "Try an example together", "Practise on our own")),
      filled("section", d, p("The key idea"), p("In one sentence")),
      filled("two", d, p("Example"), ul("Step one", "Step two"), ul("What we notice", "Why it matters")),
      filled("content", d, p("Your turn"), ul("Question 1", "Question 2", "Question 3")),
    );
    return d;
  }],
];

// ---------- shapes ----------
export function shapePath(s: Shape, w: number, h: number): string {
  switch (s) {
    case "round": { const r = Math.min(w, h) * 0.16; return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w} ${r}V${h - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 0 ${h - r}V${r}A${r} ${r} 0 0 1 ${r} 0Z`; }
    case "ellipse": return `M0 ${h / 2}A${w / 2} ${h / 2} 0 1 0 ${w} ${h / 2}A${w / 2} ${h / 2} 0 1 0 0 ${h / 2}Z`;
    case "triangle": return `M${w / 2} 0L${w} ${h}H0Z`;
    case "arrow": return `M0 ${h * 0.3}H${w * 0.62}V0L${w} ${h / 2}L${w * 0.62} ${h}V${h * 0.7}H0Z`;
    case "star": {
      let d = "";
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.4 : 1; d += `${i ? "L" : "M"}${(w / 2 + (Math.cos(a) * r * w) / 2).toFixed(1)} ${(h / 2 + (Math.sin(a) * r * h) / 2 + h * 0.06).toFixed(1)}`; }
      return `${d}Z`;
    }
    case "line": return `M0 ${h / 2}H${w}`;
    default: return `M0 0H${w}V${h}H0Z`;
  }
}
export const SHAPES: [Shape, string][] = [["rect", "Rectangle"], ["round", "Rounded rectangle"], ["ellipse", "Oval"], ["triangle", "Triangle"], ["arrow", "Arrow"], ["star", "Star"], ["line", "Line"]];

export const fontStack = (f: string) => `"${f}", ${/Times|Cambria/.test(f) ? "serif" : /Courier/.test(f) ? "monospace" : "sans-serif"}`;
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// What a box looks like, as HTML: used for the PDF and the HTML page (the editor draws
// the same thing with React).
export function elHtml(e: El, t: Theme): string {
  const pos = `left:${e.x}px;top:${e.y}px;width:${e.w}px;height:${e.h}px${e.rot ? `;transform:rotate(${e.rot}deg)` : ""}`;
  if (e.kind === "image") return e.src ? `<img class="el" style="${pos}" src="${esc(e.src)}" alt="">` : "";
  const svg = e.shape && (e.fill || e.line || e.shape === "line")
    ? `<svg class="geo" width="${e.w}" height="${e.h}" viewBox="0 0 ${e.w} ${e.h}" preserveAspectRatio="none"><path d="${shapePath(e.shape, e.w, e.h)}" fill="${e.shape === "line" ? "none" : e.fill ?? "none"}" stroke="${e.line ?? (e.shape === "line" ? t.fg : "none")}" stroke-width="${e.lineW ?? 2}"/></svg>`
    : "";
  const text = blankHtml(e.html) ? "" : `<div class="tb" style="justify-content:${e.valign === "middle" ? "center" : e.valign === "bottom" ? "flex-end" : "flex-start"};font-family:${esc(fontStack(e.font ?? (e.ph === "title" ? t.head : t.body)))};font-size:${e.size ?? 18}pt;color:${e.color ?? (e.ph === "title" ? t.title : t.fg)};text-align:${e.align ?? "left"}"><div class="tx">${e.html}</div></div>`;
  return svg || text ? `<div class="el" style="${pos}">${svg}${text}</div>` : "";
}
export const SLIDE_CSS = `
.slide{position:relative;overflow:hidden}
.el{position:absolute;box-sizing:border-box}
img.el{object-fit:fill}
.geo{position:absolute;inset:0;overflow:visible}
.tb{position:absolute;inset:0;display:flex;flex-direction:column;padding:6pt 9pt;line-height:1.15;overflow-wrap:break-word}
.tx p,.tx li{margin:0 0 .25em}
.tx ul,.tx ol{margin:0;padding-left:1.1em}
.tx table{border-collapse:collapse;width:100%}
.tx td,.tx th{border:1px solid currentColor;padding:4pt 6pt;vertical-align:top}
.tx tr:first-child td{font-weight:700}`;

export function slideHtml(deck: Deck, s: Slide): string {
  const t = themeOf(deck.theme);
  return `<div class="slide" style="width:${deck.w}px;height:${deck.h}px;background:${s.bg ?? t.bg}">${s.els.map((e) => elHtml(e, t)).join("")}</div>`;
}

// The deck as one page: slides one under another (print, PDF), or with `player`, one at
// a time with the keys, a click or a swipe, as a presentation.
export function deckHtml(deck: Deck, o: { title: string; fonts?: string; player?: boolean }): string {
  const slides = deck.slides.map((s) => slideHtml(deck, s)).join("");
  const play = o.player ? `
<style>html,body{height:100%;margin:0;background:#000;overflow:hidden}.deck{position:fixed;left:50%;top:50%;width:${deck.w}px;height:${deck.h}px}.deck .slide{position:absolute;inset:0;opacity:0;transition:opacity .35s}.deck .slide.on{opacity:1}.n{position:fixed;right:12px;bottom:8px;color:#fff8;font:12px system-ui}</style>
<script>
(function(){var d=document.querySelector('.deck'),s=d.children,i=0,n=document.querySelector('.n');
function fit(){var k=Math.min(innerWidth/${deck.w},innerHeight/${deck.h});d.style.transform='translate(-50%,-50%) scale('+k+')'}
function go(j){i=Math.max(0,Math.min(s.length-1,j));for(var k=0;k<s.length;k++)s[k].classList.toggle('on',k===i);n.textContent=(i+1)+' / '+s.length;try{history.replaceState(null,'','#'+(i+1))}catch(e){}}
addEventListener('resize',fit);fit();go((parseInt(location.hash.slice(1))||1)-1);
addEventListener('keydown',function(e){if(['ArrowRight','ArrowDown','PageDown',' ','Enter'].indexOf(e.key)>=0){e.preventDefault();go(i+1)}else if(['ArrowLeft','ArrowUp','PageUp','Backspace'].indexOf(e.key)>=0){e.preventDefault();go(i-1)}else if(e.key==='Home')go(0);else if(e.key==='End')go(s.length-1);else if(e.key==='f'&&document.documentElement.requestFullscreen)document.documentElement.requestFullscreen()});
addEventListener('click',function(e){go(e.clientX<innerWidth/3?i-1:i+1)});
var x0=null;addEventListener('touchstart',function(e){x0=e.touches[0].clientX},{passive:true});addEventListener('touchend',function(e){if(x0===null)return;var dx=e.changedTouches[0].clientX-x0;if(Math.abs(dx)>40)go(dx<0?i+1:i-1);x0=null});
})();
</script>` : `<style>body{margin:0}.slide{break-after:page}@page{size:${deck.w * 0.75}pt ${deck.h * 0.75}pt;margin:0}</style>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(o.title)}</title><style>${o.fonts ?? ""}${SLIDE_CSS}</style></head><body>${o.player ? `<div class="deck">${slides}</div><div class="n"></div>` : slides}${play}</body></html>`;
}

// ---------- PowerPoint out ----------
type Run = { text: string; options: Record<string, unknown> };
const hex = (c?: string) => {
  if (!c) return undefined;
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (m) return (m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]).toUpperCase();
  const r = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c);
  return r ? [r[1], r[2], r[3]].map((v) => (+v).toString(16).padStart(2, "0")).join("").toUpperCase() : undefined;
};

// The text of a box as PowerPoint runs: paragraphs, bullets, bold, italic, underline,
// colour and size.
export function runsOf(html: string): Run[] {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const out: Run[] = [];
  const para = (block: Element, bullet: boolean) => {
    const runs: Run[] = [];
    let soft = false;
    const walk = (n: Node, st: Record<string, unknown>) => {
      if (n.nodeType === 3) { const text = xmlSafe(n.textContent ?? "").replace(/ /g, " "); if (text) { runs.push({ text, options: { ...st, ...(soft ? { softBreakBefore: true } : {}) } }); soft = false; } return; }
      if (n.nodeType !== 1) return;
      const el = n as HTMLElement, tag = el.tagName;
      if (tag === "BR") { soft = true; return; }
      if (tag === "UL" || tag === "OL" || tag === "P" || tag === "DIV" || tag === "LI") return; // nested blocks are handled by the caller
      const s2 = { ...st };
      if (tag === "B" || tag === "STRONG" || /^(bold|[6-9]00)$/.test(el.style.fontWeight)) s2.bold = true;
      if (tag === "I" || tag === "EM" || el.style.fontStyle === "italic") s2.italic = true;
      if (tag === "U" || /underline/.test(el.style.textDecoration)) s2.underline = { style: "sng" };
      if (tag === "S" || tag === "STRIKE" || /line-through/.test(el.style.textDecoration)) s2.strike = "sngStrike";
      const c = hex(el.style.color || el.getAttribute("color") || "");
      if (c) s2.color = c;
      const fs = /([\d.]+)pt/.exec(el.style.fontSize)?.[1];
      if (fs) s2.fontSize = Math.round(+fs);
      el.childNodes.forEach((k) => walk(k, s2));
    };
    const base: Record<string, unknown> = {};
    const al = (block as HTMLElement).style?.textAlign;
    if (al === "center" || al === "right" || al === "left") base.align = al;
    if (bullet) base.bullet = true;
    block.childNodes.forEach((k) => walk(k, base));
    if (!runs.length) runs.push({ text: "", options: { ...base } });
    runs[runs.length - 1].options.breakLine = true;
    out.push(...runs);
  };
  const blocks = (root: Element) => {
    let loose: Node[] = [];
    const flush = () => { if (!loose.length) return; const d = doc.createElement("p"); loose.forEach((n) => d.appendChild(n.cloneNode(true))); para(d, false); loose = []; };
    for (const n of Array.from(root.childNodes)) {
      const tag = n.nodeType === 1 ? (n as Element).tagName : "";
      if (tag === "UL" || tag === "OL") { flush(); for (const li of Array.from((n as Element).children)) para(li, true); }
      else if (tag === "P" || tag === "DIV" || tag === "H1" || tag === "H2" || tag === "H3") { flush(); if ((n as Element).querySelector("p,ul,ol,div")) blocks(n as Element); else para(n as Element, false); }
      else if (tag === "TABLE") flush();
      else loose.push(n);
    }
    flush();
  };
  blocks(doc.body);
  if (out.length) delete out[out.length - 1].options.breakLine;
  return out;
}

// Characters XML can't hold (control characters pasted from elsewhere, half an emoji): left in,
// they made a file PowerPoint refused to open.
const xmlSafe = (t: string) => t.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");

// PowerPoint shows PNG, JPEG, GIF and SVG; a WebP, AVIF or BMP picture (pasted or dropped
// in) is redrawn as PNG, or it came out as a broken picture.
async function pptxPicture(src: string): Promise<string> {
  if (!/^data:image\/(webp|avif|bmp|x-ms-bmp)/i.test(src) || typeof createImageBitmap === "undefined") return src;
  try {
    const bm = await createImageBitmap(await (await fetch(src)).blob());
    const c = document.createElement("canvas"); c.width = bm.width; c.height = bm.height;
    c.getContext("2d")!.drawImage(bm, 0, 0);
    return c.toDataURL("image/png");
  } catch { return src; }
}

export async function toPptx(deck: Deck, title: string): Promise<Blob> {
  const PptxGenJS = (await import("pptxgenjs")).default;
  const pres = new PptxGenJS();
  pres.defineLayout({ name: "ALLKIT", width: deck.w / 96, height: deck.h / 96 });
  pres.layout = "ALLKIT";
  pres.title = xmlSafe(title);
  pres.company = "";
  const t = themeOf(deck.theme), IN = (v: number) => +(v / 96).toFixed(3);
  const GEO: Record<Shape, string> = { rect: "rect", round: "roundRect", ellipse: "ellipse", triangle: "triangle", arrow: "rightArrow", star: "star5", line: "line" };
  for (const s of deck.slides) {
    const ps = pres.addSlide();
    ps.background = { color: hex(s.bg ?? t.bg) };
    for (const e of s.els) {
      const pos = { x: IN(e.x), y: IN(e.y), w: IN(e.w), h: IN(e.h), ...(e.rot ? { rotate: e.rot } : {}) };
      if (e.kind === "image") { if (e.src) ps.addImage({ data: (await pptxPicture(e.src)).replace(/^data:/, ""), ...pos }); continue; }
      const geo = e.shape ? { shape: GEO[e.shape] as never, ...(e.shape === "round" ? { rectRadius: 0.16 } : {}) } : {};
      const fill = e.fill && e.shape !== "line" ? { fill: { color: hex(e.fill) } } : {};
      const line = e.line || e.shape === "line" ? { line: { color: hex(e.line ?? t.fg), width: (e.lineW ?? 2) * 0.75 } } : {};
      const text = {
        fontFace: e.font ?? (e.ph === "title" ? t.head : t.body), fontSize: e.size ?? 18, color: hex(e.color ?? (e.ph === "title" ? t.title : t.fg)),
        align: e.align ?? "left", valign: e.valign ?? "top", margin: [6, 9, 6, 9] as [number, number, number, number], fit: "none" as const,
      };
      const table = e.html?.includes("<table") ? new DOMParser().parseFromString(e.html, "text/html").querySelector("table") : null;
      if (table) {
        const rows = Array.from(table.rows).map((tr, ri) => Array.from(tr.cells).map((td) => ({ text: xmlSafe(td.textContent ?? "").trim(), options: ri === 0 ? { bold: true } : {} })));
        ps.addTable(rows, { x: pos.x, y: pos.y, w: pos.w, fontFace: text.fontFace, fontSize: text.fontSize, color: text.color, border: { type: "solid", pt: 0.75, color: text.color }, valign: "top" });
        continue;
      }
      const runs = blankHtml(e.html) ? [] : runsOf(e.html!);
      if (runs.length) ps.addText(runs as never, { ...pos, ...geo, ...fill, ...line, ...text });
      else if (e.shape) ps.addShape(GEO[e.shape] as never, { ...pos, ...fill, ...line, ...(e.shape === "round" ? { rectRadius: 0.16 } : {}) });
    }
    if (s.notes?.trim()) ps.addNotes(xmlSafe(s.notes));
  }
  return (await pres.write({ outputType: "blob" })) as Blob;
}

// ---------- PowerPoint in ----------
// The slides are drawn by lib/office/html.ts (placeholders, theme colours, master
// decorations); each drawn shape becomes a box or picture here, so it can be edited.
export async function fromPptx(data: Uint8Array): Promise<Deck> {
  const { pptxHtml } = await import("@/lib/office/html");
  const html = await pptxHtml(data);
  const wPt = parseFloat(/\.slide \{[^}]*width: ([\d.]+)pt/.exec(html)?.[1] ?? "720"), hPt = parseFloat(/\.slide \{[^}]*height: ([\d.]+)pt/.exec(html)?.[1] ?? "405");
  const k = 960 / wPt, f = 720 / wPt; // px per pt of the file's slide; its text sizes scaled to ours
  const scalePt = (s: string) => s.replace(/([\d.]+)pt/g, (_, v) => `${+(+v * f).toFixed(1)}pt`);
  const doc = new DOMParser().parseFromString(html, "text/html");
  const num = (st: CSSStyleDeclaration, p: string) => parseFloat(st.getPropertyValue(p)) * k || 0;
  const deck: Deck = { w: 960, h: Math.round(hPt * k), theme: "clean", slides: [] };
  for (const sl of Array.from(doc.querySelectorAll<HTMLElement>(".slide"))) {
    const s: Slide = { id: uid(), els: [] };
    const bg = sl.style.background || sl.style.backgroundColor;
    const url = /url\("?([^")]+)"?\)/.exec(bg)?.[1];
    if (url) s.els.push({ id: uid(), kind: "image", x: 0, y: 0, w: deck.w, h: deck.h, src: url });
    else if (hex(sl.style.backgroundColor || bg)) s.bg = `#${hex(sl.style.backgroundColor || bg)!.toLowerCase()}`;
    for (const sh of Array.from(sl.querySelectorAll<HTMLElement>(":scope > .sh"))) {
      const st = sh.style, box = { id: uid(), x: Math.round(num(st, "left")), y: Math.round(num(st, "top")), w: Math.round(num(st, "width")), h: Math.round(num(st, "height")) };
      const rot = parseFloat(/rotate\(([-\d.]+)deg/.exec(st.transform)?.[1] ?? "0");
      if (sh.tagName === "IMG") { s.els.push({ ...box, kind: "image", src: (sh as HTMLImageElement).getAttribute("src") ?? "", ...(rot ? { rot } : {}) }); continue; }
      const e: El = { ...box, kind: "box", color: "#000000", ...(rot ? { rot } : {}) };
      const fill = hex(st.backgroundColor || st.background);
      const border = /([\d.]+)pt solid (.+)$/.exec(st.border);
      if (fill || border) { e.shape = st.borderRadius === "50%" ? "ellipse" : "rect"; if (fill) e.fill = `#${fill.toLowerCase()}`; if (border) { e.line = `#${hex(border[2])?.toLowerCase() ?? "000000"}`; e.lineW = Math.max(1, parseFloat(border[1]) * k); } }
      const inner = sh.querySelector<HTMLElement>(":scope > div") ?? sh;
      const table = sh.querySelector("table");
      if (table) e.html = scalePt(table.outerHTML);
      else {
        const jc = inner.style.justifyContent;
        if (jc === "center") e.valign = "middle"; else if (jc === "flex-end") e.valign = "bottom";
        // Paragraphs that start with a bullet character become a list.
        let out = "", list = "";
        for (const para of Array.from(inner.querySelectorAll<HTMLElement>(":scope > p"))) {
          const pad = para.style.paddingLeft; para.style.removeProperty("padding-left"); para.style.removeProperty("min-height");
          const al = para.style.textAlign; if (al === "left") para.style.removeProperty("text-align");
          const m = /^([•▪◦‣\-–]) /.exec(para.textContent ?? "");
          if (m) {
            const first = para.firstChild; if (first?.nodeType === 3) first.textContent = (first.textContent ?? "").slice(2);
            list += `<li${pad && parseFloat(pad) > 0 ? ` style="margin-left:${parseFloat(pad) * f}pt"` : ""}>${para.innerHTML}</li>`;
            continue;
          }
          if (list) { out += `<ul>${list}</ul>`; list = ""; }
          const sz = /^([\d.]+)pt$/.exec(para.style.fontSize)?.[1];
          if (sz && !e.size) e.size = Math.round(+sz * f);
          para.style.removeProperty("font-size");
          out += para.outerHTML;
        }
        if (list) out += `<ul>${list}</ul>`;
        e.html = blankHtml(out) ? "" : scalePt(out.replace(/&nbsp;<\/p>/g, "</p>"));
      }
      if (!e.html && !e.shape) continue;
      s.els.push(e);
    }
    deck.slides.push(s);
  }
  if (!deck.slides.length) throw new Error("No slides found in this presentation.");
  // Speaker notes, slide by slide in the order drawn (they were dropped, so a deck saved here
  // and opened again lost them).
  const notes = await pptxNotes(data).catch(() => [] as string[]);
  if (notes.length === deck.slides.length) notes.forEach((t, i) => { if (t.trim()) deck.slides[i].notes = t; });
  return deck;
}

async function pptxNotes(data: Uint8Array): Promise<string[]> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(data);
  const read = (p: string) => zip.file(p)?.async("string") ?? Promise.resolve("");
  const dir = (p: string) => p.split("/").slice(0, -1);
  const resolve = (base: string, target: string) => { if (target.startsWith("/")) return target.slice(1); const parts = dir(base); for (const seg of target.split("/")) { if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg); } return parts.join("/"); };
  const rels = (p: string) => read(p.replace(/([^/]+)$/, "_rels/$1.rels"));
  const target = (xml: string, test: (tag: string) => boolean) => { for (const m of xml.matchAll(/<Relationship [^>]*>/g)) if (test(m[0])) return /Target="([^"]+)"/.exec(m[0])?.[1]; };
  const unxml = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => { const c = parseInt(n, x ? 16 : 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ""; }).replace(/&amp;/g, "&");
  const pres = await read("ppt/presentation.xml"), presRels = await rels("ppt/presentation.xml");
  const out: string[] = [];
  for (const m of pres.matchAll(/<p:sldId [^>]*r:id="([^"]+)"/g)) {
    const t = target(presRels, (tag) => new RegExp(`Id="${m[1]}"`).test(tag));
    if (!t) continue;
    const path = resolve("ppt/presentation.xml", t);
    const nt = target(await rels(path), (tag) => /\/notesSlide"/.test(tag));
    const xml = nt ? await read(resolve(path, nt)) : "";
    // The notes are the body placeholder's paragraphs (the others hold the slide picture and its number).
    const body = [...xml.matchAll(/<p:sp(?: [^>]*)?>[\s\S]*?<\/p:sp>/g)].map((x) => x[0]).find((sp) => /<p:ph [^>]*type="body"/.test(sp)) ?? "";
    out.push([...body.matchAll(/<a:p(?: [^>]*)?>([\s\S]*?)<\/a:p>|<a:p\/>/g)].map((pm) => unxml([...(pm[1] ?? "").matchAll(/<a:t(?: [^>]*)?>([^<]*)<\/a:t>|<a:br\b/g)].map((r) => r[1] ?? "\n").join(""))).join("\n").trim());
  }
  return out;
}

// ---------- box text helpers ----------
type Mark = "b" | "i" | "u";
const MARK_TAGS: Record<Mark, string[]> = { b: ["B", "STRONG"], i: ["I", "EM"], u: ["U"] };
const markStyle = (el: HTMLElement, m: Mark) => (m === "b" ? /^(bold|[6-9]00)$/.test(el.style.fontWeight) : m === "i" ? el.style.fontStyle === "italic" : /underline/.test(el.style.textDecoration));
// Whether all of a box's text has a mark, and the box's text with the mark on or off.
export function hasMark(html: string, m: Mark): boolean {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const w = doc.createTreeWalker(doc.body, 4);
  let any = false;
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!n.textContent?.trim()) continue;
    any = true;
    let on = false;
    for (let p = n.parentElement; p && p !== doc.body; p = p.parentElement) if (MARK_TAGS[m].includes(p.tagName) || markStyle(p, m)) { on = true; break; }
    if (!on) return false;
  }
  return any;
}
export function setMark(html: string, m: Mark, on: boolean): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  for (const el of Array.from(doc.body.querySelectorAll<HTMLElement>(MARK_TAGS[m].join(",")))) el.replaceWith(...Array.from(el.childNodes));
  for (const el of Array.from(doc.body.querySelectorAll<HTMLElement>("[style]"))) {
    if (m === "b") el.style.removeProperty("font-weight"); else if (m === "i") el.style.removeProperty("font-style"); else el.style.textDecoration = el.style.textDecoration.replace("underline", "").trim();
  }
  if (on) {
    const tag = m.toUpperCase();
    const leaves = Array.from(doc.body.querySelectorAll("p,li,td,th"));
    const targets = leaves.length ? leaves : [doc.body];
    for (const t of targets) { const w = doc.createElement(tag); while (t.firstChild) w.appendChild(t.firstChild); t.appendChild(w); }
  }
  return doc.body.innerHTML;
}
// Strips a style the whole box now sets (size, colour, alignment) from its text.
export function stripStyle(html: string, prop: "font-size" | "color" | "text-align" | "font-family"): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  for (const el of Array.from(doc.body.querySelectorAll<HTMLElement>("[style]"))) { el.style.removeProperty(prop); if (!el.getAttribute("style")) el.removeAttribute("style"); }
  for (const el of Array.from(doc.body.querySelectorAll("font"))) if (prop === "color" || prop === "font-family") el.replaceWith(...Array.from(el.childNodes));
  return doc.body.innerHTML;
}
// Bullets on or off for the whole box.
export function toggleList(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const b = doc.body;
  if (b.querySelector("ul,ol")) {
    for (const l of Array.from(b.querySelectorAll("ul,ol"))) l.replaceWith(...Array.from(l.children).map((li) => { const p = doc.createElement("p"); while (li.firstChild) p.appendChild(li.firstChild); return p; }));
    return b.innerHTML;
  }
  wrapLoose(b);
  const ul = doc.createElement("ul");
  for (const p of Array.from(b.children)) { if (p.tagName === "TABLE") continue; const li = doc.createElement("li"); while (p.firstChild) li.appendChild(p.firstChild); ul.appendChild(li); p.remove(); }
  if (!ul.children.length) ul.appendChild(Object.assign(doc.createElement("li"), { innerHTML: "<br>" }));
  b.appendChild(ul);
  return b.innerHTML;
}
// Loose text at the top of a box goes into paragraphs.
export function wrapLoose(root: HTMLElement) {
  let p: HTMLElement | null = null;
  for (const n of Array.from(root.childNodes)) {
    const block = n.nodeType === 1 && /^(P|DIV|UL|OL|TABLE|H\d)$/.test((n as Element).tagName);
    if (block) { p = null; if ((n as Element).tagName === "DIV") { const q = root.ownerDocument.createElement("p"); while (n.firstChild) q.appendChild(n.firstChild); (n as Element).replaceWith(q); } continue; }
    if (n.nodeType === 3 && !n.textContent?.trim() && !p) { n.remove(); continue; }
    if (!p) { p = root.ownerDocument.createElement("p"); root.insertBefore(p, n); }
    p.appendChild(n);
  }
}
// A box's text as kept: tidy paragraphs, or nothing when there's nothing to read.
export function tidy(root: HTMLElement): string {
  wrapLoose(root);
  for (const el of Array.from(root.querySelectorAll("[contenteditable]"))) el.removeAttribute("contenteditable");
  return blankHtml(root.innerHTML) && !root.querySelector("table") ? "" : root.innerHTML;
}
