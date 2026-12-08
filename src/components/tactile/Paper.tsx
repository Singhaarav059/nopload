// A document on the desk, drawn crisp: one sheet with a title bar and ruled
// lines, or a small stack of them. Used where the desk shows a file (recent
// files, their empty state). Colours come from classes (tactile.css .pp-*), so
// the paper turns into a dark card at night. Decorative: always aria-hidden.

export type PaperKind = "sheet" | "stack";

const LINES = [0.92, 0.78, 0.88, 0.64, 0.84, 0.7, 0.9, 0.56];

function sheet(x: number, y: number, w: number, h: number, cls = "pp-p") {
  const n = Math.max(3, Math.floor((h - 30) / 8));
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={3} className={cls} />
      <rect x={x + 8} y={y + 10} width={w * 0.46} height={4} rx={2} className="pp-n" />
      {Array.from({ length: n }, (_, i) => <rect key={i} x={x + 8} y={y + 22 + i * 8} width={(w - 16) * LINES[i % LINES.length]} height={2.4} rx={1.2} className="pp-l" />)}
    </g>
  );
}

// `fit`: the drawing's box (width, height); the paper keeps its proportions inside it.
export function Paper({ kind, fit, className = "" }: { kind: PaperKind; fit?: [number, number]; className?: string }) {
  const [w, h] = kind === "stack" ? [92, 112] : [80, 104];
  const k = fit ? Math.min(fit[0] / w, fit[1] / h, 1.4) : 1;
  return (
    <svg aria-hidden viewBox={`0 0 ${w} ${h}`} width={Math.round(w * k)} height={Math.round(h * k)} className={`pp ${className}`} focusable="false">
      {kind === "stack" ? <>{sheet(12, 8, 80, 104, "pp-p3")}{sheet(6, 4, 80, 104, "pp-p2")}{sheet(0, 0, 80, 104)}</> : sheet(0, 0, 80, 104)}
    </svg>
  );
}
