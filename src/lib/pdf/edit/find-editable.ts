/** Find one real, unambiguous editable range; never guess from a normalized search hit. */
export function uniqueEditableMatch<T extends { id: string }>(
  paras: readonly T[], charsFor: (para: T) => readonly { u: string }[],
  query: string, matchCase: boolean, wholeWords: boolean,
): { para: T; from: number; to: number } | null {
  const term = query.trim();
  if (!term) return null;
  const word = "[\\p{L}\\p{M}\\p{N}_]";
  const beforeWord = new RegExp(word + "$", "u"), afterWord = new RegExp("^" + word, "u");
  const quote = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Look ahead to count overlapping matches as ambiguous too.
  const pattern = new RegExp("(?=(" + quote + "))", matchCase ? "gu" : "giu");
  let hit: { para: T; from: number; to: number } | null = null;
  for (const para of paras) {
    const chars = charsFor(para);
    const raw = chars.map(({ u }) => u).join("");
    for (const m of raw.matchAll(pattern)) {
      const start = m.index, end = start + m[1].length;
      if (wholeWords && (beforeWord.test(raw.slice(0, start)) || afterWord.test(raw.slice(end)))) continue;
      if (hit) return null;
      let from = -1, to = -1, offset = 0;
      for (let i = 0; i <= chars.length; i++) {
        if (offset === start) from = i;
        if (offset === end) { to = i; break; }
        offset += chars[i]?.u.length ?? 0;
      }
      // A hit splitting a native glyph/text cluster is unsafe to edit.
      if (from < 0 || to <= from) return null;
      hit = { para, from, to };
    }
  }
  return hit;
}
