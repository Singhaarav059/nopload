import { type KitTool, type Out, type Opt, xmlProblem, pairOf, fmt, sel, tog, nm, rg, wide, tx, ta, col, pic, bytes, lines, own } from "./types";
import { type RGB, parseColor, formats, hex, flatten, wcag, apca, simulate, CVD_TYPES, fixContrast, scale, SCALE_STEPS, mix, rotate, rgbToOklch, oklchToRgb, onColor, rgbToHsl } from "./lib/color";
import { km } from "./msg";

const d = (x: Omit<KitTool, "family" | "input"> & Partial<Pick<KitTool, "input">>): KitTool => ({ family: "design", input: "none", ...x });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const C = (s: unknown, fb = "#000000"): RGB => parseColor(String(s)) ?? parseColor(fb)!;
const rgba = (c: string, a: number) => { const x = C(c); return a >= 1 ? hex(x, false) : `rgb(${Math.round(x.r)} ${Math.round(x.g)} ${Math.round(x.b)} / ${+a.toFixed(2)})`; };
const px = (v: unknown) => `${+(+String(v)).toFixed(2)}px`;
const tile = (c: string, label = "") => `<div style="display:grid;place-items:center;width:84px;height:84px;border-radius:16px;background:${c};color:${onColor(C(c))};font:600 11px ui-monospace,monospace">${esc(label || c)}</div>`;
const row = (html: string, gap = 10) => `<div style="display:flex;flex-wrap:wrap;gap:${gap}px;justify-content:center">${html}</div>`;
const BG = "background:linear-gradient(135deg,#ff9a9e,#fad0c4 30%,#a18cd1 60%,#5ee7df)";
let seedState = 1;
const rnd = () => { seedState = (seedState * 16807) % 2147483647; return (seedState - 1) / 2147483646; };
const seed = (s: number) => { seedState = Math.max(1, Math.floor(s) % 2147483647); };

const colorOut = (c: RGB): Out => ({ parts: [
  { css: `color: ${hex(c)};`, preview: `width:220px;height:160px;border-radius:24px;background:${hex(c)};box-shadow:0 10px 30px rgb(0 0 0/.15)`, inner: "" },
  { table: { head: [km("Format"), km("Value")], rows: formats(c) } },
  { stats: [[km("On white"), `${fmt(wcag(c, { r: 255, g: 255, b: 255, a: 1 }), 2)}:1`], [km("On black"), `${fmt(wcag(c, { r: 0, g: 0, b: 0, a: 1 }), 2)}:1`], [km("Best text on it"), onColor(c) === "#000000" ? km("Black") : km("White")]] },
] });

const harmonies: Record<string, number[]> = { complementary: [0, 180], analogous: [-30, 0, 30], triadic: [0, 120, 240], tetradic: [0, 60, 180, 240], "split-complementary": [0, 150, 210], square: [0, 90, 180, 270] };

const cssVars = (name: string, list: string[], keys?: (string | number)[]) => `:root {\n${list.map((c, i) => `  --${name}-${keys?.[i] ?? i + 1}: ${c};`).join("\n")}\n}`;

// A smooth random blob path around a centre.
function blobPath(points: number, contrast: number, size = 200) {
  const r = size / 2, cx = r, cy = r;
  const pts = Array.from({ length: points }, (_, i) => { const a = (i / points) * Math.PI * 2, rr = r * (0.65 + (rnd() - 0.5) * contrast * 0.6); return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]; });
  let p = "";
  for (let i = 0; i < points; i++) {
    const p0 = pts[(i - 1 + points) % points], p1 = pts[i], p2 = pts[(i + 1) % points], p3 = pts[(i + 2) % points];
    if (i === 0) p += `M${p1[0].toFixed(1)},${p1[1].toFixed(1)}`;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    p += `C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return p + "Z";
}

// System font stacks (Modern Font Stacks, CC0): they render without downloading anything.
const STACKS: Record<string, string> = {
  "System UI": "system-ui, sans-serif",
  Transitional: "Charter, 'Bitstream Charter', 'Sitka Text', Cambria, serif",
  "Old Style": "'Iowan Old Style', 'Palatino Linotype', 'URW Palladio L', P052, serif",
  Humanist: "Seravek, 'Gill Sans Nova', Ubuntu, Calibri, 'DejaVu Sans', source-sans-pro, sans-serif",
  "Geometric Humanist": "Avenir, Montserrat, Corbel, 'URW Gothic', source-sans-pro, sans-serif",
  "Classical Humanist": "Optima, Candara, 'Noto Sans', source-sans-pro, sans-serif",
  "Neo-Grotesque": "Inter, Roboto, 'Helvetica Neue', 'Arial Nova', 'Nimbus Sans', Arial, sans-serif",
  "Monospace Slab": "'Nimbus Mono PS', 'Courier New', monospace",
  "Monospace Code": "ui-monospace, 'Cascadia Code', 'Source Code Pro', Menlo, Consolas, 'DejaVu Sans Mono', monospace",
  Industrial: "Bahnschrift, 'DIN Alternate', 'Franklin Gothic Medium', 'Nimbus Sans Narrow', sans-serif-condensed, sans-serif",
  "Rounded Sans": "ui-rounded, 'Hiragino Maru Gothic ProN', Quicksand, Comfortaa, Manjari, 'Arial Rounded MT', 'Arial Rounded MT Bold', Calibri, source-sans-pro, sans-serif",
  "Slab Serif": "Rockwell, 'Rockwell Nova', 'Roboto Slab', 'DejaVu Serif', 'Sitka Small', serif",
  Antique: "Superclarendon, 'Bookman Old Style', 'URW Bookman', 'URW Bookman L', 'Georgia Pro', Georgia, serif",
  Didone: "Didot, 'Bodoni MT', 'Noto Serif Display', 'URW Palladio L', P052, Sylfaen, serif",
  Handwritten: "'Segoe Print', 'Bradley Hand', Chilanka, TSCu_Comic, casual, cursive",
};
const PAIRS: [string, string, string][] = [
  ["Didone", "Neo-Grotesque", "Fashion and editorial: high contrast headlines over a plain grotesque"],
  ["Old Style", "Humanist", "Books and long reads: warm serif headings, friendly body"],
  ["Geometric Humanist", "Transitional", "Modern brand: clean geometric headings, readable serif body"],
  ["Slab Serif", "System UI", "Product pages: sturdy slab over the platform's own UI face"],
  ["Industrial", "Neo-Grotesque", "Dashboards and tech: condensed headings, neutral body"],
  ["Rounded Sans", "Humanist", "Friendly apps: soft headings, open body"],
  ["Antique", "Classical Humanist", "Heritage and food: old-time headings, elegant sans body"],
  ["Transitional", "Transitional", "News and documentation: one serif, set in two weights"],
  ["Neo-Grotesque", "Monospace Code", "Developer docs: grotesque headings, code-like body"],
  ["Handwritten", "Geometric Humanist", "Invitations and kids: hand-drawn headings, tidy body"],
];

const CLIPS: Record<string, string> = {
  triangle: "polygon(50% 0%, 0% 100%, 100% 100%)", trapezoid: "polygon(20% 0%, 80% 0%, 100% 100%, 0% 100%)", parallelogram: "polygon(25% 0%, 100% 0%, 75% 100%, 0% 100%)", rhombus: "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)",
  pentagon: "polygon(50% 0%, 100% 38%, 82% 100%, 18% 100%, 0% 38%)", hexagon: "polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)", octagon: "polygon(30% 0%, 70% 0%, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0% 70%, 0% 30%)",
  star: "polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)", cross: "polygon(10% 25%, 35% 25%, 35% 0%, 65% 0%, 65% 25%, 90% 25%, 90% 50%, 65% 50%, 65% 100%, 35% 100%, 35% 50%, 10% 50%)",
  "arrow-right": "polygon(0% 20%, 60% 20%, 60% 0%, 100% 50%, 60% 100%, 60% 80%, 0% 80%)", chevron: "polygon(75% 0%, 100% 50%, 75% 100%, 0% 100%, 25% 50%, 0% 0%)", message: "polygon(0% 0%, 100% 0%, 100% 75%, 75% 75%, 75% 100%, 50% 75%, 0% 75%)",
  circle: "circle(50% at 50% 50%)", ellipse: "ellipse(25% 40% at 50% 50%)", inset: "inset(5% 20% 15% 10% round 24px)", bevel: "polygon(20% 0%, 80% 0%, 100% 20%, 100% 80%, 80% 100%, 20% 100%, 0% 80%, 0% 20%)",
};

const ANIMS: Record<string, string> = {
  fade: "from { opacity: 0 } to { opacity: 1 }", "slide-up": "from { transform: translateY(40px); opacity: 0 } to { transform: none; opacity: 1 }", "slide-left": "from { transform: translateX(60px); opacity: 0 } to { transform: none; opacity: 1 }",
  zoom: "from { transform: scale(.6); opacity: 0 } to { transform: none; opacity: 1 }", bounce: "0%, 100% { transform: translateY(0) } 50% { transform: translateY(-30px) }", pulse: "0%, 100% { transform: scale(1) } 50% { transform: scale(1.12) }",
  spin: "to { transform: rotate(360deg) }", shake: "0%, 100% { transform: translateX(0) } 20%, 60% { transform: translateX(-10px) } 40%, 80% { transform: translateX(10px) }", wobble: "0%, 100% { transform: rotate(0) } 25% { transform: rotate(-8deg) } 75% { transform: rotate(8deg) }",
  flip: "from { transform: perspective(400px) rotateY(0) } to { transform: perspective(400px) rotateY(360deg) }", heartbeat: "0%, 40%, 80%, 100% { transform: scale(1) } 20%, 60% { transform: scale(1.15) }", float: "0%, 100% { transform: translateY(0) } 50% { transform: translateY(-14px) }",
};
const EASES: [string, string][] = [["ease", "ease"], ["linear", "linear"], ["ease-in-out", "ease-in-out"], ["cubic-bezier(.34,1.56,.64,1)", "Spring back"], ["cubic-bezier(.22,1,.36,1)", "Ease out quint"], ["cubic-bezier(.65,0,.35,1)", "Ease in-out cubic"], ["steps(6)", "Steps"]];

const LOADERS: Record<string, { css: string; html: string }> = {
  spinner: { css: ".loader { width: 48px; height: 48px; border: 5px solid {c2}; border-top-color: {c}; border-radius: 50%; animation: spin 0.8s linear infinite; }\n@keyframes spin { to { transform: rotate(360deg) } }", html: '<div class="loader"></div>' },
  dots: { css: ".loader { display: flex; gap: 8px; }\n.loader span { width: 14px; height: 14px; border-radius: 50%; background: {c}; animation: dot 1s infinite ease-in-out both; }\n.loader span:nth-child(2) { animation-delay: .15s } .loader span:nth-child(3) { animation-delay: .3s }\n@keyframes dot { 0%, 80%, 100% { transform: scale(0) } 40% { transform: scale(1) } }", html: '<div class="loader"><span></span><span></span><span></span></div>' },
  bars: { css: ".loader { display: flex; gap: 5px; align-items: end; height: 40px; }\n.loader span { width: 8px; height: 100%; background: {c}; border-radius: 4px; animation: bar 1s infinite ease-in-out; }\n.loader span:nth-child(2) { animation-delay: .1s } .loader span:nth-child(3) { animation-delay: .2s } .loader span:nth-child(4) { animation-delay: .3s }\n@keyframes bar { 0%, 100% { transform: scaleY(.3) } 50% { transform: scaleY(1) } }", html: '<div class="loader"><span></span><span></span><span></span><span></span></div>' },
  pulse: { css: ".loader { width: 48px; height: 48px; border-radius: 50%; background: {c}; animation: pulse 1.2s infinite ease-out; }\n@keyframes pulse { from { transform: scale(.2); opacity: 1 } to { transform: scale(1.2); opacity: 0 } }", html: '<div class="loader"></div>' },
  ring: { css: ".loader { width: 52px; height: 52px; border-radius: 50%; background: conic-gradient({c} 0 25%, {c2} 0); -webkit-mask: radial-gradient(farthest-side, #0000 calc(100% - 7px), #000 0); mask: radial-gradient(farthest-side, #0000 calc(100% - 7px), #000 0); animation: spin 1s linear infinite; }\n@keyframes spin { to { transform: rotate(360deg) } }", html: '<div class="loader"></div>' },
  skeleton: { css: ".loader { width: 240px; height: 16px; border-radius: 8px; background: linear-gradient(90deg, {c2} 25%, {c} 50%, {c2} 75%); background-size: 200% 100%; animation: shimmer 1.4s infinite; }\n@keyframes shimmer { from { background-position: 200% 0 } to { background-position: -200% 0 } }", html: '<div class="loader"></div>' },
};

// SVG optimiser: safe, text-level clean-up.
const SVG_SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>\n<!-- Generator: Sketch 99 -->\n<svg width="24px" height="24px" viewBox="0 0 24 24" version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:sketch="http://www.bohemiancoding.com/sketch/ns">\n  <title>check</title>\n  <desc>Created with Sketch.</desc>\n  <g id="Page-1" stroke="none" fill="none">\n    <g>\n      <path d="M4.000000,12.500000 L9.250000,17.750000 L20.000000,6.000000" stroke="#16A34A" stroke-width="2.500000"/>\n    </g>\n  </g>\n</svg>`;
type SvgOpts = { keepTitle?: boolean; keepIds?: boolean; noSize?: boolean; shortHex?: boolean; pretty?: boolean };
function optimizeSvg(src: string, precision: number, op: SvgOpts = {}) {
  const doc = new DOMParser().parseFromString(src, "image/svg+xml");
  const bad = xmlProblem(doc, src, "SVG");
  if (bad) throw new Error(bad);
  const root = doc.documentElement;
  // A precision setting refers to drawing coordinates, not words, IDs, URLs,
  // accessible descriptions, or arbitrary CSS. Work on known attributes only.
  const geometry = new Set("d points viewBox x y x1 x2 y1 y2 cx cy r rx ry width height dx dy transform gradientTransform patternTransform stroke-width stroke-dasharray stroke-dashoffset textLength startOffset refX refY markerWidth markerHeight".split(" "));
  const paints = new Set(["fill", "stroke", "color", "stop-color", "flood-color", "lighting-color"]);
  const editorPrefix = /^(sodipodi|inkscape|sketch|serif|figma)$/;
  const keepSpace = (el: Element) => {
    for (let p: Element | null = el; p; p = p.parentElement) {
      if (p.getAttribute("xml:space") === "preserve" || /^(text|tspan|textPath|style|script|title|desc|foreignObject)$/i.test(p.localName)) return true;
    }
    return false;
  };
  const all = [root, ...root.querySelectorAll("*")];
  // Dropping an apparently auto-generated ID must not break references from
  // href, paint URLs, ARIA, CSS, or other attributes. Be conservative.
  const mentions = all.flatMap((el) => [...el.attributes].filter((a) => a.name !== "id").map((a) => a.value));
  mentions.push(root.textContent ?? "");
  for (const el of all) {
    // Foreign content may contain independent HTML/XML text, styling, and
    // metadata. Leave every descendant untouched, even its title or attributes.
    if (el.parentElement?.closest("foreignObject")) continue;
    if (el !== root && editorPrefix.test(el.prefix ?? "")) { el.remove(); continue; }
    if (el.namespaceURI !== root.namespaceURI) continue;
    if (el !== root && (el.localName === "metadata" ||
      (!op.keepTitle && (el.localName === "title" || el.localName === "desc")))) { el.remove(); continue; }
    for (const at of [...el.attributes]) {
      const name = at.name, value = at.value;
      if (editorPrefix.test(at.prefix ?? "") || name === "data-name" || name === "version" || name === "enable-background") {
        el.removeAttributeNode(at); continue;
      }
      if (name === "id" && !op.keepIds && /^(path|g|rect|layer|svg|circle|Layer)[-_]?\d*$/.test(value) &&
        !mentions.some((m) => m.includes(value))) { el.removeAttributeNode(at); continue; }
      if (paintIsHex(name, value) && op.shortHex) {
        at.value = value.toLowerCase().replace(/^#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3$/, "#$1$2$3");
      } else if (!at.namespaceURI && geometry.has(name) && !/[()]/.test(value.replace(/(?:matrix|translate|scale|rotate|skewX|skewY)\([^)]*\)/g, ""))) {
        at.value = value.replace(/-?(?:\d+\.\d*|\.\d+)(?:e[+-]?\d+)?/gi, (m) => {
          const v = +(+m).toFixed(precision);
          return String(v).replace(/^0\./, ".").replace(/^-0\./, "-.");
        });
      }
    }
  }
  function paintIsHex(name: string, value: string) { return paints.has(name) && /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value); }
  if (op.noSize && root.hasAttribute("viewBox")) { root.removeAttribute("width"); root.removeAttribute("height"); }
  // Preserve mixed text and xml:space. Indent only structural, element-only
  // groups, otherwise whitespace changes can alter visible glyphs or labels.
  function tidy(el: Element, depth: number) {
    const preserve = keepSpace(el);
    if (!preserve) for (const child of [...el.childNodes]) if (child.nodeType === 8) child.remove();
    for (const child of [...el.children]) tidy(child, depth + 1);
    if (preserve || [...el.childNodes].some((n) => n.nodeType === 3 && !!n.textContent?.trim() || n.nodeType === 4)) return;
    if (!el.children.length) return;
    for (const child of [...el.childNodes]) if (child.nodeType === 3 && !child.textContent?.trim()) child.remove();
    if (op.pretty) {
      for (const child of [...el.children]) el.insertBefore(doc.createTextNode("\n" + "  ".repeat(depth + 1)), child);
      el.appendChild(doc.createTextNode("\n" + "  ".repeat(depth)));
    }
  }
  tidy(root, 0);
  return new XMLSerializer().serializeToString(root).trim();
}

