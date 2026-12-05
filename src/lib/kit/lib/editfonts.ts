// The image editor's fonts: the ones served with the site (fonts.ts, the same on every
// device), the site's own, and common ones a computer or phone has (a missing one falls
// back to the next in its list).
import { CARD_FONTS, cardFont } from "./fonts";

export { CARD_FONTS };
// [key, name, CSS family list]
export const MORE_FONTS: [string, string, string][] = [
  ["site", "AllKit sans (Geist)", "var:--font-geist-sans"], ["site-mono", "AllKit mono (Geist Mono)", "var:--font-geist-mono"],
  ["sys-ui", "System UI", "system-ui, -apple-system, BlinkMacSystemFont, sans-serif"],
  ["sys-arial", "Arial", "Arial, Helvetica, sans-serif"], ["sys-helvetica", "Helvetica", '"Helvetica Neue", Helvetica, Arial, sans-serif'],
  ["sys-segoe", "Segoe UI (Windows)", '"Segoe UI", system-ui, sans-serif'], ["sys-sf", "San Francisco (Apple)", '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif'],
  ["sys-roboto", "Roboto (Android)", 'Roboto, "Helvetica Neue", Arial, sans-serif'], ["sys-inter", "Inter", 'Inter, "Inter Variable", system-ui, sans-serif'],
  ["sys-verdana", "Verdana", "Verdana, Geneva, sans-serif"], ["sys-tahoma", "Tahoma", "Tahoma, Verdana, sans-serif"], ["sys-trebuchet", "Trebuchet MS", '"Trebuchet MS", sans-serif'],
  ["sys-georgia", "Georgia", "Georgia, serif"], ["sys-times", "Times New Roman", '"Times New Roman", Times, serif'],
  ["sys-courier", "Courier New", '"Courier New", Courier, monospace'], ["sys-consolas", "Consolas or Menlo", "Consolas, Menlo, Monaco, monospace"],
  ["sys-comic", "Comic Sans MS", '"Comic Sans MS", "Comic Neue", cursive'], ["sys-impact", "Impact", "Impact, Haettenschweiler, 'Arial Narrow Bold', sans-serif"],
];

// The CSS family for a font key, loaded for `text` so the canvas draws with it.
export async function familyOf(key: string, text: string, weight: number): Promise<string> {
  const more = MORE_FONTS.find((f) => f[0] === key);
  if (!more) return cardFont(key, text, weight);
  let family = more[2];
  if (family.startsWith("var:")) family = `${(typeof document !== "undefined" && getComputedStyle(document.body).getPropertyValue(family.slice(4)).trim()) || "system-ui"}, system-ui, sans-serif`;
  if (typeof document !== "undefined") await document.fonts?.load(`${weight} 16px ${family}`, text || "Aa").catch(() => []);
  return family;
}

// Whether a font on the device (not one served here) is really there: drawn, it differs
// from every generic fallback.
const probe = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(1, 1).getContext("2d") : null;
export function installed(family: string): boolean {
  if (!probe) return false;
  const first = family.split(",")[0].trim();
  if (/^(system-ui|-apple-system|sans-serif|serif|monospace|cursive)$/.test(first)) return true;
  const s = "mmmmmmmmmlli1WQ@#&gy 0Oo";
  return ["monospace", "serif", "sans-serif"].some((fb) => {
    probe.font = `72px ${fb}`;
    const a = probe.measureText(s).width;
    probe.font = `72px ${first}, ${fb}`;
    return Math.abs(probe.measureText(s).width - a) > 0.5;
  });
}
