// Sticker doodles and marker annotations for the home page (Aarav: "sticker marker both").
// Stickers: bold flat die-cut shapes with a thick white edge and a small lift shadow, slapped on at an angle;
// they peel up a little on hover. Marker: hand-drawn strokes (circle, underline, arrow, tick, scribble) and
// handwritten notes in Caveat, drawn on as they scroll in. All decorative (aria-hidden).
import type { CSSProperties, ReactNode } from "react";

const C = { tan: "#F7941D", navy: "#1F2B4D", sky: "#6EC1F2", pink: "#FF8FB1", sun: "#FFD23F", white: "#FFFFFF", red: "#F2545B" };
type K = "pdf" | "photo" | "star" | "bolt" | "heart" | "smile" | "badge" | "plane" | "globe" | "coffee" | "done" | "zip";

const face = (x: number, y: number, s = 1) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <circle cx="-7" cy="0" r="2.6" fill={C.navy} /><circle cx="7" cy="0" r="2.6" fill={C.navy} />
    <circle cx="-6.2" cy="-.8" r=".9" fill="#fff" /><circle cx="7.8" cy="-.8" r=".9" fill="#fff" />
    <path d="M-5 6 q5 5 10 0" fill="none" stroke={C.navy} strokeWidth="2.2" strokeLinecap="round" />
    <ellipse cx="-12" cy="5" rx="2.6" ry="1.6" fill={C.pink} opacity=".8" /><ellipse cx="12" cy="5" rx="2.6" ry="1.6" fill={C.pink} opacity=".8" />
  </g>
);

const ART: Record<K, ReactNode> = {
  pdf: <><path d="M18 8h40l18 18v58a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z" fill={C.red} /><path d="M58 8v12a6 6 0 0 0 6 6h12z" fill="#C93A41" />{face(44, 48)}<text x="44" y="80" textAnchor="middle" fontFamily="var(--font-geist-sans),system-ui" fontWeight="800" fontSize="13" fill="#fff">PDF</text></>,
  photo: <><rect x="10" y="12" width="68" height="70" rx="8" fill={C.sky} /><circle cx="60" cy="30" r="8" fill={C.sun} /><path d="M10 70 l20-22 16 14 12-10 20 18 v6a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6z" fill={C.navy} />{face(36, 36, .9)}</>,
  star: <path d="M44 6 l10 24 26 2 -20 17 7 26 -23-14 -23 14 7-26 -20-17 26-2z" fill={C.sun} />,
  bolt: <path d="M50 4 L18 50 h22 l-8 36 36-50 H46 z" fill={C.tan} />,
  heart: <path d="M44 80 C 10 58, 6 34, 22 22 C 32 14, 42 20, 44 28 C 46 20, 56 14, 66 22 C 82 34, 78 58, 44 80 Z" fill={C.pink} />,
  smile: <><circle cx="44" cy="44" r="36" fill={C.sun} />{face(44, 40, 1.5)}</>,
  badge: <><circle cx="44" cy="44" r="38" fill={C.navy} /><circle cx="44" cy="44" r="31" fill="none" stroke={C.tan} strokeWidth="2" strokeDasharray="3 4" /><text x="44" y="42" textAnchor="middle" fontFamily="var(--font-geist-sans),system-ui" fontWeight="800" fontSize="20" fill="#fff">0</text><text x="44" y="58" textAnchor="middle" fontFamily="var(--font-geist-sans),system-ui" fontWeight="700" fontSize="10" letterSpacing="1" fill={C.tan}>UPLOADS</text></>,
  plane: <><path d="M8 46 L80 14 L56 78 L42 54 Z" fill="#fff" /><path d="M42 54 L80 14 L36 50 Z" fill="#DDE3EE" /><path d="M8 46 L80 14 L56 78 L42 54 Z" fill="none" stroke={C.navy} strokeWidth="2.5" strokeLinejoin="round" /></>,
  globe: <><circle cx="44" cy="44" r="36" fill={C.sky} /><path d="M20 30 q10-6 18 0 q4 10-6 14 q-10 4-12 14 M54 18 q8 8 2 16 q-6 6 4 14 q8 6 4 18" fill="none" stroke={C.navy} strokeWidth="3" strokeLinecap="round" /><ellipse cx="44" cy="44" rx="36" ry="36" fill="none" stroke={C.navy} strokeWidth="3" /></>,
  coffee: <><path d="M16 30 h48 l-5 46 a6 6 0 0 1-6 5 H27 a6 6 0 0 1-6-5 z" fill={C.tan} /><path d="M64 38 h6 a9 9 0 0 1 0 18 h-8" fill="none" stroke={C.tan} strokeWidth="6" /><path d="M30 8 q-6 7 0 14 M42 6 q-6 8 0 16 M54 8 q-6 7 0 14" fill="none" stroke={C.navy} strokeWidth="3" strokeLinecap="round" />{face(40, 52, .9)}</>,
  done: <><rect x="6" y="22" width="76" height="44" rx="8" fill="#fff" /><rect x="10" y="26" width="68" height="36" rx="5" fill="none" stroke={C.tan} strokeWidth="3" /><text x="44" y="51" textAnchor="middle" fontFamily="var(--font-geist-sans),system-ui" fontWeight="900" fontSize="18" letterSpacing="2" fill={C.tan}>DONE</text></>,
  zip: <><rect x="12" y="10" width="64" height="70" rx="8" fill={C.sun} /><path d="M44 10 v60" stroke={C.navy} strokeWidth="5" strokeDasharray="5 5" /><rect x="37" y="54" width="14" height="18" rx="3" fill={C.navy} />{face(44, 34, .8)}</>,
};

