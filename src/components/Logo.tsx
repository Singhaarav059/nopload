import { BRAND } from "@/lib/brand";
import { MARK_BOX, MARK_D, MARK_INK, MARK_OFFSET, MARK_PRINT, WORD_A, WORD_BOX, WORD_DOT, WORD_INK, WORD_OFFSET, WORD_PRINT, WORD_RATIO, WORD_REST } from "@/lib/brand-art";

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

// The orange print sits a little out of register behind the ink, like the
// tool icons; inside a `group`, hovering snaps it into place.
const print = (offset: number) => ({ transform: `translate(${offset}px, ${offset}px)` });
const PRINT_CLASS = "transition-transform duration-300 ease-(--ease-spring) group-hover:[transform:translate(0,0)]";

// The mark (src/lib/brand-art.ts): a paperclip wire bent into an "a". Ink is
// the text colour, so it follows the theme.
export function BrandMark({ size = 22, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox={MARK_BOX} aria-hidden className={`shrink-0 overflow-visible ${className}`}>
      <path d={MARK_D} fill="none" stroke="var(--brand)" strokeWidth={MARK_PRINT} strokeLinecap="round" strokeLinejoin="round" style={print(MARK_OFFSET)} className={PRINT_CLASS} />
      <path d={MARK_D} fill="none" stroke="currentColor" strokeWidth={MARK_INK} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// The wordmark: "allkit" in the same wire, its "a" the mark. `height` in px.
export function Logo({ height = 30 }: { height?: number }) {
  return (
    <span className="group inline-flex items-center">
      <svg width={Math.round(height * WORD_RATIO)} height={height} viewBox={WORD_BOX} role="img" aria-label={BRAND.name} className="overflow-visible">
        <path d={WORD_A} fill="none" stroke="var(--brand)" strokeWidth={WORD_PRINT} strokeLinecap="round" strokeLinejoin="round" style={print(WORD_OFFSET)} className={PRINT_CLASS} />
        {[WORD_A, ...WORD_REST].map((d) => (
          <path key={d} d={d} fill="none" stroke="currentColor" strokeWidth={WORD_INK} strokeLinecap="round" strokeLinejoin="round" />
        ))}
        <circle {...WORD_DOT} fill="var(--brand)" />
      </svg>
    </span>
  );
}
