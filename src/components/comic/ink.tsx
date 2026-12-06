// Original ink drawings for the comic panels: black ink, flat paper and two spot colours (powder blue and
// peach). Everything is plain SVG with fixed colours, so a drawing reads the same on a pale or a dark page.
// Drawn from scratch for AllKit; no artwork from anywhere else.
import type { ReactNode } from "react";

export const INK = "#083048", PAPER = "#f2f0e9", PEACH = "#f5b69e", POWDER = "#80b9f0";
const line = { stroke: INK, strokeWidth: 5, strokeLinecap: "round", strokeLinejoin: "round", fill: "none" } as const;

// A jagged ink splash, the same every time (no random numbers, so server and browser agree).
function splashPath(cx: number, cy: number, r1: number, r2: number, n: number) {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n, r = i % 2 ? r1 * (0.82 + ((i * 7) % 5) * 0.05) : r2 * (0.9 + ((i * 3) % 4) * 0.06);
    pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r * 0.8).toFixed(1)}`);
  }
  return `M${pts.join("L")}Z`;
}

export function Splash({ cx = 240, cy = 180, fill = POWDER, scale = 1 }: { cx?: number; cy?: number; fill?: string; scale?: number }) {
  return <path data-splash d={splashPath(cx, cy, 120 * scale, 165 * scale, 11)} fill={fill} stroke={INK} strokeWidth={5} strokeLinejoin="round" />;
}

// A sheet of paper with a folded corner; messy has scribbles and a coffee ring, clean has even lines.
export function Sheet({ messy = false, x = 0, y = 0, s = 1, r = 0 }: { messy?: boolean; x?: number; y?: number; s?: number; r?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r} 210 190) scale(${s})`}>
      <path d="M110 50 H270 L330 110 V320 H110 Z" fill={PAPER} stroke={INK} strokeWidth={5} strokeLinejoin="round" />
      <path d="M270 50 V110 H330" {...line} fill={PEACH} />
      {messy ? (
        <>
          <path d="M135 140 l14 -9 l12 11 l15 -10 l13 10 l16 -9 l14 9 l15 -10 l12 9" {...line} strokeWidth={4} />
          <path d="M135 178 h58 m10 0 h40 m12 0 h32" {...line} strokeWidth={4} />
          <path d="M135 212 l20 8 l18 -9 l22 9 l16 -8" {...line} strokeWidth={4} />
          <path d="M140 250 q40 -22 80 0 t70 -4" {...line} stroke={PEACH} strokeWidth={7} />
          <circle cx={262} cy={268} r={30} {...line} stroke={PEACH} strokeWidth={6} strokeDasharray="22 9" />
          <path d="M96 96 l-26 -22 M92 150 h-34 M100 214 l-30 14" {...line} strokeWidth={4} />
          <path d="M350 158 q14 -22 30 -6 q10 14 -8 22 M372 196 v3" {...line} strokeWidth={5} />
        </>
      ) : (
        <>
          <path d="M138 150 h150 M138 182 h150 M138 214 h110 M138 246 h150" {...line} strokeWidth={4} />
          <path d="M138 282 h60" {...line} stroke={POWDER} strokeWidth={7} />
        </>
      )}
    </g>
  );
}

