// The words drawn inside icons ("PDF", "JSON", "01"…) live once per page in a
// hidden sprite (GlyphText.tsx) and icons point at them with <use>. So a
// link's text is only its name: an icon's label never joins the link's text,
// its copy or what a search engine reads.
import { MODS, SUBJECTS } from "./glyphs";
import { TAG_TEXTS } from "./pick";
import type { Op } from "./pen";

const opTexts = (ops: Op[]) => ops.flatMap((o) => (o[0] === "t" ? [o[3] as string] : []));

export const TEXTS: string[] = [...new Set([
  ...TAG_TEXTS,
  ...Object.values(SUBJECTS).flatMap((g) => opTexts(g.ink)),
  ...Object.values(MODS).flatMap(opTexts),
])];
const INDEX = new Map(TEXTS.map((t, i) => [t, i]));
/** the sprite id for a label, or undefined if it isn't in the sprite */
export const textId = (t: string) => (INDEX.has(t) ? `gt${INDEX.get(t)}` : undefined);
