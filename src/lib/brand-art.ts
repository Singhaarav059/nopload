// The AllKit logo (2026-12-08, "Apex"; options in docs/design/logo/): the one
// source for the site (components/Logo.tsx), the social cards (app/og) and the
// icon files (scripts/icons.mjs writes public/icon.svg, icon-maskable.svg and
// the PNGs from these values; run it after changing them).
//
// A navy tile holding a geometric A in white; its crossbar, tucked between the
// legs, is the one tangerine stroke. On a 32 grid, legible at 16 px.
// Plain values only (no TypeScript-only syntax): node reads this file directly.

export const BRAND_NAVY = "#1F2B4D";
export const BRAND_TANGERINE = "#F7941D";
export const BRAND_PAPER = "#FFFFFF";

export const MARK = {
  view: 32,
  radius: 8,
  legs: "M9.6 23.4 16 8.9l6.4 14.5",
  legsWidth: 3.3,
  bar: "M12 18.7h8",
  barWidth: 3,
};

// The mark as a standalone SVG file: `radius` 0 for a square (Apple rounds it
// itself), `scale` < 1 to leave the safe zone a maskable icon needs.
export function markSvg(radius = MARK.radius, scale = 1) {
  const g = scale === 1 ? "" : ` transform="translate(16 16) scale(${scale}) translate(-16 -16)"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32"${radius ? ` rx="${radius}"` : ""} fill="${BRAND_NAVY}"/><g${g}><path d="${MARK.bar}" stroke="${BRAND_TANGERINE}" stroke-width="${MARK.barWidth}"/><path d="${MARK.legs}" fill="none" stroke="${BRAND_PAPER}" stroke-width="${MARK.legsWidth}" stroke-linecap="round" stroke-linejoin="round"/></g></svg>\n`;
}
