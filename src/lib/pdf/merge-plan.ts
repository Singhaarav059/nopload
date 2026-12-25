import { parseRanges } from "./common";
export function mergePlan(counts: number[], o: Record<string, unknown>) {
  const ranges = String(o.mergePages ?? "").split(/\r?\n/);
  return counts.flatMap((total, i) => {
    const typed = ranges[i]?.trim();
    const pages = o.mergeFirstPages ? (total ? [0] : [])
      : typed && typed.toLowerCase() !== "all"
        ? parseRanges(typed, total).flat()
        : Array.from({ length: total }, (_, p) => p);
    if (!pages.length) throw Error("Check ranges");
    const mapped = pages.map((page) => ({ file: i, page }));
    if (i < counts.length - 1) {
      if (o.mergeDuplex && pages.length % 2) mapped.push({ file: -1, page: -1 });
      if (o.mergeSeparator) mapped.push({ file: -1, page: -1 });
    }
    return mapped;
  });
}
