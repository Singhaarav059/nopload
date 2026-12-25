import type { Part } from "./cite";
import type { PageText } from "./chunk";
const figures = (text: string) => text.normalize("NFKC").match(/[-−]?\p{N}+(?:[.,]\p{N}+)*%?/gu) ?? [];
// A matching number is necessary but insufficient to establish a claim.
export function missingFigures(parts: Part[], pages: PageText[]) {
  const numbers = new Map<number, Set<string>>();
  const source = new Map(pages.map((p) => [p.page, p.text]));
  return parts.flatMap((part) => {
    const cited = part.pages ?? [];
    const missing = [...new Set(figures(part.text))].filter(
      (n) =>
        !cited.some((page) => {
          if (!numbers.has(page)) numbers.set(page, new Set(figures(source.get(page) ?? "")));
          return numbers.get(page)!.has(n);
        }),
    );
    return missing.length ? [{ missing, cited }] : [];
  });
}