function sfntInfo(buf: ArrayBuffer) {
  const dv = new DataView(buf);
  const sig = dv.getUint32(0);
  if (sig === 0x774f4632) throw new Error(km("WOFF2 is compressed with Brotli; convert it to TTF or WOFF first, or use the preview only."));
  const isWoff = sig === 0x774f4646;
  const numTables = dv.getUint16(isWoff ? 12 : 4);
  const tables: Record<string, { off: number; len: number; comp: number }> = {};
  for (let i = 0; i < numTables; i++) {
    const o = isWoff ? 44 + i * 20 : 12 + i * 16;
    const tag = String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
    if (isWoff) tables[tag] = { off: dv.getUint32(o + 4), comp: dv.getUint32(o + 8), len: dv.getUint32(o + 12) };
    else tables[tag] = { off: dv.getUint32(o + 8), len: dv.getUint32(o + 12), comp: dv.getUint32(o + 12) };
  }
  return { tables, isWoff, flavor: isWoff ? "WOFF" : sig === 0x4f54544f ? "OpenType (CFF)" : sig === 0x74727565 || sig === 0x00010000 ? "TrueType" : km("Unknown") };
}

async function tableBytes(buf: ArrayBuffer, t: { off: number; len: number; comp: number }, woff: boolean) {
  const raw = new Uint8Array(buf, t.off, t.comp);
  if (!woff || t.comp === t.len) return new DataView(raw.slice().buffer);
  const { unzlibSync } = await import("fflate");
  return new DataView(unzlibSync(raw).buffer);
}

async function fontInfo(buf: ArrayBuffer) {
  const { tables, isWoff, flavor } = sfntInfo(buf);
  const out: [string, string | number][] = [[km("Format"), flavor], [km("Tables"), Object.keys(tables).length]];
  const names: Record<number, string> = {};
  if (tables.name) {
    const dv = await tableBytes(buf, tables.name, isWoff);
    const count = dv.getUint16(2), strOff = dv.getUint16(4);
    for (let i = 0; i < count; i++) {
      const o = 6 + i * 12, platform = dv.getUint16(o), enc = dv.getUint16(o + 2), lang = dv.getUint16(o + 4), id = dv.getUint16(o + 6), len = dv.getUint16(o + 8), off = dv.getUint16(o + 10);
      if (names[id] && !(platform === 3 && lang === 0x409)) continue;
      let s = "";
      if (platform === 3 || platform === 0) { for (let j = 0; j < len; j += 2) s += String.fromCharCode(dv.getUint16(strOff + off + j)); }
      else if (platform === 1 && enc === 0) { for (let j = 0; j < len; j++) s += String.fromCharCode(dv.getUint8(strOff + off + j)); }
      if (s) names[id] = s;
    }
  }
  const NAMES: Record<number, string> = { 1: km("Family"), 2: km("Subfamily"), 4: km("Full name"), 5: km("Version"), 6: km("PostScript name"), 0: km("Copyright"), 7: km("Trademark"), 8: km("Manufacturer"), 9: km("Designer"), 11: km("Vendor URL"), 12: km("Designer URL"), 13: km("Licence"), 14: km("Licence URL"), 16: km("Typographic family"), 17: km("Typographic subfamily") };
  for (const [id, label] of Object.entries(NAMES)) if (names[+id]) out.push([label, names[+id].slice(0, 300)]);
  if (tables.maxp) out.push([km("Glyphs"), (await tableBytes(buf, tables.maxp, isWoff)).getUint16(4)]);
  if (tables["OS/2"]) { const dv = await tableBytes(buf, tables["OS/2"], isWoff); out.push([km("Weight class"), dv.getUint16(4)], [km("Width class"), dv.getUint16(6)]); const fsType = dv.getUint16(8); out.push([km("Embedding"), fsType === 0 ? km("Installable") : fsType & 2 ? km("Restricted") : fsType & 4 ? km("Preview and print") : fsType & 8 ? km("Editable") : km("Installable")]); }
  if (tables.head) out.push([km("Units per em"), (await tableBytes(buf, tables.head, isWoff)).getUint16(18)]);
  out.push([km("Variable"), tables.fvar ? km("Yes") : km("No")], [km("Colour glyphs"), tables.COLR || tables.CBDT || tables.sbix || tables["SVG "] ? km("Yes") : km("No")], [km("Kerning"), tables.kern || tables.GPOS ? km("Yes") : km("No")], [km("OpenType layout"), [tables.GSUB && "GSUB", tables.GPOS && "GPOS"].filter(Boolean).join(", ") || km("None")]);
  return { out, family: names[16] || names[1] || "Font" };
}

const BEZ: [string, string][] = [["0.25,0.1,0.25,1", "ease"], ["0.42,0,1,1", "ease-in"], ["0,0,0.58,1", "ease-out"], ["0.42,0,0.58,1", "ease-in-out"], ["0.34,1.56,0.64,1", "Back out"], ["0.22,1,0.36,1", "Quint out"], ["0.65,0,0.35,1", "Cubic in-out"], ["0.68,-0.6,0.32,1.6", "Back in-out"], ["custom", "Custom"]];

const glassOpts: Opt[] = [rg("blur", "Blur", 14, 0, 40, 1, "px"), rg("alpha", "Transparency", 0.25, 0, 1, 0.01), col("color", "Tint", "#ffffff"), rg("radius", "Radius", 24, 0, 60, 1, "px"), rg("border", "Border opacity", 0.35, 0, 1, 0.01), tog("shadow", "Shadow", true)];

// The Color Converter: one colour in every format, or a list (one per line) in the format asked for.
const COLOR_TO: [string, string][] = [["all", "Every format"], ["hex", "HEX"], ["rgb", "RGB"], ["hsl", "HSL"], ["hwb", "HWB"], ["oklch", "OKLCH"], ["lab", "Lab"], ["lch", "LCH"], ["cmyk", "CMYK"]];
const legacy = (c: RGB) => [`rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`, `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${+c.a.toFixed(2)})`];
function colorConvert(text: string, to: string): Out {
  const list = lines(text).map((l) => l.trim()).filter(Boolean);
  if (list.length <= 1 && to === "all") { const c = parseColor(text); return c ? colorOut(c) : { error: km("That isn't a colour I can read. Try #7c5cff, rgb(124 92 255), hsl(250 100% 68%), oklch(…) or a name like teal.") }; }
  const pick = (c: RGB, label: string) => formats(c).find(([k]) => k === label)?.[1] ?? "—";
  if (to === "hex") return { table: { head: [km("Input"), "HEX", km("HEX (no alpha)")], rows: list.map((l) => { const c = parseColor(l); return [l, c ? hex(c) : "—", c ? hex(c, false) : "—"]; }) } };
  if (to === "rgb") return { table: { head: [km("Input"), "RGB", "RGBA", "CSS"], rows: list.map((l) => { const c = parseColor(l); return c ? [l, ...legacy(c), pick(c, "RGB")] : [l, "—", "—", "—"]; }) } };
  if (to === "all") return { table: { head: [km("Input"), "HEX", "RGB", "HSL", "OKLCH"], rows: list.map((l) => { const c = parseColor(l); return c ? [l, hex(c), pick(c, "RGB"), pick(c, "HSL"), pick(c, "OKLCH")] : [l, "—", "—", "—", "—"]; }) } };
  const label = COLOR_TO.find(([k]) => k === to)![1];
  return { table: { head: [km("Input"), label], rows: list.map((l) => { const c = parseColor(l); return [l, c ? pick(c, label) : "—"]; }) } };
}

