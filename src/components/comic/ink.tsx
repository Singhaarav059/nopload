// Line drawings for the comic panels and the tool-page strips: one 1.5px stroke with round ends, drawn in the
// page's own text colour (pearl on dark, ink on light), no fills except one small peach detail. Quiet on purpose.
// Drawn from scratch for AllKit.
import type { ReactNode } from "react";

export const PEACH = "#F26B2E";
const S = { stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", fill: "none", vectorEffect: "non-scaling-stroke" } as const;
const soft = { ...S, opacity: 0.55 } as const;
const blue = { ...S, stroke: "var(--blue)" } as const;

// A few fine ticks spreading from a point: the tool at work.
export function Splash({ cx = 240, cy = 180 }: { cx?: number; cy?: number; fill?: string; scale?: number }) {
  const ticks = Array.from({ length: 16 }).map((_, i) => {
    const a = (Math.PI * 2 * i) / 16, r1 = 150 + (i % 2) * 10, r2 = 176 + (i % 3) * 8;
    return `M${(cx + Math.cos(a) * r1).toFixed(1)} ${(cy + Math.sin(a) * r1 * 0.8).toFixed(1)}L${(cx + Math.cos(a) * r2).toFixed(1)} ${(cy + Math.sin(a) * r2 * 0.8).toFixed(1)}`;
  });
  return <path data-splash d={ticks.join("")} {...blue} />;
}

// A sheet with a folded corner. Messy: wandering lines, a ring where a cup stood, one peach scribble. Clean: even lines.
export function Sheet({ messy = false, x = 0, y = 0, s = 1, r = 0 }: { messy?: boolean; x?: number; y?: number; s?: number; r?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r} 210 190) scale(${s})`}>
      <path d="M110 50 H270 L330 110 V320 H110 Z" {...S} />
      <path d="M270 50 V110 H330" {...S} />
      {messy ? (
        <>
          <path d="M135 140 l14 -9 l12 11 l15 -10 l13 10 l16 -9 l14 9 l15 -10 l12 9" {...S} />
          <path d="M135 178 h58 m10 0 h40 m12 0 h32" {...S} />
          <path d="M135 212 l20 8 l18 -9 l22 9 l16 -8" {...S} />
          <path d="M140 250 q40 -22 80 0 t70 -4" {...S} stroke={PEACH} />
          <circle cx={262} cy={268} r={28} {...soft} strokeDasharray="14 8" />
          <path d="M96 96 l-22 -18 M92 150 h-30 M100 214 l-26 12" {...soft} />
        </>
      ) : (
        <>
          <path d="M138 150 h150 M138 182 h150 M138 214 h110 M138 246 h150" {...S} />
          <path d="M138 282 h56" {...blue} />
        </>
      )}
    </g>
  );
}

export function Scissors({ x = 0, y = 0, r = 0 }: { x?: number; y?: number; r?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r} 240 190)`}>
      <path d="M96 116 L286 204 L280 218 L90 130 Z" {...S} />
      <path d="M96 264 L286 176 L280 162 L90 250 Z" {...S} />
      <circle cx={336} cy={236} r={26} {...S} />
      <circle cx={336} cy={144} r={26} {...S} />
      <path d="M286 204 L312 222 M286 176 L312 158" {...S} />
      <circle cx={240} cy={190} r={4} fill={PEACH} stroke="none" />
    </g>
  );
}

export function Squeeze() {
  return (
    <g {...S}>
      <path d="M70 130 l44 50 l-44 50" /><path d="M410 130 l-44 50 l44 50" />
      <path d="M220 44 l20 34 l20 -34" /><path d="M220 326 l20 -34 l20 34" />
    </g>
  );
}

export function Check({ cx = 330, cy = 100 }: { cx?: number; cy?: number }) {
  return (
    <g transform={`translate(${cx} ${cy})`}>
      <circle r={44} {...S} />
      <path d="M-18 2 l13 15 l26 -30" {...S} stroke={PEACH} strokeWidth={2.5} />
    </g>
  );
}

