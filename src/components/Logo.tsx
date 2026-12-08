import { BRAND } from "@/lib/brand";
import { BRAND_NAVY, BRAND_PAPER, BRAND_TANGERINE, MARK } from "@/lib/brand-art";

// The mark alone, at a size.
export function LogoMark({ size = 28 }: { size?: number }) {
  return <BrandMark size={size} />;
}

// The mark ("Multitool", src/lib/brand-art.ts): a navy tile with the A as a
// tool, its handles joined by a rivet and its crossbar a tangerine blade. The
// same tile in both themes; at night a hairline keeps it off the dark page (bench.css .bmark).
export function BrandMark({ size = 22, className = "" }: { size?: number; className?: string }) {
  const { rivet: r, bladePin: b } = MARK;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={`bmark shrink-0 ${className}`}>
      <rect width="32" height="32" rx={MARK.radius} fill={BRAND_NAVY} className="bmark-tile" />
      <path d={MARK.handles} fill="none" stroke={BRAND_PAPER} strokeWidth={MARK.handlesWidth} strokeLinecap="round" />
      <circle cx={r.cx} cy={r.cy} r={r.r} fill={BRAND_PAPER} />
      <circle cx={r.cx} cy={r.cy} r={r.pin} fill={BRAND_NAVY} />
      <path d={MARK.blade} fill={BRAND_TANGERINE} />
      <circle cx={b.cx} cy={b.cy} r={b.r} fill={BRAND_NAVY} />
    </svg>
  );
}

// The wordmark: the mark and "AllKit" in the UI face. `height` in px is the mark's size.
export function Logo({ height = 26 }: { height?: number }) {
  return (
    <span className="logo inline-flex items-center" role="img" aria-label={BRAND.name}>
      <BrandMark size={height} />
      <span className="logo-word" aria-hidden style={{ fontSize: Math.round(height * 0.66) }}>AllKit</span>
    </span>
  );
}