// Drop a screenshot: read its text boxes on this device, check each line's colours, mark the failures on the picture.
async function screenshotAudit(url: string, largeFrom: number, showPass: boolean, progress: (p: number) => void, signal?: AbortSignal): Promise<Out> {
  const [{ engine, readPage }, { grayOf }, { audit }] = await Promise.all([import("@/lib/pdf/ocr"), import("@/lib/pdf/ocrprep"), import("./lib/contrastaudit")]);
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const W = bmp.width, H = bmp.height, px = W * H, k = px < 4e6 ? 2 : Math.min(1, Math.sqrt(25e6 / px));
  const ocr = new OffscreenCanvas(Math.max(1, Math.round(W * k)), Math.max(1, Math.round(H * k))), og = ocr.getContext("2d")!;
  og.fillStyle = "#fff"; og.fillRect(0, 0, ocr.width, ocr.height); og.drawImage(bmp, 0, 0, ocr.width, ocr.height);
  progress(0.1);
  const eng = await engine.create("eng", 1, signal);
  let found: { text: string; box: { x: number; y: number; w: number; h: number } }[] = [];
  try {
    const { words } = await readPage(eng.recognise, grayOf(og.getImageData(0, 0, ocr.width, ocr.height)));
    const byLine = new Map<number, typeof words>();
    for (const w of words) byLine.set(w.line, [...(byLine.get(w.line) ?? []), w]);
    found = [...byLine.values()].map((ws) => {
      const pts = ws.flatMap((w) => w.corners), x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
      return { text: ws.map((w) => w.text).join(" "), box: { x: x0 / k, y: y0 / k, w: (x1 - x0) / k, h: (y1 - y0) / k } };
    }).filter((l) => /[\p{L}\p{N}]/u.test(l.text));
  } finally { await eng.stop(); }
  progress(0.8);
  const c = new OffscreenCanvas(W, H), g = c.getContext("2d")!;
  g.drawImage(bmp, 0, 0);
  const res = audit(g.getImageData(0, 0, W, H), found, largeFrom);
  const bad = res.filter((r) => !r.pass), lw = Math.max(2, Math.round(Math.min(W, H) / 300));
  g.font = `600 ${Math.max(11, Math.round(lw * 5))}px system-ui, sans-serif`; g.textBaseline = "bottom";
  for (const r of res) {
    if (r.pass && !showPass) continue;
    const col = r.pass ? "#1a9a4a" : "#e5222b", b = r.box;
    g.lineWidth = lw; g.strokeStyle = col; g.strokeRect(b.x - lw, b.y - lw, b.w + lw * 2, b.h + lw * 2);
    const label = `${fmt(r.ratio, 1)}:1`, tw = g.measureText(label).width + 8, ty = b.y - lw > 18 ? b.y - lw : b.y + b.h + lw + 18;
    g.fillStyle = col; g.fillRect(b.x - lw, ty - 18, tw, 18); g.fillStyle = "#fff"; g.fillText(label, b.x - lw + 4, ty - 2);
  }
  const image = await c.convertToBlob({ type: "image/png" });
  progress(1);
  if (!res.length) return { error: km("No text found in this picture. Try a larger or sharper screenshot.") };
  return { parts: [
    { stats: [[km("Lines checked"), fmt(res.length)], [km("Low contrast"), fmt(bad.length)], [km("Passing"), fmt(res.length - bad.length)], [km("Lowest ratio"), `${fmt(Math.min(...res.map((r) => r.ratio)), 2)}:1`]], note: km("Text and background colours are measured from the pixels, so gradients, photos and anti-aliasing can shift a ratio a little. Red boxes need 4.5:1 for normal text, 3:1 for large text.") },
    { image, name: "contrast-audit.png" },
    ...(bad.length ? [{ table: { head: [km("Text"), km("Text colour"), km("Background"), km("Ratio"), km("Needs"), km("Passing colour")], rows: bad.sort((a, b) => a.ratio - b.ratio).map((r) => [r.text.slice(0, 80), r.fg, r.bg, `${fmt(r.ratio, 2)}:1`, `${r.need}:1`, r.fix || "—"]) } }] : []),
  ] };
}