export function Sticker({ k, size = 72, rot = -6, className = "", style }: { k: K; size?: number; rot?: number; className?: string; style?: CSSProperties }) {
  return (
    <span className={`stk ${className}`} style={{ "--rot": `${rot}deg`, width: size, height: size, ...style } as CSSProperties} aria-hidden>
      <svg viewBox="0 0 88 88" width={size} height={size}>
        <defs><filter id={`stk-e-${k}`} x="-20%" y="-20%" width="140%" height="140%"><feMorphology operator="dilate" radius="5.5" in="SourceAlpha" result="d" /><feFlood floodColor="#fff" /><feComposite in2="d" operator="in" /><feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
        <g filter={`url(#stk-e-${k})`}>{ART[k]}</g>
      </svg>
    </span>
  );
}

// Marker strokes: drawn as one rough stroke each (two slightly offset passes, like a real felt tip).
const marker = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
export function MarkCircle({ className = "", color = C.tan }: { className?: string; color?: string }) {
  return <svg viewBox="0 0 300 110" className={`mk mk-circle ${className}`} preserveAspectRatio="none" aria-hidden><path d="M40 60 C 20 20, 140 4, 230 14 C 300 22, 296 84, 210 98 C 120 110, 20 98, 14 66 C 10 40, 70 22, 120 18" {...marker} stroke={color} strokeWidth="4" pathLength={1} /></svg>;
}
export function MarkUnderline({ className = "", color = C.tan }: { className?: string; color?: string }) {
  return <svg viewBox="0 0 300 24" className={`mk mk-under ${className}`} preserveAspectRatio="none" aria-hidden><path d="M6 14 C 60 6, 120 18, 180 10 S 270 8, 294 12" {...marker} stroke={color} strokeWidth="5" pathLength={1} /><path d="M40 20 C 100 14, 180 22, 250 17" {...marker} stroke={color} strokeWidth="3" opacity=".7" pathLength={1} /></svg>;
}
export function MarkArrow({ className = "", color = "currentColor", flip = false }: { className?: string; color?: string; flip?: boolean }) {
  return <svg viewBox="0 0 160 110" className={`mk mk-arrow ${className}`} style={flip ? { scale: "-1 1" } : undefined} aria-hidden><path d="M8 20 C 40 6, 90 10, 104 40 C 116 66, 104 88, 136 96" {...marker} stroke={color} strokeWidth="3.2" pathLength={1} /><path d="M120 100 L138 97 L128 82" {...marker} stroke={color} strokeWidth="3.2" pathLength={1} /></svg>;
}
export function MarkTick({ className = "", color = C.tan }: { className?: string; color?: string }) {
  return <svg viewBox="0 0 40 34" className={`mk mk-tick ${className}`} aria-hidden><path d="M4 18 L15 29 L36 4" {...marker} stroke={color} strokeWidth="4.5" pathLength={1} /></svg>;
}
export function MarkScribble({ className = "", color = C.sun }: { className?: string; color?: string }) {
  return <svg viewBox="0 0 120 40" className={`mk mk-scribble ${className}`} aria-hidden><path d="M6 30 C 20 6, 30 34, 44 12 S 66 34, 80 10 S 104 30, 114 8" {...marker} stroke={color} strokeWidth="4" pathLength={1} /></svg>;
}
export const Note = ({ children, className = "" }: { children: ReactNode; className?: string }) => <span className={`mk-note ${className}`} aria-hidden>{children}</span>;
