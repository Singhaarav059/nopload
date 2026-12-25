// What Split PDF will make, before it runs: default ranges that fit the
// file, and the files a choice of ranges or a page count gives. The
// workspace shows them under the options; split() names its parts the same way.

import { baseName, parseRanges } from "./common";

// Pages as a label, 1-based: "4", or "2-5" for a run.
export const rangeLabel = (pages: number[]) =>
  pages.length === 1 ? `${pages[0] + 1}` : `${pages[0] + 1}-${pages[pages.length - 1] + 1}`;

// Convert a reviewed smart plan to the existing editable range format without
// hiding gaps or silently splitting a proposed output into extra files.
export function editableSmartRanges(groups: number[][]): string | null {
  if (!groups.length || groups.some((pages) => !pages.length || pages.some((page, i) => i > 0 && page !== pages[i - 1] + 1))) return null;
  return groups.map(rangeLabel).join(", ");
}

// Any pages as runs: "1-3, 5".
export function runs(pages: number[]) {
  const out: string[] = [];
  for (let i = 0; i < pages.length; ) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(rangeLabel(pages.slice(i, j + 1)));
    i = j + 1;
  }
  return out.join(", ");
}

// A workflow saved before sizes came in KB or MB has its limit as maxMb.
export const sizeFromMb = (o: Record<string, unknown>) =>
  o.maxMb !== undefined && o.maxSize === undefined ? { maxSize: o.maxMb, sizeUnit: "MB" } : {};

// Two halves of the file ("1-2, 3" for three pages); one page stays whole.
export function defaultRanges(total: number) {
  if (total <= 1) return "1";
  const half = Math.ceil(total / 2);
  return `${rangeLabel(Array.from({ length: half }, (_, i) => i))}, ${rangeLabel(Array.from({ length: total - half }, (_, i) => half + i))}`;
}

// The page ranges of each file a split makes, or undefined when that's only
// known once it runs (by size or by bookmarks).
export function rangesPreview(o: { splitMode?: unknown; ranges?: unknown; every?: unknown; mergeRanges?: unknown; splitParts?: unknown; splitCounts?: unknown }, total: number): string[] | undefined {
  if (o.splitMode === "parts" || o.splitMode === "counts" || o.splitMode === "oddeven") {
    const run = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k);
    // Each file's pages joined with "+" ("1+3+5", "2+4+…+98"), so the two files can't run together.
    const every = (from: number) => { const p = run(0, total).filter((i) => i % 2 === from).map((i) => i + 1); return p.length > 4 ? `${p[0]}+${p[1]}+…+${p[p.length - 1]}` : p.join("+"); };
    if (o.splitMode === "oddeven") return total > 1 ? [every(0), every(1)] : ["1"];
    const out: number[][] = [];
    if (o.splitMode === "parts") {
      const n = Math.max(1, Math.min(total, Math.floor(Number(o.splitParts) || 2))), base = Math.floor(total / n), extra = total % n;
      for (let i = 0, at = 0; i < n; i++) { const len = base + (i < extra ? 1 : 0); out.push(run(at, len)); at += len; }
    } else {
      const v = String(o.splitCounts ?? "").split(/[,;\s]+/).filter(Boolean);
      if (!v.length || v.some((x) => !/^\d+$/.test(x) || +x < 1)) return [];
      let at = 0;
      for (const c of v.map(Number)) { if (at >= total) break; const len = Math.min(c, total - at); out.push(run(at, len)); at += len; }
      if (at < total) out.push(run(at, total - at));
    }
    return out.map(rangeLabel);
  }
  if (o.splitMode === "every") {
    const n = Math.max(1, Math.floor(Number(o.every) || 1));
    const out: string[] = [];
    for (let i = 0; i < total; i += n) {
      const last = Math.min(total, i + n) - 1;
      out.push(rangeLabel(last === i ? [i] : [i, last]));
    }
    return out;
  }
  if (o.splitMode !== "ranges" && o.splitMode !== undefined) return undefined;
  const groups = parseRanges(String(o.ranges ?? ""), total);
  if (o.mergeRanges) return groups.length ? [runs(groups.flat())] : [];
  return groups.map(rangeLabel);
}

