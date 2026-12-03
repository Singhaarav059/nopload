// File names from a template, for every tool that saves several files.
//
//   {name}    the original file's name, without its extension
//   {n}       the running number; {n:3} pads it to 3 digits (001)
//   {w} {h}   the result's width and height in pixels
//   {page}    the page number (PDF pages); {page:2} pads it
//   {time}    a moment in a video or sound, as 0-01-05.250
//   {date}    today, as 2026-12-03
//   {format}  the format's name (JPG, PNG…); {ext} the extension
//
// The extension is added at the end unless the template already ends with it.

export type NameParts = { name?: string; n: number; w?: number; h?: number; page?: number; time?: number; ext: string; format?: string };
// on: used where naming is optional (the gallery); tools with their own naming ignore it.
export type Naming = { template: string; prefix: string; suffix: string; start: number; on?: boolean };

export const DEFAULT_NAMING: Naming = { template: "{name}-{n:3}", prefix: "", suffix: "", start: 1 };
export const TOKENS = ["{name}", "{n}", "{n:3}", "{w}x{h}", "{page}", "{time}", "{date}", "{format}"] as const;

const pad = (v: number, width?: string) => String(v).padStart(width ? +width : 0, "0");
const clock = (s: number) => {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h}-${String(m).padStart(2, "0")}-${sec.toFixed(3).padStart(6, "0")}`;
};
// Characters no file system takes, and control characters.
const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/\s+$/, "").replace(/^\.+/, "") || "file";

// `n` counts from 0; the template's numbering starts at `start`.
export function makeName(nm: Naming, p: NameParts): string {
  const today = new Date(), date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const body = (nm.template || "{name}").replace(/\{(\w+)(?::(\d+))?\}/g, (all, key: string, width?: string) => {
    switch (key) {
      case "name": return p.name ?? "file";
      case "n": return pad(p.n + nm.start, width);
      case "w": return p.w !== undefined ? String(p.w) : "";
      case "h": return p.h !== undefined ? String(p.h) : "";
      case "page": return p.page !== undefined ? pad(p.page, width) : "";
      case "time": return p.time !== undefined ? clock(p.time) : "";
      case "date": return date;
      case "format": return (p.format ?? p.ext).toUpperCase();
      case "ext": return p.ext;
      default: return all;
    }
  });
  const full = safe(`${nm.prefix}${body}${nm.suffix}`);
  return full.toLowerCase().endsWith(`.${p.ext.toLowerCase()}`) ? full : `${full}.${p.ext}`;
}

// The same name twice gets " (2)", " (3)"… so nothing in a ZIP is overwritten.
export function unique(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const k = n.toLowerCase(), c = seen.get(k) ?? 0;
    seen.set(k, c + 1);
    if (!c) return n;
    const dot = n.lastIndexOf(".");
    return dot > 0 ? `${n.slice(0, dot)} (${c + 1})${n.slice(dot)}` : `${n} (${c + 1})`;
  });
}

// Remembered per tool on this device.
const KEY = (tool: string) => `nopload:naming:${tool}`;
export function loadNaming(tool: string, fallback: Naming = DEFAULT_NAMING): Naming {
  try { const v = JSON.parse(localStorage.getItem(KEY(tool)) ?? "null"); if (v && typeof v.template === "string") return { ...fallback, ...v }; } catch { /* private mode */ }
  return fallback;
}
export function saveNaming(tool: string, nm: Naming) {
  try { localStorage.setItem(KEY(tool), JSON.stringify(nm)); } catch { /* private mode */ }
}
