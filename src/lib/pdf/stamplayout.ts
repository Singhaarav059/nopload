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
