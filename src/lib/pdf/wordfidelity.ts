// PDF → Word: what survived. The DOCX that was just built is read back and
// set beside the PDF it came from: how many of the PDF's words are in it,
// pictures and tables against what the pages held, and how many fonts it
// carries or Word has everywhere. With the Office engine on hand it is also
// re-rendered to pages and compared with the PDF's pages ("rerender").
// The number is a check against this PDF, not a promise about every Word.
// Pure functions: no DOM beyond what the callers pass in.

export type WordReport = {
  kind: "word";
  // 0-100: words 50%, fonts 20%, pictures 15%, tables 15% (a part the PDF has none of counts for nothing);
  // with a re-render, 40% of that and 60% of the pages' likeness.
  score: number;
  text: number; // 0-100: share of the PDF's words (and only those) in the DOCX
  pictures: [number, number]; // in the DOCX, in the PDF
  tables: [number, number];
  fonts: { embedded: string[]; system: string[]; other: string[] };
  pages: number;
  rerender?: { score: number; pages: [number, number] } | "unavailable";
};

// Families every Windows and Mac Word has, so there is nothing to carry.
const SYSTEM = new Set([
  "arial", "times new roman", "courier new", "calibri", "cambria", "verdana", "georgia", "tahoma", "segoe ui",
  "trebuchet ms", "comic sans ms", "consolas", "symbol", "wingdings", "helvetica", "times", "courier", "impact", "palatino linotype", "book antiqua",
]);
export const isSystemFamily = (name: string) => SYSTEM.has(name.trim().toLowerCase());

// The words of a text, lower-cased, without punctuation: letters and digits only.
export function wordsOf(text: string): string[] {
  return text.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

// Dice overlap of the two sets of words, 0-1: 1 when each has exactly the other's words.
export function overlap(pdf: Iterable<string>, docx: Iterable<string>): number {
  const a = new Set(pdf);
  const b = new Set(docx);
  if (!a.size && !b.size) return 1;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return (2 * both) / (a.size + b.size);
}

const entities: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&apos;": "'" };
const unescapeXml = (s: string) => s.replace(/&(?:amp|lt|gt|quot|apos);|&#(\d+);|&#x([0-9a-f]+);/gi, (m, d, h) => entities[m] ?? String.fromCodePoint(d ? Number(d) : parseInt(h, 16)));

// Text, pictures and tables in the XML parts of a DOCX (body, headers, footers).
export function docxFacts(parts: string[]) {
  let text = "";
  let pictures = 0;
  let tables = 0;
  for (const xml of parts) {
    for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)) text += `${unescapeXml(m[1])} `;
    pictures += (xml.match(/<pic:pic[\s>]/g) ?? []).length;
    tables += (xml.match(/<w:tbl>/g) ?? []).length;
  }
  return { text, pictures, tables };
}

const ratio = (a: number, b: number) => (a === 0 && b === 0 ? null : Math.min(a, b) / Math.max(a, b));

// The structure score, given what each side holds. Parts the PDF has none of
// (and the DOCX none of) leave the weights; the rest share 100%.
export function fidelity(o: { text: number; pictures: [number, number]; tables: [number, number]; fontsKept: number; fontsTotal: number }) {
  const parts: [number, number | null][] = [
    [0.5, o.text],
    [0.2, o.fontsTotal ? o.fontsKept / o.fontsTotal : null],
    [0.15, ratio(...o.pictures)],
    [0.15, ratio(...o.tables)],
  ];
  const live = parts.filter((p): p is [number, number] => p[1] !== null);
  const weight = live.reduce((s, p) => s + p[0], 0);
  return Math.round((live.reduce((s, p) => s + p[0] * p[1], 0) / weight) * 100);
}

// ── Fonts

// What the font program is: TrueType outlines (Word embeds only those) and
// whether its licence bits allow carrying it in a document (OS/2 fsType:
// restricted, 0x0002, and bitmap-only, 0x0200, do not).
export function sfntInfo(data: Uint8Array): { truetype: boolean; allowed: boolean } {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.length < 12) return { truetype: false, allowed: false };
  const tag = v.getUint32(0);
  if (tag !== 0x00010000 && tag !== 0x74727565) return { truetype: false, allowed: false };
  const n = v.getUint16(4);
  let glyf = false;
  let fsType = 0;
  for (let i = 0; i < n && 12 + i * 16 + 16 <= data.length; i++) {
    const at = 12 + i * 16;
    const name = String.fromCharCode(data[at], data[at + 1], data[at + 2], data[at + 3]);
    if (name === "glyf") glyf = true;
    if (name === "OS/2") {
      const off = v.getUint32(at + 8);
      if (off + 10 <= data.length) fsType = v.getUint16(off + 8);
    }
  }
  return { truetype: glyf, allowed: !(fsType & 0x0002) && !(fsType & 0x0200) };
}

// ── Pages beside pages (the re-render)

// A page as a small grey grid of how much ink each cell has, 0-255, from RGBA pixels.
export function inkGrid(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, cols = 24, rows = 32): Float32Array {
  const grid = new Float32Array(cols * rows);
  const count = new Float32Array(cols * rows);
  for (let y = 0; y < h; y++) {
    const gy = Math.min(rows - 1, Math.floor((y * rows) / h));
    for (let x = 0; x < w; x++) {
      const gx = Math.min(cols - 1, Math.floor((x * cols) / w));
      const i = (y * w + x) * 4;
      grid[gy * cols + gx] += 255 - (rgba[i] * 0.3 + rgba[i + 1] * 0.59 + rgba[i + 2] * 0.11);
      count[gy * cols + gx]++;
    }
  }
  for (let k = 0; k < grid.length; k++) grid[k] = count[k] ? grid[k] / count[k] : 0;
  return grid;
}

// How alike two ink grids are, 0-1: the share of ink that sits in the same
// cells (the overlap of the two maps over the larger one). Two blank pages are alike.
export function inkLikeness(a: Float32Array, b: Float32Array): number {
  let both = 0;
  let sa = 0;
  let sb = 0;
  for (let k = 0; k < a.length; k++) {
    both += Math.min(a[k], b[k]);
    sa += a[k];
    sb += b[k];
  }
  const most = Math.max(sa, sb);
  return most < 1e-6 ? 1 : both / most;
}
