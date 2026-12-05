// Inline style hints for English prose, found on the device: long sentences,
// passive voice, adverbs and weak words. Pure functions; no DOM.
export type Hint = "hard" | "vhard" | "passive" | "adverb" | "weak";
export type Span = { s: number; e: number; kind: Hint };

const IRREGULAR = "awoken|beaten|become|begun|bent|bitten|blown|broken|brought|built|bought|caught|chosen|come|done|drawn|driven|eaten|fallen|felt|fought|found|flown|forgotten|forgiven|frozen|gotten|given|gone|grown|heard|hidden|held|hurt|kept|known|laid|led|left|lent|lost|made|meant|met|paid|put|read|ridden|rung|risen|run|said|seen|sold|sent|set|shaken|shown|shut|sung|sunk|slept|spoken|spent|stolen|struck|sworn|swept|taken|taught|torn|told|thought|thrown|understood|won|worn|woven|written";
const PASSIVE = new RegExp(`\\b(?:am|is|are|was|were|be|been|being)\\s+(?:(?:not|also|often|always|never|still|just|already|then|only)\\s+)?(?:\\p{L}+ed|${IRREGULAR})\\b`, "giu");
// -ly words that are not adverbs of manner.
const LY_OK = new Set("only family early july italy likely lonely lovely friendly silly ugly belly bully holy jelly rally reply supply apply fly ally assembly anomaly butterfly monopoly homily oily curly daily weekly monthly yearly hourly nightly costly deadly elderly lively timely orderly scholarly unlikely".split(" "));
const WEAK = ["very", "really", "just", "quite", "rather", "somewhat", "fairly", "pretty much", "a bit", "a little", "kind of", "sort of", "basically", "actually", "literally", "totally", "probably", "perhaps", "maybe", "seems to", "tends to", "I think", "I believe", "in my opinion", "in order to", "of course", "needless to say"];
const WEAK_RE = new RegExp(`\\b(?:${WEAK.map((x) => x.replace(/ /g, "\\s+")).join("|")})\\b`, "giu");

/** Sentence ranges, keeping offsets into the original text. */
export function sentenceSpans(text: string): { s: number; e: number; words: number }[] {
  const out: { s: number; e: number; words: number }[] = [];
  const re = /[^.!?…\n]*[\p{L}\p{N}][^.!?…\n]*(?:[.!?…]+["')\]’”]*)?/gu;
  for (const m of text.matchAll(re)) {
    const s = m.index + (m[0].length - m[0].trimStart().length), e = m.index + m[0].trimEnd().length;
    const w = (text.slice(s, e).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
    if (w) out.push({ s, e, words: w });
  }
  return out;
}

/** Hints in reading order. Long-sentence marks cover the whole sentence; the word-level ones sit on top. */
export function findHints(text: string, hard = 14, veryHard = 20): Span[] {
  const spans: Span[] = [];
  for (const q of sentenceSpans(text)) {
    if (q.words >= veryHard) spans.push({ s: q.s, e: q.e, kind: "vhard" });
    else if (q.words >= hard) spans.push({ s: q.s, e: q.e, kind: "hard" });
  }
  for (const m of text.matchAll(PASSIVE)) spans.push({ s: m.index, e: m.index + m[0].length, kind: "passive" });
  for (const m of text.matchAll(WEAK_RE)) spans.push({ s: m.index, e: m.index + m[0].length, kind: "weak" });
  for (const m of text.matchAll(/\b\p{L}{3,}ly\b/giu)) if (!LY_OK.has(m[0].toLowerCase())) spans.push({ s: m.index, e: m.index + m[0].length, kind: "adverb" });
  return spans.sort((a, b) => a.s - b.s || b.e - a.e);
}

export function countHints(spans: Span[]): Record<Hint, number> {
  const c: Record<Hint, number> = { hard: 0, vhard: 0, passive: 0, adverb: 0, weak: 0 };
  for (const x of spans) c[x.kind]++;
  return c;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const COLOR: Record<Hint, string> = { hard: "#ffe9a8", vhard: "#ffc9c4", passive: "#c9e4ff", adverb: "#d6f0c2", weak: "#e6d6ff" };
const DARK: Record<Hint, string> = { hard: "#5a4a10", vhard: "#6b2a24", passive: "#1f4466", adverb: "#2f5220", weak: "#473066" };
const KINDS = Object.keys(COLOR) as Hint[];

/** The text with each hint marked. Where marks overlap, the word-level one wins over the sentence one. */
export function hintHtml(text: string, spans: Span[]): string {
  const cuts = new Set<number>([0, text.length]);
  for (const x of spans) { cuts.add(x.s); cuts.add(x.e); }
  const pts = [...cuts].sort((a, b) => a - b);
  const rank: Record<Hint, number> = { hard: 0, vhard: 0, passive: 1, adverb: 2, weak: 3 };
  let body = "";
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], piece = esc(text.slice(a, b));
    const on = spans.filter((x) => x.s <= a && x.e >= b);
    if (!on.length) { body += piece; continue; }
    const top = on.reduce((p, x) => (rank[x.kind] >= rank[p.kind] ? x : p));
    body += `<mark class="${top.kind}">${piece}</mark>`;
  }
  const light = KINDS.map((k) => `mark.${k}{background:${COLOR[k]}}`).join("");
  const dark = KINDS.map((k) => `mark.${k}{background:${DARK[k]}}`).join("");
  return `<style>body{font:15px/1.7 system-ui,sans-serif;margin:0;padding:12px;color:#1d1d1b;white-space:pre-wrap;word-wrap:break-word}mark{color:inherit;border-radius:3px;padding:0}${light}@media (prefers-color-scheme:dark){body{background:#1b1b1a;color:#eee}${dark}}</style>${body}`;
}
