// Which pile a tool lies in on its family's desk, from what its name says it does.
export const PILES = ["convert", "shape", "edit", "make", "check", "more"] as const;
export type PileId = (typeof PILES)[number];

const RULES: [RegExp, PileId][] = [
  [/-to-|\bto\b|convert|export|import/, "convert"],
  [/compress|resize|crop|rotat|flip|shrink|scale|trim|split|merge|join|combine|reduce|optimi|minif|size/, "shape"],
  [/make|maker|generat|creat|builder|draw|record|random|template|design|mockup|qr/, "make"],
  [/check|count|view|inspect|analy|compar|diff|info|meta|valid|test|detect|read|preview|calc|stat|find|search|lookup|hash/, "check"],
  [/edit|remove|add|replace|clean|redact|watermark|filter|adjust|fix|sort|dedupe|blur|sharpen|annotat|format|encode|decode|case|protect|encrypt|decrypt|unlock|sign|stamp/, "edit"],
];

export function pileOf(slug: string, name: string): PileId {
  const hay = `${slug} ${name}`.toLowerCase();
  for (const [re, id] of RULES) if (re.test(hay)) return id;
  return "more";
}
