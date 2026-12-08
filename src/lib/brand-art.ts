// The AllKit logo (2026-12-08, "Multitool", option B in docs/design/glass/logo.html):
// the one source for the site (components/Logo.tsx), the social cards (app/og)
// and the icon files (scripts/icons.mjs writes public/icon.svg,
// icon-maskable.svg and the PNGs from these values; run it after changing them).
//
// The Apex A made into a tool: the legs are the two handles, joined by a rivet
// at the top; the crossbar is a tangerine blade swung open on its own rivet.
// A navy tile, white handles, one tangerine part. On a 32 grid, legible at 16 px.
// Plain values only (no TypeScript-only syntax): node reads this file directly.

export const BRAND_NAVY = "#1F2B4D";
export const BRAND_TANGERINE = "#F7941D";
export const BRAND_PAPER = "#FFFFFF";

export const MARK = {
  view: 32,
  radius: 8,
  // the two handles, round-ended
  handles: "M9.8 24 15.4 9.6M16.6 9.6l5.6 14.4",
  handlesWidth: 3.7,
  // the rivet that joins them: a white boss with a navy pin
  rivet: { cx: 16, cy: 9.4, r: 2.3, pin: 0.85 },
  // the blade, swung open across the legs, and its pin
  blade: "M11.9 17.2H20.4L22 18.4Q17.8 20.6 11.9 20.3Z",
  bladePin: { cx: 12.9, cy: 18.7, r: 0.95 },
};

// The mark's parts as SVG markup (no tile), for the files and the social cards.
export function markBody() {
  const { rivet: r, bladePin: b } = MARK;
  return `<path d="${MARK.handles}" fill="none" stroke="${BRAND_PAPER}" stroke-width="${MARK.handlesWidth}" stroke-linecap="round"/><circle cx="${r.cx}" cy="${r.cy}" r="${r.r}" fill="${BRAND_PAPER}"/><circle cx="${r.cx}" cy="${r.cy}" r="${r.pin}" fill="${BRAND_NAVY}"/><path d="${MARK.blade}" fill="${BRAND_TANGERINE}"/><circle cx="${b.cx}" cy="${b.cy}" r="${b.r}" fill="${BRAND_NAVY}"/>`;
}

// The mark as a standalone SVG file: `radius` 0 for a square (Apple rounds it
// itself), `scale` < 1 to leave the safe zone a maskable icon needs.
export function markSvg(radius = MARK.radius, scale = 1) {
  const g = scale === 1 ? "" : ` transform="translate(16 16) scale(${scale}) translate(-16 -16)"`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32"${radius ? ` rx="${radius}"` : ""} fill="${BRAND_NAVY}"/><g${g}>${markBody()}</g></svg>\n`;
}
