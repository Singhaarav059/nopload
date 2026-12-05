// Which collected phrases (src/lib/kit/phrases.json, written by
// `node scripts/kit-i18n.mjs scan`) a tool's page needs on the client: its own
// screen's words when it has one (tool.custom), and the run-time wording of the
// modules its run uses. Server side only: the page hands the client just these.
import P from "./phrases.json";
import type { KitTool, Opt } from "./types";
import { imgFmt } from "./fmtopts";

const PHRASES = P as { custom: Record<string, string[]>; msg: Record<string, string[]> };

// Settings a screen borrows from the shared tables (their words are the tools' own phrases).
const SCREEN_OPTS: Record<string, () => Opt[]> = { vframes: () => imgFmt("Save frames as", "jpeg") };
const optWords = (opts: Opt[]) => opts.flatMap((o) => [o.label, o.help, o.group, ...(o.type === "select" ? o.choices.map((c) => (Array.isArray(c) ? c[1] : c)) : [])]).filter((x): x is string => !!x);

// A module's run-time wording, by the tools that can show it; a module not listed goes to every page.
const squeeze = (t: KitTool) => t.custom === "vframes" || !!t.opts?.some((o) => o.key === "e_level");
const MSG_FOR: Record<string, (t: KitTool) => boolean> = {
  "lib/squeeze-time": squeeze,
  fmtopts: squeeze,
  "lib/sheetio": (t) => t.custom === "sheet",
  video: (t) => t.family === "media",
  media: (t) => t.family === "media",
  data: (t) => t.family === "data",
  utilities: (t) => t.family === "utilities",
  images: (t) => t.family === "images",
  // Developer helpers also run the Token Inspector and TOTP codes (security) and Convert Data's YAML, XML and SQL pairs.
  developer: (t) => t.family === "developer" || t.slug === "jwt-inspect" || t.slug === "totp-generator" || t.slug === "data-converter" || t.under === "data-converter",
  // The text diff also runs the developer Diff Checker.
  text: (t) => t.family === "text" || t.slug === "diff-checker",
};

export function pagePhrases(t: KitTool): string[] {
  const out = t.custom ? [...(PHRASES.custom[t.custom] ?? []), ...optWords(SCREEN_OPTS[t.custom]?.() ?? [])] : [];
  for (const [mod, list] of Object.entries(PHRASES.msg)) if ((MSG_FOR[mod] ?? (() => true))(t)) out.push(...list);
  return out;
}
