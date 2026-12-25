// Each tool remembers the settings it was last used with, on this device only
// (as iLovePDF's Tool Settings do, but without an account): choices, switches,
// numbers, colours and positions. Never text, passwords, pictures or fonts:
// those belong to one file (a page range, a watermark's words, a password),
// not to the way someone likes a tool. And whether results download by themselves.

type Def = { key: string; type: string; default?: unknown; secret?: boolean; choices?: unknown[]; custom?: unknown };

const KEPT = new Set(["select", "multi", "toggle", "number", "range", "color", "position"]);
const key = (tool: string) => `allkit:settings:${tool}`;
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode: nothing kept */ } };

const kept = (d: Def) => KEPT.has(d.type) && !d.secret && !/password/i.test(d.key);
// A value this setting can hold: the right kind, and for a list one of its choices (or a typed one where typing is allowed).
function fits(d: Def, v: unknown) {
  if (d.type === "toggle") return typeof v === "boolean";
  if (d.type === "number" || d.type === "range") return typeof v === "number" ? Number.isFinite(v) : typeof v === "string" && v.trim() !== "" && Number.isFinite(+v);
  if (typeof v !== "string") return false;
  if (d.type === "select" && d.choices && !d.custom) return d.choices.some((c) => (Array.isArray(c) ? c[0] : c) === v);
  return true;
}

// The settings worth keeping on this device: remembered ones and named presets.
export function localSettings(defs: readonly Def[], v: Record<string, unknown>) {
  return Object.fromEntries(defs.filter((d) => kept(d) && Object.hasOwn(v, d.key) && fits(d, v[d.key])).map((d) => [d.key, v[d.key]]));
}

// Settings that leave the device (shared links, exported workflows): fixed choices only. A value
// someone typed stays in this browser.
export function portableSettings(defs: readonly Def[], v: Record<string, unknown>) {
  return Object.fromEntries(defs.filter((d) => kept(d) && Object.hasOwn(v, d.key) && fits({ ...d, custom: undefined }, v[d.key])).map((d) => [d.key, v[d.key]]));
}

// The settings remembered for this tool that still fit its options.
export function savedSettings(tool: string, defs: readonly Def[]): Record<string, unknown> {
  const raw = read(key(tool));
  if (!raw) return {};
  let v: Record<string, unknown>;
  try { v = JSON.parse(raw); } catch { return {}; }
  if (!v || typeof v !== "object") return {};
  return localSettings(defs, v);
}

// Keeps the settings that differ from the tool's defaults; none differing, nothing is kept.
export function saveSettings(tool: string, defs: readonly Def[], values: Record<string, unknown>) {
  const out = Object.fromEntries(defs.filter((d) => kept(d) && d.key in values && values[d.key] !== d.default && String(values[d.key]) !== String(d.default) && fits(d, values[d.key])).map((d) => [d.key, values[d.key]]));
  write(key(tool), Object.keys(out).length ? JSON.stringify(out) : null);
}

export const forgetSettings = (tool: string) => write(key(tool), null);

// Whether results download by themselves when they're ready.
const AUTO = "allkit:autodownload";
export const autoDownload = () => read(AUTO) === "1";
export const setAutoDownload = (on: boolean) => write(AUTO, on ? "1" : null);
