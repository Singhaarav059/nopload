import { BRAND } from "@/lib/brand";

// The mark alone, at a size.
export function LogoMark({ size = 28 }: { size?: number }) {
  return <BrandMark size={size} />;
}

// The mascot: a page that floats like a little ghost (your files leave no
// trace), orange, with big eyes; its eyes blink. In the 22 × 28 box at (5, 2).
// `look` moves the pupils.
function Ghost({ look = false }: { look?: boolean }) {
  return (
    <>
      <path d="M10 4h8l7 7v16.5l-2.75-2-2.75 2-2.75-2-2.75 2-2.75-2L7 27.5V7a3 3 0 0 1 3-3z" fill="var(--brand)" />
      <path d="M18 4v5a2 2 0 0 0 2 2h5z" fill="#000" opacity="0.28" />
      <g className="blink">
        <ellipse cx="12.4" cy="15.6" rx="2.55" ry="3.05" fill="#fff" />
        <ellipse cx="18.6" cy="15.6" rx="2.55" ry="3.05" fill="#fff" />
      </g>
      <g className={look ? "mascot-look" : undefined}>
        <circle cx="12.9" cy="16.1" r="1.35" fill="#000" />
        <circle cx="19.1" cy="16.1" r="1.35" fill="#000" />
      </g>
      <path d="M14.2 21.2q1.8 1.5 3.6 0" fill="none" stroke="#000" strokeWidth="0.9" strokeLinecap="round" />
    </>
  );
}

// The mascot large, looking around: peeking over a title or a search box
// (`peek`: only its top half shows, as if behind it), or whole.
export function Mascot({ size = 96, peek = false, className = "" }: { size?: number; peek?: boolean; className?: string }) {
  return (
    <span aria-hidden className={`mascot ${peek ? "mascot-peek" : ""} ${className}`} style={{ "--m": `${size}px` } as React.CSSProperties}>
      <svg viewBox="5 2 22 28" width={size} height={(size * 28) / 22} className="overflow-visible">
        <Ghost look />
      </svg>
    </span>
  );
}

// The mark (Ember & Paper, 12-06): an ink tile holding two paper sheets, the front one with its corner folded
// in ember. Drawn on the family icons' grid and rules (ember/FamilyIcon.tsx), so the logo and the icons are
// one set. The tile is ink by day and paper by night (bench.css .bmark).
export function BrandMark({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={`bmark shrink-0 ${className}`}>
      <rect width="32" height="32" rx="9" className="bmark-tile" />
      <path d="M13 9.75h7.5l3.75 3.75v8.25" className="bmark-back" />
      <path d="M10 12.5h8.25l4.25 4.25v6.75a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2z" className="bmark-sheet" />
      <path d="M18.25 12.5v2.75a1.5 1.5 0 0 0 1.5 1.5h2.75z" className="bmark-fold" />
    </svg>
  );
}

// The wordmark: the mark and "AllKit" in Inter Tight. `height` in px is the mark's size.
export function Logo({ height = 30 }: { height?: number }) {
  return (
    <span className="logo inline-flex items-center" role="img" aria-label={BRAND.name}>
      <BrandMark size={Math.round(height * 0.95)} />
      <span className="logo-word" aria-hidden style={{ fontSize: Math.round(height * 0.72) }}>AllKit</span>
    </span>
  );
}