export function Photo({ big = true, messy = false }: { big?: boolean; messy?: boolean }) {
  const k = big ? 1 : 0.62;
  return (
    <g transform={`translate(${240 - 150 * k} ${190 - 110 * k}) scale(${k})`}>
      <rect x={0} y={0} width={300} height={220} rx={8} {...S} />
      <rect x={16} y={16} width={268} height={160} {...soft} />
      <circle cx={222} cy={58} r={16} {...S} stroke={PEACH} />
      <path d="M16 176 L96 94 L150 146 L196 108 L284 176" {...S} />
      {messy && <path d="M30 40 l20 12 M60 34 l24 10 M240 120 l22 8" {...soft} />}
    </g>
  );
}

export function Film({ long = true }: { long?: boolean }) {
  const w = long ? 420 : 240, x0 = 240 - w / 2, cells = Math.round(w / 60);
  return (
    <g>
      <rect x={x0} y={110} width={w} height={150} rx={6} {...S} />
      {Array.from({ length: cells }).map((_, i) => <rect key={i} x={x0 + 14 + (i * (w - 28)) / cells} y={136} width={(w - 28) / cells - 8} height={98} {...(i === 1 ? blue : soft)} />)}
      {Array.from({ length: cells * 2 }).map((_, i) => <rect key={`h${i}`} x={x0 + 10 + (i * (w - 20)) / (cells * 2)} y={118} width={8} height={8} rx={2} {...soft} />)}
      {Array.from({ length: cells * 2 }).map((_, i) => <rect key={`l${i}`} x={x0 + 10 + (i * (w - 20)) / (cells * 2)} y={244} width={8} height={8} rx={2} {...soft} />)}
    </g>
  );
}

export function Braces({ messy = true }: { messy?: boolean }) {
  return (
    <g>
      <rect x={90} y={50} width={300} height={260} rx={10} {...S} />
      {messy ? (
        <path d="M120 100 h30 m14 0 h90 m12 0 h20 M120 140 h110 m10 0 h50 M128 180 h40 m20 0 h120 M120 220 h70 m30 0 h60 M140 262 h110" {...S} />
      ) : (
        <>
          <path d="M120 104 h26 M142 144 h90 M142 184 h120 M142 224 h70 M120 264 h26" {...S} />
          <path d="M142 144 h14" {...S} stroke={PEACH} strokeWidth={2.5} />
        </>
      )}
    </g>
  );
}

export function Pencil() {
  return (
    <g transform="rotate(-28 240 190)">
      <path d="M80 170 H340 L388 190 L340 210 H80 Z" {...S} />
      <path d="M340 170 L388 190 L340 210" {...S} />
      <path d="M84 170 v40" {...S} stroke={PEACH} />
    </g>
  );
}

export function Gear() {
  const teeth = Array.from({ length: 8 }).map((_, i) => <rect key={i} x={228} y={80} width={24} height={32} rx={3} {...S} transform={`rotate(${i * 45} 240 190)`} />);
  return (
    <g>
      {teeth}
      <circle cx={240} cy={190} r={84} {...S} />
      <circle cx={240} cy={190} r={32} {...S} />
      <circle cx={240} cy={190} r={4} fill={PEACH} stroke="none" />
    </g>
  );
}

export type Stage = 0 | 1 | 2;
export type StripFamily = "pdf" | "image" | "video" | "text" | "dev";

// One panel's picture for a tool family: 0 the messy input, 1 the tool at work, 2 the clean result.
export function StripArt({ family, stage }: { family: StripFamily; stage: Stage }): ReactNode {
  if (stage === 0) return family === "image" ? <Photo big messy /> : family === "video" ? <Film long /> : family === "dev" ? <Braces messy /> : <Sheet messy r={-6} />;
  if (stage === 1) return family === "image" ? <><Photo big /><Squeeze /></> : family === "video" ? <><Film long /><Scissors r={90} /></> : family === "dev" ? <Gear /> : family === "text" ? <><Sheet messy s={0.9} /><Pencil /></> : <><Sheet messy s={0.9} /><Scissors /></>;
  return family === "image" ? <Photo big={false} /> : family === "video" ? <Film long={false} /> : family === "dev" ? <Braces messy={false} /> : <Sheet s={0.92} />;
}