export const DESIGN_TOOLS: KitTool[] = [
  d({ slug: "color-converter", name: "Color Converter", desc: "HEX, RGB, HSL, HWB, OKLCH, Lab, CMYK and more, from any CSS colour; one colour or a list", featured: true, input: "text", sample: "#7c5cff", keywords: "hex to rgb rgb to hex hsl oklch cmyk colour color code convert", opts: [sel("to", "Convert to", COLOR_TO, "all")], run: ({ text, o }) => colorConvert(text, String(o.to ?? "all")) }),
  d({ slug: "color-picker", name: "Color Picker", desc: "Pick a colour and get every format", opts: [col("c", "Colour", "#16a34a"), rg("a", "Alpha", 1, 0, 1, 0.01)], run: ({ o }) => colorOut({ ...C(o.c), a: +o.a }) }),
  d({ slug: "image-color-picker", name: "Image Color Picker", desc: "Click any pixel of an image to get its colour", custom: "color" }),
  d({ slug: "contrast-checker", name: "Contrast Checker", desc: "WCAG 2.2 and APCA contrast, with a fix that passes", featured: true, opts: [tx("fg", "Text", "#8a8aa3"), tx("bg", "Background", "#ffffff"), own(sel("target", "Fix to reach", [["4.5", "AA normal text (4.5:1)"], ["3", "AA large text (3:1)"], ["7", "AAA normal text (7:1)"]]), { kind: "number", min: 1, max: 21, step: "any", default: "5" }),
    { ...pic("shot", "Or drop a screenshot to check all its text", 12 * 1024 * 1024), group: "Screenshot audit" },
    { ...nm("large", "Count a line as large text from", 36, 12, 200, 1, "px tall"), group: "Screenshot audit" },
    { ...tog("showPass", "Also mark lines that pass", false), group: "Screenshot audit" },
  ], run: async ({ o, progress, signal }) => {
    if (String(o.shot ?? "")) return screenshotAudit(String(o.shot), +o.large || 36, !!o.showPass, progress, signal);
    const fg = parseColor(String(o.fg)), inputBg = parseColor(String(o.bg));
    if (!fg || !inputBg) return { error: km("Enter two colours.") };
    // Use a named opaque backdrop so the numbers, preview and copied CSS agree in every theme.
    const bg = inputBg.a < 1 ? C(hex(flatten(inputBg, C("#fff")))) : inputBg;
    const r = wcag(fg, bg), lc = apca(fg, bg), ok = (x: boolean) => (x ? km("Pass ✓") : km("Fail ✗"));
    const fix = r < +o.target ? fixContrast(fg, bg, +o.target) : null;
    const prev = (f: string) => `<div style="padding:26px 30px;border-radius:20px;background:${hex(bg)};color:${f};max-width:420px"><div style="font:700 28px/1.2 system-ui">Large heading text</div><p style="font:16px/1.5 system-ui;margin:8px 0 0">Body text at 16px. The quick brown fox jumps over the lazy dog.</p><p style="font:12px/1.5 system-ui;margin:6px 0 0;opacity:1">Small print at 12px.</p></div>`;
    return { parts: [
      { stats: [[km("Ratio"), `${fmt(r, 2)}:1`], ...(inputBg.a < 1 ? [[km("On white"), hex(bg)] as [string, string]] : []), [km("AA normal"), ok(r >= 4.5)], [km("AA large"), ok(r >= 3)], [km("AAA normal"), ok(r >= 7)], [km("AAA large"), ok(r >= 4.5)], [km("UI parts (1.4.11)"), ok(r >= 3)], ["APCA Lc", fmt(lc, 1)], [km("APCA body text"), Math.abs(lc) >= 75 ? km("Good ✓") : Math.abs(lc) >= 60 ? km("Fluent text only") : Math.abs(lc) >= 45 ? km("Large text only") : km("Too low ✗")]] },
      { css: `color: ${hex(fg)};\nbackground: ${hex(bg)};${fix ? `\n\n/* Passing alternative (${fmt(wcag(fix, bg), 2)}:1) */\ncolor: ${hex(fix)};` : ""}`, preview: "display:grid;gap:14px", inner: prev(hex(fg)) + (fix ? `<div style="font:600 12px system-ui;text-align:center;color:var(--muted)">${km("Closest passing colour: {colour}", { colour: hex(fix) })}</div>` + prev(hex(fix)) : "") },
    ] };
  } }),
  d({ slug: "palette-generator", name: "Color Palette Generator", desc: "Harmonies from one colour: complementary, triadic, analogous and more", featured: true, opts: [col("c", "Base colour", "#2563eb"), sel("h", "Harmony", Object.keys(harmonies).map((k) => [k, k[0].toUpperCase() + k.slice(1)] as [string, string])), tog("shades", "Add light and dark of each")], run: ({ o }) => {
    const base = C(o.c);
    let list = harmonies[String(o.h)].map((deg) => hex(rotate(base, deg), false));
    if (o.shades) list = list.flatMap((h0) => { const { L, C: c, h } = rgbToOklch(C(h0)); return [hex(oklchToRgb(Math.min(0.95, L + 0.2), c * 0.6, h), false), h0, hex(oklchToRgb(Math.max(0.2, L - 0.2), c, h), false)]; });
    return { parts: [{ swatches: list }, { text: cssVars("palette", list), name: "palette.css" }] };
  } }),
  d({ slug: "shades-generator", name: "Tints and Shades Generator", desc: "A 50–950 scale from one colour, like Tailwind's, with contrast for each step, in CSS, SCSS, Tailwind or JSON", opts: [col("c", "Colour", "#7c3aed"), tx("name", "Name", "brand"), sel("as", "Code", [["both", "CSS variables and Tailwind"], ["scss", "SCSS variables"], ["json", "JSON / design tokens"]])], run: ({ o }) => {
    const list = scale(C(o.c)).map((x) => hex(x, false)), nm0 = String(o.name).trim().replace(/\s+/g, "-") || "brand";
    return { parts: [{ swatches: list }, { table: { head: [km("Step"), km("Hex"), "OKLCH", km("On white")], rows: list.map((h0, i) => { const k = rgbToOklch(C(h0)); return [SCALE_STEPS[i], h0, `oklch(${(k.L * 100).toFixed(1)}% ${k.C.toFixed(3)} ${k.h.toFixed(1)})`, `${fmt(wcag(C(h0), C("#fff")), 2)}:1`]; }) } }, ...(o.as === "scss" ? [{ text: list.map((h0, i) => "$" + `${nm0}-${SCALE_STEPS[i]}: ${h0};`).join("\n"), name: `_${nm0}.scss` } as Out] : o.as === "json" ? [{ text: JSON.stringify({ [nm0]: Object.fromEntries(list.map((h0, i) => [SCALE_STEPS[i], { $value: h0, $type: "color" }])) }, null, 2), lang: "json", name: `${nm0}.tokens.json` } as Out] : [{ text: cssVars(nm0, list, SCALE_STEPS), name: `${nm0}.css` } as Out]), { text: `// tailwind.config.js → theme.extend.colors\n${nm0}: {\n${list.map((h0, i) => `  ${SCALE_STEPS[i]}: "${h0}",`).join("\n")}\n}`, name: "tailwind-colors.js" }] };
  } }),
  d({ slug: "color-mixer", name: "Color Mixer", desc: "Blend two colours in steps, in OKLab, linear or plain sRGB", opts: [col("a", "First", "#ef4444"), col("b", "Second", "#3b82f6"), nm("steps", "Steps", 7, 2, 21), sel("space", "Blend in", [["oklab", "OKLab (even)"], ["linear", "Linear light"], ["srgb", "sRGB (like CSS default)"]])], run: ({ o }) => { const n = Math.max(2, +o.steps); const list = Array.from({ length: n }, (_, i) => hex(mix(C(o.a), C(o.b), i / (n - 1), o.space as "oklab"), false)); return { parts: [{ swatches: list }, { text: `/* Or let the browser mix: */\ncolor: color-mix(in ${o.space === "srgb" ? "srgb" : o.space === "linear" ? "srgb-linear" : "oklab"}, ${o.a} 50%, ${o.b});\n\n${cssVars("mix", list)}` }] }; } }),
  d({ slug: "color-blindness-simulator", name: "Color Blindness Simulator", desc: "See a palette as people with each kind of colour blindness do", input: "text", sample: "#e11d48\n#16a34a\n#2563eb\n#f59e0b\n#7c3aed", opts: [rg("sev", "Severity", 1, 0.1, 1, 0.05)], run: ({ text, o }) => {
    const list = lines(text).map((s) => s.trim()).filter(Boolean).map((s) => parseColor(s)).filter((c): c is RGB => !!c);
    if (!list.length) return { error: km("Enter colours, one per line.") };
    const rowsHtml = [[km("Normal vision"), list], ...CVD_TYPES.map((t) => [t[0].toUpperCase() + t.slice(1), list.map((c) => simulate(c, t, +o.sev))] as const)].map(([label, cs]) => `<div style="display:grid;gap:6px"><div style="font:600 12px system-ui;color:#777">${label}</div>${row((cs as RGB[]).map((c) => tile(hex(c, false))).join(""), 6)}</div>`).join("");
    return { parts: [{ css: "/* Protanopia ≈1% of men, deuteranopia ≈1%, deuteranomaly ≈5%; tritanopia and achromatopsia are rare. */", preview: "display:grid;gap:16px", inner: rowsHtml }] };
  } }),
  d({ slug: "palette-from-image", name: "Palette from Image", desc: "The main colours of a photo as swatches, with their share, in CSS, SCSS, Tailwind or JSON", input: "file", accept: "image/*", opts: [nm("k", "Colours", 6, 2, 16), sel("sort", "Order", [["share", "Most used first"], ["hue", "By hue (rainbow)"], ["light", "Light to dark"]]), tog("skip", "Skip near-white and near-black (backgrounds)"), sel("as", "Code", [["css", "CSS variables"], ["scss", "SCSS variables"], ["tailwind", "Tailwind colours"], ["json", "JSON"], ["hex", "Plain HEX list"]]), tx("name", "Name", "image")], run: async ({ files, o }) => {
    const { decode } = await import("./lib/img");
    const bmp = await decode(files[0]);
    const s = Math.min(1, 160 / Math.max(bmp.width, bmp.height));
    const cv = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * s)), Math.max(1, Math.round(bmp.height * s)));
    const g = cv.getContext("2d")!; g.drawImage(bmp, 0, 0, cv.width, cv.height);
    const px0 = g.getImageData(0, 0, cv.width, cv.height).data, pts: number[][] = [];
    for (let i = 0; i < px0.length; i += 4) { if (px0[i + 3] <= 128) continue; const l = 0.2126 * px0[i] + 0.7152 * px0[i + 1] + 0.0722 * px0[i + 2]; if (o.skip && (l > 242 || l < 14)) continue; pts.push([px0[i], px0[i + 1], px0[i + 2]]); }
    if (!pts.length) return { error: o.skip ? km("Only near-white or near-black pixels: turn off “Skip near-white and near-black”.") : km("The picture is fully transparent.") };
    const k = Math.min(+o.k, pts.length);
    seed(7);
    let cent = Array.from({ length: k }, (_, i) => pts[Math.floor((i + 0.5) * pts.length / k)].slice());
    const asg = new Int32Array(pts.length);
    for (let it = 0; it < 14; it++) {
      pts.forEach((p, i) => { let b = 0, bd = Infinity; cent.forEach((c, j) => { const dd = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (dd < bd) { bd = dd; b = j; } }); asg[i] = b; });
      const sum = cent.map(() => [0, 0, 0, 0]);
      pts.forEach((p, i) => { const s0 = sum[asg[i]]; s0[0] += p[0]; s0[1] += p[1]; s0[2] += p[2]; s0[3]++; });
      cent = sum.map((s0, j) => (s0[3] ? [s0[0] / s0[3], s0[1] / s0[3], s0[2] / s0[3]] : cent[j]));
    }
    const counts = cent.map((_, j) => asg.filter((a) => a === j).length);
    const order = cent.map((c, j) => ({ c, n: counts[j] })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
    const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    if (o.sort === "hue") order.sort((a, b) => rgbToHsl({ r: a.c[0], g: a.c[1], b: a.c[2], a: 1 }).h - rgbToHsl({ r: b.c[0], g: b.c[1], b: b.c[2], a: 1 }).h);
    else if (o.sort === "light") order.sort((a, b) => lum(b.c) - lum(a.c));
    const list = order.map(({ c }) => hex({ r: c[0], g: c[1], b: c[2], a: 1 }, false)), nm0 = String(o.name).trim().replace(/\s+/g, "-") || "image";
    const code = o.as === "scss" ? list.map((h0, i) => "$" + `${nm0}-${i + 1}: ${h0};`).join("\n")
      : o.as === "tailwind" ? `// tailwind.config.js → theme.extend.colors\n${nm0}: {\n${list.map((h0, i) => `  ${(i + 1) * 100}: "${h0}",`).join("\n")}\n}`
      : o.as === "json" ? JSON.stringify(Object.fromEntries(list.map((h0, i) => [`${nm0}-${i + 1}`, h0])), null, 2)
      : o.as === "hex" ? list.join("\n") : cssVars(nm0, list);
    return { parts: [{ swatches: list }, { table: { head: [km("Colour"), km("Share"), "RGB"], rows: order.map(({ n, c }, i) => [list[i], `${fmt((n / pts.length) * 100, 1)}%`, `rgb(${c.map(Math.round).join(" ")})`]) } }, { text: code, lang: o.as === "json" ? "json" : o.as === "hex" ? undefined : o.as === "tailwind" ? "javascript" : "css" }] };
  } }),
  d({ slug: "gradient-generator", name: "CSS Gradient Generator", desc: "Linear, radial and conic gradients with any number of stops", featured: true, opts: [sel("type", "Type", ["linear", "radial", "conic"]), { ...rg("angle", "Angle", 135, 0, 360, 1, "°"), when: { key: "type", is: ["linear", "conic"] } }, col("c1", "Colour 1", "#ff7eb3"), col("c2", "Colour 2", "#7afcff"), col("c3", "Colour 3", "#feffb7"), tog("use3", "Use colour 3", false), col("c4", "Colour 4", "#58e2c2"), tog("use4", "Use colour 4", false), ta("more", "More stops, one a line: a colour and an optional position (e.g. #ffd166 70%)", "", 3), { ...sel("shape", "Radial shape", [["circle", "Circle"], ["ellipse", "Ellipse"]]), when: { key: "type", is: ["radial"] } }, { ...sel("at", "Centre (radial and conic)", [["center", "Centre"], ["top", "Top"], ["bottom", "Bottom"], ["left", "Left"], ["right", "Right"], ["top left", "Top left"], ["top right", "Top right"], ["bottom left", "Bottom left"], ["bottom right", "Bottom right"]]), when: { key: "type", is: ["radial", "conic"] } }, sel("interp", "Interpolation", [["", "sRGB (classic)"], ["in oklab", "OKLab (no grey middle)"], ["in oklch", "OKLCH (vivid)"]])], run: ({ o }) => {
    // Extra stops: a colour (hex, a name or a colour function) and an optional position in % or px.
    const more = String(o.more ?? "").split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^(#[0-9a-f]{3,8}|[a-z]+|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([-\w\s.,%/+]*\))(?:\s+(-?\d+(?:\.\d+)?(?:%|px|deg|grad|rad|turn)))?(?:\s+(-?\d+(?:\.\d+)?(?:%|px|deg|grad|rad|turn)))?$/i);
      const conic = o.type === "conic";
      const validPosition = (position?: string) => !position || position.endsWith("%") || (conic ? /(?:deg|grad|rad|turn)$/i.test(position) : /px$/i.test(position));
      if (!m || ![m[2], m[3]].every(validPosition)) throw new Error(km("\"{line}\" isn't a colour with an optional position, like #ffd166 70%", { line: l }));
      return [m[1], m[2], m[3]].filter(Boolean).join(" ");
    });
    const stops = [o.c1, o.c2, o.use3 && o.c3, o.use4 && o.c4, ...more].filter(Boolean).join(", ");
    const at = String(o.at || "center");
    const head = o.type === "linear" ? `${o.angle}deg` : o.type === "radial" ? `${o.shape === "ellipse" ? "ellipse" : "circle"} at ${at}` : `from ${o.angle}deg${at === "center" ? "" : ` at ${at}`}`;
    const g = `${o.type}-gradient(${[head + (o.interp ? ` ${o.interp}` : ""), stops].join(", ")})`;
    return { css: `background: ${o.interp ? `${o.type}-gradient(${head}, ${stops}); /* fallback */\nbackground: ${g}` : g};`, preview: `width:340px;height:220px;border-radius:24px;background:${g}` };
  } }),
  d({ slug: "mesh-gradient", name: "Mesh Gradient Generator", desc: "Soft multi-colour mesh backgrounds in pure CSS", live: false, opts: [col("bg", "Base", "#ffecd2"), col("c1", "Colour 1", "#ff9a9e"), col("c2", "Colour 2", "#a18cd1"), col("c3", "Colour 3", "#84fab0"), col("c4", "Colour 4", "#8fd3f4"), nm("seed", "Shuffle", 3, 1, 9999)], run: ({ o }) => {
    seed(+o.seed);
    const layers = [o.c1, o.c2, o.c3, o.c4].map((c) => `radial-gradient(at ${Math.round(rnd() * 100)}% ${Math.round(rnd() * 100)}%, ${c} 0px, transparent ${50 + Math.round(rnd() * 20)}%)`);
    return { css: `background-color: ${o.bg};\nbackground-image:\n  ${layers.join(",\n  ")};`, preview: `width:360px;height:240px;border-radius:24px;background-color:${o.bg};background-image:${layers.join(",")}` };
  } }),
  d({ slug: "box-shadow-generator", name: "Box Shadow Generator", desc: "Box shadows, including smooth layered ones", opts: [rg("x", "Offset X", 0, -60, 60, 1, "px"), rg("y", "Offset Y", 12, -60, 60, 1, "px"), rg("blur", "Blur", 32, 0, 120, 1, "px"), rg("spread", "Spread", -8, -40, 40, 1, "px"), col("color", "Colour", "#0f172a"), rg("op", "Opacity", 0.25, 0, 1, 0.01), nm("layers", "Layers (smooth)", 1, 1, 6), tog("inset", "Inset"), col("bg", "Box", "#ffffff")], run: ({ o }) => {
    const n = +o.layers;
    const sh = Array.from({ length: n }, (_, i) => { const f = n === 1 ? 1 : 2 ** (i + 1) / 2 ** n; return `${o.inset ? "inset " : ""}${px(+o.x * f)} ${px(+o.y * f)} ${px(+o.blur * f)} ${px(+o.spread * (n === 1 ? 1 : f))} ${rgba(String(o.color), n === 1 ? +o.op : +o.op / Math.sqrt(n))}`; }).join(",\n    ");
    return { css: `box-shadow: ${sh};`, preview: `width:220px;height:160px;border-radius:20px;background:${o.bg};box-shadow:${sh.replace(/\n\s*/g, " ")}` };
  } }),
  d({ slug: "text-shadow-generator", name: "Text Shadow Generator", desc: "Text shadows plus neon, 3D, outline and retro presets", opts: [sel("preset", "Style", [["custom", "Custom"], ["neon", "Neon glow"], ["3d", "3D extrude"], ["outline", "Outline"], ["retro", "Retro offset"], ["soft", "Soft lift"]]), tx("text", "Preview text", "AllKit"), rg("x", "Offset X", 2, -30, 30, 1, "px"), rg("y", "Offset Y", 3, -30, 30, 1, "px"), rg("blur", "Blur", 6, 0, 60, 1, "px"), col("color", "Shadow", "#7c3aed"), col("fg", "Text", "#111827"), col("bg", "Background", "#f8fafc")], run: ({ o }) => {
    const c = String(o.color);
    const sh = { custom: `${o.x}px ${o.y}px ${o.blur}px ${c}`, neon: `0 0 4px #fff, 0 0 10px #fff, 0 0 20px ${c}, 0 0 40px ${c}, 0 0 80px ${c}`, "3d": Array.from({ length: 6 }, (_, i) => `${i + 1}px ${i + 1}px 0 ${hex(mix(C(c), C("#000"), i * 0.08), false)}`).join(", "), outline: `-2px -2px 0 ${c}, 2px -2px 0 ${c}, -2px 2px 0 ${c}, 2px 2px 0 ${c}`, retro: `4px 4px 0 ${c}, 8px 8px 0 ${hex(rotate(C(c), 60), false)}`, soft: `0 1px 1px rgb(0 0 0 / .12), 0 4px 10px rgb(0 0 0 / .12)` }[String(o.preset) as "custom"];
    return { css: `text-shadow: ${sh};`, preview: `padding:34px 40px;border-radius:20px;background:${o.bg};color:${o.fg};font:800 56px/1 system-ui;text-shadow:${sh}`, inner: esc(String(o.text)) };
  } }),
  d({ slug: "border-radius-generator", name: "Border Radius Generator", desc: "Even, per-corner or organic blob corners", opts: [sel("mode", "Mode", [["all", "Same on all corners"], ["corners", "Per corner"], ["blob", "Organic (8 values)"]]), { ...rg("all", "Radius", 24, 0, 150, 1, "px"), when: { key: "mode", is: ["all"] } }, { ...rg("tl", "Top left", 30, 0, 100, 1, "%"), when: { key: "mode", is: ["corners", "blob"] } }, { ...rg("tr", "Top right", 70, 0, 100, 1, "%"), when: { key: "mode", is: ["corners", "blob"] } }, { ...rg("br", "Bottom right", 70, 0, 100, 1, "%"), when: { key: "mode", is: ["corners", "blob"] } }, { ...rg("bl", "Bottom left", 30, 0, 100, 1, "%"), when: { key: "mode", is: ["corners", "blob"] } }, { ...rg("tl2", "Top left (vertical)", 30, 0, 100, 1, "%"), when: { key: "mode", is: ["blob"] } }, { ...rg("tr2", "Top right (vertical)", 30, 0, 100, 1, "%"), when: { key: "mode", is: ["blob"] } }, { ...rg("br2", "Bottom right (vertical)", 70, 0, 100, 1, "%"), when: { key: "mode", is: ["blob"] } }, { ...rg("bl2", "Bottom left (vertical)", 70, 0, 100, 1, "%"), when: { key: "mode", is: ["blob"] } }, col("bg", "Colour", "#38bdf8")], run: ({ o }) => {
    const v = o.mode === "all" ? `${o.all}px` : o.mode === "corners" ? `${o.tl}% ${o.tr}% ${o.br}% ${o.bl}%` : `${o.tl}% ${o.tr}% ${o.br}% ${o.bl}% / ${o.tl2}% ${o.tr2}% ${o.br2}% ${o.bl2}%`;
    return { css: `border-radius: ${v};`, preview: `width:240px;height:240px;background:${o.bg};border-radius:${v}` };
  } }),
  d({ slug: "glassmorphism-generator", name: "Glassmorphism Generator", desc: "Frosted-glass cards with backdrop blur", opts: glassOpts, run: ({ o }) => {
    const css = `background: ${rgba(String(o.color), +o.alpha)};\nbackdrop-filter: blur(${o.blur}px) saturate(160%);\n-webkit-backdrop-filter: blur(${o.blur}px) saturate(160%);\nborder: 1px solid ${rgba(String(o.color), +o.border)};\nborder-radius: ${o.radius}px;${o.shadow ? "\nbox-shadow: 0 8px 32px rgb(0 0 0 / .18);" : ""}`;
    return { css, preview: `position:relative;width:380px;height:260px;border-radius:28px;${BG};display:grid;place-items:center;overflow:hidden`, inner: `<div style="position:absolute;width:140px;height:140px;border-radius:50%;background:#ff6b6b;top:20px;left:30px"></div><div style="position:absolute;width:110px;height:110px;border-radius:50%;background:#4dabf7;bottom:16px;right:40px"></div><div style="position:relative;width:250px;height:150px;padding:18px;font:600 15px system-ui;color:#111;${css.replace(/\n/g, "")}">Glass card</div>` };
  } }),
  d({ slug: "neumorphism-generator", name: "Neumorphism Generator", desc: "Soft UI: flat, pressed, concave and convex", opts: [col("bg", "Colour", "#e0e5ec"), rg("size", "Size", 200, 60, 300, 1, "px"), rg("radius", "Radius", 40, 0, 150, 1, "px"), rg("dist", "Distance", 18, 2, 50, 1, "px"), rg("int", "Intensity", 0.18, 0.02, 0.5, 0.01), rg("blur", "Blur", 36, 0, 100, 1, "px"), sel("shape", "Shape", ["flat", "concave", "convex", "pressed"])], run: ({ o }) => {
    const base = C(o.bg), { L, C: ch, h } = rgbToOklch(base), k = +o.int;
    const dark = hex(oklchToRgb(Math.max(0, L - k * 0.6), ch, h), false), light = hex(oklchToRgb(Math.min(1, L + k * 0.6), ch, h), false);
    const dd = +o.dist, sh = o.shape === "pressed" ? `inset ${dd}px ${dd}px ${o.blur}px ${dark}, inset -${dd}px -${dd}px ${o.blur}px ${light}` : `${dd}px ${dd}px ${o.blur}px ${dark}, -${dd}px -${dd}px ${o.blur}px ${light}`;
    const bgv = o.shape === "concave" ? `linear-gradient(145deg, ${dark}, ${light})` : o.shape === "convex" ? `linear-gradient(145deg, ${light}, ${dark})` : hex(base, false);
    const css = `border-radius: ${o.radius}px;\nbackground: ${bgv};\nbox-shadow: ${sh};`;
    return { css, preview: `padding:60px;border-radius:28px;background:${hex(base, false)}`, inner: `<div style="width:${o.size}px;height:${o.size}px;${css.replace(/\n/g, "")}"></div>` };
  } }),
  d({ slug: "neo-brutalism-generator", name: "Neo-Brutalism Generator", desc: "Bold borders and hard offset shadows for buttons and cards", opts: [tx("text", "Label", "Get started"), col("bg", "Fill", "#facc15"), col("ink", "Ink", "#111111"), rg("border", "Border", 3, 1, 8, 1, "px"), rg("off", "Shadow offset", 6, 0, 20, 1, "px"), rg("radius", "Radius", 10, 0, 40, 1, "px"), sel("font", "Font", [["system-ui", "System"], ["ui-monospace, monospace", "Mono"]])], run: ({ o }) => {
    const css = `.brutal {\n  background: ${o.bg};\n  color: ${o.ink};\n  border: ${o.border}px solid ${o.ink};\n  border-radius: ${o.radius}px;\n  box-shadow: ${o.off}px ${o.off}px 0 ${o.ink};\n  padding: 14px 26px;\n  font: 800 18px ${o.font};\n  transition: transform .12s, box-shadow .12s;\n}\n.brutal:hover { transform: translate(${+o.off / 2}px, ${+o.off / 2}px); box-shadow: ${+o.off / 2}px ${+o.off / 2}px 0 ${o.ink}; }\n.brutal:active { transform: translate(${o.off}px, ${o.off}px); box-shadow: none; }`;
    return { css, preview: "padding:40px;border-radius:24px;background:#fef9ef", inner: `<style>${css}</style><button class="brutal" type="button">${esc(String(o.text))}</button>` };
  } }),
  d({ slug: "button-generator", name: "CSS Button Generator", desc: "Design a button with hover state and copy the CSS", opts: [tx("text", "Label", "Download"), col("bg", "Background", "#4f46e5"), col("fg", "Text", "#ffffff"), rg("radius", "Radius", 12, 0, 40, 1, "px"), rg("py", "Padding Y", 12, 2, 30, 1, "px"), rg("px", "Padding X", 22, 4, 60, 1, "px"), rg("size", "Font size", 16, 10, 32, 1, "px"), own(sel("weight", "Weight", ["400", "500", "600", "700", "800"], "600"), { kind: "number", min: 1, max: 1000, default: "300" }), sel("style", "Style", [["solid", "Solid"], ["outline", "Outline"], ["soft", "Soft"], ["gradient", "Gradient"], ["pill", "Pill + shadow"]])], run: ({ o }) => {
    const bg = String(o.bg), fg = String(o.fg), dk = hex(oklchToRgb(Math.max(0, rgbToOklch(C(bg)).L - 0.08), rgbToOklch(C(bg)).C, rgbToOklch(C(bg)).h), false);
    const look = { solid: `background: ${bg};\n  color: ${fg};\n  border: 0;`, outline: `background: transparent;\n  color: ${bg};\n  border: 2px solid ${bg};`, soft: `background: ${rgba(bg, 0.14)};\n  color: ${bg};\n  border: 0;`, gradient: `background: linear-gradient(135deg, ${bg}, ${hex(rotate(C(bg), 50), false)});\n  color: ${fg};\n  border: 0;`, pill: `background: ${bg};\n  color: ${fg};\n  border: 0;\n  box-shadow: 0 8px 20px ${rgba(bg, 0.4)};` }[String(o.style) as "solid"];
    const hover = { solid: `background: ${dk};`, outline: `background: ${bg};\n  color: ${fg};`, soft: `background: ${rgba(bg, 0.22)};`, gradient: "filter: brightness(1.08);", pill: `transform: translateY(-2px);\n  box-shadow: 0 12px 26px ${rgba(bg, 0.45)};` }[String(o.style) as "solid"];
    const css = `.btn {\n  display: inline-flex;\n  align-items: center;\n  gap: 8px;\n  padding: ${o.py}px ${o.px}px;\n  font: ${o.weight} ${o.size}px/1 system-ui, sans-serif;\n  border-radius: ${o.style === "pill" ? 999 : o.radius}px;\n  ${look}\n  cursor: pointer;\n  transition: all .15s ease;\n}\n.btn:hover {\n  ${hover}\n}\n.btn:focus-visible {\n  outline: 3px solid ${rgba(bg, 0.45)};\n  outline-offset: 2px;\n}`;
    return { css, preview: "padding:40px;border-radius:24px;background:#fff", inner: `<style>${css.replace(/\.btn/g, ".kbtn")}</style><button class="kbtn" type="button">${esc(String(o.text))}</button>` };
  } }),
  d({ slug: "blob-generator", name: "SVG Blob Generator", desc: "Random organic blob shapes as SVG", live: false, opts: [nm("seed", "Shape", 42, 1, 99999), rg("points", "Complexity", 6, 3, 12), rg("contrast", "Randomness", 0.6, 0.1, 1, 0.05), col("fill", "Fill", "#8b5cf6"), tog("grad", "Gradient fill", true), col("fill2", "Second colour", "#ec4899")], run: ({ o }) => {
    seed(+o.seed);
    const path = blobPath(+o.points, +o.contrast, 400);
    const fill = o.grad ? "url(#g)" : String(o.fill);
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">${o.grad ? `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${o.fill}"/><stop offset="1" stop-color="${o.fill2}"/></linearGradient></defs>` : ""}<path d="${path}" fill="${fill}"/></svg>`, name: "blob.svg" };
  } }),
  d({ slug: "wave-generator", name: "SVG Wave Generator", desc: "Layered wave dividers for section edges", live: false, opts: [nm("seed", "Shape", 7, 1, 99999), rg("layers", "Layers", 3, 1, 5), rg("height", "Height", 0.5, 0.1, 1, 0.05), rg("points", "Waves", 5, 2, 12), col("c", "Colour", "#0ea5e9"), tog("flip", "Flip (top edge)")], run: ({ o }) => {
    seed(+o.seed);
    const W = 1440, H = 320, n = +o.layers, pts = +o.points;
    const paths = Array.from({ length: n }, (_, l) => {
      const base = H - (H * +o.height * (n - l)) / n, ys = Array.from({ length: pts + 1 }, () => base - rnd() * H * 0.25 * +o.height);
      let d0 = `M0,${ys[0].toFixed(1)}`;
      for (let i = 0; i < pts; i++) { const x0 = (i * W) / pts, x1 = ((i + 1) * W) / pts, xm = (x0 + x1) / 2; d0 += ` C${xm.toFixed(1)},${ys[i].toFixed(1)} ${xm.toFixed(1)},${ys[i + 1].toFixed(1)} ${x1.toFixed(1)},${ys[i + 1].toFixed(1)}`; }
      return `<path d="${d0} L${W},${H} L0,${H}Z" fill="${o.c}" fill-opacity="${n === 1 ? 1 : (0.35 + (0.65 * (l + 1)) / n).toFixed(2)}"/>`;
    }).join("");
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" width="100%" height="200"${o.flip ? ' style="transform:rotate(180deg)"' : ""}>${paths}</svg>`, name: "wave.svg" };
  } }),
  d({ slug: "noise-texture-generator", name: "Noise Texture Generator", desc: "Grain and noise overlays as SVG and CSS", opts: [rg("freq", "Grain size", 0.8, 0.05, 2, 0.05), rg("oct", "Detail", 3, 1, 6), rg("op", "Opacity", 0.35, 0.05, 1, 0.05), sel("type", "Type", [["fractalNoise", "Fine grain"], ["turbulence", "Turbulence"]]), col("bg", "Under colour", "#6366f1")], run: ({ o }) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><filter id="n"><feTurbulence type="${o.type}" baseFrequency="${o.freq}" numOctaves="${o.oct}" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#n)" opacity="${o.op}"/></svg>`;
    const uri = `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, "%27")}")`;
    return { parts: [{ css: `background-color: ${o.bg};\nbackground-image: ${uri};`, preview: `width:340px;height:220px;border-radius:24px;background-color:${o.bg};background-image:${uri}` }, { svg, name: "noise.svg" }] };
  } }),
  d({ slug: "css-pattern-generator", name: "CSS Pattern Generator", desc: "Stripes, dots, grids, checks and zigzags in pure CSS", opts: [sel("p", "Pattern", ["stripes", "diagonal", "dots", "grid", "checker", "zigzag", "cross", "triangles", "waves-dots"]), col("a", "Colour", "#6366f1"), col("b", "Background", "#eef2ff"), rg("s", "Size", 24, 6, 120, 1, "px")], run: ({ o }) => {
    const a = String(o.a), b = String(o.b), s = +o.s;
    const css = {
      stripes: `background: repeating-linear-gradient(90deg, ${a} 0 ${s / 2}px, ${b} ${s / 2}px ${s}px);`,
      diagonal: `background: repeating-linear-gradient(45deg, ${a} 0 ${s / 4}px, ${b} ${s / 4}px ${s / 2}px);`,
      dots: `background-color: ${b};\nbackground-image: radial-gradient(${a} ${Math.max(1, s / 8)}px, transparent ${Math.max(1, s / 8) + 0.5}px);\nbackground-size: ${s}px ${s}px;`,
      grid: `background-color: ${b};\nbackground-image: linear-gradient(${a} 1px, transparent 1px), linear-gradient(90deg, ${a} 1px, transparent 1px);\nbackground-size: ${s}px ${s}px;`,
      checker: `background: repeating-conic-gradient(${a} 0 25%, ${b} 0 50%) 0 0 / ${s}px ${s}px;`,
      zigzag: `background: linear-gradient(135deg, ${a} 25%, transparent 25%) -${s / 2}px 0 / ${s}px ${s}px, linear-gradient(225deg, ${a} 25%, transparent 25%) -${s / 2}px 0 / ${s}px ${s}px, linear-gradient(315deg, ${a} 25%, transparent 25%) 0 0 / ${s}px ${s}px, linear-gradient(45deg, ${a} 25%, ${b} 25%) 0 0 / ${s}px ${s}px;`,
      cross: `background-color: ${b};\nbackground-image: radial-gradient(circle, transparent 20%, ${b} 20%, ${b} 80%, transparent 80%), linear-gradient(${a} ${s / 12}px, transparent ${s / 12}px), linear-gradient(90deg, ${a} ${s / 12}px, transparent ${s / 12}px);\nbackground-size: ${s}px ${s}px;`,
      triangles: `background: conic-gradient(from 135deg at 50% 0, ${a} 90deg, ${b} 0) 0 0 / ${s}px ${s}px;`,
      "waves-dots": `background-color: ${b};\nbackground-image: radial-gradient(${a} 2px, transparent 2px), radial-gradient(${a} 2px, ${b} 2px);\nbackground-size: ${s}px ${s}px;\nbackground-position: 0 0, ${s / 2}px ${s / 2}px;`,
    }[String(o.p) as "stripes"];
    return { css, preview: `width:360px;height:240px;border-radius:24px;${css.replace(/\n/g, "")}` };
  } }),
  d({ slug: "css-triangle-generator", name: "CSS Triangle Generator", desc: "Triangles and arrows from borders or clip-path", opts: [sel("dir", "Points", ["up", "down", "left", "right", "up-left", "up-right", "down-left", "down-right"]), rg("w", "Width", 120, 10, 300, 1, "px"), rg("h", "Height", 100, 10, 300, 1, "px"), col("c", "Colour", "#f43f5e")], run: ({ o }) => {
    const w = +o.w, h = +o.h, c = String(o.c);
    const poly = { up: "50% 0, 100% 100%, 0 100%", down: "0 0, 100% 0, 50% 100%", left: "100% 0, 100% 100%, 0 50%", right: "0 0, 100% 50%, 0 100%", "up-left": "0 0, 100% 0, 0 100%", "up-right": "0 0, 100% 0, 100% 100%", "down-left": "0 0, 0 100%, 100% 100%", "down-right": "100% 0, 100% 100%, 0 100%" }[String(o.dir) as "up"];
    const css = `width: ${w}px;\nheight: ${h}px;\nbackground: ${c};\nclip-path: polygon(${poly});`;
    return { css, preview: css.replace(/\n/g, "") };
  } }),
  d({ slug: "clip-path-generator", name: "CSS Clip-Path Generator", desc: "Clip images into stars, hexagons, arrows and more", opts: [sel("shape", "Shape", Object.keys(CLIPS)), col("c", "Colour", "#0ea5e9"), tog("img", "Show on a gradient image", true)], run: ({ o }) => { const v = CLIPS[String(o.shape)]; return { css: `clip-path: ${v};`, preview: `width:260px;height:260px;clip-path:${v};${o.img ? BG : `background:${o.c}`}` }; } }),
  d({ slug: "clamp-generator", name: "CSS Clamp Generator", desc: "Fluid sizes with clamp() between two screen widths", opts: [nm("min", "Smallest size", 16, 1, 400, 1, "px"), nm("max", "Largest size", 24, 1, 400, 1, "px"), nm("vmin", "From screen width", 360, 200, 2000, 1, "px"), nm("vmax", "To screen width", 1280, 300, 3840, 1, "px"), nm("root", "Root font size", 16, 8, 32, 1, "px"), tog("rem", "Output in rem", true)], run: ({ o }) => {
    const [a, b, v1, v2, root] = [+o.min, +o.max, +o.vmin, +o.vmax, +o.root];
    if (v2 <= v1) return { error: km("“To screen width” must be larger.") };
    const slope = (b - a) / (v2 - v1), icept = a - slope * v1;
    const u = (x: number) => (o.rem ? `${+(x / root).toFixed(4)}rem` : `${+x.toFixed(2)}px`);
    const value = `clamp(${u(Math.min(a, b))}, ${u(icept)} + ${+(slope * 100).toFixed(4)}vw, ${u(Math.max(a, b))})`;
    return { parts: [{ css: `font-size: ${value};`, preview: `font:700 ${value}/1.2 system-ui;padding:20px;max-width:100%`, inner: km("Resize the window") }, { table: { head: [km("Screen width"), km("Size")], rows: [320, 375, 768, 1024, 1280, 1440, 1920].map((w) => [`${w}px`, `${fmt(Math.min(Math.max(a, b), Math.max(Math.min(a, b), icept + slope * w)), 2)}px`]) } }] };
  } }),
  d({ slug: "type-scale-generator", name: "Type Scale Generator", desc: "A modular type scale as CSS variables, previewed", featured: true, opts: [nm("base", "Base size", 16, 8, 32, 1, "px"), own(sel("ratio", "Scale", [["1.067", "Minor second 1.067"], ["1.125", "Major second 1.125"], ["1.2", "Minor third 1.2"], ["1.25", "Major third 1.25"], ["1.333", "Perfect fourth 1.333"], ["1.414", "Augmented fourth 1.414"], ["1.5", "Perfect fifth 1.5"], ["1.618", "Golden ratio 1.618"]], "1.25"), { kind: "number", min: 1.001, max: 10, step: "any", default: "1.3" }), nm("up", "Steps up", 6, 1, 10), nm("down", "Steps down", 2, 0, 5), sel("font", "Preview font", Object.keys(STACKS)), tx("text", "Sample", "The quick brown fox")], run: ({ o }) => {
    const r = +o.ratio, base = +o.base, names = ["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl", "7xl", "8xl", "9xl"];
    const steps = Array.from({ length: +o.down + +o.up + 1 }, (_, i) => i - +o.down);
    const items = steps.map((s) => ({ s, size: base * r ** s, name: names[s + 2] ?? `step-${s}` }));
    const css = `:root {\n${items.map((x) => `  --text-${x.name}: ${+(x.size / 16).toFixed(4)}rem; /* ${x.size.toFixed(2)}px */`).join("\n")}\n}`;
    const fam = STACKS[String(o.font)];
    return { css, preview: "display:grid;gap:10px;text-align:left;max-width:100%;overflow:hidden", inner: items.slice().reverse().map((x) => `<div style="display:flex;gap:14px;align-items:baseline;white-space:nowrap"><span style="font:600 11px ui-monospace,monospace;color:var(--muted);width:70px;flex:none">${x.name} · ${Math.round(x.size)}</span><span style="font-family:${esc(fam)};font-size:${x.size}px;line-height:1.15">${esc(String(o.text))}</span></div>`).join("") };
  } }),
  d({ slug: "font-pairing", name: "Font Pairing", desc: "Heading and body font pairs that load instantly (system font stacks)", opts: [sel("pair", "Pair", PAIRS.map((p, i) => [String(i), `${p[0]} + ${p[1]}`] as [string, string])), tx("h", "Heading", "Design is how it works"), ta("p", "Body", "Good typography is invisible. It sets a mood, guides the eye and gets out of the way so the words can do their job.", 3)], run: ({ o }) => {
    const [hd, bd, why] = PAIRS[+o.pair];
    const css = `h1, h2, h3 {\n  font-family: ${STACKS[hd]};\n}\nbody {\n  font-family: ${STACKS[bd]};\n}`;
    return { css: `/* ${why} */\n${css}`, preview: "max-width:520px;padding:28px;border-radius:20px;background:#fff;color:#111;text-align:left", inner: `<div style="font:700 34px/1.15 ${esc(STACKS[hd])}">${esc(String(o.h))}</div><p style="font:17px/1.6 ${esc(STACKS[bd])};margin:12px 0 0">${esc(String(o.p))}</p><div style="font:12px system-ui;color:#666;margin-top:14px">${esc(hd)} · ${esc(bd)}</div>` };
  } }),
  d({ slug: "font-stack-generator", name: "Font Stack Generator", desc: "Modern system font stacks for every style, no web fonts needed", opts: [sel("s", "Style", Object.keys(STACKS)), tx("t", "Preview", "Sphinx of black quartz, judge my vow 0123456789")], run: ({ o }) => ({ css: `font-family: ${STACKS[String(o.s)]};`, preview: `max-width:520px;padding:24px;border-radius:20px;background:#fff;color:#111;font-family:${STACKS[String(o.s)]}`, inner: `<div style="font-size:30px;line-height:1.2">${esc(String(o.t))}</div><div style="font-size:16px;margin-top:8px;font-weight:700">Bold ${esc(String(o.t))}</div>` }) }),
  d({ slug: "line-height-calculator", name: "Line Height Calculator", desc: "Comfortable line height and line length for any font size", opts: [nm("size", "Font size", 16, 8, 120, 1, "px"), nm("width", "Column width", 680, 200, 2000, 1, "px"), sel("kind", "Text", [["body", "Body text"], ["heading", "Heading"], ["ui", "UI label"]])], run: ({ o }) => {
    const s = +o.size, cpl = +o.width / (s * 0.5);
    const lh = o.kind === "heading" ? Math.max(1.05, 1.5 - s / 120) : o.kind === "ui" ? 1.3 : Math.min(1.8, Math.max(1.35, 1.35 + (cpl - 45) / 300 + (16 - s) / 80));
    return { parts: [{ stats: [[km("Line height"), fmt(lh, 2)], [km("In px"), `${fmt(s * lh, 1)}px`], [km("Characters per line"), `≈${Math.round(cpl)}`], [km("Line length"), cpl < 45 ? km("Short: fine for narrow columns") : cpl <= 80 ? km("Comfortable (45–80)") : km("Long: narrow the column or raise the size")]] }, { css: `font-size: ${s / 16}rem;\nline-height: ${+lh.toFixed(2)};\nmax-width: 65ch;`, preview: `max-width:${Math.min(+o.width, 560)}px;padding:22px;border-radius:18px;background:#fff;color:#222;font:${s}px/${lh.toFixed(2)} system-ui;text-align:left`, inner: "Typography is the craft of endowing human language with a durable visual form. Line height gives each line room to breathe, so the eye finds the start of the next line without effort." }] };
  } }),
  d({ slug: "spacing-scale-generator", name: "Spacing Scale Generator", desc: "A consistent spacing scale as CSS variables and Tailwind config", opts: [nm("base", "Base unit", 4, 1, 16, 1, "px"), sel("kind", "Progression", [["linear", "Linear (4, 8, 12…)"], ["tshirt", "T-shirt (doubling-ish)"], ["fib", "Fibonacci"]]), nm("steps", "Steps", 12, 4, 24)], run: ({ o }) => {
    const b = +o.base, n = +o.steps;
    const vals = o.kind === "linear" ? Array.from({ length: n }, (_, i) => b * (i + 1)) : o.kind === "fib" ? (() => { const f = [1, 2]; while (f.length < n) f.push(f[f.length - 1] + f[f.length - 2]); return f.slice(0, n).map((x) => x * b); })() : Array.from({ length: n }, (_, i) => Math.round(b * 1.5 ** i));
    return { parts: [{ css: `:root {\n${vals.map((v, i) => `  --space-${i + 1}: ${+(v / 16).toFixed(4)}rem; /* ${v}px */`).join("\n")}\n}`, preview: "display:grid;gap:6px;text-align:left", inner: vals.map((v, i) => `<div style="display:flex;align-items:center;gap:10px"><span style="font:600 11px ui-monospace,monospace;color:var(--muted);width:58px">${i + 1} · ${v}px</span><span style="display:block;height:14px;width:${Math.min(v, 360)}px;border-radius:4px;background:#8b5cf6"></span></div>`).join("") }] };
  } }),
  d({ slug: "css-grid-generator", name: "CSS Grid Generator", desc: "Build a grid layout visually and copy the CSS", opts: [nm("cols", "Columns", 3, 1, 12), nm("rows", "Rows", 2, 1, 12), rg("gap", "Gap", 12, 0, 60, 1, "px"), sel("colw", "Column widths", [["1fr", "Equal (1fr)"], ["auto-fit", "Responsive (auto-fit, min 140px)"], ["sidebar", "Sidebar + content"]]), nm("span", "Make item 1 span columns", 1, 1, 12)], run: ({ o }) => {
    const tc = o.colw === "auto-fit" ? "repeat(auto-fit, minmax(140px, 1fr))" : o.colw === "sidebar" ? `240px ${Array(Math.max(1, +o.cols - 1)).fill("1fr").join(" ")}` : `repeat(${o.cols}, 1fr)`;
    const css = `.grid {\n  display: grid;\n  grid-template-columns: ${tc};\n  grid-template-rows: repeat(${o.rows}, auto);\n  gap: ${o.gap}px;\n}${+o.span > 1 ? `\n.grid > :first-child {\n  grid-column: span ${o.span};\n}` : ""}`;
    const cells = Array.from({ length: +o.cols * +o.rows - (+o.span > 1 ? +o.span - 1 : 0) }, (_, i) => `<div style="background:#c7d2fe;border-radius:10px;padding:18px 0;font:700 14px system-ui;color:#3730a3;text-align:center${i === 0 && +o.span > 1 ? `;grid-column:span ${o.span}` : ""}">${i + 1}</div>`).join("");
    return { css, preview: "width:min(520px,100%)", inner: `<div style="display:grid;grid-template-columns:${tc.replace("240px", "120px")};grid-template-rows:repeat(${o.rows},auto);gap:${o.gap}px">${cells}</div>` };
  } }),
  d({ slug: "flexbox-generator", name: "Flexbox Playground", desc: "Try every flexbox setting live and copy the CSS", opts: [sel("dir", "Direction", ["row", "row-reverse", "column", "column-reverse"]), sel("jc", "Justify content", ["flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"]), sel("ai", "Align items", ["stretch", "flex-start", "center", "flex-end", "baseline"]), sel("wrap", "Wrap", ["nowrap", "wrap", "wrap-reverse"]), rg("gap", "Gap", 10, 0, 40, 1, "px"), nm("n", "Items", 5, 1, 12)], run: ({ o }) => {
    const css = `.flex {\n  display: flex;\n  flex-direction: ${o.dir};\n  justify-content: ${o.jc};\n  align-items: ${o.ai};\n  flex-wrap: ${o.wrap};\n  gap: ${o.gap}px;\n}`;
    const items = Array.from({ length: +o.n }, (_, i) => `<div style="background:#fbcfe8;border-radius:10px;padding:${10 + (i % 3) * 6}px 18px;font:700 14px system-ui;color:#9d174d">${i + 1}</div>`).join("");
    return { css, preview: "width:min(520px,100%)", inner: `<div style="${css.replace(/\.flex \{|\}|\n/g, "")};height:240px;padding:10px;border:2px dashed #f9a8d4;border-radius:14px">${items}</div>` };
  } }),
  d({ slug: "cubic-bezier-generator", name: "Cubic Bezier Generator", desc: "Design easing curves and watch them move", opts: [sel("preset", "Preset", BEZ), { ...nm("x1", "x1", 0.25, 0, 1, 0.01), when: { key: "preset", is: ["custom"] } }, { ...nm("y1", "y1", 0.1, -1, 2, 0.01), when: { key: "preset", is: ["custom"] } }, { ...nm("x2", "x2", 0.25, 0, 1, 0.01), when: { key: "preset", is: ["custom"] } }, { ...nm("y2", "y2", 1, -1, 2, 0.01), when: { key: "preset", is: ["custom"] } }, rg("dur", "Duration", 1.2, 0.2, 4, 0.1, "s")], run: ({ o }) => {
    const [x1, y1, x2, y2] = o.preset === "custom" ? [+o.x1, +o.y1, +o.x2, +o.y2] : String(o.preset).split(",").map(Number);
    const fn = `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`;
    const S = 200, P = 30, X = (v: number) => P + v * S, Y = (v: number) => P + (1 - v) * S + 40;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${S + 2 * P}" height="${S + 2 * P + 80}" viewBox="0 0 ${S + 2 * P} ${S + 2 * P + 80}"><rect x="${P}" y="${P + 40}" width="${S}" height="${S}" fill="none" stroke="#ccc"/><line x1="${X(0)}" y1="${Y(0)}" x2="${X(x1)}" y2="${Y(y1)}" stroke="#f472b6" stroke-width="2"/><line x1="${X(1)}" y1="${Y(1)}" x2="${X(x2)}" y2="${Y(y2)}" stroke="#60a5fa" stroke-width="2"/><path d="M${X(0)},${Y(0)} C${X(x1)},${Y(y1)} ${X(x2)},${Y(y2)} ${X(1)},${Y(1)}" fill="none" stroke="#111" stroke-width="3"/><circle cx="${X(x1)}" cy="${Y(y1)}" r="6" fill="#f472b6"/><circle cx="${X(x2)}" cy="${Y(y2)}" r="6" fill="#60a5fa"/></svg>`;
    return { parts: [{ css: `transition-timing-function: ${fn};\nanimation-timing-function: ${fn};`, preview: "display:grid;gap:14px;width:min(420px,100%)", inner: `<style>@keyframes kbz{0%,10%{transform:translateX(0)}90%,100%{transform:translateX(calc(min(420px,80vw) - 48px))}}</style><div style="height:40px;border-radius:12px;background:#f1f5f9;position:relative"><div style="width:40px;height:40px;border-radius:12px;background:#8b5cf6;animation:kbz ${+o.dur * 1.25}s ${fn} infinite alternate"></div></div><div style="height:40px;border-radius:12px;background:#f1f5f9"><div style="width:40px;height:40px;border-radius:12px;background:#cbd5e1;animation:kbz ${+o.dur * 1.25}s linear infinite alternate"></div></div><div style="font:12px system-ui;color:var(--muted)">Top: your curve. Bottom: linear.</div>` }, { svg, name: "curve.svg" }] };
  } }),
  d({ slug: "css-animation-generator", name: "CSS Animation Generator", desc: "Keyframe animations with live preview: fade, slide, bounce, spin and more", opts: [sel("a", "Animation", Object.keys(ANIMS)), rg("dur", "Duration", 1, 0.1, 5, 0.1, "s"), sel("ease", "Easing", EASES), rg("delay", "Delay", 0, 0, 3, 0.1, "s"), sel("iter", "Repeat", [["infinite", "Forever"], ["1", "Once"], ["2", "Twice"], ["3", "3 times"]]), sel("dir", "Direction", ["normal", "alternate", "reverse"]), tog("reduce", "Respect reduced motion", true)], run: ({ o }) => {
    const name = String(o.a).replace(/[^a-z0-9]/g, "");
    const css = `@keyframes ${name} {\n  ${ANIMS[String(o.a)]}\n}\n.animate {\n  animation: ${name} ${o.dur}s ${o.ease} ${o.delay}s ${o.iter} ${o.dir} both;\n}${o.reduce ? `\n@media (prefers-reduced-motion: reduce) {\n  .animate { animation: none; }\n}` : ""}`;
    return { css, preview: "padding:40px", inner: `<style>@keyframes k${name} { ${ANIMS[String(o.a)]} }</style><div style="width:110px;height:110px;border-radius:24px;background:linear-gradient(135deg,#f472b6,#8b5cf6);animation:k${name} ${o.dur}s ${o.ease} ${o.delay}s infinite ${o.dir} both"></div>` };
  } }),
  d({ slug: "css-loader-generator", name: "CSS Loader Generator", desc: "Spinners, dots, bars and skeleton loaders in pure CSS", opts: [sel("k", "Loader", Object.keys(LOADERS)), col("c", "Colour", "#6366f1"), col("c2", "Track", "#e0e7ff")], run: ({ o }) => { const L = LOADERS[String(o.k)]; const css = L.css.replace(/\{c\}/g, String(o.c)).replace(/\{c2\}/g, String(o.c2)); const scoped = css.replace(/\.loader/g, ".kload").replace(/@keyframes (\w+)/g, "@keyframes k$1").replace(/animation: (\w+)/g, "animation: k$1"); return { css: `${css}\n\n/* HTML */\n/* ${L.html} */`, preview: "padding:40px", inner: `<style>${scoped}</style>${L.html.replace(/loader/g, "kload")}` }; } }),
  d({ slug: "css-filter-generator", name: "CSS Filter Generator", desc: "Blur, brightness, contrast, hue and more, previewed", opts: [rg("blur", "Blur", 0, 0, 20, 0.5, "px"), wide(rg("br", "Brightness", 100, 0, 200, 1, "%"), 0, 1000), wide(rg("ct", "Contrast", 100, 0, 200, 1, "%"), 0, 1000), rg("gs", "Grayscale", 0, 0, 100, 1, "%"), rg("hue", "Hue rotate", 0, 0, 360, 1, "°"), rg("inv", "Invert", 0, 0, 100, 1, "%"), wide(rg("sat", "Saturate", 100, 0, 300, 1, "%"), 0, 1000), rg("sep", "Sepia", 0, 0, 100, 1, "%"), rg("op", "Opacity", 100, 0, 100, 1, "%"), tog("backdrop", "As backdrop-filter")], run: ({ o }) => {
    const parts = [+o.blur && `blur(${o.blur}px)`, +o.br !== 100 && `brightness(${o.br}%)`, +o.ct !== 100 && `contrast(${o.ct}%)`, +o.gs && `grayscale(${o.gs}%)`, +o.hue && `hue-rotate(${o.hue}deg)`, +o.inv && `invert(${o.inv}%)`, +o.sat !== 100 && `saturate(${o.sat}%)`, +o.sep && `sepia(${o.sep}%)`, +o.op !== 100 && `opacity(${o.op}%)`].filter(Boolean).join(" ") || "none";
    return { css: `${o.backdrop ? "backdrop-filter" : "filter"}: ${parts};`, preview: `width:360px;height:240px;border-radius:24px;${BG};position:relative;overflow:hidden`, inner: o.backdrop ? `<div style="position:absolute;inset:40px;border-radius:16px;backdrop-filter:${parts};-webkit-backdrop-filter:${parts};border:1px solid #fff8"></div>` : `<div style="position:absolute;inset:0;filter:${parts};${BG}"><div style="position:absolute;left:40px;top:40px;width:100px;height:100px;border-radius:50%;background:#e11d48"></div><div style="position:absolute;right:40px;bottom:30px;width:140px;height:80px;border-radius:16px;background:#2563eb"></div></div>` };
  } }),
  d({ slug: "css-transform-generator", name: "CSS Transform Generator", desc: "Rotate, scale, skew, move and tilt in 3D", opts: [rg("rot", "Rotate", 0, -180, 180, 1, "°"), wide(rg("sc", "Scale", 1, 0.2, 2, 0.05), 0.01, 10), rg("skx", "Skew X", 0, -60, 60, 1, "°"), rg("sky", "Skew Y", 0, -60, 60, 1, "°"), rg("tx", "Move X", 0, -100, 100, 1, "px"), rg("ty", "Move Y", 0, -100, 100, 1, "px"), rg("rx", "Tilt X (3D)", 0, -80, 80, 1, "°"), rg("ry", "Tilt Y (3D)", 25, -80, 80, 1, "°"), rg("persp", "Perspective", 800, 100, 2000, 10, "px")], run: ({ o }) => {
    const t = [(+o.rx || +o.ry) && `perspective(${o.persp}px)`, (+o.tx || +o.ty) && `translate(${o.tx}px, ${o.ty}px)`, +o.rx && `rotateX(${o.rx}deg)`, +o.ry && `rotateY(${o.ry}deg)`, +o.rot && `rotate(${o.rot}deg)`, +o.sc !== 1 && `scale(${o.sc})`, (+o.skx || +o.sky) && `skew(${o.skx}deg, ${o.sky}deg)`].filter(Boolean).join(" ") || "none";
    return { css: `transform: ${t};`, preview: "padding:60px", inner: `<div style="width:160px;height:160px;border-radius:24px;background:linear-gradient(135deg,#22d3ee,#6366f1);transform:${t};box-shadow:0 20px 40px #0003;display:grid;place-items:center;font:800 28px system-ui;color:#fff">Aa</div>` };
  } }),
  d({ slug: "squircle-generator", name: "Squircle Generator", desc: "Smooth iOS-style superellipse shapes as SVG", opts: [rg("n", "Smoothness", 4, 2, 10, 0.1), rg("size", "Size", 240, 40, 512, 1, "px"), col("c", "Colour", "#10b981")], run: ({ o }) => {
    const s = +o.size, r = s / 2, n = +o.n, pts: string[] = [];
    for (let i = 0; i < 128; i++) { const t = (i / 128) * Math.PI * 2, c = Math.cos(t), sn = Math.sin(t); pts.push(`${(r + Math.sign(c) * Math.abs(c) ** (2 / n) * r).toFixed(2)},${(r + Math.sign(sn) * Math.abs(sn) ** (2 / n) * r).toFixed(2)}`); }
    const d0 = `M${pts.join("L")}Z`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}"><path d="${d0}" fill="${o.c}"/></svg>`;
    return { parts: [{ svg, name: "squircle.svg" }, { text: `/* As a CSS mask */\nmask: url("data:image/svg+xml,${encodeURIComponent(svg.replace(`fill="${o.c}"`, 'fill="black"'))}") center / contain no-repeat;` }] };
  } }),
  d({ slug: "aspect-ratio-calculator", name: "Aspect Ratio Calculator", desc: "Simplify a ratio, fill in a missing side, copy aspect-ratio CSS", opts: [nm("w", "Width", 1920, 1), nm("h", "Height", 1080, 1), nm("nw", "New width", 1280, 0), nm("nh", "…or new height", 0, 0)], run: ({ o }) => {
    const w = +o.w, h = +o.h;
    if (![w, h].every(x => Number.isFinite(x) && x >= 1 && x <= Number.MAX_SAFE_INTEGER)) {
      return { error: km("Enter width and height in pixels, like 1920 × 1080.") };
    }
    // Work on the decimal digits, not floating-point remainders or rounded sides.
    const [wi, wf = ""] = String(w).split("."), [hi, hf = ""] = String(h).split(".");
    const digits = Math.max(wf.length, hf.length);
    const width = BigInt(wi + wf.padEnd(digits, "0")), height = BigInt(hi + hf.padEnd(digits, "0"));
    let a = width, b = height;
    while (b) [a, b] = [b, a % b];
    const rw = width / a, rh = height / a;
    const known: Record<string, string> = { "16:9": km("HD video, YouTube"), "4:3": km("Classic screens, iPad"), "1:1": km("Square posts"), "9:16": km("Stories, Reels, Shorts"), "3:2": km("35 mm photos"), "4:5": km("Instagram portrait"), "21:9": km("Ultrawide"), "2:3": "Pinterest", "5:4": km("Large format print") };
    const ratio = `${rw}:${rh}`;
    return { parts: [{ stats: [[km("Ratio"), ratio], [km("Decimal"), fmt(w / h, 4)], [km("Known as"), known[ratio] ?? "—"], [+o.nh ? km("Width at that height") : km("Height at that width"), +o.nh ? fmt((+o.nh * w) / h, 2) : fmt((+o.nw * h) / w, 2)]] }, { css: `aspect-ratio: ${rw} / ${rh};`, preview: `width:${w >= h ? 300 : Math.max(1, Math.round((300 * w) / h))}px;aspect-ratio:${w}/${h};border-radius:16px;background:linear-gradient(135deg,#a5b4fc,#f0abfc);display:grid;place-items:center;font:700 20px system-ui;color:#312e81`, inner: ratio }] };
  } }),
  d({ slug: "svg-optimizer", name: "SVG Optimizer", desc: "Strip editor junk, shorten numbers and colours, drop fixed sizes; see the bytes saved", featured: true, input: "text", inputLabel: "SVG code", sample: SVG_SAMPLE, opts: [nm("prec", "Decimals", 2, 0, 6), tog("shortHex", "Shorten colours (#ffffff → #fff)", true), tog("noSize", "Remove width and height (keep viewBox) so it scales"), tog("keepTitle", "Keep <title> (read by screen readers)"), tog("keepIds", "Keep every id (if CSS or scripts use them)"), tog("pretty", "Indent the result (readable, slightly bigger)")], run: ({ text, o }) => {
    if (!/<svg[\s>]/i.test(text)) return { error: km("Paste SVG code (it starts with <svg …>).") };
    const out = optimizeSvg(text, +o.prec, { shortHex: !!o.shortHex, noSize: !!o.noSize, keepTitle: !!o.keepTitle, keepIds: !!o.keepIds, pretty: !!o.pretty });
    const a = new Blob([text]).size, b = new Blob([out]).size;
    return { parts: [{ stats: [[km("Before"), bytes(a)], [km("After"), bytes(b)], [km("Saved"), a ? `${fmt((1 - b / a) * 100, 1)}%` : "—"]] }, { svg: out, name: "optimized.svg" }, { text: out, lang: "xml", name: "optimized.svg" }] };
  } }),
  d({ slug: "svg-to-css", name: "SVG to CSS Data URI", desc: "Inline an SVG as a background-image, mask, <img> src or plain data URI, URL-encoded or Base64", input: "text", inputLabel: "SVG code", sample: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2l3 7h7l-5.5 4.5 2 7.5L12 17l-6.5 4 2-7.5L2 9h7z" fill="#f59e0b"/></svg>', opts: [sel("as", "Use as", [["bg", "CSS background-image"], ["mask", "CSS mask (takes the text colour)"], ["img", "HTML <img>"], ["uri", "Just the data URI"]]), sel("enc", "Encoding", [["url", "URL-encoded (smaller, readable)"], ["b64", "Base64"]]), tog("cur", "Turn fill and stroke colours into currentColor")], run: ({ text, o }) => {
    if (!/<svg[\s>]/i.test(text)) return { error: km("Paste SVG code (it starts with <svg …>).") };
    const src0 = o.cur ? text.replace(/(fill|stroke)="(?!none|currentColor)[^"]*"/g, '$1="currentColor"') : text;
    const min = optimizeSvg(src0, 3), withNs = /xmlns=/.test(min) ? min : min.replace(/<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"');
    const enc = encodeURIComponent(withNs.replace(/"/g, "'")).replace(/%20/g, " ").replace(/%3D/g, "=").replace(/%3A/g, ":").replace(/%2F/g, "/").replace(/%27/g, "'");
    const uri = o.enc === "b64" ? `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(withNs)))}` : `data:image/svg+xml,${enc}`;
    const code = o.as === "bg" ? `background-image: url("${uri}");` : o.as === "mask" ? `-webkit-mask: url("${uri}") center / contain no-repeat;\nmask: url("${uri}") center / contain no-repeat;\nbackground-color: currentColor;` : o.as === "img" ? `<img src="${uri.replace(/"/g, "&quot;")}" alt="">` : uri;
    return { parts: [{ stats: [["SVG", bytes(new Blob([text]).size)], [km("Data URI"), bytes(uri.length)]] }, { text: code, lang: o.as === "img" ? "html" : o.as === "uri" ? undefined : "css" }, { css: o.as === "mask" ? `-webkit-mask:url("${uri}") center/contain no-repeat;mask:url("${uri}") center/contain no-repeat;background:#4f46e5;width:96px;height:96px` : `background:url("${uri}") center/contain no-repeat;width:96px;height:96px`, preview: "padding:24px" }] };
  } }),
  d({ slug: "svg-inspector", name: "SVG Inspector", desc: "Size, viewBox, elements, colours and fonts used in an SVG", input: "text", sample: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80"><rect width="120" height="80" rx="12" fill="#1e293b"/><circle cx="40" cy="40" r="20" fill="#f43f5e"/><text x="70" y="46" font-family="Arial" fill="#ffffff">Hi</text></svg>', run: ({ text }) => {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const bad = xmlProblem(doc, text, "SVG");
    if (bad) return { error: bad };
    const root = doc.documentElement, all = [...root.querySelectorAll("*")];
    const counts: Record<string, number> = {}; all.forEach((e) => { counts[e.tagName] = (counts[e.tagName] ?? 0) + 1; });
    const colors = new Set<string>(), fonts = new Set<string>();
    [root, ...all].forEach((e) => { for (const at of ["fill", "stroke", "stop-color", "color"]) { const v = e.getAttribute(at); if (v && v !== "none" && !v.startsWith("url")) colors.add(v.toLowerCase()); } const st = e.getAttribute("style") ?? ""; st.replace(/(?:fill|stroke|stop-color):\s*([^;]+)/g, (_, c) => { colors.add(c.trim().toLowerCase()); return ""; }); const ff = e.getAttribute("font-family"); if (ff) fonts.add(ff); });
    const risky = all.filter((e) => /^(script|foreignObject)$/i.test(e.tagName) || [...e.attributes].some((a) => /^on/i.test(a.name) || /javascript:/i.test(a.value))).length;
    return { parts: [{ stats: [[km("Size"), bytes(new Blob([text]).size)], ["width × height", `${root.getAttribute("width") ?? "auto"} × ${root.getAttribute("height") ?? "auto"}`], ["viewBox", root.getAttribute("viewBox") ?? "none"], [km("Elements"), all.length], [km("Colours"), colors.size], [km("Fonts"), [...fonts].join(", ") || km("none")], [km("Scripts or event handlers"), risky ? km("{n} found ⚠", { n: risky }) : km("None")]] }, { swatches: [...colors].filter((c) => parseColor(c)) }, { table: { head: [km("Element"), km("Count")], rows: Object.entries(counts).sort((a, b) => b[1] - a[1]) } }] };
  } }),
  d({ slug: "font-inspector", name: "Font Inspector", desc: "Name, weight, glyph count, licence and a live preview of a TTF, OTF or WOFF", input: "file", accept: ".ttf,.otf,.woff,.woff2,font/*", opts: [tx("t", "Preview text", "Sphinx of black quartz, judge my vow"), rg("size", "Size", 40, 10, 120, 1, "px")], run: async ({ files, o }) => {
    const buf = await files[0].arrayBuffer();
    let info: [string, string | number][] = [], family = files[0].name;
    try { const r = await fontInfo(buf); info = r.out; family = r.family; } catch (e) { info = [[km("Note"), (e as Error).message]]; }
    const fam = `kitfont-${Math.abs([...files[0].name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7))}`;
    let ok = true;
    try { const ff = new FontFace(fam, buf); await ff.load(); document.fonts.add(ff); } catch { ok = false; }
    const t = esc(String(o.t));
    return { parts: [{ stats: info }, ok ? { css: `@font-face {\n  font-family: "${family}";\n  src: url("${files[0].name}");\n  font-display: swap;\n}`, preview: "max-width:100%;padding:24px;border-radius:20px;background:#fff;color:#111;text-align:left;overflow:hidden", inner: `<div style="font-family:'${fam}';font-size:${o.size}px;line-height:1.2">${t}</div><div style="font-family:'${fam}';font-size:18px;margin-top:12px;word-break:break-all">ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 !?&amp;@€₹</div>` } : { error: km("The browser couldn't load this font for a preview.") }] };
  } }),
  d({ slug: "palette-exporter", name: "Palette Exporter", desc: "Turn a list of colours into CSS, SCSS, Tailwind, JSON or Swift", input: "text", sample: "primary #4f46e5\nsecondary #ec4899\naccent #f59e0b\nsurface #f8fafc\nink #0f172a", opts: [sel("as", "Format", [["css", "CSS variables"], ["scss", "SCSS"], ["tailwind", "Tailwind config"], ["json", "JSON / design tokens"], ["swift", "SwiftUI"], ["android", "Android XML"]])], run: ({ text, o }) => {
    const items = lines(text).map((l, i) => { const m = l.trim().match(/^(.*?)[\s:=,]*((?:#|rgb|hsl|oklch|lab|lch|hwb)[^\s]*|[a-z]+)$/i); if (!l.trim()) return null; const c = parseColor(m ? m[2] : l.trim()); if (!c) return null; const name = (m?.[1] || `color-${i + 1}`).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `color-${i + 1}`; return { name, hex: hex(c) }; }).filter((x): x is { name: string; hex: string } => !!x);
    if (!items.length) return { error: km("Enter colours, one per line, optionally with a name before each.") };
    const camel = (s: string) => s.replace(/-(\w)/g, (_, c) => c.toUpperCase());
    // CSS uses #RRGGBBAA; Android resources put the alpha byte first.
    const out = { css: `:root {\n${items.map((x) => `  --${x.name}: ${x.hex};`).join("\n")}\n}`, scss: items.map((x) => `$${x.name}: ${x.hex};`).join("\n"), tailwind: `// tailwind.config.js → theme.extend.colors\n{\n${items.map((x) => `  "${x.name}": "${x.hex}",`).join("\n")}\n}`, json: JSON.stringify(Object.fromEntries(items.map((x) => [x.name, { $type: "color", $value: x.hex }])), null, 2), swift: `import SwiftUI\n\nextension Color {\n${items.map((x) => { const c = parseColor(x.hex)!; return `  static let ${camel(x.name)} = Color(red: ${(c.r / 255).toFixed(3)}, green: ${(c.g / 255).toFixed(3)}, blue: ${(c.b / 255).toFixed(3)}${c.a < 1 ? `, opacity: ${c.a.toFixed(3)}` : ""})`; }).join("\n")}\n}`, android: `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${items.map((x) => `  <color name="${x.name.replace(/-/g, "_")}">${(x.hex.length === 9 ? `#${x.hex.slice(7)}${x.hex.slice(1, 7)}` : x.hex).toUpperCase()}</color>`).join("\n")}\n</resources>` }[String(o.as) as "css"];
    return { parts: [{ swatches: items.map((x) => x.hex) }, { text: out, name: { css: "colors.css", scss: "_colors.scss", tailwind: "colors.js", json: "tokens.json", swift: "Colors.swift", android: "colors.xml" }[String(o.as) as "css"] }] };
  } }),
  d({ slug: "random-palette-generator", name: "Random Palette Generator", desc: "Pleasant random palettes; press Generate for another", live: false, opts: [nm("n", "Colours", 5, 2, 10), sel("mood", "Mood", [["any", "Anything"], ["pastel", "Pastel"], ["vivid", "Vivid"], ["muted", "Muted"], ["dark", "Dark"]])], run: ({ o }) => {
    seed(Math.floor(Math.random() * 1e9));
    const n = +o.n, h0 = rnd() * 360, step = 20 + rnd() * 50;
    const [L, Cc] = { any: [0.45 + rnd() * 0.4, 0.08 + rnd() * 0.12], pastel: [0.88, 0.07], vivid: [0.68, 0.19], muted: [0.62, 0.05], dark: [0.32, 0.08] }[String(o.mood) as "any"];
    const list = Array.from({ length: n }, (_, i) => hex(oklchToRgb(Math.min(0.97, Math.max(0.15, L + (rnd() - 0.5) * 0.18)), Cc * (0.7 + rnd() * 0.6), h0 + i * step), false));
    return { parts: [{ swatches: list }, { text: cssVars("color", list) }] };
  } }),
];

// Each code's own page: the Color Converter set to it, with a list to try.
const cc = DESIGN_TOOLS.find((x) => x.slug === "color-converter")!;
cc.convert = { to: "to" };
DESIGN_TOOLS.push(
  { ...pairOf(cc, "hex-to-rgb", "HEX to RGB", "HEX colour codes to RGB and RGBA, many at once", { to: "rgb" }, "hex to rgb convert"), sample: "#ff6b6b\n#4dabf7\n#51cf66cc" },
  { ...pairOf(cc, "rgb-to-hex", "RGB to HEX", "RGB, HSL or any CSS colour to HEX codes, many at once", { to: "hex" }, "rgb to hex convert"), sample: "rgb(255, 107, 107)\nrgba(77, 171, 247, .5)\nhsl(130 55% 56%)" },
);
