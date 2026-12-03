// Fonts for picture makers (cards, thumbnails), served from /vendor (scripts/vendor.mjs) so a
// card looks the same on every system. All OFL or Apache, from Fontsource.
import { VENDOR } from "../../vendor";

const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
export const CARD_FONTS: [string, string][] = [
  ["system", "System sans"], ["arimo", "Arimo (like Arial)"], ["carlito", "Carlito (like Calibri)"], ["tinos", "Tinos (serif, like Times)"],
  ["caladea", "Caladea (serif, like Cambria)"], ["cousine", "Cousine (monospace)"], ["caveat", "Caveat (handwriting)"],
  ["dancing", "Dancing Script"], ["vibes", "Great Vibes (formal script)"], ["impact", "Impact (if this computer has it)"],
];
// [family name here, folder/file prefix, format, weights, fallback]
const FACES: Record<string, [string, string, string, number[], string]> = {
  arimo: ["Kit Arimo", "pdfa-fonts/arimo", "woff", [400, 700], "sans-serif"],
  carlito: ["Kit Carlito", "pdfa-fonts/carlito", "woff", [400, 700], "sans-serif"],
  tinos: ["Kit Tinos", "pdfa-fonts/tinos", "woff", [400, 700], "serif"],
  caladea: ["Kit Caladea", "pdfa-fonts/caladea", "woff", [400, 700], "serif"],
  cousine: ["Kit Cousine", "pdfa-fonts/cousine", "woff", [400, 700], "monospace"],
  caveat: ["Kit Caveat", "signature-fonts/caveat", "woff2", [400], "cursive"],
  dancing: ["Kit Dancing Script", "signature-fonts/dancing-script", "woff2", [400], "cursive"],
  vibes: ["Kit Great Vibes", "signature-fonts/great-vibes", "woff2", [400], "cursive"],
};
const SUBSETS: [string, string][] = [
  ["latin", "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"],
  ["latin-ext", "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"],
];
const added = new Set<string>();

// Whether the face has a bold cut (script faces don't: they'd be smeared by fake bold).
export const hasBold = (key: string) => !FACES[key] || FACES[key][3].includes(700);

// The CSS font family for `key`, loaded for `text` (so canvas draws with it, not a fallback).
export async function cardFont(key: string, text: string, weight: number): Promise<string> {
  if (key === "impact") return `Impact, 'Arial Black', ${SANS}`;
  const f = FACES[key];
  if (!f || typeof document === "undefined" || typeof FontFace === "undefined") return SANS;
  const [family, file, ext, weights, fallback] = f;
  if (!added.has(key)) {
    added.add(key);
    for (const w of weights) for (const [subset, unicodeRange] of SUBSETS)
      document.fonts.add(new FontFace(family, `url(${VENDOR}${file}-${subset}-${w}-normal.${ext}) format("${ext}")`, { weight: String(w), unicodeRange }));
  }
  const w = weights.includes(weight) ? weight : weights.reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a));
  try { await document.fonts.load(`${w} 40px "${family}"`, text || "A"); } catch { /* falls back below */ }
  return `"${family}", ${fallback}`;
}
