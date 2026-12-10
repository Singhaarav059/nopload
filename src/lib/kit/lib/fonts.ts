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
  // Devanagari (Hindi, Marathi…): one file per weight, no subsets (the PDF editor's Noto too).
  deva: ["Kit Noto Devanagari", "fonts/noto-sans-devanagari", "woff", [400, 700], "sans-serif"],
};
export const DEVANAGARI = /[\u0900-\u097F\uA8E0-\uA8FF]/;
const SUBSETS: [string, string][] = [
  ["latin", "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD"],
  ["latin-ext", "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"],
];
const added = new Set<string>();

// Whether the face has a bold cut (script faces don't: they'd be smeared by fake bold).
export const hasBold = (key: string) => !FACES[key] || FACES[key][3].includes(700);

// The faces of `key` added to the page (loaded only when text needs them); the text faces
// (pdfa-fonts) have italic cuts too.
function register(key: string) {
  const f = FACES[key];
  if (!f || added.has(key) || typeof document === "undefined" || typeof FontFace === "undefined") return;
  added.add(key);
  const [family, file, ext, weights] = f;
  const styles = file.startsWith("pdfa-fonts") ? ["normal", "italic"] : ["normal"];
  const whole = key === "deva";
  for (const st of styles) for (const w of weights) for (const [subset, unicodeRange] of whole ? [["", ""]] : SUBSETS) {
    const url = whole ? `${VENDOR}${file}-${w}-${st}.${ext}` : `${VENDOR}${file}-${subset}-${w}-${st}.${ext}`;
    const face: FaceSource = { family, src: `url(${new URL(url, location.href).href}) format("${ext}")`, desc: whole ? { weight: String(w), style: st } : { weight: String(w), style: st, unicodeRange } };
    sources.push(face);
    document.fonts.add(new FontFace(face.family, face.src, face.desc));
  }
}
// Every served face added to the page, as it was added: for a worker to add the same ones
// (the image editor's font matching, shot/fit-job.ts).
export type FaceSource = { family: string; src: string; desc: FontFaceDescriptors };
const sources: FaceSource[] = [];
export const servedSources = () => sources.slice();

// The Devanagari face, loaded for `text` (typing Hindi into a line set in a Latin font: its
// letters come from this face, the same on every device).
export async function ensureDeva(text: string): Promise<void> {
  if (typeof document === "undefined" || typeof FontFace === "undefined" || !DEVANAGARI.test(text)) return;
  register("deva");
  await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 40px "Kit Noto Devanagari"`, text).catch(() => [])));
}

// The served faces a picture's text is matched against (retype.ts), each loaded for `text` in the
// weights and styles matching tries: [key, CSS family]. The same on every device, so a phone
// without Times or Georgia still finds a serif like the picture's.
export async function matchFaces(text: string): Promise<[string, string][]> {
  if (typeof document === "undefined" || typeof FontFace === "undefined") return [];
  const out: [string, string][] = [];
  await Promise.all(Object.entries(FACES).map(async ([key, [family, file, , weights, fallback]]) => {
    if (key === "deva" && !DEVANAGARI.test(text)) return;
    register(key);
    const styles = file.startsWith("pdfa-fonts") ? ["normal", "italic"] : ["normal"];
    try { await Promise.all(styles.flatMap((st) => weights.map((w) => document.fonts.load(`${st} ${w} 40px "${family}"`, text || "A")))); } catch { return; }
    out.push([key, `"${family}", ${fallback}`]);
  }));
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}

// The CSS font family for `key`, loaded for `text` (so canvas draws with it, not a fallback).
export async function cardFont(key: string, text: string, weight: number): Promise<string> {
  if (key === "impact") return `Impact, 'Arial Black', ${SANS}`;
  const f = FACES[key];
  if (!f || typeof document === "undefined" || typeof FontFace === "undefined") return SANS;
  const [family, , , weights, fallback] = f;
  register(key);
  const w = weights.includes(weight) ? weight : weights.reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a));
  try { await document.fonts.load(`${w} 40px "${family}"`, text || "A"); } catch { /* falls back below */ }
  return `"${family}", ${fallback}`;
}
