// Stamps: the word in capitals, up to three lines under it (a name, a
// company, a date), in a box, a double box or a round seal. One layout, in
// points, for the editor's preview and the saved PDF, so they match.

export type StampShape = "box" | "double" | "round";
export const STAMP_SHAPES: StampShape[] = ["box", "double", "round"];
export const STAMP_MAX_LINES = 3;

export type StampRow = { text: string; size: number; cy: number; bold: boolean; maxWidth: number };
export type StampLayout = {
  border: number;
  // The second, thinner outline of a double box or a seal: inset from the edge.
  inner: { inset: number; border: number } | null;
  rows: StampRow[];
};

export function stampLines(sub: string | undefined) {
  return (sub ?? "").split("\n").map((s) => s.trim()).filter(Boolean).slice(0, STAMP_MAX_LINES);
}

// The default size of a stamp in points, for its shape and number of lines.
export function stampSize(shape: StampShape | undefined, lines: number): [number, number] {
  if (shape === "round") { const side = 116 + 16 * lines; return [side, side]; }
  return [shape === "double" ? 160 : 150, Math.round((shape === "double" ? 52 : 44) * (1 + 0.62 * lines))];
}

// `label` as it is drawn (in capitals); w and h in points.
export function stampLayout(label: string, sub: string | undefined, shape: StampShape | undefined, w: number, h: number, maxSize = Infinity): StampLayout {
  const subs = stampLines(sub);
  const k = subs.length;
  const round = shape === "round";
  const border = Math.max(1.5, (h / (1 + 0.62 * k)) * (round ? 0.045 : 0.07));
  const inner = shape === "double" || round ? { inset: border * 2.2, border: Math.max(0.75, border * 0.45) } : null;
  // The rows share the middle of the stamp: the word gets 1 part, each line 0.62.
  const area = h * (round ? 0.56 : shape === "double" ? 0.7 : 0.8);
  const u = area / (1 + 0.62 * k);
  const top = (h - area) / 2;
  const width = (cy: number, size: number) => {
    if (!round) return w * (inner ? 0.8 : 0.88);
    // The chord of the seal's inner ring at the text's farther edge.
    const dy = Math.min(1, (Math.abs(cy - h / 2) + size * 0.5) / (h / 2 - (inner?.inset ?? 0)));
    return (w - 2 * (inner?.inset ?? 0)) * Math.sqrt(1 - dy * dy) * 0.86;
  };
  const rows: StampRow[] = [];
  const word = label.trim();
  if (word) {
    const size = Math.min(u * 0.69, maxSize);
    const cy = k ? top + u / 2 : h / 2;
    rows.push({ text: word, size, cy, bold: true, maxWidth: width(cy, size) });
  }
  subs.forEach((text, j) => {
    const size = u * 0.62 * 0.72;
    const cy = (word ? top + u : top + (area - 0.62 * u * k) / 2) + 0.62 * u * (j + 0.5);
    rows.push({ text, size, cy, bold: false, maxWidth: width(cy, size) });
  });
  return { border, inner, rows };
}

// ── Free margins (Add page numbers). A number goes where its page has the
// least ink: the wanted place if nothing is under it, else the least-inked of
// the six margin places (top and bottom, left, middle, right), each tried at
// its margin and a little nearer the edge. Rectangles are in visual points on
// a vw × vh page, y up from the bottom.
export type InkRect = { x0: number; y0: number; x1: number; y1: number };
export type NumberSpot = { vert: "top" | "bottom"; horiz: "left" | "center" | "right"; margin: number };

// Ink boxes from fractions (top-left origin) as the editor lists them. A box
// that covers most of the page is a background or a scan, not content.
export function inkOf(boxes: { x: number; y: number; w: number; h: number }[], vw: number, vh: number): InkRect[] {
  return boxes
    .filter((b) => b.w * b.h < 0.8 && b.w > 0 && b.h > 0)
    .map((b) => ({ x0: b.x * vw, x1: (b.x + b.w) * vw, y0: (1 - b.y - b.h) * vh, y1: (1 - b.y) * vh }));
}

// The label's box for a spot: `width` and `size` as drawLabel draws it.
export function labelRect(spot: NumberSpot, width: number, size: number, vw: number, vh: number): InkRect {
  const x0 = spot.horiz === "left" ? spot.margin : spot.horiz === "right" ? vw - spot.margin - width : (vw - width) / 2;
  const base = spot.vert === "top" ? vh - spot.margin - size * 0.75 : spot.margin;
  return { x0, x1: x0 + width, y0: base - size * 0.22, y1: base + size * 0.78 };
}

const overlap = (a: InkRect, b: InkRect, pad: number) => {
  const w = Math.min(a.x1 + pad, b.x1) - Math.max(a.x0 - pad, b.x0);
  const h = Math.min(a.y1 + pad, b.y1) - Math.max(a.y0 - pad, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
};

export function freeSpot(ink: InkRect[], want: NumberSpot, width: number, size: number, vw: number, vh: number): NumberSpot {
  const horizs = ["left", "center", "right"] as const;
  const verts = ["bottom", "top"] as const;
  const depths = [1, 0.6, 0.35].map((k) => Math.max(4, want.margin * k));
  let best = want, bestScore = Infinity;
  for (const vert of verts) for (const horiz of horizs) for (let d = 0; d < depths.length; d++) {
    const spot: NumberSpot = { vert, horiz, margin: depths[d] };
    const r = labelRect(spot, width, size, vw, vh);
    if (r.x0 < 0 || r.x1 > vw || r.y0 < 0 || r.y1 > vh) continue;
    const hit = ink.reduce((sum, b) => sum + overlap(r, b, 2), 0);
    // Ink counts first; among equals the wanted place, then its row, then nearer the edge.
    const away = (vert === want.vert ? 0 : 2) + (horiz === want.horiz ? 0 : horiz === "center" || want.horiz === "center" ? 1 : 1.5) + d * 0.2;
    const score = hit * 1000 + away;
    if (score < bestScore) { best = spot; bestScore = score; }
  }
  return best;
}

// The face a document sets its body text in, from the fonts of its text
// objects weighted by the characters set in them: the bundled family that
// matches it, and its size in points. Null when the page has no text.
export type FaceSample = { font: string; size: number; chars: number };
export function bodyFace(samples: FaceSample[]): { family: "helvetica" | "arimo" | "tinos" | "cousine"; size: number } | null {
  const use = samples.filter((s) => s.chars > 0 && s.size > 0);
  if (!use.length) return null;
  const weight = new Map<string, number>();
  for (const s of use) {
    const k = `${s.font}|${Math.round(s.size * 2) / 2}`;
    weight.set(k, (weight.get(k) ?? 0) + s.chars);
  }
  const [key] = [...weight].sort((a, b) => b[1] - a[1])[0];
  const cut = key.lastIndexOf("|");
  const name = key.slice(0, cut).replace(/^[A-Z]{6}\+/, "");
  const size = Number(key.slice(cut + 1));
  const family =
    /courier|mono|consol|cousine|typewriter/i.test(name) ? "cousine"
    : /times|georgia|garamond|palatino|minion|cambria|tinos|bookman|century|caslon|baskerville|charter|(^|[^a-z])serif/i.test(name) && !/sans/i.test(name) ? "tinos"
    : /arial|helvetica/i.test(name) ? "helvetica"
    : "arimo";
  return { family, size };
}