export function Scissors({ x = 0, y = 0, r = 0 }: { x?: number; y?: number; r?: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${r} 240 190)`}>
      <path d="M96 116 L286 204 L278 222 L88 134 Z" fill={PAPER} stroke={INK} strokeWidth={5} strokeLinejoin="round" />
      <path d="M96 264 L286 176 L278 158 L88 246 Z" fill={PAPER} stroke={INK} strokeWidth={5} strokeLinejoin="round" />
      <circle cx={338} cy={236} r={30} fill={PEACH} stroke={INK} strokeWidth={5} />
      <circle cx={338} cy={144} r={30} fill={PEACH} stroke={INK} strokeWidth={5} />
      <path d="M286 204 L312 222 M286 176 L312 158" {...line} />
      <circle cx={240} cy={190} r={8} fill={INK} />
    </g>
  );
}

// Four chevrons squeezing in on something: the "make it smaller" mark.
export function Squeeze() {
  return (
    <g {...line} strokeWidth={9}>
      <path d="M70 120 l50 60 l-50 60" stroke={INK} />
      <path d="M410 120 l-50 60 l50 60" stroke={INK} />
      <path d="M215 40 l25 40 l25 -40" stroke={INK} />
      <path d="M215 330 l25 -40 l25 40" stroke={INK} />
    </g>
  );
}

export function Check({ cx = 330, cy = 100 }: { cx?: number; cy?: number }) {
  return (
    <g transform={`translate(${cx} ${cy}) rotate(-10)`}>
      <circle r={52} fill={PEACH} stroke={INK} strokeWidth={6} />
      <path d="M-24 2 l16 18 l32 -38" {...line} strokeWidth={10} />
    </g>
  );
}

export function Photo({ big = true, messy = false }: { big?: boolean; messy?: boolean }) {
  const k = big ? 1 : 0.62;
  return (
    <g transform={`translate(${240 - 150 * k} ${190 - 110 * k}) scale(${k})`}>
      <rect x={0} y={0} width={300} height={220} rx={10} fill={PAPER} stroke={INK} strokeWidth={5} />
      <rect x={16} y={16} width={268} height={160} fill={messy ? POWDER : "#a9d0f5"} stroke={INK} strokeWidth={4} />
      <circle cx={222} cy={58} r={20} fill={PEACH} stroke={INK} strokeWidth={4} />
      <path d="M16 176 L96 94 L150 146 L196 108 L284 176 Z" fill={PAPER} stroke={INK} strokeWidth={4} strokeLinejoin="round" />
      {messy && <path d="M30 40 l20 12 M60 34 l24 10 M240 120 l22 8" {...line} strokeWidth={3} />}
    </g>
  );
}

export function Film({ long = true }: { long?: boolean }) {
  const w = long ? 420 : 240;
  const x0 = 240 - w / 2;
  const cells = Math.round(w / 60);
  return (
    <g>
      <rect x={x0} y={110} width={w} height={150} rx={8} fill={INK} />
      {Array.from({ length: cells }).map((_, i) => (
        <rect key={i} x={x0 + 14 + i * (w - 28) / cells} y={134} width={(w - 28) / cells - 8} height={102} fill={i % 2 ? POWDER : PAPER} stroke={PAPER} strokeWidth={2} />
      ))}
      {Array.from({ length: cells * 2 }).map((_, i) => <rect key={`h${i}`} x={x0 + 10 + i * (w - 20) / (cells * 2)} y={118} width={9} height={9} rx={2} fill={PAPER} />)}
      {Array.from({ length: cells * 2 }).map((_, i) => <rect key={`l${i}`} x={x0 + 10 + i * (w - 20) / (cells * 2)} y={243} width={9} height={9} rx={2} fill={PAPER} />)}
    </g>
  );
}

export function Braces({ messy = true }: { messy?: boolean }) {
  return (
    <g>
      <rect x={90} y={50} width={300} height={260} rx={14} fill={PAPER} stroke={INK} strokeWidth={5} />
      {messy ? (
        <path d="M120 100 h30 m14 0 h90 m12 0 h20 M120 140 h110 m10 0 h50 M128 180 h40 m20 0 h120 M120 220 h70 m30 0 h60 M140 262 h110" {...line} strokeWidth={5} />
      ) : (
        <>
          <path d="M120 104 h26 M146 104 v-0" {...line} />
          <path d="M142 144 h90 M142 184 h120 M142 224 h70" {...line} />
          <path d="M120 264 h26" {...line} />
          <path d="M142 144 h-0" {...line} stroke={PEACH} strokeWidth={9} />
        </>
      )}
    </g>
  );
}

export function Pencil() {
  return (
    <g transform="rotate(-28 240 190)">
      <path d="M80 170 H340 L388 190 L340 210 H80 Z" fill={PEACH} stroke={INK} strokeWidth={5} strokeLinejoin="round" />
      <path d="M340 170 L388 190 L340 210" fill={PAPER} stroke={INK} strokeWidth={5} strokeLinejoin="round" />
      <rect x={52} y={170} width={32} height={40} fill={POWDER} stroke={INK} strokeWidth={5} />
    </g>
  );
}

export function Gear() {
  const teeth = Array.from({ length: 8 }).map((_, i) => <rect key={i} x={226} y={78} width={28} height={36} rx={4} fill={POWDER} stroke={INK} strokeWidth={5} transform={`rotate(${i * 45} 240 190)`} />);
  return (
    <g>
      {teeth}
      <circle cx={240} cy={190} r={86} fill={POWDER} stroke={INK} strokeWidth={5} />
      <circle cx={240} cy={190} r={34} fill={PAPER} stroke={INK} strokeWidth={5} />
    </g>
  );
}

// A halftone dot field for a panel's background.
export function Halftone({ id, color = POWDER }: { id: string; color?: string }) {
  return (
    <defs>
      <pattern id={id} width={14} height={14} patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
        <circle cx={7} cy={7} r={2.2} fill={color} opacity={0.5} />
      </pattern>
    </defs>
  );
}

export type Stage = 0 | 1 | 2;
export type StripFamily = "pdf" | "image" | "video" | "text" | "dev";

// One panel's picture for a tool family: 0 the messy input, 1 the tool at work, 2 the clean result.
export function StripArt({ family, stage }: { family: StripFamily; stage: Stage }): ReactNode {
  if (stage === 0) {
    return family === "image" ? <Photo big messy /> : family === "video" ? <Film long /> : family === "dev" ? <Braces messy /> : <Sheet messy r={-6} />;
  }
  if (stage === 1) {
    return family === "image" ? <><Photo big /><Squeeze /></> : family === "video" ? <><Film long /><Scissors x={0} y={0} r={90} /></> : family === "dev" ? <Gear /> : family === "text" ? <><Sheet messy s={0.9} /><Pencil /></> : <><Sheet messy s={0.9} /><Scissors /></>;
  }
  return family === "image" ? <Photo big={false} /> : family === "video" ? <Film long={false} /> : family === "dev" ? <Braces messy={false} /> : <Sheet s={0.92} />;
}
