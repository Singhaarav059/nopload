import { BRAND } from "@/lib/brand";
import { BRAND_NAVY, BRAND_PAPER, BRAND_TANGERINE, MARK } from "@/lib/brand-art";

// The mark alone, at a size.
export function LogoMark({ size = 28 }: { size?: number }) {
  return <BrandMark size={size} />;
}

// The mark ("Apex", src/lib/brand-art.ts): a navy tile with a geometric A whose
// crossbar is the one tangerine stroke. The same tile in both themes; at night
// a hairline edge keeps it off the dark desk (tactile.css .bmark).
export function BrandMark({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={`bmark shrink-0 ${className}`}>
      <rect width="32" height="32" rx={MARK.radius} fill={BRAND_NAVY} className="bmark-tile" />
      <path d={MARK.bar} stroke={BRAND_TANGERINE} strokeWidth={MARK.barWidth} />
      <path d={MARK.legs} fill="none" stroke={BRAND_PAPER} strokeWidth={MARK.legsWidth} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// The wordmark: the mark and "AllKit" in the display face. `height` in px is the mark's size.
export function Logo({ height = 26 }: { height?: number }) {
  return (
    <span className="logo inline-flex items-center" role="img" aria-label={BRAND.name}>
      <BrandMark size={height} />
      <span className="logo-word" aria-hidden style={{ fontSize: Math.round(height * 0.76) }}>AllKit</span>
    </span>
  );
}
