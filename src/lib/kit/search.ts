// Matching a typed search against tools (the kit and the main PDF tools). Every word must be found, but a
// word also matches its common synonyms ("combine" finds Merge, "shrink"
// finds Compress) and its singular or plural, and filler words ("online",
// "free", "file", "size", "to") are ignored unless they're all there is.

const GROUPS = [
  ["merge", "combine", "join"],
  ["compress", "shrink", "reduce", "smaller", "minimize"],
  ["cut", "trim"],
  ["split", "separate"],
  ["jpg", "jpeg"],
  ["tif", "tiff"],
  ["image", "photo", "picture"],
  ["color", "colour"],
  ["grey", "gray"],
  ["audio", "sound"],
  ["video", "movie"],
  ["resume", "résumé"],
  ["remove", "delete", "erase"],
  ["count", "counter"],
  ["generate", "generator", "maker"],
  ["calculate", "calculator"],
  ["convert", "converter"],
  ["qr", "qrcode"],
];
// Short or loose words that expand when typed, but aren't searched for when
// another word is typed ("pic" would match "picker", "clip" "clipboard").
const ONE_WAY: Record<string, string[]> = {
  pic: ["image", "photo", "picture"], img: ["image", "photo", "picture"], pics: ["image", "photo", "picture"],
  clip: ["cut", "trim", "clip"], cv: ["resume", "résumé", "cv"], mp3: ["audio", "mp3"], mp4: ["video", "mp4"],
  make: ["generate", "generator", "maker", "make"], create: ["generate", "generator", "maker", "create"], calc: ["calculate", "calculator", "calc"],
};
const SYN = new Map<string, string[]>(Object.entries(ONE_WAY));
for (const g of GROUPS) for (const w of g) SYN.set(w, g);

const FILLER = new Set(["online", "free", "file", "files", "size", "to", "a", "an", "the", "my", "for", "and", "of", "tool", "tools", "app"]);

// The word, its synonyms, and a singular form ("pdfs" → "pdf", "images" → "image").
function forms(word: string): string[] {
  const out = new Set([word]);
  const singular = word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : "";
  if (singular) out.add(singular);
  for (const w of [...out]) for (const s of SYN.get(w) ?? []) out.add(s);
  return [...out];
}

// A matcher for one query, over any text; reuse it across items.
export function textMatcher(query: string): (text: string) => boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const real = words.filter((w) => !FILLER.has(w));
  const terms = (real.length ? real : words).map(forms);
  if (!terms.length) return () => true;
  return (text) => {
    const hay = text.toLowerCase();
    return terms.every((alts) => alts.some((a) => hay.includes(a)));
  };
}

export type Searchable = { name: string; desc: string; slug: string; keywords?: string; family: string };

export function kitMatcher(query: string): (t: Searchable) => boolean {
  const m = textMatcher(query);
  return (t) => m(`${t.name} ${t.desc} ${t.slug.replace(/-/g, " ")} ${t.keywords ?? ""} ${t.family}`);
}

// Rank actual tool names and explicit format pairs before general descriptions.
export function rankCatalog<T extends Searchable>(query: string, tools: readonly T[], locale: string, limit = 7): T[] {
  const norm = (s: string) => s.normalize("NFKC").toLocaleLowerCase(locale).trim().replace(/[-\s]+/g, " ");
  const n = norm(query);
  if (!n) return [];
  const eligible = kitMatcher(n), byTitle = textMatcher(n);
  const pair = (s: string) => s.replace(/\bjpeg\b/g, "jpg");
  const seen = new Set<string>();
  const ranked: { tool: T; score: number; index: number }[] = [];
  for (const [index, tool] of tools.entries()) {
    if (seen.has(tool.slug) || !eligible(tool)) continue;
    seen.add(tool.slug);
    const name = norm(tool.name), slug = norm(tool.slug);
    const best = (s: string) => s === n ? 100 : s.startsWith(n) ? 75 : s.includes(n) ? 55 : 0;
    const aliases = pair(norm(tool.keywords ?? ""));
    const direct = n.includes(" ") && (` ${aliases} `).includes(` ${pair(n)} `) ? 65 : 0;
    ranked.push({ tool, index, score: Math.max(best(name), best(slug), direct, byTitle(`${name} ${slug}`) ? 35 : 0) });
  }
  return ranked.sort((a, b) => b.score - a.score || a.index - b.index).slice(0, limit).map(({ tool }) => tool);
}