// The pages (0-based) of each file a split makes, for the split preview, or
// undefined when that's only known once it runs (size, bookmarks, blank
// pages, text). Same plan as rangesPreview.
export function rangesGroups(o: { splitMode?: unknown; ranges?: unknown; every?: unknown; mergeRanges?: unknown; splitParts?: unknown; splitCounts?: unknown }, total: number): number[][] | undefined {
  const run = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k);
  const mode = o.splitMode ?? "ranges";
  if (mode === "oddeven") return total > 1 ? [0, 1].map((r) => run(0, total).filter((i) => i % 2 === r)) : [[0]];
  if (mode === "parts") {
    const n = Math.max(1, Math.min(total, Math.floor(Number(o.splitParts) || 2))), base = Math.floor(total / n), extra = total % n;
    const out: number[][] = [];
    for (let i = 0, at = 0; i < n; i++) { const len = base + (i < extra ? 1 : 0); out.push(run(at, len)); at += len; }
    return out;
  }
  if (mode === "counts") {
    const v = String(o.splitCounts ?? "").split(/[,;\s]+/).filter(Boolean);
    if (!v.length || v.some((x) => !/^\d+$/.test(x) || +x < 1)) return [];
    const out: number[][] = [];
    let at = 0;
    for (const c of v.map(Number)) { if (at >= total) break; const len = Math.min(c, total - at); out.push(run(at, len)); at += len; }
    if (at < total) out.push(run(at, total - at));
    return out;
  }
  if (mode === "every") {
    const n = Math.max(1, Math.floor(Number(o.every) || 1));
    const out: number[][] = [];
    for (let i = 0; i < total; i += n) out.push(run(i, Math.min(n, total - i)));
    return out;
  }
  if (mode !== "ranges") return undefined;
  let groups: number[][];
  try {
    groups = parseRanges(String(o.ranges ?? ""), total);
  } catch {
    return [];
  }
  return o.mergeRanges ? (groups.length ? [groups.flat()] : []) : groups;
}

// Pages as runs, for callers that build a page list ("1-3, 5").
export { runs as pageRuns };

// ── Smart boundaries: where the document changes.
// Each page is reduced to its text lines (top to bottom). The plan looks for
// the first signal that splits the file: "Page 1 of N" starting again, an
// invoice (or order, receipt) number that changes, separator or blank sheets,
// or a letterhead that changes.
export type PageSig = { lines: string[]; blank?: true };
export type SmartSignal = "pageof" | "number" | "separator" | "letterhead" | "qr";
export type SmartPlan = { signal: SmartSignal; groups: number[][]; names: (string | undefined)[]; separators: number[] };
export type SmartReview = { cuts: number[]; omit: number[] };

/** QR markers are page starts, never dividers or filenames. Both preview and
 * export must call this with the same file-scoped one-based detections. */
export function qrSmartPlan(starts: unknown, total: number): SmartPlan | null {
  if (!Number.isSafeInteger(total) || total < 2 || !Array.isArray(starts) || !starts.length) return null;
  if (!starts.every(p => typeof p === "number" && Number.isSafeInteger(p) && p >= 2 && p <= total)) return null;
  const cuts = [...new Set<number>(starts)].map(p => p - 1).sort((a, b) => a - b);
  const groups = toGroups(cuts, total);
  return { signal: "qr", groups, names: groups.map(() => undefined), separators: [] };
}

export function proposedReview(plan: SmartPlan): SmartReview {
  const kept = new Set(plan.groups.flat());
  return { cuts: plan.groups.slice(1).map((group) => group[0]), omit: plan.separators.filter((p) => !kept.has(p)) };
}

