// AllKit's family icons: one set drawn for AllKit on a 32px grid. Rules: 1.5 stroke, round caps and joins,
// 3px corner radius on every box, real objects (no symbols), exactly one ember detail per icon. Ink is
// currentColor; the ember detail is var(--icon-accent, #F26B2E).
import type { ReactNode } from "react";

const E = "var(--icon-accent, #F26B2E)";
export const FAMILY_ICONS: Record<string, ReactNode> = {
  // a folded A4 sheet with a dog-ear; ember: the first line of text
  pdf: <><path d="M9 4.75h9.5l5.75 5.75v15.75a1.75 1.75 0 0 1-1.75 1.75h-13.5a1.75 1.75 0 0 1-1.75-1.75V6.5A1.75 1.75 0 0 1 9 4.75z" /><path d="M18.5 4.75v4a1.75 1.75 0 0 0 1.75 1.75h4" /><path d="M11.5 15.5h9M11.5 19h9M11.5 22.5h5.5" /><path d="M11.5 12h4" stroke={E} /></>,
  // a polaroid; ember: the sun
  images: <><rect x="5" y="5" width="22" height="22.5" rx="3" /><rect x="8" y="8" width="16" height="13" rx="1.5" /><path d="M8 18.5l4.5-4 3.5 3 2.5-2 5.5 4.5" /><circle cx="19.5" cy="11.75" r="1.6" stroke={E} /></>,
  // a ledger grid; ember: one highlighted cell
  data: <><rect x="5" y="6" width="22" height="20" rx="3" /><path d="M5 12h22M5 17.5h22M5 22h22M13 6v20M20 6v20" /><path d="M14.5 14.5h4" stroke={E} /></>,
  // a pair of braces; ember: the cursor block
  developer: <><path d="M12 6.5c-2.5 0-3.25 1-3.25 3v3c0 1.6-.75 2.5-2.25 3.5 1.5 1 2.25 1.9 2.25 3.5v3c0 2 .75 3 3.25 3M20 6.5c2.5 0 3.25 1 3.25 3v3c0 1.6.75 2.5 2.25 3.5-1.5 1-2.25 1.9-2.25 3.5v3c0 2-.75 3-3.25 3" /><path d="M14.75 16h2.5" stroke={E} /></>,
  // a ruled notepad with a pen; ember: the pen nib
  text: <><rect x="5" y="6.5" width="16" height="21" rx="3" /><path d="M8.5 11.5h9M8.5 15.5h9M8.5 19.5h6" /><path d="M9 4.5v4M13 4.5v4M17 4.5v4" /><path d="M24.5 8.5l2 2-6.5 9.5-2.75.75.75-2.75z" /><path d="M18 19.25l1.75 1.25" stroke={E} /></>,
  // a paint swatch fan; ember: the front swatch
  design: <><rect x="6" y="8" width="7" height="19" rx="3" /><path d="M14.5 10.75l4.25-2.6a2 2 0 0 1 2.75.65l5 8.2a2 2 0 0 1-.65 2.75L14.5 27" /><path d="M9.5 23.5h0" strokeWidth="2.4" /><path d="M6.75 12.5h5.5" stroke={E} /></>,
  // a manila folder with its tab; ember: the label slot
  files: <><path d="M4.75 9.5a2.75 2.75 0 0 1 2.75-2.75h5.25l2.75 3h9a2.75 2.75 0 0 1 2.75 2.75v11.75a2.75 2.75 0 0 1-2.75 2.75h-17A2.75 2.75 0 0 1 4.75 24.25z" /><path d="M4.75 13.5h22.5" /><path d="M12.5 19h7" stroke={E} /></>,
  // a ruler with a dial; ember: the dial's needle
  utilities: <><rect x="4.5" y="18.5" width="23" height="7" rx="3" /><path d="M9 18.5v3M13 18.5v2M17 18.5v3M21 18.5v2M25 18.5v1" /><circle cx="16" cy="10" r="5.5" /><path d="M16 10l2.5-2.5" stroke={E} /></>,
  // a briefcase; ember: the clasp
  business: <><rect x="4.5" y="10" width="23" height="16" rx="3" /><path d="M12 10V8a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M4.5 16.5h23" /><path d="M14.5 16.5v2h3v-2" stroke={E} /></>,
  // a speech bubble; ember: the line being written
  social: <><path d="M8 6.5h16a3 3 0 0 1 3 3v9.5a3 3 0 0 1-3 3h-9l-5.5 4.5v-4.5H8a3 3 0 0 1-3-3V9.5a3 3 0 0 1 3-3z" /><path d="M10 12h12" /><path d="M10 16h7" stroke={E} /></>,
  // a padlock; ember: the keyhole
  security: <><rect x="6.5" y="14" width="19" height="13" rx="3" /><path d="M10.5 14v-3.5a5.5 5.5 0 0 1 11 0V14" /><path d="M16 19v3" stroke={E} /></>,
  // a film frame with perforations; ember: the play mark
  media: <><rect x="4.5" y="6.5" width="23" height="19" rx="3" /><path d="M4.5 10.5h23M4.5 21.5h23M8.5 6.5v4M12.5 6.5v4M16.5 6.5v4M20.5 6.5v4M24.5 6.5v4M8.5 21.5v4M12.5 21.5v4M16.5 21.5v4M20.5 21.5v4M24.5 21.5v4" /><path d="M14 13.75v4.5l3.75-2.25z" stroke={E} /></>,
};

export function FamilyIcon({ id, size = 24, className = "" }: { id: string; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden className={`ficon ${className}`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke">
      {FAMILY_ICONS[id] ?? FAMILY_ICONS.files}
    </svg>
  );
}