// One editable description for both the live preview and the actual export.
// A cut is a page index (start of a part). Only recognized dividers may
// be omitted here, and each remaining source page lands in exactly one PDF.
export function reviewedSmartPlan(plan: SmartPlan, review: unknown, total: number): SmartPlan | null {
  if (!review || typeof review !== "object" || !("cuts" in review) || !("omit" in review)) return null;
  if (!Array.isArray(review.cuts) || !Array.isArray(review.omit)) return null;
  const dividers = new Set(plan.separators);
  if (review.cuts.some((p) => !Number.isInteger(p) || p <= 0 || p >= total)
    || review.omit.some((p) => !dividers.has(p))) return null;
  const omit = new Set<number>(review.omit);
  const cuts = [...new Set<number>(review.cuts)].sort((a, b) => a - b);
  const knownNames = new Map(plan.groups.map((group, i) => [i === 0 ? 0 : group[0], plan.names[i]]));
  const groups: number[][] = [], names: SmartPlan["names"] = [];
  toGroups(cuts, total).forEach((group) => {
    const kept = group.filter((p) => !omit.has(p));
    if (kept.length) { groups.push(kept); names.push(knownNames.get(group[0])); }
  });
  return groups.length ? { ...plan, groups, names } : null;
}

// File names from document titles, with filesystem characters removed and
// repeated titles numbered. An empty title falls back to page numbers.
export function fileNames(titles: (string | undefined)[]) {
  const taken = new Set<string>();
  return titles.map((title) => {
    const clean = (title ?? "").replace(/[\x00-\x1f\x7f/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 120).trim();
    if (!clean) return undefined;
    let name = clean;
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${clean} (${k})`;
    taken.add(name.toLowerCase());
    return `${name}.pdf`;
  });
}

// The dry run and actual split must give the same part names.
export function smartPartNames(file: string, plan: SmartPlan, prefix = false) {
  const stem = baseName(file);
  const names = fileNames(plan.names);
  return uniquePartNames(plan.groups.map((pages, i) => names[i] ? (prefix ? `${stem}-${names[i]}` : names[i]!) : `${stem}-${rangeLabel(pages)}.pdf`));
}

export function uniquePartNames(names: string[]) {
  const used = new Set<string>();
  return names.map((original) => {
    let name = original;
    for (let i = 2; used.has(name.normalize("NFC").toLowerCase()); i++) name = original.replace(/\.pdf$/i, ` (${i}).pdf`);
    used.add(name.normalize("NFC").toLowerCase());
    return name;
  });
}

export function defaultPartNames(file: string, mode: string, groups: number[][], merge = false) {
  const stem = baseName(file);
  if (mode === "oddeven") return groups.map((_, i) => `${stem}-${i ? "even" : "odd"}-pages.pdf`);
  if (mode === "ranges" && merge) return [`${stem}-pages.pdf`];
  return uniquePartNames(groups.map((pages) => `${stem}-${rangeLabel(pages)}.pdf`));
}

export const namedSplitMode = (mode: string) => ["smart", "ranges", "every", "parts", "counts", "oddeven"].includes(mode);

// Local filename-list import. UTF-8 is the default; BOM-tagged UTF-16
// supports plain-text lists saved by older Windows editors.
export const SPLIT_NAMES_MAX_BYTES = 1024 * 1024;
export async function readSplitNames(file: Blob) {
  if (file.size > SPLIT_NAMES_MAX_BYTES) throw new RangeError("filename list is too large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
    : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  const lines = new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/\r\n?/g, "\n");
  if (!lines.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(lines)) throw new TypeError("expected a list of filenames in plain text");
  return lines;
}

// Paste a plain-text list, not a pathname list. Case-equivalent and
// normalization-equivalent names must not collide in the downloaded ZIP.
export function reviewPartNames(defaults: string[], input: string): { names: string[]; supplied: number; error?: "count" | "invalid" } {
  const lines = input.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return { names: defaults, supplied: 0 };
  if (lines.length !== defaults.length) return { names: defaults, supplied: lines.length, error: "count" };
  const stems = lines.map((name) => name.replace(/\.pdf$/i, "").replace(/[\x00-\x1f\x7f/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().replace(/^[. ]+|[. ]+$/g, "").slice(0, 120).trim().normalize("NFC"));
  if (stems.some((name) => !name)) return { names: defaults, supplied: lines.length, error: "invalid" };
  const names = stems.map((name) => /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(name) ? `_${name}.pdf` : `${name}.pdf`);
  return { names: uniquePartNames(names), supplied: lines.length };
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

// "Page 2 of 5", "2 / 5" or "Seite 2 von 5" on one of the last or first lines.
export function pageOf(lines: string[]): { n: number; of: number } | null {
  const edge = [...lines.slice(-4), ...lines.slice(0, 3)];
  for (const raw of edge) {
    const l = flat(raw);
    const m = /\b(?:page|pg|p|seite|página|pagina|pág|sayfa)\.?\s*(\d{1,4})\s*(?:of|\/|von|de|sur|di)\s*(\d{1,4})\b/i.exec(l) || /^[-–—\s]*(\d{1,4})\s*(?:of|\/|von)\s*(\d{1,4})[-–—\s]*$/i.exec(l);
    if (m && +m[1] >= 1 && +m[2] >= +m[1]) return { n: +m[1], of: +m[2] };
  }
  return null;
}

const KEYWORD = /\b(invoice|inv|tax invoice|receipt|bill|credit note|purchase order|order|po|statement|quotation|quote|voucher|challan|rechnung|factura|facture)\b\s*(?:no|nr|num|number|id|#)?\s*[.:#-]?\s*([A-Z0-9][A-Z0-9\-\/.]{2,24})/gi;

// The document number a page prints ("Invoice no. INV-1042"): its label and number.
export function docNumber(lines: string[]): { label: string; num: string } | null {
  const text = flat(lines.join(" "));
  for (const m of text.matchAll(KEYWORD)) {
    const num = m[2].replace(/[.\-\/]+$/, "").toUpperCase();
    if (!/\d/.test(num) || /^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(num) || /^(19|20)\d\d$/.test(num)) continue;
    const label = m[1].toLowerCase() === "inv" ? "Invoice" : m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
    return { label, num };
  }
  return null;
}

const SEPARATOR = /^(?:separator(?: sheet| page)?|divider|batch(?: separator| sheet)?|scan separator|next document|end of document|new document|[-=*_#.\s]{3,})$/i;
// No text layer is not proof of a blank page: it may be a scan, vector art or a form.
export const isSeparator = (s: PageSig) => {
  const lines = s.lines.map(flat).filter(Boolean);
  if (!lines.length) return s.blank === true;
  return lines.length <= 3 && lines.every((l) => SEPARATOR.test(l));
};

const head = (s: PageSig) => flat(s.lines.find((l) => /\p{L}{3}/u.test(l)) ?? "").slice(0, 80);
const headKey = (s: PageSig) => head(s).toLowerCase().replace(/\d+/g, "#");

const toGroups = (starts: number[], total: number) => {
  const bounds = [...new Set([0, ...starts])].sort((a, b) => a - b);
  return bounds.map((b, i) => Array.from({ length: (bounds[i + 1] ?? total) - b }, (_, k) => b + k));
};

// The parts of a document, or null when nothing in the text says where it
// changes. `keepSeparators`: a separator sheet stays at the end of its part.
export function smartSplit(sigs: PageSig[], o: { keepSeparators?: boolean } = {}): SmartPlan | null {
  const total = sigs.length;
  if (total < 2) return null;
  const finish = (signal: SmartSignal, starts: number[], names: (string | undefined)[], separators: number[] = []): SmartPlan | null => {
    const sep = new Set(separators);
    const keep: number[][] = [], keepNames: (string | undefined)[] = [];
    let leading: number[] = [];
    toGroups(starts, total).forEach((g, i) => {
      const pages = g.filter((p) => !sep.has(p));
      if (!pages.length) {
        if (o.keepSeparators) leading.push(...g);
        return;
      }
      // With the separators kept, they close the previous part. Leading ones open the first.
      keep.push(o.keepSeparators ? [...leading, ...g] : pages);
      leading = [];
      keepNames.push(names[i]);
    });
    return keep.length > 1 ? { signal, groups: keep, names: keepNames, separators } : null;
  };

  // 1. "Page 1 of N" starts again.
  const of = sigs.map((s) => pageOf(s.lines));
  const restarts = of.map((p, i) => (p?.n === 1 && i > 0 ? i : -1)).filter((i) => i > 0);
  if (restarts.length) {
    const starts = [0, ...restarts];
    const plan = finish("pageof", starts, starts.map((p) => head(sigs[p]) || undefined));
    if (plan) return plan;
  }

  // 2. The document number changes.
  const nums = sigs.map((s) => docNumber(s.lines));
  if (new Set(nums.filter(Boolean).map((n) => n!.num)).size > 1) {
    const starts: number[] = [], names: (string | undefined)[] = [];
    let cur: string | null = null;
    nums.forEach((n, i) => {
      if (!n || n.num === cur) return;
      // The first numbered page belongs to the first part, even with cover pages before it.
      if (cur !== null) starts.push(i);
      names.push(`${n.label} ${n.num}`);
      cur = n.num;
    });
    const plan = finish("number", starts, names);
    if (plan) return plan;
  }

  // 3. Separator or blank sheets.
  const sep = sigs.map(isSeparator);
  if (sep.some(Boolean)) {
    const starts: number[] = [], separators: number[] = [];
    sep.forEach((is, i) => {
      if (is) separators.push(i);
      else if (i > 0 && sep[i - 1]) starts.push(i);
    });
    const named = toGroups(starts, total).map((g) => { const first = g.find((p) => !sep[p]); return first === undefined ? undefined : head(sigs[first]) || undefined; });
    const plan = finish("separator", starts, named, separators);
    if (plan) return plan;
  }

  // 4. The letterhead changes: a top line that comes back on at least two
  // pages, then another one that does too.
  const keys = sigs.map(headKey);
  const seen = new Map<string, number>();
  for (const k of keys) if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
  const starts: number[] = [];
  let cur = "";
  keys.forEach((k, i) => {
    if (!k || (seen.get(k) ?? 0) < 2) return;
    if (cur && k !== cur) starts.push(i);
    cur = k;
  });
  if (starts.length) return finish("letterhead", starts, [0, ...starts].map((p) => head(sigs[p]) || undefined));
  return null;
}

// What each page says, top to bottom, read from the text layer (cached per
// file). Only pages with no drawing operators or annotations can be dropped as blank.
const sigCache = new WeakMap<Blob, Promise<PageSig[]>>();
export function readSignatures(file: File, progress?: (done: number, total: number) => void): Promise<PageSig[]> {
  let p = sigCache.get(file);
  if (!p) {
    p = (async () => {
      const { docFor } = await import("./thumbs");
      const { pageText } = await import("./text");
      const doc = await docFor(file);
      const out: PageSig[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        try {
          const lines = (await pageText(page, { upright: true })).lines.map((l) => l.text);
          const signature: PageSig = { lines };
          if (!lines.some((line) => line.trim())) {
            try {
              const ops = await page.getOperatorList();
              if (!ops.fnArray.length && !(await page.getAnnotations()).length) signature.blank = true;
            } catch { /* Content could not be ruled out; preserve the page. */ }
          }
          out.push(signature);
        } finally {
          page.cleanup();
        }
        progress?.(i, doc.numPages);
      }
      return out;
    })();
    sigCache.set(file, p);
    p.catch(() => sigCache.delete(file));
  }
  return p;
}

// File names from bookmark titles: characters file systems refuse become
// spaces, and a name that's taken gets a number ("Notes (2).pdf"). No title
// leaves the part to its page numbers.
export function fileNames(titles: (string | undefined)[]) {
  const taken = new Set<string>();
  return titles.map((title) => {
    const clean = (title ?? "").replace(/[\x00-\x1f\x7f/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 120).trim();
    if (!clean) return undefined;
    let name = clean;
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${clean} (${k})`;
    taken.add(name.toLowerCase());
    return `${name}.pdf`;
  });
}
