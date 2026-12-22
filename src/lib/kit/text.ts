import { diffChars, diffLines, diffWords, diffWordsWithSpace } from "diff";
import { type KitTool, type Out, type Opt, type Vals, lines, fmt, num, sel, tog, nm, tx, ta, own, pairOf } from "./types";
import { markdownToHtml, markdownToc, markdownWithToc, htmlToMarkdown, formatMarkdown, MD_CSS } from "./lib/markdown";
import { km } from "./msg";
import { smsResult } from "./sms-result";
import { PDF_EXTRA_TOOLS } from "./pdf";
import { findHints, countHints, hintHtml } from "./lib/stylehints";

// User-perceived characters, so 👍🏽, flags and accents stay whole when reversed.
const graphemes = (s: string) => typeof Intl.Segmenter === "function" ? Array.from(new Intl.Segmenter().segment(s), (x) => x.segment) : [...s];

const SAMPLE = `The quick brown fox jumps over the lazy dog.  It was a bright, cold day in April.
Visit https://example.com or write to hello@example.com — #privacy matters, says @allkit.

the quick brown fox jumps over the lazy dog.
Call +1 (555) 010-2030 before 5 pm; it costs 12.50 or 3,000 points.`;

const MD_SAMPLE = `# Project notes

A **bold** idea with _a little_ ~~doubt~~ and \`inline code\`.

## Tasks
- [x] Draft the outline
- [ ] Share with the team
  - ask about the budget

| Item | Qty | Price |
| ---- | --: | ----: |
| Tea  | 2   | 4.50  |

> Files never leave your device.

[AllKit](https://allkit.site)
`;

// Minutes as "45 s", "3 min" or "1 h 5 min".
const dur = (min: number) => { const sec = Math.round(min * 60); return sec < 60 ? `${sec} s` : sec < 3600 ? km("{n} min", { n: Math.round(sec / 60) }) : km("{h} h {m} min", { h: Math.floor(sec / 3600), m: Math.round((sec % 3600) / 60) }); };

// Word splitting that respects letters in any script.
// Hemingway-style marks: the text again with long sentences, passive voice, adverbs and weak words highlighted, and what each colour means.
const styleParts = (text: string, o: Vals): Out[] => {
  if (!o.hints || !text.trim()) return [];
  const long = Math.max(6, +o.long || 14), spans = findHints(text, long, Math.round(long * 1.4)), c = countHints(spans);
  return [
    { stats: [[km("Hard sentences (yellow)"), fmt(c.hard)], [km("Very hard sentences (red)"), fmt(c.vhard)], [km("Passive voice (blue)"), fmt(c.passive)], [km("Adverbs (green)"), fmt(c.adverb)], [km("Weak words (purple)"), fmt(c.weak)]], note: km("Hints are for English. Long sentences are hard to follow: split them. Passive voice hides who acts. Adverbs and weak words can often go.") },
    { html: hintHtml(text, spans) },
  ];
};

// Combining marks and join controls belong to the written word, not a new word.
const words = (s: string) => s.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}\u200c\u200d'’-]*/gu) ?? [];
const sentences = (s: string) => s.split(/(?<=[.!?…])\s+(?=\S)/u).filter((x) => /[\p{L}\p{N}]/u.test(x));
const paragraphs = (s: string) => s.split(/\n\s*\n/).filter((p) => p.trim());
const tokens = (s: string) => s
  .replace(/([a-z\d])([A-Z])/g, "$1 $2")
  .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
  .split(/[^\p{L}\p{N}]+/u)
  .filter(Boolean);
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
const SMALL = new Set("a an and as at but by for in nor of on or per the to vs via with".split(" "));
const ALWAYS_SMALL = new Set("a an and as at but by for in nor of on or per the to vs via with up off out so yet from into onto over upon".split(" "));
export type CaseOpts = { acronyms?: boolean; ascii?: boolean; title?: "smart" | "all" | "first"; loc?: string };
// The case of each line of `s`. acronyms: ID, URL and HTTP stay capitals in
// camel, Pascal and Title case; ascii: accents dropped (café → cafe).
export const caseOf = (s: string, kind: string, co: CaseOpts = {}) => (co.ascii ? s.normalize("NFKD").replace(/[̀-ͯ]/g, "") : s).split(/\n/).map((line) => {
  const t = tokens(line);
  const keep = (w: string, f: (w: string) => string) => (co.acronyms && w.length > 1 && w === w.toUpperCase() && /\p{L}/u.test(w) ? w : f(w));
  // Language rules (Turkish dotted İ, Greek capitals without accents); none: the same everywhere.
  const lo = (x: string) => (co.loc ? x.toLocaleLowerCase(co.loc) : x.toLowerCase()), up = (x: string) => (co.loc ? x.toLocaleUpperCase(co.loc) : x.toUpperCase());
  // A line typed in capitals throughout has no acronyms to keep: every word would look like one.
  const letters = line.match(/\p{L}/gu) ?? [], shouty = letters.length > 3 && letters.filter((c) => c !== c.toLowerCase()).length / letters.length > 0.6;
  const lower = (x: string) => (co.acronyms && !shouty ? x.replace(/[\p{L}\p{N}]+/gu, (w) => keep(w, lo)) : lo(x));
  switch (kind) {
    case "camel": return t.map((w, i) => (i ? keep(w, cap) : w.toLowerCase())).join("");
    case "pascal": return t.map((w) => keep(w, cap)).join("");
    case "snake": return t.map((w) => w.toLowerCase()).join("_");
    case "kebab": return t.map((w) => w.toLowerCase()).join("-");
    case "constant": return t.map((w) => w.toUpperCase()).join("_");
    case "dot": return t.map((w) => w.toLowerCase()).join(".");
    case "path": return t.map((w) => w.toLowerCase()).join("/");
    case "train": return t.map((w) => keep(w, cap)).join("-");
    case "lower": return lower(line);
    case "upper": return up(line);
    case "title": {
      const ws = [...line.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu)];
      const lastAt = ws.length ? ws[ws.length - 1].index : -1;
      return line.replace(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu, (w, i) => {
        if (co.acronyms && w.length > 1 && w === w.toUpperCase() && /\p{L}/u.test(w)) return w;
        const lw = w.toLowerCase();
        if (co.title === "first") return i === ws[0]?.index ? cap(w) : lw;
        if (co.title !== "all" && i > 0 && i !== lastAt && (SMALL.has(lw) || ALWAYS_SMALL.has(lw)) && !/[:.!?]\s*$/.test(line.slice(0, i))) return lw;
        return cap(w);
      });
    }
    case "sentence": return lower(line).replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (_, a, b) => a + up(b)).replace(/\bi\b/g, "I");
    case "alternating": return [...line].map((c, i) => (i % 2 ? c.toUpperCase() : c.toLowerCase())).join("");
    case "inverse": return [...line].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join("");
    default: return line;
  }
}).join("\n");

// Cyrillic, Greek and the Latin letters NFKD can't split get spelled in ASCII;
// other scripts (Chinese, Arabic, Hindi…) stay as they are, as modern URLs allow.
const TRANSLIT: Record<string, string> = Object.fromEntries([
  ..."а a б b в v г g д d е e ё yo ж zh з z и i й y к k л l м m н n о o п p р r с s т t у u ф f х kh ц ts ч ch ш sh щ shch ъ _ ы y ь _ э e ю yu я ya і i ї yi є ye ґ g ў u".split(" ").reduce<string[][]>((a, x, i) => (i % 2 ? a[a.length - 1].push(x) : a.push([x]), a), []),
  ..."α a β v γ g δ d ε e ζ z η i θ th ι i κ k λ l μ m ν n ξ x ο o π p ρ r σ s ς s τ t υ y φ f χ ch ψ ps ω o".split(" ").reduce<string[][]>((a, x, i) => (i % 2 ? a[a.length - 1].push(x) : a.push([x]), a), []),
  ["ß", "ss"], ["æ", "ae"], ["ø", "o"], ["œ", "oe"], ["ł", "l"], ["đ", "d"], ["ð", "d"], ["þ", "th"], ["ı", "i"],
].map(([k, v]) => [k, v === "_" ? "" : v]));
export const slug = (s: string, sep = "-", lower = true) => (lower ? s.normalize("NFKD").replace(/[̀-ͯ]/g, "").normalize("NFC").toLowerCase() : s.normalize("NFKD").replace(/[̀-ͯ]/g, "").normalize("NFC"))
  .replace(/[^\x00-\x7f]/g, (c) => { const l = TRANSLIT[c.toLowerCase()]; return l === undefined ? c : c === c.toLowerCase() ? l : cap(l); })
  .replace(/[^\p{L}\p{M}\p{N}]+/gu, sep).replace(new RegExp(`^\\${sep}+|\\${sep}+$`, "g"), "");

const LOREM = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum".split(" ");
const rnd = (n: number) => Math.floor(Math.random() * n);
const loremSentence = () => {
  const w = Array.from({ length: 6 + rnd(10) }, () => LOREM[rnd(LOREM.length)]);
  return cap(w.join(" ")) + ".";
};

// Unicode letter styles (Mathematical Alphanumeric Symbols and friends).
const styled = (s: string, upper: number, lower: number, digit?: number, exceptions: Record<string, string> = {}) =>
  [...s].map((c) => {
    if (exceptions[c]) return exceptions[c];
    const k = c.charCodeAt(0);
    if (k >= 65 && k <= 90) return String.fromCodePoint(upper + k - 65);
    if (k >= 97 && k <= 122) return String.fromCodePoint(lower + k - 97);
    if (digit && k >= 48 && k <= 57) return String.fromCodePoint(digit + k - 48);
    return c;
  }).join("");
const SCRIPT_EX: Record<string, string> = { B: "ℬ", E: "ℰ", F: "ℱ", H: "ℋ", I: "ℐ", L: "ℒ", M: "ℳ", R: "ℛ", e: "ℯ", g: "ℊ", o: "ℴ" };
const ITALIC_EX: Record<string, string> = { h: "ℎ" };
export const FANCY: Record<string, (s: string) => string> = {
  bold: (s) => styled(s, 0x1d400, 0x1d41a, 0x1d7ce),
  italic: (s) => styled(s, 0x1d434, 0x1d44e, undefined, ITALIC_EX),
  boldItalic: (s) => styled(s, 0x1d468, 0x1d482),
  script: (s) => styled(s, 0x1d49c, 0x1d4b6, undefined, SCRIPT_EX),
  boldScript: (s) => styled(s, 0x1d4d0, 0x1d4ea),
  fraktur: (s) => styled(s, 0x1d504, 0x1d51e, undefined, { C: "ℭ", H: "ℌ", I: "ℑ", R: "ℜ", Z: "ℨ" }),
  doubleStruck: (s) => styled(s, 0x1d538, 0x1d552, 0x1d7d8, { C: "ℂ", H: "ℍ", N: "ℕ", P: "ℙ", Q: "ℚ", R: "ℝ", Z: "ℤ" }),
  sans: (s) => styled(s, 0x1d5a0, 0x1d5ba, 0x1d7e2),
  sansBold: (s) => styled(s, 0x1d5d4, 0x1d5ee, 0x1d7ec),
  monospace: (s) => styled(s, 0x1d670, 0x1d68a, 0x1d7f6),
  fullwidth: (s) => [...s].map((c) => { const k = c.charCodeAt(0); return k > 32 && k < 127 ? String.fromCharCode(k + 0xfee0) : c === " " ? "　" : c; }).join(""),
  bubble: (s) => [...s].map((c) => { const k = c.charCodeAt(0); return k >= 65 && k <= 90 ? String.fromCodePoint(0x24b6 + k - 65) : k >= 97 && k <= 122 ? String.fromCodePoint(0x24d0 + k - 97) : k >= 49 && k <= 57 ? String.fromCodePoint(0x2460 + k - 49) : c === "0" ? "⓪" : c; }).join(""),
  squared: (s) => [...s.toUpperCase()].map((c) => { const k = c.charCodeAt(0); return k >= 65 && k <= 90 ? String.fromCodePoint(0x1f130 + k - 65) : c; }).join(""),
  smallCaps: (s) => [...s].map((c) => "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ"["abcdefghijklmnopqrstuvwxyz".indexOf(c.toLowerCase())] && /[a-z]/.test(c) ? "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ"["abcdefghijklmnopqrstuvwxyz".indexOf(c)] : c).join(""),
  strike: (s) => [...s].map((c) => c + "̶").join(""),
  underline: (s) => [...s].map((c) => c + "̲").join(""),
  upsideDown: (s) => {
    const a = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?'\"()[]{}<>&_";
    const b = "ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz∀ꓭƆꓷƎℲ⅁HIſꓘ⅂WNOԀΌꓤS⊥∩ΛMX⅄Z0ƖᄅƐㄣϛ9ㄥ86˙'¡¿,„)(][}{><⅋‾";
    return [...s].reverse().map((c) => { const i = a.indexOf(c); return i < 0 ? c : [...b][i]; }).join("");
  },
};
// Back to plain letters: NFKC folds most styled letters; combining marks go.
const plain = (s: string) => s.normalize("NFKC").replace(/[̶̲]/g, "");

const STOP = new Set("the a an and or of to in on at for is it this that with as by be are was were from i you he she we they not but have has had do does did will would can could should my your our their his her its them us me so if then than there here what which who when where why how all any some no more most other such only own same too very just also into over after before about up out".split(" "));
// The most used words, as a share of all words.
const density = (s: string, top: number, skipStop: boolean): Out => {
  const all = words(s.toLowerCase());
  const f = new Map<string, number>();
  for (const w of all) if (!(skipStop && STOP.has(w)) && !/^\d+$/.test(w)) f.set(w, (f.get(w) ?? 0) + 1);
  return { table: { head: [km("Keyword"), km("Times"), km("Density")], rows: [...f].sort((a, b) => b[1] - a[1]).slice(0, top).map(([w, n]) => [w, n, `${fmt((n / Math.max(1, all.length)) * 100, 1)}%`]) } };
};

const count = (s: string, readWpm = 238, speakWpm = 150): Out => {
  const w = words(s);
  return {
    stats: [
      [km("Words"), fmt(w.length)],
      [km("Characters"), fmt([...s].length)],
      [km("Without spaces"), fmt([...s.replace(/\s/g, "")].length)],
      [km("Sentences"), fmt(sentences(s).length)],
      [km("Paragraphs"), fmt(paragraphs(s).length)],
      [km("Lines"), fmt(s ? lines(s).length : 0)],
      [km("Reading time"), dur(w.length / readWpm)],
      [km("Speaking time"), dur(w.length / speakWpm)],
    ],
  };
};

// A list of matches, deduplicated, sorted and joined as asked.
const listOut = (m: string[], o: Record<string, unknown>): Out => {
  let r = m;
  if (o.unique) r = [...new Set(r)];
  if (o.sort) r = [...r].sort((a, b) => a.localeCompare(b));
  return r.length ? { text: r.join(String(o.sep ?? "\n")), name: "list.txt" } : { stats: [[km("Found"), 0]], note: km("Nothing found in this text.") };
};
// Hashtags or mentions, with counts when asked.
const tagList = (m: string[], o: Record<string, unknown>, what: string): Out => {
  let r = m.map((x) => (o.lower ? x.toLowerCase() : x));
  if (!o.hash) r = r.map((x) => x.slice(1));
  if (o.count) {
    const f = new Map<string, number>(); for (const x of r) f.set(x, (f.get(x) ?? 0) + 1);
    return { table: { head: [what, km("Times")], rows: [...f].sort((a, b) => b[1] - a[1]) } };
  }
  return listOut(r, o);
};

const t = (x: Omit<KitTool, "family" | "input" | "live"> & Partial<Pick<KitTool, "input" | "live">>): KitTool =>
  ({ family: "text", input: "text", live: true, sample: SAMPLE, ...x });

const CODE_CASES = new Set(["camel", "pascal", "snake", "kebab", "constant", "dot", "path", "train"]);
const CONVERTER_ACRONYM_CASES = ["title", "camel", "pascal", "train"];
const caseOpts = (kind: string): KitTool["opts"] => [
  ...(kind === "title" ? [sel("title", "Style", [["smart", "Smart: small words (a, of, the) stay lower"], ["all", "Every word capitalised"], ["first", "Only the first word"]])] : []),
  ...(["camel", "pascal", "train", "title"].includes(kind) ? [tog("acronyms", "Keep acronyms in capitals (ID, URL, NASA)", true)] : []),
  ...(CODE_CASES.has(kind) ? [tog("ascii", "Remove accents (café → cafe)", true)] : []),
  ...(kind === "lower" || kind === "sentence" ? [{ ...tog("acronyms", "Keep acronyms in capitals (ID, URL, NASA)", kind === "sentence"), help: "A line typed all in capitals is lowered anyway." }] : []),
  ...(["lower", "upper", "sentence"].includes(kind) ? [sel("loc", "Language rules", [["", "Standard"], ["tr", "Turkish, Azerbaijani (i ↔ İ, ı ↔ I)"], ["el", "Greek (capitals drop accents)"], ["lt", "Lithuanian"]])] : []),
];
const caseTool = (slugName: string, name: string, kind: string, example: string) =>
  t({ slug: slugName, name, desc: `Convert text to ${example}, line by line`, opts: caseOpts(kind), run: ({ text, o }) => caseOf(text, kind, { acronyms: !!o.acronyms, ascii: !!o.ascii, title: (o.title as CaseOpts["title"]) ?? "smart", loc: o.loc ? String(o.loc) : undefined }), sample: "hello world from AllKit\nuser account ID" });

const fancyTool = (slugName: string, name: string, key: string, desc: string) =>
  t({ slug: slugName, name, desc, sample: "AllKit makes files feel light",
    opts: [sel("style", "Style", Object.keys(FANCY).map((k) => [k, k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())] as [string, string]), key), tog("all", "Also show every other style"), { ...tx("only", "Style only these words (empty = all)", ""), help: "Comma-separated, e.g. “files, light”." }],
    run: ({ text, o }) => {
      const f = FANCY[String(o.style)] ?? FANCY[key];
      const only = String(o.only).split(",").map((w) => w.trim()).filter(Boolean);
      const apply = (g: (s: string) => string) => (only.length ? text.replace(new RegExp(`(${only.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "giu"), (m) => g(m)) : g(text));
      const main = { text: apply(f), name: "fancy.txt" };
      return o.all ? { parts: [main, { table: { head: [km("Style"), km("Text")], rows: Object.entries(FANCY).map(([k, g]) => [k.replace(/([A-Z])/g, " $1").toLowerCase(), apply(g)]) } }] } : main;
    } });

export const TEXT_TOOLS: KitTool[] = [
  t({
    slug: "text-cleaner", name: "Text Cleaner", desc: "Clean up messy text in one go: spaces, empty lines, duplicates, invisible characters, HTML, links, emoji and more", featured: true,
    opts: [
      { ...tog("trim", "Trim each line", true), group: "Spaces and lines" }, tog("spaces", "Collapse repeated spaces", true), tog("empty", "Remove empty lines", true), tog("joinWrapped", "Join lines broken mid-sentence"), tog("dedupe", "Remove duplicate lines"), tog("sort", "Sort lines"),
      { ...tog("nonPrint", "Remove invisible characters (zero-width, soft hyphens)", true), group: "Characters" }, tog("smart", "Straighten smart quotes and dashes"), tog("accents", "Remove accents (café → cafe)"), tog("emoji", "Remove emoji"), tog("punct", "Remove punctuation"), tog("digits", "Remove numbers"),
      { ...tog("strip", "Strip HTML tags"), group: "Remove" }, tog("urls", "Remove links"), tog("emails", "Remove email addresses"), tx("chars", "Remove these characters", ""),
      { ...sel("case", "Change case", [["", "Leave as is"], ["lower", "lower case"], ["upper", "UPPER CASE"], ["sentence", "Sentence case"]]), group: "Case" },
    ],
    run: ({ text, o }) => {
      let s = text.replace(/\r\n?/g, "\n");
      if (o.strip) s = s.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
      if (o.urls) s = s.replace(/\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi, "");
      if (o.emails) s = s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "");
      if (o.smart) s = s.replace(/[“”„«»]/g, '"').replace(/[‘’‚‹›]/g, "'").replace(/[–—]/g, "-").replace(/…/g, "...");
      if (o.nonPrint) s = s.replace(/[​-‍⁠﻿­]/g, "").replace(/ /g, " ");
      if (o.accents) s = s.normalize("NFKD").replace(/[̀-ͯ]/g, "").normalize("NFC");
      if (o.emoji) s = s.replace(/\p{Extended_Pictographic}(‍\p{Extended_Pictographic}|️|[\u{1f3fb}-\u{1f3ff}])*/gu, "");
      if (o.punct) s = s.replace(/[\p{P}\p{S}]/gu, (c) => (c === "\n" ? c : ""));
      if (o.digits) s = s.replace(/\p{N}/gu, "");
      if (o.chars) for (const c of [...String(o.chars)]) s = s.split(c).join("");
      if (o.joinWrapped) s = s.replace(/([^\n.!?:;])\n(?=[\p{Ll}])/gu, "$1 ");
      let l = lines(s);
      if (o.spaces) l = l.map((x) => x.replace(/[ \t]{2,}/g, " "));
      if (o.trim) l = l.map((x) => x.trim());
      if (o.empty) l = l.filter((x) => x.trim());
      if (o.dedupe) l = [...new Set(l)];
      if (o.sort) l = [...l].sort((a, b) => a.localeCompare(b));
      s = l.join("\n");
      if (o.case) s = caseOf(s, String(o.case));
      return s;
    },
  }),
  t({ slug: "text-analyzer", name: "Text Analyzer", desc: "Words, sentences, paragraphs, reading time, readability and the top words", featured: true,
    opts: [{ ...tog("hints", "Show style hints in the text", true), group: "Style" }, { ...nm("long", "Long sentence from", 14, 6, 60, 1, "words"), when: { key: "hints", is: [true] } }, nm("top", "Top words to list", 15, 1, 200), nm("min", "Shortest word to list", 4, 1, 30), tog("stop", "Skip common words", true), nm("read", "Reading speed", 238, 50, 1000, 1, "wpm")],
    run: ({ text, o }) => {
      const w = words(text.toLowerCase());
      const freq = new Map<string, number>();
      for (const x of w) if ([...x].length >= +o.min && !(o.stop && STOP.has(x))) freq.set(x, (freq.get(x) ?? 0) + 1);
      const top = [...freq].sort((a, b) => b[1] - a[1]).slice(0, +o.top).map(([x, n]) => [x, n, `${fmt((n / Math.max(1, w.length)) * 100, 1)}%`]);
      const avg = w.length ? w.reduce((a, x) => a + x.length, 0) / w.length : 0;
      const sents = sentences(text);
      const syll = (x: string) => Math.max(1, (x.toLowerCase().replace(/e$/, "").match(/[aeiouy]+/g) ?? []).length);
      const syl = w.reduce((a, x) => a + syll(x), 0);
      const fk = w.length && sents.length ? 206.835 - 1.015 * (w.length / sents.length) - 84.6 * (syl / w.length) : 0;
      const grade = w.length && sents.length ? 0.39 * (w.length / sents.length) + 11.8 * (syl / w.length) - 15.59 : 0;
      const ease = fk >= 90 ? km("Very easy") : fk >= 70 ? km("Easy") : fk >= 60 ? km("Plain English") : fk >= 50 ? km("Fairly hard") : fk >= 30 ? km("Hard") : km("Very hard");
      return { parts: [count(text, +o.read || 238), { stats: [[km("Average word length"), fmt(avg, 1)], [km("Unique words"), fmt(new Set(w).size)], [km("Lexical density"), `${fmt((new Set(w).size / Math.max(1, w.length)) * 100, 0)}%`], [km("Reading ease (Flesch)"), `${fmt(fk, 0)} · ${ease}`], [km("School grade (Flesch-Kincaid)"), fmt(Math.max(0, grade), 1)], [km("Longest word"), w.reduce((a, x) => (x.length > a.length ? x : a), "") || "—"]], note: km("Readability scores are made for English.") }, { table: { head: [km("Word"), km("Count"), km("Density")], rows: top } }, ...styleParts(text, o)] };
    } }),
  t({ slug: "word-counter", name: "Word Counter", desc: "Count words, characters, sentences and paragraphs as you type, with reading time, a word goal and keyword density", featured: true,
    opts: [
      { ...nm("goal", "Word goal (0 = none)", 0, 0, 1000000), group: "Goal" },
      { ...nm("read", "Reading speed", 238, 50, 1000, 1, "wpm"), group: "Timing", help: "238 is the average adult silent reading speed." },
      nm("speak", "Speaking speed", 150, 50, 400, 1, "wpm"),
      { ...tog("density", "Show keyword density", true), group: "Keywords" },
      { ...nm("top", "Keywords to list", 10, 1, 100), when: { key: "density", is: [true] } },
      { ...tog("stop", "Skip common words (the, and, of…)", true), when: { key: "density", is: [true] } },
    ],
    run: ({ text, o }) => {
      const base = count(text, +o.read || 238, +o.speak || 150);
      const n = words(text).length;
      const parts: Out[] = [base];
      if (+o.goal > 0) parts.push({ stats: [[km("Goal"), fmt(+o.goal)], [km("Progress"), `${fmt(Math.min(100, (n / +o.goal) * 100), 0)}%`], [n >= +o.goal ? km("Over the goal by") : km("Still to write"), fmt(Math.abs(+o.goal - n))]] });
      if (o.density) parts.push(density(text, +o.top || 10, !!o.stop));
      return parts.length === 1 ? base : { parts };
    } }),
  t({ slug: "character-counter", name: "Character Counter", desc: "Characters with and without spaces, letters, digits and bytes, checked against the limits of posts, SMS and search results", featured: true,
    opts: [own(sel("limit", "Check against", [["0", "No limit"], ["280", "X (Twitter) post · 280"], ["160", "SMS segments"], ["150", "Instagram bio · 150"], ["2200", "Instagram caption · 2,200"], ["3000", "LinkedIn post · 3,000"], ["60", "Search title · 60"], ["160|meta", "Meta description · 160"], ["100", "YouTube title · 100"], ["5000", "YouTube description · 5,000"]]), { kind: "number", min: 1, max: 10000000, default: "500" }), tog("spaces", "Count spaces toward the limit", true)],
    run: ({ text, o }) => {
      const all = [...text].length, noSp = [...text.replace(/\s/g, "")].length;
      const stats: [string, string | number][] = [[km("Characters"), fmt(all)], [km("Without spaces"), fmt(noSp)], [km("Letters"), fmt((text.match(/\p{L}/gu) ?? []).length)], [km("Digits"), fmt((text.match(/\p{N}/gu) ?? []).length)], [km("Spaces"), fmt((text.match(/ /g) ?? []).length)], [km("Punctuation"), fmt((text.match(/\p{P}/gu) ?? []).length)], [km("Emoji"), fmt((text.match(/\p{Extended_Pictographic}/gu) ?? []).length)], [km("UTF-8 bytes"), fmt(new TextEncoder().encode(text).length)]];
      // Keep the original preset key so existing saved settings still select SMS.
      if (o.limit === "160") return { parts: [smsResult(text), { stats }] };
      const lim = parseInt(String(o.limit));
      if (!lim) return { stats };
      const used = o.spaces ? all : noSp;
      return { parts: [{ stats: [[km("Limit"), fmt(lim)], [used > lim ? km("Over by") : km("Left"), fmt(Math.abs(lim - used))], [km("Used"), `${fmt((used / lim) * 100, 0)}%`]], note: used > lim ? km("{n|one:Too long: cut # character.|other:Too long: cut # characters.}", { n: fmt(used - lim) }) : km("Fits.") }, { stats }] };
    } }),
  t({ slug: "reading-time", name: "Reading Time", desc: "How long a text takes to read, skim or say aloud, at speeds you set", opts: [nm("read", "Reading speed", 238, 50, 1000, 1, "wpm"), nm("skim", "Skimming speed", 450, 100, 2000, 1, "wpm"), nm("speak", "Speaking speed", 150, 50, 400, 1, "wpm"), { ...nm("images", "Images in the article", 0, 0, 500), help: "Medium's rule: 12 s for the first image, 1 s less for each after, down to 3 s." }],
    run: ({ text, o }) => {
      const n = words(text).length;
      o = { ...o, read: num(o.read, 238) || 238, skim: num(o.skim, 450) || 450, speak: num(o.speak, 150) || 150 };
      let img = 0; for (let i = 0; i < num(o.images, 0); i++) img += Math.max(3, 12 - i);
      const m = (wpm: number, extra = 0) => { const sec = Math.round((n / Math.max(1, wpm)) * 60 + extra), h = Math.floor(sec / 3600), min = Math.floor((sec % 3600) / 60); return sec < 60 ? `${sec} s` : h ? km("{h} h {m} min {s} s", { h, m: min, s: sec % 60 }) : km("{m} min {s} s", { m: min, s: sec % 60 }); };
      return { stats: [[km("Words"), fmt(n)], [km("Reading ({n} wpm)", { n: +o.read }), m(+o.read, img)], [km("Skimming ({n} wpm)", { n: +o.skim }), m(+o.skim, img / 2)], [km("Speaking ({n} wpm)", { n: +o.speak }), m(+o.speak)]] };
    } }),
  t({ slug: "sentence-counter", name: "Sentence Counter", desc: "Count sentences, see each one's length and spot the long ones", opts: [nm("long", "Flag sentences longer than", 25, 5, 200, 1, "words"), tog("list", "List every sentence", true)],
    run: ({ text, o }) => {
      const x = sentences(text), wc = x.map((y) => words(y).length);
      o = { ...o, long: num(o.long, 25) };
      const long = wc.filter((n) => n > +o.long).length;
      const stats: Out = { stats: [[km("Sentences"), fmt(x.length)], [km("Average words"), fmt(x.length ? words(text).length / x.length : 0, 1)], [km("Longest (words)"), fmt(Math.max(0, ...wc))], [km("Shortest (words)"), fmt(x.length ? Math.min(...wc) : 0)], [km("{n|one:Over # word|other:Over # words}", { n: +o.long }), fmt(long)]] };
      return o.list ? { parts: [stats, { table: { head: ["#", km("Words"), km("Sentence")], rows: x.map((y, i) => [i + 1, wc[i] > +o.long ? km("{n} · long", { n: wc[i] }) : wc[i], y.trim()]) } }] } : stats;
    } }),
  t({ slug: "paragraph-counter", name: "Paragraph Counter", desc: "Count paragraphs and see the words and sentences in each", opts: [sel("split", "A paragraph ends at", [["blank", "A blank line"], ["line", "Every line break"]]), tog("list", "List every paragraph", true)],
    run: ({ text, o }) => {
      const p = o.split === "line" ? lines(text).filter((l) => l.trim()) : paragraphs(text);
      const stats: Out = { stats: [[km("Paragraphs"), fmt(p.length)], [km("Average words"), fmt(p.length ? words(text).length / p.length : 0, 1)], [km("Longest (words)"), fmt(Math.max(0, ...p.map((y) => words(y).length)))]] };
      return o.list ? { parts: [stats, { table: { head: ["#", km("Words"), km("Sentences"), km("Starts with")], rows: p.map((y, i) => [i + 1, words(y).length, sentences(y).length, y.trim().slice(0, 80) + (y.trim().length > 80 ? "…" : "")]) } }] } : stats;
    } }),
  t({ slug: "line-counter", name: "Line Counter", desc: "Count lines, empty lines and long lines", opts: [nm("long", "Flag lines longer than", 80, 1, 10000, 1, "chars"), tog("trailing", "Count a final empty line after the last line break"), tog("list", "List the long lines")],
    run: ({ text, o }) => {
      o = { ...o, long: num(o.long, 80) };
      let l = text ? lines(text) : [];
      if (!o.trailing && l.length && l[l.length - 1] === "") l = l.slice(0, -1);
      const long = l.map((x, i) => [i + 1, [...x].length, x] as [number, number, string]).filter((r) => r[1] > +o.long);
      const stats: Out = { stats: [[km("Lines"), fmt(l.length)], [km("Non-empty"), fmt(l.filter((x) => x.trim()).length)], [km("Empty"), fmt(l.filter((x) => !x.trim()).length)], [km("Longest (chars)"), fmt(Math.max(0, ...l.map((x) => [...x].length)))], [km("Average (chars)"), fmt(l.length ? l.reduce((a, x) => a + [...x].length, 0) / l.length : 0, 1)], [km("{n|one:Over # char|other:Over # chars}", { n: +o.long }), fmt(long.length)]] };
      return o.list && long.length ? { parts: [stats, { table: { head: [km("Line"), km("Chars"), km("Text")], rows: long } }] } : stats;
    } }),
  t({ slug: "remove-duplicate-lines", name: "Remove Duplicate Lines", desc: "Remove repeated lines, keeping the first or last, ignoring case or spaces if you like", featured: true,
    opts: [sel("keep", "Keep", [["first", "The first of each"], ["last", "The last of each"], ["none", "Only lines that never repeat"]]), tog("ci", "Ignore upper and lower case"), tog("trim", "Ignore spaces at the line ends", true), tog("empty", "Remove empty lines too", true), tog("sort", "Sort the result"), tog("report", "Show what was removed")],
    run: ({ text, o }) => {
      const l = lines(text);
      const key = (x: string) => { let k = o.trim ? x.trim() : x; if (o.ci) k = k.toLocaleLowerCase(); return k; };
      const n = new Map<string, number>(), last = new Map<string, number>();
      l.forEach((x, i) => { n.set(key(x), (n.get(key(x)) ?? 0) + 1); last.set(key(x), i); });
      const seen = new Set<string>();
      let out = l.filter((x, i) => {
        if (o.empty && !x.trim()) return false;
        const k = key(x);
        if (o.keep === "none") return n.get(k) === 1;
        if (o.keep === "last") return last.get(k) === i;
        if (seen.has(k)) return false; seen.add(k); return true;
      });
      if (o.sort) out = [...out].sort((a, b) => a.localeCompare(b));
      if (!o.report) return out.join("\n");
      const dupes = [...n].filter(([k, c]) => c > 1 && k).sort((a, b) => b[1] - a[1]);
      return { parts: [{ stats: [[km("Lines before"), fmt(l.length)], [km("Lines after"), fmt(out.length)], [km("Removed"), fmt(l.length - out.length)]] }, { text: out.join("\n"), name: "unique-lines.txt" }, { table: { head: [km("Repeated line"), km("Times")], rows: dupes } }] };
    } }),
  t({ slug: "sort-lines", name: "Sort Lines", desc: "Sort lines A to Z, naturally, by number, length or a column, and drop duplicates", featured: true,
    opts: [sel("mode", "Order", [["alpha", "Alphabetical"], ["natural", "Natural (2 before 10)"], ["number", "By the number in each line"], ["length", "By length"], ["words", "By word count"], ["random", "Random"]]), tog("desc", "Descending (Z to A, largest first)"),
      tog("case", "Upper case before lower case"), tog("dedupe", "Remove duplicates"), tog("empty", "Remove empty lines", true),
      { ...tx("delim", "Sort by column, split on (empty = whole line)", ""), group: "Column", help: "For lists like “Smith, John”: type a comma and pick the column." }, { ...nm("col", "Column", 1, 1, 100) }],
    run: ({ text, o }) => {
      let l = lines(text);
      if (o.empty) l = l.filter((x) => x.trim());
      if (o.dedupe) l = [...new Set(l)];
      const key = (x: string) => (o.delim ? (x.split(String(o.delim))[+o.col - 1] ?? "").trim() : x);
      const coll = new Intl.Collator(undefined, { numeric: o.mode === "natural", sensitivity: o.case ? "case" : "base", caseFirst: o.case ? "upper" : "false" });
      const numOf = (x: string) => { const m = key(x).replace(/,/g, "").match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : Infinity; };
      let r: string[];
      if (o.mode === "random") { r = [...l]; for (let i = r.length - 1; i > 0; i--) { const j = rnd(i + 1); [r[i], r[j]] = [r[j], r[i]]; } return r.join("\n"); }
      const cmp = o.mode === "length" ? (a: string, b: string) => [...key(a)].length - [...key(b)].length || coll.compare(a, b)
        : o.mode === "words" ? (a: string, b: string) => words(key(a)).length - words(key(b)).length || coll.compare(a, b)
        : o.mode === "number" ? (a: string, b: string) => numOf(a) - numOf(b) || coll.compare(a, b)
        : (a: string, b: string) => coll.compare(key(a), key(b));
      r = [...l].sort(cmp);
      return (o.desc ? r.reverse() : r).join("\n");
    } }),
  t({ slug: "reverse-lines", name: "Reverse Lines", desc: "Flip the order of lines, of the whole text or within each paragraph", opts: [sel("scope", "Reverse", [["all", "All lines"], ["para", "Lines within each paragraph"], ["paras", "The order of paragraphs"]]), tog("empty", "Remove empty lines")],
    run: ({ text, o }) => {
      if (o.scope === "paras") return paragraphs(text).reverse().join("\n\n");
      if (o.scope === "para") return paragraphs(text).map((p) => lines(p).filter((x) => !o.empty || x.trim()).reverse().join("\n")).join("\n\n");
      return lines(text).filter((x) => !o.empty || x.trim()).reverse().join("\n");
    } }),
  t({ slug: "remove-empty-lines", name: "Remove Empty Lines", desc: "Delete blank lines, or squeeze runs of them into one", opts: [sel("mode", "Do", [["all", "Remove every empty line"], ["squeeze", "Keep one empty line between paragraphs"]]), tog("spaces", "Lines of only spaces or tabs count as empty", true)],
    run: ({ text, o }) => {
      const empty = (x: string) => (o.spaces ? !x.trim() : x === "");
      const l = lines(text);
      if (o.mode === "all") return l.filter((x) => !empty(x)).join("\n");
      return l.filter((x, i) => !empty(x) || (i > 0 && !empty(l[i - 1]))).join("\n").replace(/^\n+|\n+$/g, "");
    } }),
  t({ slug: "shuffle-lines", name: "Shuffle Lines", desc: "Put lines in random order, or pick a few at random", live: false, actionLabel: "Shuffle",
    opts: [tog("head", "Keep the first line in place (a header)"), tog("empty", "Remove empty lines", true), { ...nm("pick", "Keep only this many (0 = all)", 0, 0, 1000000), help: "Draw names from a list, or pick winners." }],
    run: ({ text, o }) => {
      let l = lines(text);
      const head = o.head ? l.slice(0, 1) : [];
      l = (o.head ? l.slice(1) : l).filter((x) => !o.empty || x.trim());
      for (let i = l.length - 1; i > 0; i--) { const j = rnd(i + 1); [l[i], l[j]] = [l[j], l[i]]; }
      if (+o.pick > 0) l = l.slice(0, +o.pick);
      return [...head, ...l].join("\n");
    } }),
  t({ slug: "line-numbers", name: "Add Line Numbers", desc: "Number every line, in the format, start and step you choose", opts: [own(sel("fmt", "Format", [["{n}. ", "1. "], ["{n}) ", "1) "], ["[{n}] ", "[1] "], ["{n}: ", "1: "], ["{n}\t", "1 then a tab"], ["Line {n}: ", "Line 1: "]]), { kind: "text", placeholder: "{n} – ", default: "{n} – " }), nm("start", "Start at", 1, -1000000, 1000000), nm("step", "Step", 1, -1000, 1000), tog("pad", "Pad with zeros (01, 02…)"), tog("right", "Line numbers up the right edge (pad with spaces)"), tog("skip", "Skip empty lines")],
    run: ({ text, o }) => {
      const l = lines(text);
      o = { ...o, start: num(o.start, 1), step: num(o.step, 1) };
      const last = +o.start + (l.length - 1) * +o.step;
      const w = Math.max(String(+o.start).length, String(last).length);
      let n = +o.start - +o.step;
      const f = String(o.fmt).includes("{n}") ? String(o.fmt) : `{n}${o.fmt}`;
      return l.map((x) => { if (o.skip && !x.trim()) return x; n += +o.step; const num = o.pad ? String(n).padStart(w, "0") : o.right ? String(n).padStart(w, " ") : String(n); return f.replace("{n}", num) + x; }).join("\n");
    } }),
  t({ slug: "trim-whitespace", name: "Trim Whitespace", desc: "Remove spaces and tabs at the start or end of each line", opts: [sel("side", "Trim", [["both", "Both ends"], ["start", "Start only (unindent)"], ["end", "End only (trailing spaces)"]]), tog("nbsp", "Also non-breaking and other Unicode spaces", true), tog("whole", "Also blank lines at the top and bottom", true)],
    run: ({ text, o }) => {
      const sp = o.nbsp ? "[\\s\\u00a0\\u2000-\\u200b\\u3000]" : "[ \\t]";
      const l = lines(text).map((x) => (o.side !== "end" ? x.replace(new RegExp(`^${sp}+`, "u"), "") : x)).map((x) => (o.side !== "start" ? x.replace(new RegExp(`${sp}+$`, "u"), "") : x));
      if (o.whole) { while (l.length && !l[0].trim()) l.shift(); while (l.length && !l[l.length - 1].trim()) l.pop(); }
      return l.join("\n");
    } }),
  t({ slug: "remove-extra-spaces", name: "Remove Extra Spaces", desc: "Collapse runs of spaces, fix spaces around punctuation and tabs", opts: [tog("tabs", "Turn tabs into spaces", true), tog("nbsp", "Turn non-breaking spaces into normal ones", true), tog("punct", "Remove spaces before , . ; : ! ?", true), tog("after", "Add a missing space after , . ; : ! ?"), tog("trim", "Trim each line", true), tog("blank", "Squeeze blank lines into one")],
    run: ({ text, o }) => {
      let s = text;
      if (o.nbsp) s = s.replace(/[   ]/g, " ");
      if (o.tabs) s = s.replace(/\t/g, " ");
      s = s.replace(/[ \t]{2,}/g, " ");
      if (o.punct) s = s.replace(/ +([,.;:!?])/g, "$1");
      if (o.after) s = s.replace(/([,;:!?]|\.(?!\d))(?=[\p{L}])/gu, "$1 ");
      if (o.trim) s = s.replace(/^[ \t]+|[ \t]+$/gm, "");
      if (o.blank) s = s.replace(/\n{3,}/g, "\n\n");
      return s;
    } }),
  t({ slug: "strip-html-tags", name: "Strip HTML Tags", desc: "Turn HTML into clean plain text, keeping line breaks, lists and links if you want", sample: "<h2>Hello</h2><p>Some <b>bold</b> text &amp; a <a href=\"https://example.com\">link</a>.</p><ul><li>One</li><li>Two</li></ul><script>alert(1)</script>",
    opts: [tog("breaks", "Keep line breaks from paragraphs and <br>", true), tog("lists", "Turn list items into “- ” bullets", true), sel("links", "Links", [["text", "Keep the link text"], ["both", "Text (URL)"], ["url", "URL only"]]), tog("entities", "Decode entities (&amp; → &)", true), tog("blank", "Squeeze blank lines", true)],
    run: ({ text, o }) => {
      let s = text.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, "");
      s = s.replace(/<a\b[^>]*href\s*=\s*["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, url, t) => (o.links === "url" ? url : o.links === "both" ? `${t} (${url})` : t));
      if (o.lists) s = s.replace(/<li\b[^>]*>/gi, "\n- ");
      if (o.breaks) s = s.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d|tr|blockquote|section|article|header|footer|pre)>/gi, "\n").replace(/<(p|div|h\d|tr|blockquote|section|article)\b[^>]*>/gi, "\n");
      s = s.replace(/<[^>]+>/g, o.breaks ? "" : " ");
      if (o.entities) s = s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&"); // &amp; last, so "&amp;lt;" stays "&lt;"
      s = o.breaks ? s.replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n") : s.replace(/\s+/g, " ");
      if (o.blank) s = s.replace(/\n{3,}/g, "\n\n");
      return s.trim();
    } }),
  t({ slug: "smart-quotes", name: "Smart Quotes", desc: "Curl straight quotes in the style of your language, or straighten curly ones; dashes and ellipses too", sample: `"Hello," she said. It's 'fine' -- really... 1990-2000.`,
    opts: [sel("dir", "Direction", [["curl", "Straight → typographic"], ["straight", "Typographic → straight"]]), { ...sel("style", "Quote style", [["en", "English “ ” ‘ ’"], ["de", "German „ “ ‚ ‘"], ["fr", "French « » (with spaces)"], ["ch", "Swiss / Spanish « » ‹ ›"], ["pl", "Polish / Hungarian „ ” "], ["se", "Swedish ” ” ’ ’"], ["jp", "Japanese 「 」『 』"]]), when: { key: "dir", is: ["curl"] } }, { ...tog("dash", "-- and --- to en and em dashes", true), when: { key: "dir", is: ["curl"] } }, { ...tog("dots", "... to …", true), when: { key: "dir", is: ["curl"] } }, { ...tog("range", "Hyphen between numbers to an en dash (1990–2000)"), when: { key: "dir", is: ["curl"] } }],
    run: ({ text, o }) => {
      if (o.dir === "straight") return text.replace(/[“”„«»「」『』]/g, '"').replace(/[‘’‚‹›]/g, "'").replace(/ ?([«»]) ?/g, "$1").replace(/[–—]/g, (d) => (d === "—" ? "--" : "-")).replace(/…/g, "...");
      const Q: Record<string, [string, string, string, string]> = { en: ["“", "”", "‘", "’"], de: ["„", "“", "‚", "‘"], fr: ["« ", " »", "‹ ", " ›"], ch: ["«", "»", "‹", "›"], pl: ["„", "”", "‚", "’"], se: ["”", "”", "’", "’"], jp: ["「", "」", "『", "』"] };
      const [dl, dr, sl, sr] = Q[String(o.style)] ?? Q.en;
      let s = text;
      if (o.dash) s = s.replace(/---/g, "—").replace(/--/g, "–");
      if (o.dots) s = s.replace(/\.\.\./g, "…");
      if (o.range) s = s.replace(/(\d)-(\d)/g, "$1–$2");
      s = s.replace(/(^|[\s([{—–-])"/gu, `$1${dl}`).replace(/"/g, dr);
      s = s.replace(/(\p{L})'(\p{L})/gu, "$1’$2"); // it's, don't: always an apostrophe
      s = s.replace(/(^|[\s([{—–-])'/gu, `$1${sl}`).replace(/'/g, sr);
      return s;
    } }),
  t({ slug: "whitespace-visualizer", name: "Whitespace Visualizer", desc: "See spaces, tabs, line ends and invisible characters, and count each kind", opts: [tog("nums", "Line numbers", true), tog("color", "Highlight them in colour", true)],
    run: ({ text, o }) => {
      const kinds: [RegExp, string, string][] = [[/ /g, "·", km("Space")], [/\t/g, "→", km("Tab")], [/ /g, "⍽", km("Non-breaking space")], [/[​-‍⁠﻿]/g, "⟨ZW⟩", km("Zero-width")], [/[ -   　]/g, "⎵", km("Other Unicode space")], [/­/g, "⟨SHY⟩", km("Soft hyphen")], [/\r/g, "␍", km("Carriage return")]];
      const counts: [string, number][] = kinds.map(([re, , name]) => [name, (text.match(re) ?? []).length]);
      const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;");
      const mark = (x: string) => kinds.reduce((a, [re, sym]) => a.replace(new RegExp(re.source, "g"), o.color ? `<i>${sym}</i>` : sym), esc(x));
      const body = lines(text).map((l, i) => `${o.nums ? `<b>${String(i + 1).padStart(4)}</b> ` : ""}${mark(l)}${o.color ? "<i>↵</i>" : "↵"}`).join("\n");
      return { parts: [{ stats: [...counts.filter(([, n]) => n), [km("Lines"), lines(text).length]] }, { html: `<style>body{font:14px/1.7 ui-monospace,monospace;white-space:pre-wrap;margin:0;padding:12px;color:#1d1d1b}i{font-style:normal;color:#c2410c;background:#fff1e6;border-radius:3px}b{font-weight:400;color:#999}@media (prefers-color-scheme:dark){body{color:#eee;background:#1b1b1a}i{background:#4a2512;color:#ffb27a}}</style>${body}` }] };
    } }),
  t({ slug: "extract-urls", name: "Extract URLs", desc: "Pull every link out of text, as full URLs or just their domains", opts: [sel("as", "List", [["url", "Full URLs"], ["domain", "Domains only"]]), tog("unique", "Remove duplicates", true), tog("sort", "Sort"), tog("bare", "Also find links without http (www.example.com)"), sel("sep", "Put them", [["\n", "One per line"], [", ", "Comma-separated"], [" ", "Space-separated"]])],
    run: ({ text, o }) => {
      let m = [...(text.match(o.bare ? /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi : /\bhttps?:\/\/[^\s<>"')\]]+/gi) ?? [])].map((u) => u.replace(/[.,;:!?]+$/, ""));
      if (o.as === "domain") m = m.map((u) => { try { return new URL(/^www\./i.test(u) ? `http://${u}` : u).hostname.replace(/^www\./, ""); } catch { return u; } });
      return listOut(m, o);
    } }),
  t({ slug: "extract-emails", name: "Extract Emails", desc: "Find every email address, deduplicated, sorted or grouped by domain", opts: [tog("unique", "Remove duplicates", true), tog("lower", "Make lower case", true), tog("sort", "Sort"), tx("domain", "Only this domain (e.g. gmail.com)", ""), sel("sep", "Put them", [["\n", "One per line"], [", ", "Comma-separated"], ["; ", "Semicolon (for Outlook)"]])],
    run: ({ text, o }) => {
      let m = [...(text.match(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu) ?? [])];
      if (o.lower) m = m.map((x) => x.toLowerCase());
      if (o.domain) m = m.filter((x) => x.toLowerCase().endsWith("@" + String(o.domain).toLowerCase().replace(/^@/, "")));
      return listOut(m, o);
    } }),
  t({ slug: "extract-hashtags", name: "Extract Hashtags", desc: "Collect #hashtags from posts, with how often each is used", opts: [tog("unique", "Remove duplicates", true), tog("lower", "Treat #Tag and #tag as one", true), tog("count", "Show how often each appears"), tog("hash", "Keep the # sign", true), sel("sep", "Put them", [["\n", "One per line"], [" ", "Space-separated (ready to paste)"], [", ", "Comma-separated"]])],
    run: ({ text, o }) => tagList(text.match(/#[\p{L}\p{N}_]+/gu) ?? [], o, km("Hashtag")) }),
  t({ slug: "extract-mentions", name: "Extract Mentions", desc: "Collect @mentions from posts, with how often each is used", opts: [tog("unique", "Remove duplicates", true), tog("lower", "Treat @Name and @name as one", true), tog("count", "Show how often each appears"), tog("hash", "Keep the @ sign", true), sel("sep", "Put them", [["\n", "One per line"], [" ", "Space-separated"], [", ", "Comma-separated"]])],
    run: ({ text, o }) => tagList(text.match(/(?<![\w.])@[\w.]{1,30}\w/g) ?? [], o, km("Mention")) }),
  t({ slug: "extract-numbers", name: "Extract Numbers", desc: "Every number in the text, with the total, average, smallest and largest", opts: [sel("dec", "Decimal mark", [[".", "Point (1,234.56)"], [",", "Comma (1.234,56)"]]), tog("neg", "Read a leading minus as negative", true), tog("ints", "Whole numbers only"), tog("unique", "Remove duplicates"), tog("sort", "Sort smallest first"), tog("stats", "Show total, average, min and max", true)],
    run: ({ text, o }) => {
      const re = o.dec === "," ? /(?:(?<![\w.,])-)?\d[\d.]*(,\d+)?/g : /(?:(?<![\w.])-)?\d[\d,]*(\.\d+)?/g; // the hyphens in 2026-11-02 aren't minus signs
      let n = (text.match(re) ?? []).map((x) => parseFloat(o.dec === "," ? x.replace(/\./g, "").replace(",", ".") : x.replace(/,/g, ""))).filter(Number.isFinite);
      if (!o.neg) n = n.map(Math.abs);
      if (o.ints) n = n.filter(Number.isInteger);
      if (o.unique) n = [...new Set(n)];
      if (o.sort) n = [...n].sort((a, b) => a - b);
      const list = { text: n.join("\n"), name: "numbers.txt" };
      if (!o.stats || !n.length) return list;
      const sum = n.reduce((a, x) => a + x, 0);
      return { parts: [{ stats: [[km("Numbers"), fmt(n.length)], [km("Total"), fmt(sum, 6)], [km("Average"), fmt(sum / n.length, 6)], [km("Smallest"), fmt(Math.min(...n), 6)], [km("Largest"), fmt(Math.max(...n), 6)]] }, list] };
    } }),
  t({ slug: "extract-phone-numbers", name: "Extract Phone Numbers", desc: "Find phone numbers in any common format, and tidy them into one", opts: [sel("as", "Write them", [["asis", "As found"], ["digits", "Digits only (+ kept)"], ["e164", "International (+ and digits), adding a country code"]]), { ...tx("cc", "Country code for numbers without one", "91"), when: { key: "as", is: ["e164"] } }, nm("min", "Fewest digits", 7, 3, 15), tog("unique", "Remove duplicates", true)],
    run: ({ text, o }) => {
      let m = (text.match(/(?:\+?\d{1,3}[\s.-]?)?\(\d{1,4}\)[\s.-]?\d{2,4}[\s.-]?\d{3,4}|\+?\d[\d\s.-]{5,}\d/g) ?? []).map((x) => x.trim()).filter((x) => x.replace(/\D/g, "").length >= +o.min && x.replace(/\D/g, "").length <= 15);
      if (o.as === "digits") m = m.map((x) => (x.startsWith("+") ? "+" : "") + x.replace(/\D/g, ""));
      if (o.as === "e164") m = m.map((x) => x.startsWith("+") ? "+" + x.replace(/\D/g, "") : `+${String(o.cc).replace(/\D/g, "")}${x.replace(/\D/g, "").replace(/^0+/, "")}`);
      return listOut(m, { ...o, sep: "\n" });
    } }),
  t({ slug: "case-converter", name: "Case Converter", desc: "UPPER, lower, Title, Sentence, camelCase, snake_case and more, line by line", featured: true, sample: "the quick brown fox\nuser account id from the NASA API",
    opts: [sel("kind", "Case", [["upper", "UPPER CASE"], ["lower", "lower case"], ["title", "Title Case"], ["sentence", "Sentence case"], ["camel", "camelCase"], ["pascal", "PascalCase"], ["snake", "snake_case"], ["kebab", "kebab-case"], ["constant", "CONSTANT_CASE"], ["dot", "dot.case"], ["path", "path/case"], ["train", "Train-Case"], ["alternating", "aLtErNaTiNg"], ["inverse", "iNVERSE"]], "title"),
      { ...sel("title", "Title style", [["smart", "Smart: small words (a, of, the) stay lower"], ["all", "Every word capitalised"], ["first", "Only the first word"]]), when: { key: "kind", is: ["title"] } },
      { ...tog("acronyms", "Keep acronyms in capitals (ID, URL, NASA)", true), when: { key: "kind", is: CONVERTER_ACRONYM_CASES } },
      { ...tog("ascii", "Remove accents (café → cafe)", true), when: { key: "kind", is: [...CODE_CASES] } }],
    run: ({ text, o }) => {
      const kind = String(o.kind);
      return caseOf(text, kind, {
        acronyms: CONVERTER_ACRONYM_CASES.includes(kind) && !!o.acronyms,
        ascii: CODE_CASES.has(kind) && !!o.ascii,
        title: (o.title as CaseOpts["title"]) ?? "smart",
      });
    } }),
  caseTool("camel-case", "camelCase Converter", "camel", "camelCase"),
  caseTool("pascal-case", "PascalCase Converter", "pascal", "PascalCase"),
  caseTool("snake-case", "snake_case Converter", "snake", "snake_case"),
  caseTool("kebab-case", "kebab-case Converter", "kebab", "kebab-case"),
  caseTool("constant-case", "CONSTANT_CASE Converter", "constant", "CONSTANT_CASE"),
  caseTool("dot-case", "dot.case Converter", "dot", "dot.case"),
  caseTool("path-case", "path/case Converter", "path", "path/case"),
  caseTool("lowercase", "Lowercase Converter", "lower", "lowercase"),
  caseTool("uppercase", "Uppercase Converter", "upper", "UPPERCASE"),
  caseTool("title-case", "Title Case Converter", "title", "Title Case (small words stay lower)"),
  caseTool("sentence-case", "Sentence Case Converter", "sentence", "Sentence case"),
  t({ slug: "slug-generator", name: "Slug Generator", desc: "URL-friendly slugs from any title, in any language, one per line", featured: true, sample: "Ten Tips for Café Owners — 2026 Edition!\nПривет мир",
    opts: [sel("sep", "Separator", [["-", "Hyphen (-)"], ["_", "Underscore (_)"], [".", "Dot (.)"]]), tog("lower", "Lower case", true), tog("translit", "Spell other alphabets in Latin letters (привет → privet)", true), tog("stop", "Drop small words (a, the, of, and…)"), tog("nums", "Drop numbers"), nm("max", "Longest slug (0 = no limit)", 0, 0, 500, 1, "chars"), tx("prefix", "Add before each slug (e.g. blog/)", "")],
    run: ({ text, o }) => lines(text).filter((l) => l.trim()).map((l) => {
      const sep = String(o.sep);
      let src = l;
      if (o.stop) src = src.split(/\s+/).filter((w) => !STOP.has(w.toLowerCase())).join(" ");
      if (o.nums) src = src.replace(/\d+/g, " ");
      let x = o.translit ? slug(src, sep, !!o.lower) : src.normalize("NFC").replace(/[^\p{L}\p{M}\p{N}]+/gu, sep).replace(new RegExp(`^\\${sep}+|\\${sep}+$`, "g"), "");
      if (o.lower) x = x.toLowerCase();
      if (+o.max) { x = x.slice(0, +o.max); const cut = x.lastIndexOf(sep); if (x.length === +o.max && cut > +o.max / 2) x = x.slice(0, cut); x = x.replace(new RegExp(`\\${sep}+$`), ""); }
      return String(o.prefix) + x;
    }).join("\n") }),
  t({ slug: "lorem-ipsum", name: "Lorem Ipsum Generator", desc: "Placeholder paragraphs, sentences, words or list items, as plain text, HTML or Markdown", input: "none", live: false, actionLabel: "Generate",
    opts: [sel("unit", "Generate", [["p", "Paragraphs"], ["s", "Sentences"], ["w", "Words"], ["li", "List items"], ["h", "Headings"]]), nm("n", "How many", 3, 1, 500), tog("classic", "Start with “Lorem ipsum dolor sit amet”", true),
      { ...sel("len", "Paragraph length", [["short", "Short (2–3 sentences)"], ["medium", "Medium (4–7)"], ["long", "Long (8–12)"]], "medium"), when: { key: "unit", is: ["p"] } },
      sel("format", "Format", [["text", "Plain text"], ["html", "HTML tags"], ["md", "Markdown"]])],
    run: ({ o }) => {
      const n = Math.max(1, Math.min(500, +o.n || 1));
      const [lo, hi] = o.len === "short" ? [2, 3] : o.len === "long" ? [8, 12] : [4, 7];
      const para = () => Array.from({ length: lo + rnd(hi - lo + 1) }, loremSentence).join(" ");
      const phrase = () => cap(Array.from({ length: 2 + rnd(4) }, () => LOREM[rnd(LOREM.length)]).join(" "));
      const items: string[] = o.unit === "w" ? [Array.from({ length: n }, () => LOREM[rnd(LOREM.length)]).join(" ")] : o.unit === "s" ? [Array.from({ length: n }, loremSentence).join(" ")] : o.unit === "li" || o.unit === "h" ? Array.from({ length: n }, phrase) : Array.from({ length: n }, para);
      if (o.classic && items[0]) items[0] = "Lorem ipsum dolor sit amet" + (o.unit === "h" || o.unit === "li" ? "" : ", " + items[0].charAt(0).toLowerCase() + items[0].slice(1));
      if (o.format === "html") return { text: o.unit === "li" ? `<ul>\n${items.map((x) => `  <li>${x}</li>`).join("\n")}\n</ul>` : o.unit === "h" ? items.map((x) => `<h2>${x}</h2>`).join("\n") : items.map((x) => `<p>${x}</p>`).join("\n"), lang: "html", name: "lorem.html" };
      if (o.format === "md") return { text: o.unit === "li" ? items.map((x) => `- ${x}`).join("\n") : o.unit === "h" ? items.map((x) => `## ${x}`).join("\n\n") : items.join("\n\n"), lang: "markdown", name: "lorem.md" };
      return o.unit === "li" || o.unit === "h" ? items.join("\n") : items.join("\n\n");
    } }),
  t({ slug: "text-diff", name: "Text Diff", desc: "Compare two texts and highlight what changed, by character, word or line, inline or side by side", featured: true, input: "two", inputLabel: "Original", input2Label: "Changed", sample: "The cat sat on the mat.\nIt was happy.", sample2: "The cat sat on the red mat.\nIt was very happy.\nThe end.",
    opts: [sel("by", "Compare by", [["words", "Words"], ["chars", "Characters"], ["lines", "Lines"]]), sel("view", "Show", [["inline", "Inline"], ["side", "Side by side"]]), tog("ci", "Ignore upper and lower case"), tog("ws", "Ignore differences in spaces"), { ...sel("context", "Unchanged lines", [["all", "Show all"], ["0", "Fold all unchanged lines"], ["3", "Keep 3 context lines"], ["6", "Keep 6 context lines"], ["12", "Keep 12 context lines"]]), when: { key: "by", is: ["lines"] } }],
    run: ({ text, text2, o }) => diffHtml(text, text2, String(o.by), { ci: !!o.ci, ws: !!o.ws, side: o.view === "side", context: o.context === "all" || o.context == null ? undefined : Number(o.context) }) }),
  t({ slug: "markdown-diff", name: "Markdown Diff", desc: "Compare two Markdown documents line by line or word by word", input: "two", inputLabel: "Original", input2Label: "Changed", sample: "# Notes\n- one\n- two", sample2: "# Notes\n- one\n- two and a half\n- three",
    opts: [sel("by", "Compare by", [["lines", "Lines"], ["words", "Words"]]), sel("view", "Show", [["inline", "Inline"], ["side", "Side by side"]]), tog("ws", "Ignore differences in spaces")],
    run: ({ text, text2, o }) => diffHtml(text, text2, String(o.by), { ws: !!o.ws, side: o.view === "side" }) }),
  t({ slug: "find-replace", name: "Find and Replace", desc: "Replace words, whole words or regular-expression matches, keeping their case, with a count of what changed", featured: true,
    opts: [tx("find", "Find", "fox"), tx("replace", "Replace with", "cat"), tog("ci", "Ignore upper and lower case", true), tog("whole", "Whole words only"), tog("keepCase", "Keep the case of what's replaced (Fox → Cat)", true), tog("regex", "Regular expression ($1 for groups)"),
      { ...ta("pairs", "More pairs, one per line: find => replace", "", 3), help: "All pairs are applied in turn, after the one above." }, sel("which", "Replace", [["all", "Every match"], ["first", "The first match only"]])],
    run: ({ text, o }) => {
      const pairs: [string, string][] = [];
      if (String(o.find)) pairs.push([String(o.find), String(o.replace)]);
      for (const l of lines(String(o.pairs ?? ""))) { const m = l.split("=>"); if (m.length >= 2 && m[0].trim()) pairs.push([m[0].trim(), m.slice(1).join("=>").trim()]); }
      if (!pairs.length) return text;
      let s = text, total = 0;
      const shape = (from: string, to: string) => (!o.keepCase || o.regex ? to : from === from.toUpperCase() && /\p{L}/u.test(from) ? to.toUpperCase() : from[0] === from[0]?.toUpperCase() && /\p{L}/u.test(from[0]) ? to.charAt(0).toUpperCase() + to.slice(1) : to);
      try {
        for (const [f, r] of pairs) {
          let src = o.regex ? f : f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          // \b only knows ASCII letters; these boundaries also work for "café" or "Straße".
          if (o.whole) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
          const re = new RegExp(src, (o.which === "first" ? "" : "g") + (o.ci ? "i" : "") + "u");
          const rep = r.replace(/\\n/g, "\n").replace(/\\t/g, "\t");
          if (o.regex) {
            // Let JavaScript expand replacement tokens in one pass: $,           s = s.replace(re, (m, ...g) => { total++; return o.regex ? rep.replace(/\$(\d)/g, (_, k) => String(g[+k - 1] ?? "")).replace(/\$&/g, m) : shape(m, rep); });,
            // $1 through $99, and named groups, without re-expanding captured text.
            const exec = re.exec.bind(re);
            re.exec = (value) => {
              const match = exec(value);
              if (match) total++;
              return match;
            };
            s = s.replace(re, rep);
          } else {
            s = s.replace(re, (m) => { total++; return shape(m, rep); });
          }
        }
      } catch (e) { return { error: km("That pattern isn't valid: {why}", { why: (e as Error).message }) }; }
      return { parts: [{ stats: [[km("Replaced"), fmt(total)]] }, { text: s, name: "replaced.txt" }] };
    } }),
  t({ slug: "markdown-preview", name: "Markdown Preview", desc: "Render Markdown full-width, as it will look, and save it as HTML", sample: MD_SAMPLE, opts: [sel("theme", "Look", [["doc", "Document"], ["github", "GitHub-like"], ["plain", "Plain"]]), tog("toc", "Add a table of contents at the top")],
    run: ({ text, o }) => ({ html: `<style>${mdTheme(String(o.theme))}</style>${o.toc ? markdownWithToc(text, "<hr>") : markdownToHtml(text)}`, name: "preview.html" }) }),
  t({ slug: "document-editor", name: "Document Editor", desc: "Write and format documents like Word: styles, fonts, tables, pictures, lists, find and replace; open and save Word files, or save as PDF", featured: true, keywords: "word processor docx word online office write letter resume edit word document", input: "none", live: false, custom: "docs" }),
  t({ slug: "slides-editor", name: "Slides Editor", desc: "Make presentations like PowerPoint: themes, layouts, text, shapes, pictures and tables; present full screen; open and save PowerPoint files, or save as PDF", featured: true, keywords: "powerpoint pptx presentation slides slideshow deck keynote google slides online make presentation", input: "none", live: false, custom: "slideseditor" }),
  t({ slug: "markdown-editor", name: "Markdown Editor", desc: "Write Markdown with a live, safe preview; save it as Markdown or HTML", featured: true, sample: MD_SAMPLE, inputLabel: "Markdown",
    opts: [sel("theme", "Preview look", [["doc", "Document"], ["github", "GitHub-like"], ["plain", "Plain"]]), sel("save", "Also give me", [["none", "Just the preview"], ["html", "The HTML code"], ["md", "A tidied .md file"]])],
    run: ({ text, o }) => {
      const view: Out = { html: `<style>${mdTheme(String(o.theme))}</style>${markdownToHtml(text)}`, name: "document.html" };
      if (o.save === "html") return { parts: [view, { text: markdownToHtml(text), lang: "html", name: "document.html" }] };
      if (o.save === "md") return { parts: [view, { text: formatMarkdown(text), lang: "markdown", name: "document.md" }] };
      return view;
    } }),
  t({ slug: "markdown-to-html", name: "Markdown to HTML", desc: "Convert Markdown into clean HTML code, a fragment or a full styled page", sample: MD_SAMPLE, opts: [tog("full", "Full HTML page"), { ...tx("title", "Page title", "Document"), when: { key: "full", is: [true] } }, { ...sel("theme", "Page style", [["doc", "Document"], ["github", "GitHub-like"], ["plain", "Plain"], ["none", "No styles"]]), when: { key: "full", is: [true] } }, tog("toc", "Add a table of contents")],
    run: ({ text, o }) => { const body = o.toc ? markdownWithToc(text, "\n") : markdownToHtml(text); return { text: o.full ? `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${String(o.title).replace(/</g, "&lt;")}</title>${o.theme === "none" ? "" : `<style>${mdTheme(String(o.theme))}</style>`}</head><body>\n${body}\n</body></html>` : body, lang: "html", name: "document.html" }; } }),
  t({ slug: "html-to-markdown", name: "HTML to Markdown", desc: "Turn HTML into readable Markdown", sample: "<h1>Hello</h1><p>Some <strong>bold</strong> and <a href=\"https://example.com\">a link</a>.</p><ul><li>One</li><li>Two</li></ul>", opts: [tog("strip", "Drop scripts, styles and comments first", true), tog("tidy", "Tidy the result (blank lines, bullets)", true)],
    run: ({ text, o }) => { let h = text; if (o.strip) h = h.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ""); const md = htmlToMarkdown(h); return { text: o.tidy ? formatMarkdown(md) : md, lang: "markdown", name: "document.md" }; } }),
  t({ slug: "markdown-toc", name: "Markdown Table of Contents", desc: "A linked contents list from your headings, at the depth and style you choose", sample: MD_SAMPLE, opts: [nm("min", "Highest heading level", 1, 1, 6), nm("depth", "Deepest heading level", 3, 1, 6), sel("style", "List", [["-", "Bullets (-)"], ["*", "Bullets (*)"], ["1.", "Numbered"]]), tog("links", "Link each entry to its heading", true)],
    run: ({ text, o }) => {
      const toc = markdownToc(text, +o.depth, +o.min).split("\n");
      const shift = (+o.min - 1) * 2;
      return toc.map((l) => { let x = l.slice(Math.min(shift, l.match(/^ */)?.[0].length ?? 0)); if (!o.links) x = x.replace(/\[([^\]]*)\]\([^)]*\)/, "$1"); if (o.style !== "-") x = x.replace(/^(\s*)- /, o.style === "1." ? "$11. " : "$1* "); return x; }).join("\n");
    } }),
  t({ slug: "markdown-link-extractor", name: "Markdown Link Extractor", desc: "List every link and image in a Markdown file, and check which are relative or broken in form", sample: MD_SAMPLE, opts: [sel("show", "Show", [["all", "Links and images"], ["links", "Links only"], ["images", "Images only"]]), tog("unique", "Remove duplicate URLs")],
    run: ({ text, o }) => {
      let rows = [...text.matchAll(/(!?)\[([^\]]*)\]\(([^)\s]*)[^)]*\)|<(https?:\/\/[^>\s]+)>/g)].map((m) => [m[4] ? "link" : m[1] ? "image" : "link", m[2] ?? "", m[3] ?? m[4] ?? "", !(m[3] ?? m[4]) ? km("Empty") : /^(https?:|mailto:)/.test(m[3] ?? m[4]) ? km("Absolute") : (m[3] ?? "").startsWith("#") ? km("Anchor") : km("Relative")]);
      if (o.show !== "all") rows = rows.filter((r) => r[0] === (o.show === "images" ? "image" : "link"));
      if (o.unique) { const seen = new Set<string>(); rows = rows.filter((r) => !seen.has(r[2]) && !!seen.add(r[2])); }
      return { table: { head: [km("Type"), km("Text"), "URL", km("Kind")], rows: rows.map(([k, ...r]) => [k === "image" ? km("Image") : km("Link"), ...r]) } };
    } }),
  t({ slug: "markdown-formatter", name: "Markdown Formatter", desc: "Tidy headings, bullets, numbered lists, indents and spacing", sample: "#Title\n\n\n\n* one\n\t+ nested\n+ two   \n##Next\n3. first\n7. second", opts: [sel("bullet", "Bullet mark", [["-", "- (dash)"], ["*", "* (star)"], ["+", "+ (plus)"]]), sel("numbers", "Numbered lists", [["keep", "Keep the numbers"], ["renumber", "Number them 1, 2, 3"], ["ones", "All 1. (Markdown counts)"]]), sel("indent", "List indents", [["keep", "Keep as typed"], ["2", "2 spaces a level"], ["4", "4 spaces a level"]]), tog("headingGap", "Blank line around headings", true)],
    run: ({ text, o }) => ({ text: formatMarkdown(text, { bullet: o.bullet as "-", numbers: o.numbers as "keep", indent: o.indent as "keep", headingGap: !!o.headingGap }), lang: "markdown", name: "document.md" }) }),
  t({ slug: "duplicate-word-finder", name: "Duplicate Word Finder", desc: "Spot words typed twice in a row (the the) and the words you lean on most", sample: "This is is a test of the the tool. The tool is a test.",
    opts: [tog("ci", "Ignore upper and lower case", true), nm("min", "Shortest word to count", 3, 1, 30), tog("stop", "Skip common words in the counts", true), tog("fix", "Give me the text with doubled words removed")],
    run: ({ text, o }) => {
      const twice = [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])([\\p{L}\\p{N}']+)\\s+\\1(?![\\p{L}\\p{N}])`, o.ci ? "giu" : "gu"))].map((m) => [m[0], (text.slice(0, m.index).match(/\n/g) ?? []).length + 1]);
      const f = new Map<string, number>();
      for (const w of words(o.ci ? text.toLowerCase() : text)) if (w.length >= +o.min && !(o.stop && STOP.has(w.toLowerCase()))) f.set(w, (f.get(w) ?? 0) + 1);
      const out: Out[] = [{ stats: [[km("Doubled words"), twice.length]] }, { table: { head: [km("Doubled"), km("Line")], rows: twice as (string | number)[][] } }, { table: { head: [km("Most used"), km("Times")], rows: [...f].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 50) } }];
      if (o.fix) out.splice(1, 0, { text: text.replace(new RegExp(`(?<![\\p{L}\\p{N}])([\\p{L}\\p{N}']+)(\\s+\\1)+(?![\\p{L}\\p{N}])`, o.ci ? "giu" : "gu"), "$1"), name: "fixed.txt" });
      return { parts: out };
    } }),
  t({ slug: "repeated-phrase-finder", name: "Repeated Phrase Finder", desc: "Phrases of 2 to 8 words used more than once, for spotting repetition in writing", opts: [nm("n", "Words per phrase", 3, 2, 8), nm("times", "Used at least", 2, 2, 100, 1, "times"), tog("stop", "Skip phrases made only of common words", true), nm("top", "Show at most", 50, 1, 1000)],
    run: ({ text, o }) => {
      const w = words(text.toLowerCase()), k = +o.n;
      const f = new Map<string, number>();
      for (let i = 0; i + k <= w.length; i++) { const ph = w.slice(i, i + k); if (o.stop && ph.every((x) => STOP.has(x))) continue; const p = ph.join(" "); f.set(p, (f.get(p) ?? 0) + 1); }
      const rows = [...f].filter(([, n]) => n >= +o.times).sort((a, b) => b[1] - a[1]).slice(0, +o.top);
      return rows.length ? { table: { head: [km("Phrase"), km("Times")], rows } } : { stats: [[km("Repeated phrases"), 0]], note: km("No {k}-word phrase is used {n} times or more.", { k, n: +o.times }) };
    } }),
  t({ slug: "reverse-text", name: "Reverse Text", desc: "Reverse characters, words or lines; emoji and accents stay whole", opts: [sel("by", "Reverse", [["chars", "All characters"], ["words", "Word order"], ["each", "Each word's letters"], ["lines", "Line order"]]), tog("perLine", "Each line on its own", true)],
    run: ({ text, o }) => {
      const one = (x: string) => o.by === "words" ? x.split(/(\s+)/).reverse().join("") : o.by === "each" ? x.replace(/\S+/g, (w) => graphemes(w).reverse().join("")) : graphemes(x).reverse().join("");
      if (o.by === "lines") return lines(text).reverse().join("\n");
      return o.perLine ? lines(text).map(one).join("\n") : one(text);
    } }),
  t({ slug: "add-prefix-suffix", name: "Add Prefix and Suffix", desc: "Wrap every line in text you choose; {n} numbers them", opts: [tx("pre", "Prefix", "- "), tx("suf", "Suffix", ""), { ...nm("start", "{n} starts at", 1, -1000000, 1000000), help: "Put {n} in the prefix or suffix to number lines: “{n}. ”." }, tog("skip", "Leave empty lines alone", true), tog("trim", "Trim each line first")],
    run: ({ text, o }) => { let n = +o.start - 1; return lines(text).map((l) => { const x = o.trim ? l.trim() : l; if (o.skip && !x.trim()) return x; n++; return `${String(o.pre).replace(/\{n\}/g, String(n))}${x}${String(o.suf).replace(/\{n\}/g, String(n))}`; }).join("\n"); } }),
  t({ slug: "join-lines", name: "Join Lines", desc: "Merge lines with a separator, quoted if you like, or split text into lines", opts: [sel("mode", "Mode", [["join", "Join lines into one"], ["split", "Split into lines"]]), own(sel("sep", "Separator", [[", ", "Comma and space"], [",", "Comma"], [" ", "Space"], [";", "Semicolon"], ["|", "Pipe"], ["\\t", "Tab"]]), { kind: "text", placeholder: " and ", default: " / " }), { ...sel("quote", "Wrap each item in", [["", "Nothing"], ["\"", "Double quotes"], ["'", "Single quotes"], ["`", "Backticks"]]), when: { key: "mode", is: ["join"] } }, { ...tog("trim", "Trim each item", true) }, { ...tog("empty", "Skip empty items", true) }, { ...tx("wrap", "Wrap the whole list (e.g. [ ])", ""), when: { key: "mode", is: ["join"] } }],
    run: ({ text, o }) => {
      const sep = String(o.sep).replace(/\\t/g, "\t").replace(/\\n/g, "\n");
      if (o.mode === "split") return text.split(sep || ",").map((x) => (o.trim ? x.trim() : x)).filter((x) => !o.empty || x.trim()).join("\n");
      const q = String(o.quote);
      const items = lines(text).map((x) => (o.trim ? x.trim() : x)).filter((x) => !o.empty || x.trim()).map((x) => q + (q ? x.replaceAll("\\", "\\\\").replaceAll(q, `\\${q}`) : x) + q);
      const w = String(o.wrap).trim().split(/\s+/);
      const joined = items.join(sep);
      return w.length === 2 ? `${w[0]}${joined}${w[1]}` : w[0] ? `${w[0]}${joined}${w[0]}` : joined;
    } }),
  t({ slug: "word-frequency", name: "Word Frequency", desc: "How often each word appears, with its share of the text; export as CSV", opts: [nm("min", "Shortest word", 1, 1, 30), nm("top", "Show the top (0 = all)", 0, 0, 100000), tog("ci", "Ignore upper and lower case", true), tog("stop", "Skip common English words", true), tog("nums", "Skip numbers", true), tx("extra", "Also skip (any language, comma-separated)", "")],
    run: ({ text, o }) => {
      const stop = new Set(o.stop ? STOP : []);
      for (const w of String(o.extra ?? "").toLowerCase().split(/[,\n]/)) if (w.trim()) stop.add(w.trim());
      const f = new Map<string, number>(), all = words(o.ci ? text.toLowerCase() : text);
      for (const w of all) if ([...w].length >= +o.min && !stop.has(w.toLowerCase()) && !(o.nums && /^\d[\d.,]*$/.test(w))) f.set(w, (f.get(w) ?? 0) + 1);
      const total = Math.max(1, all.length); // counted once, not once per distinct word
      let rows = [...f].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      if (+o.top > 0) rows = rows.slice(0, +o.top);
      return { parts: [{ stats: [[km("Words"), fmt(all.length)], [km("Distinct words"), fmt(f.size)]] }, { table: { head: [km("Word"), km("Count"), km("Share")], rows: rows.map(([w, n]) => [w, n, `${fmt((n / total) * 100, 1)}%`]) }, csv: true }] };
    } }),
  t({ slug: "text-repeater", name: "Text Repeater", desc: "Repeat text any number of times, numbered or joined as you like", sample: "Hello", opts: [nm("n", "Times", 5, 1, 100000), own(sel("sep", "Between copies", [["\\n", "New line"], [" ", "Space"], ["", "Nothing"], [", ", "Comma"], ["\\n\\n", "Blank line"]]), { kind: "text", placeholder: " | ", default: " | " }), tog("num", "Number each copy (1. Hello)")],
    run: ({ text, o }) => {
      const want = Math.max(1, Math.floor(+o.n || 1));
      // At most 20 million characters: past that a browser tab runs out of memory.
      const n = Math.min(want, Math.max(1, Math.floor(20_000_000 / Math.max(1, text.length + 2))));
      const out = Array.from({ length: n }, (_, i) => (o.num ? `${i + 1}. ${text}` : text)).join(String(o.sep).replace(/\\n/g, "\n"));
      return n < want ? { parts: [{ stats: [[km("Copies"), fmt(n)]], note: km("Capped at {n} copies (20 million characters), so the page stays responsive.", { n: fmt(n) }) }, { text: out, name: "repeated.txt" }] } : out;
    } }),
  fancyTool("fancy-text-generator", "Fancy Text Generator", "bold", "Copy-paste styled letters for bios and posts"),
  fancyTool("bold-text-generator", "Bold Text Generator", "bold", "𝐁𝐨𝐥𝐝 letters that work anywhere you can paste"),
  fancyTool("italic-text-generator", "Italic Text Generator", "italic", "𝐼𝑡𝑎𝑙𝑖𝑐 letters for social posts"),
  fancyTool("cursive-text-generator", "Cursive Text Generator", "script", "𝒞𝓊𝓇𝓈𝒾𝓋ℯ script letters"),
  fancyTool("strikethrough-text", "Strikethrough Text", "strike", "S̶t̶r̶i̶k̶e̶ through any text"),
  fancyTool("underline-text", "Underline Text", "underline", "U̲n̲d̲e̲r̲l̲i̲n̲e̲ text you can paste"),
  fancyTool("upside-down-text", "Upside Down Text", "upsideDown", "ʇxǝʇ uʍop ǝpısdn"),
  fancyTool("small-caps-text", "Small Caps Text", "smallCaps", "ꜱᴍᴀʟʟ ᴄᴀᴘꜱ letters"),
  fancyTool("bubble-text", "Bubble Text", "bubble", "Ⓑⓤⓑⓑⓛⓔ letters"),
  fancyTool("monospace-text", "Monospace Text", "monospace", "𝚖𝚘𝚗𝚘𝚜𝚙𝚊𝚌𝚎 letters"),
  fancyTool("fullwidth-text", "Fullwidth Text", "fullwidth", "Ｗｉｄｅ ａｅｓｔｈｅｔｉｃ letters"),
  t({ slug: "fancy-text-styles", name: "All Fancy Text Styles", desc: "Every Unicode style at once, ready to copy", sample: "AllKit", run: ({ text }) => ({ table: { head: [km("Style"), km("Text")], rows: Object.entries(FANCY).map(([k, f]) => [k.replace(/([A-Z])/g, " $1").toLowerCase(), f(text)]) } }) }),
  t({ slug: "fancy-to-plain-text", name: "Fancy to Plain Text", desc: "Turn styled Unicode letters back into normal text", sample: "𝐍𝐨𝐩𝐥𝐨𝐚𝐝 ｗｏｒｋｓ ⓞⓕⓕⓛⓘⓝⓔ", opts: [tog("marks", "Also remove other combining marks (z̴a̴l̴g̴o̴)", true)], run: ({ text, o }) => { const p = plain(text); return o.marks ? p.normalize("NFD").replace(/[̀-ͯ҉]{2,}|[̴-̸]/g, "").normalize("NFC") : p; } }),
  t({ slug: "unique-words", name: "Unique Words", desc: "Every distinct word once, in order of first use, A to Z or by how often", opts: [sel("order", "Order", [["first", "First appearance"], ["alpha", "A to Z"], ["freq", "Most used first"]]), tog("ci", "Ignore upper and lower case", true), tog("count", "Show how many times each is used"), nm("min", "Shortest word", 1, 1, 30)],
    run: ({ text, o }) => {
      const f = new Map<string, number>();
      for (const w of words(o.ci ? text.toLowerCase() : text)) if ([...w].length >= +o.min) f.set(w, (f.get(w) ?? 0) + 1);
      const r = [...f];
      if (o.order === "alpha") r.sort((a, b) => a[0].localeCompare(b[0]));
      if (o.order === "freq") r.sort((a, b) => b[1] - a[1]);
      return o.count ? { table: { head: [km("Word"), km("Times")], rows: r } } : { parts: [{ stats: [[km("Unique words"), fmt(r.length)]] }, { text: r.map(([w]) => w).join("\n"), name: "unique-words.txt" }] };
    } }),
  t({ slug: "nato-alphabet", name: "NATO Phonetic Alphabet", desc: "Spell text out as Alfa, Bravo, Charlie, or read a spelled-out message back", sample: "AllKit 42", opts: [sel("dir", "Direction", [["to", "Text → NATO words"], ["from", "NATO words → text"]]), { ...sel("case", "Write the words", [["title", "Alfa Bravo"], ["upper", "ALFA BRAVO"], ["lower", "alfa bravo"]]), when: { key: "dir", is: ["to"] } }, { ...sel("sep", "Between letters", [[" ", "Space"], ["\n", "New line each"], [" - ", "Dash"]]), when: { key: "dir", is: ["to"] } }],
    run: ({ text, o }) => {
      const N = "Alfa Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu".split(" ");
      const D = "Zero One Two Three Four Five Six Seven Eight Niner".split(" ");
      if (o.dir === "from") {
        const back = new Map<string, string>([...N.map((w, i) => [w.toLowerCase(), String.fromCharCode(65 + i)] as [string, string]), ["alpha", "A"], ["juliet", "J"], ["xray", "X"], ...D.map((w, i) => [w.toLowerCase(), String(i)] as [string, string]), ["nine", "9"]]);
        // A single line break can separate letters; "/" (or a blank line)
        // separates words. Match X-ray before treating dashes as separators.
        const decode = (w: string) => back.get(w.toLowerCase().replace(/[‐‑]/g, "-"));
        return text.split(/\s*\/\s*|\r?\n[ \t]*\r?\n/).map((word) => {
          const tokens = [...word.matchAll(/\bx[-‐‑]ray\b|[\p{L}\p{M}\p{N}]+|[^\s,-]/giu)];
          if (!tokens.some(([value]) => decode(value) !== undefined)) return word.trim();
          const literalWord = (value: string) => /^\p{L}[\p{L}\p{M}]+$/u.test(value) && decode(value) === undefined;
          return tokens.map(([value], i) => {
            const prev = tokens[i - 1];
            // Keep unfamiliar words visibly distinct instead of silently
            // swallowing them. Preserve other literal characters as written.
            const gap = prev ? word.slice(prev.index + prev[0].length, tokens[i].index) : "";
            return (gap && prev && (literalWord(value) || literalWord(prev[0])) ? gap : "") + (decode(value) ?? value);
          }).join("");
        }).join(" ");
      }
      const cs = (w: string) => (o.case === "upper" ? w.toUpperCase() : o.case === "lower" ? w.toLowerCase() : w);
      return [...text.toUpperCase()].map((c) => (/[A-Z]/.test(c) ? cs(N[c.charCodeAt(0) - 65]) : /\d/.test(c) ? cs(D[+c]) : c === " " ? "/" : c)).join(String(o.sep));
    } }),
  t({ slug: "remove-line-breaks", name: "Remove Line Breaks", desc: "Join wrapped lines (from PDFs and emails) into flowing paragraphs", sample: "This sentence was wrap-\nped by a PDF and broken\nacross three lines.\n\nA second paragraph\nstays apart.",
    opts: [tog("keepPara", "Keep paragraph breaks", true), tog("hyphen", "Rejoin words split by a hyphen at a line end", true), sel("with", "Replace each break with", [[" ", "A space"], ["", "Nothing"], [", ", "A comma"]]), tog("list", "Keep lines that start a list (-, *, 1.)", true)],
    run: ({ text, o }) => {
      const join = (p: string) => {
        let x = o.hyphen ? p.replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, "$1$2") : p;
        x = o.list ? x.replace(/\s*\n\s*(?!\s*(?:[-*•]|\d+[.)])\s)/g, String(o.with)) : x.replace(/\s*\n\s*/g, String(o.with));
        return x.trim();
      };
      return o.keepPara ? paragraphs(text).map(join).join("\n\n") : join(text);
    } }),
  t({ slug: "wrap-text", name: "Wrap Text", desc: "Hard-wrap lines at a set width, for emails, commit messages and code comments", opts: [nm("w", "Width", 72, 10, 400, 1, "chars"), tog("long", "Break words longer than the width"), tx("indent", "Start each line with (e.g. > or // )", ""), tog("keepPara", "Keep paragraph breaks", true)],
    run: ({ text, o }) => {
      const pre = String(o.indent), width = Math.max(1, +o.w - graphemes(pre).length);
      const wrap = (p: string) => {
        const out: string[] = [];
        let line = "";
        for (let w of p.split(/\s+/).filter(Boolean)) {
          const chars = graphemes(w);
          if (o.long && chars.length > width) {
            if (line) { out.push(line); line = ""; }
            let at = 0;
            while (chars.length - at > width) {
              out.push(chars.slice(at, at + width).join(""));
              at += width;
            }
            w = chars.slice(at).join("");
          }
          if (graphemes((line + " " + w).trim()).length > width && line) {
            out.push(line); line = w;
          } else line = (line + " " + w).trim();
        }
        if (line) out.push(line);
        return out.map((l) => pre + l).join("\n");
      };
      return o.keepPara ? paragraphs(text).map(wrap).join(`\n${pre.trimEnd()}\n`) : wrap(text);
    } }),
];

export function diffHtml(a: string, b: string, by: string, o: { ci?: boolean; ws?: boolean; side?: boolean; context?: number } = {}): Out {
  const originalMode = by;
  const changes = (mode: string) => {
    const budget = { timeout: 200, maxEditLength: 1_000, ignoreCase: !!o.ci };
    return mode === "lines" ? diffLines(a, b, { ...budget, ignoreWhitespace: !!o.ws })
      : mode === "chars" ? diffChars(a, b, budget)
      : o.ws ? diffWords(a, b, budget) : diffWordsWithSpace(a, b, budget);
  };
  if (by !== "lines" && a.length + b.length > 200_000) by = "lines";
  let parts = changes(by);
  if (!parts && by !== "lines") { by = "lines"; parts = changes(by); }
  const blocks = !parts;
  if (!parts) {
    // Keep common start and end lines visible. Changes inside the remaining block
    // are not aligned; a timeout must not look like an exact edit count.
    const lines = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const left = lines(a), right = lines(b);
    const comparable = (s: string) => { const t = o.ws ? s.trim() : s; return o.ci ? t.toLowerCase() : t; };
    const eq = (a: string, b: string) => comparable(a) === comparable(b);
    let from = 0, end = 0;
    const shortest = Math.min(left.length, right.length);
    while (from < shortest && eq(left[from], right[from])) from++;
    while (from + end < shortest && eq(left[left.length - 1 - end], right[right.length - 1 - end])) end++;
    const part = (list: string[], added = false, removed = false) => ({ value: list.join(""), count: list.length, added, removed });
    parts = [part(right.slice(0, from)), part(left.slice(from, left.length - end), false, true), part(right.slice(from, right.length - end), true), part(right.slice(right.length - end))].filter((item) => item.count > 0);
  }
  const notice = blocks ? km("This comparison is too large to align precisely. Unchanged lines at the start and end are shown normally; the middle is one changed block. Compare smaller sections for exact counts.")
    : by !== originalMode ? km("Used a line comparison because the selected comparison was too large.") : "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  let add = 0, del = 0;
  // Words are counted as words: the diff's own count includes the spaces between them.
  const n = (p: { value: string; count?: number }) => by === "lines" ? p.count ?? 1 : by === "chars" ? [...p.value].length : p.value.split(/\s+/).filter(Boolean).length;
  for (const p of parts) { if (p.added) add += n(p); if (p.removed) del += n(p); }
  type DiffPart = { value: string; added?: boolean; removed?: boolean };
  const mark = (p: DiffPart) => p.added ? `<ins>${esc(p.value)}</ins>` : p.removed ? `<del>${esc(p.value)}</del>` : esc(p.value);
  const render = (group: DiffPart[]) => o.side
    ? `<div class="side"><div>${group.filter((p) => !p.added).map(mark).join("")}</div><div>${group.filter((p) => !p.removed).map(mark).join("")}</div></div>`
    : group.map(mark).join("");
  const same = parts.every((p) => !p.added && !p.removed);
  let body = render(parts);
  const context = o.context;
  // Do not fold unchanged text if the algorithm fell back or found no edits.
  if (!blocks && !same && by === "lines" && originalMode === "lines" && context != null && Number.isInteger(context) && context >= 0 && context <= 12) {
    const chunks: string[] = [];
    let pending: DiffPart[] = [];
    const flush = () => { if (pending.length) chunks.push(render(pending)); pending = []; };
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.added || p.removed) { pending.push(p); continue; }
      const lines = p.value.match(/[^\n]*\n|[^\n]+$/g) ?? [];
      const from = i > 0 ? context : 0, to = lines.length - (i + 1 < parts.length ? context : 0);
      if (to <= from) { pending.push(p); continue; }
      if (from) pending.push({ value: lines.slice(0, from).join("") });
      flush();
      const label = km("{n|one:# unchanged line|other:# unchanged lines}", { n: to - from });
      chunks.push(`<details class="diff-fold"><summary>${esc(label)}</summary>${render([{ value: lines.slice(from, to).join("") }])}</details>`);
      if (to < lines.length) pending.push({ value: lines.slice(to).join("") });
    }
    flush();
    body = chunks.join("");
  }
  const [added, removed] = by === "lines" ? [km("Added lines"), km("Removed lines")] : by === "chars" ? [km("Added characters"), km("Removed characters")] : [km("Added words"), km("Removed words")];
  return { ...(notice ? { note: notice } : {}), parts: [
    { stats: [...(blocks ? [[km("Compared as"), km("Changed block")]] as [string, string][] : [[added, add], [removed, del]] as [string, number][]), [km("Identical"), same ? km("Yes") : km("No")]] },
    { html: `<style>body{font:14px/1.6 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;margin:0;color:#1d1d1b}.diff-notice{font-family:system-ui;margin:0 0 .75rem;padding:.6rem .8rem;border:1px solid currentColor;border-radius:.35rem}.diff-fold{margin:.3rem 0}.diff-fold summary{cursor:pointer;padding:.35rem .5rem;border:1px solid currentColor;border-radius:.35rem;white-space:normal}.side{display:grid;grid-template-columns:1fr 1fr;gap:16px}.side>div{min-width:0;overflow-wrap:anywhere}.side>div+div{border-left:1px solid #ddd;padding-left:16px}ins{background:#d8f5dc;color:#0d5a1d;text-decoration:none}del{background:#fbdada;color:#8a1616}@media (prefers-color-scheme:dark){body{color:#eee;background:#1b1b1a}ins{background:#1d4a27;color:#bff0c8}del{background:#4f1f1f;color:#ffc9c9}}</style>${notice ? `<p class="diff-notice">${esc(notice)}</p>` : ""}${body}`, name: "diff.html" },
  ] };
}

// Markdown preview styles: the house document look, a GitHub-like one, or almost none.
function mdTheme(k: string) {
  if (k === "github") return `${MD_CSS}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;max-width:860px;margin:0 auto;padding:24px}h1,h2{border-bottom:1px solid #d0d7de;padding-bottom:.3em}code{background:#eff1f3;border-radius:6px;padding:.2em .4em}pre{background:#f6f8fa;border-radius:6px;padding:16px}blockquote{border-left:.25em solid #d0d7de;color:#59636e}`;
  if (k === "plain") return "body{font:16px/1.6 system-ui,sans-serif;margin:16px;color:#111}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:4px 8px}";
  return MD_CSS;
}

// ── Convert Text Formats: Markdown, HTML and plain text to each other. Each pair's own
// tool does the work; "Markdown to HTML" and "HTML to Markdown" are this tool set to the pair.
const TF_PAIRS = ["markdown-to-html", "html-to-markdown"];
const tfOwn: Record<string, KitTool> = Object.fromEntries(TF_PAIRS.map((x) => [x, TEXT_TOOLS.find((y) => y.slug === x)!]));
const strip0 = TEXT_TOOLS.find((y) => y.slug === "strip-html-tags")!;
const tfAt = TEXT_TOOLS.findIndex((y) => y.slug === "markdown-to-html");
for (const x of TF_PAIRS) TEXT_TOOLS.splice(TEXT_TOOLS.findIndex((y) => y.slug === x), 1);
const tfRun = async (tool: KitTool, text: string, o: Vals) => {
  const r = await tool.run!({ text, text2: "", files: [], progress: () => {}, o: { ...Object.fromEntries((tool.opts ?? []).map((x) => [x.key, x.default])), ...o } });
  return typeof r === "string" ? r : r && typeof r === "object" && "text" in r ? r.text : "";
};
// What typed text is, when "From" is left on Detect.
// Block tags make it HTML; Markdown with the odd inline tag (a <br>, a <span>) stays Markdown.
const sniffText = (s: string) => {
  const md = /^(#{1,6} |[-*+] |\d+\. |> |```)|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*/m.test(s);
  if (/<(p|div|h[1-6]|ul|ol|li|table|html|body|section|article|blockquote|pre)\b[^>]*>/i.test(s)) return "html";
  if (/<(a|b|strong|em|i|span|br|img)\b[^>]*>/i.test(s)) return md ? "md" : "html";
  return md ? "md" : "text";
};
const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const TF: [string, string][] = [["md", "Markdown"], ["html", "HTML"], ["text", "Plain text"]];
const tfOn = (key: string, is: string[]) => ({ when: { key, is } });
const textConv: KitTool = t({
  slug: "text-format-converter", name: "Convert Text Formats", desc: "Markdown, HTML and plain text to each other: clean code, a full styled page, or readable text", featured: true,
  keywords: "markdown to html html to markdown html to text markdown to text text to html convert", sample: MD_SAMPLE,
  opts: [
    sel("from", "From", [["auto", "Detect"], ...TF], "auto"), sel("to", "Convert to", TF, "html"),
    { ...tog("full", "Full HTML page"), ...tfOn("to", ["html"]) } as Opt,
    { ...tx("title", "Page title", "Document"), when: { key: "full", is: [true] } } as Opt,
    { ...sel("theme", "Page style", [["doc", "Document"], ["github", "GitHub-like"], ["plain", "Plain"], ["none", "No styles"]]), when: { key: "full", is: [true] } } as Opt,
    { ...tog("toc", "Add a table of contents"), ...tfOn("to", ["html"]) } as Opt,
    { ...tog("strip", "Drop scripts, styles and comments first", true), ...tfOn("to", ["md"]) } as Opt,
    { ...tog("tidy", "Tidy the result (blank lines, bullets)", true), ...tfOn("to", ["md"]) } as Opt,
    ...(strip0.opts ?? []).map((x) => ({ ...x, ...tfOn("to", ["text"]) }) as Opt),
  ],
  run: async ({ text, o }) => {
    const to = String(o.to), from = o.from === "auto" ? sniffText(text) : String(o.from);
    if (to === "html") {
      if (from === "md") return { text: await tfRun(tfOwn["markdown-to-html"], text, o), lang: "html", name: "document.html" };
      // HTML already: as it is, or in a full page when that's asked and it isn't one.
      if (from === "html") return { text: o.full && !/<html[\s>]/i.test(text) ? `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escHtml(String(o.title))}</title>${o.theme === "none" ? "" : `<style>${mdTheme(String(o.theme))}</style>`}</head><body>\n${text}\n</body></html>` : text, lang: "html", name: "document.html" };
      // Plain text: paragraphs at blank lines, line breaks kept, nothing read as markup.
      const body = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${escHtml(p).replace(/\n/g, "<br>\n")}</p>`).join("\n");
      return { text: o.full ? `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escHtml(String(o.title))}</title>${o.theme === "none" ? "" : `<style>${mdTheme(String(o.theme))}</style>`}</head><body>\n${body}\n</body></html>` : body, lang: "html", name: "document.html" };
    }
    if (to === "md") {
      if (from === "md") return { text: formatMarkdown(text), lang: "markdown", name: "document.md" };
      if (from === "html") return { text: await tfRun(tfOwn["html-to-markdown"], text, o), lang: "markdown", name: "document.md" };
      // Each character Markdown would read as markup escaped once (* came out as \\*), < and & too.
      return { text: text.replace(/[\\`*_[\]<>&]/g, "\\$&").replace(/^(#{1,6}|[+-])(?=\s)/gm, "\\$&").replace(/^(\d+)([.)])(?=\s)/gm, "$1\\$2"), lang: "markdown", name: "document.md" };
    }
    if (from === "text") return { text, name: "document.txt" };
    const html = from === "md" ? await tfRun(tfOwn["markdown-to-html"], text, { full: false, toc: false }) : text;
    return { text: await tfRun(strip0, html, o), name: "document.txt" };
  },
});
// ── Documents through the same converter: PDF and Word (.docx) in; PDF, Word, Rich Text and
// EPUB out. PDF to Text, PDF to HTML, Text to PDF and Markdown to PDF (once PDF extras of their
// own) do that work, with their settings; their pages are this tool set to the pair.
const DOC_PAIRS = ["pdf-to-text", "pdf-to-html", "text-to-pdf", "markdown-to-pdf"];
const docOwn: Record<string, KitTool> = Object.fromEntries(DOC_PAIRS.map((x) => [x, PDF_EXTRA_TOOLS.find((y) => y.slug === x)!]));
for (const x of DOC_PAIRS) PDF_EXTRA_TOOLS.splice(PDF_EXTRA_TOOLS.indexOf(docOwn[x]), 1);
const DOC_IN: [string, string][] = [["pdf", "PDF"], ["docx", "Word (.docx)"]];
const DOC_OUT: [string, string][] = [["pdf", "PDF"], ["docx", "Word (.docx)"], ["rtf", "Rich Text (.rtf)"], ["epub", "EPUB (e-book)"]];
const optOf = (slug: string, key: string) => docOwn[slug].opts!.find((x) => x.key === key)!;
const defaultsOf = (t: KitTool): Vals => Object.fromEntries((t.opts ?? []).map((x) => [x.key, x.default]));
{
  const [fromO, toO] = [textConv.opts![0], textConv.opts![1]] as Extract<Opt, { type: "select" }>[];
  textConv.opts = [
    { ...fromO, choices: [...fromO.choices, ...DOC_IN] } as Opt,
    { ...toO, choices: [...toO.choices, ...DOC_OUT] } as Opt,
    ...textConv.opts!.slice(2),
    // PDF in: which pages, joined into paragraphs, headers and footers left out.
    { ...optOf("pdf-to-text", "pages"), group: "PDF in", ...tfOn("from", ["pdf"]) } as Opt,
    { ...optOf("pdf-to-text", "unwrap"), group: "PDF in", ...tfOn("from", ["pdf"]) } as Opt,
    { ...optOf("pdf-to-text", "dehead"), group: "PDF in", ...tfOn("from", ["pdf"]) } as Opt,
    { ...optOf("pdf-to-text", "marks"), default: "none", group: "PDF in", ...tfOn("from", ["pdf"]) } as Opt,
    // PDF out: Markdown to PDF's page settings.
    ...["paper", "font", "size", "margin", "num"].map((k) => ({ ...optOf("markdown-to-pdf", k), group: "PDF", ...tfOn("to", ["pdf"]) }) as Opt),
    { ...tx("docTitle", "Title (blank = the first heading)", ""), ...tfOn("to", ["docx", "rtf", "epub"]) } as Opt,
  ];
  const run0 = textConv.run!;
  textConv.desc = "Markdown, HTML, plain text, PDF and Word to each other, or to Rich Text and EPUB: clean code, a styled page, a typeset PDF or an e-book";
  textConv.keywords = `${textConv.keywords} pdf to text pdf to html text to pdf markdown to pdf word to markdown markdown to word docx rtf epub`;
  textConv.run = async (c) => {
    const { o } = c, to = String(o.to);
    let from = String(o.from), text = c.text;
    if (from === "pdf" || from === "docx") {
      const f = c.files[0];
      if (!f) return { error: km("Add a file first.") };
      if (from === to) return { error: km("That's already this format: pick another one to convert it to.") };
      // Several files: each converted on its own, one result file each.
      if (c.files.length > 1) return each(c);
      if (from === "pdf") {
        const r = await docOwn["pdf-to-text"].run!({ ...c, files: [f], o: { ...defaultsOf(docOwn["pdf-to-text"]), pages: o.pages, unwrap: o.unwrap, dehead: o.dehead, marks: o.marks ?? "none" } });
        if (typeof r === "object" && "error" in r) return r;
        // PDF to text is PDF to Text's own result (with its page and word counts).
        if (to === "text") return r;
        text = typeof r === "object" && "parts" in r ? r.parts.map((p) => (typeof p === "object" && "text" in p ? p.text : "")).join("") : typeof r === "string" ? r : "";
        from = "text";
      } else {
        // The packaged browser bundle avoids Next’s Node util/assert shims.
        // Their generator feature probe attempts string evaluation in WebKit.
        const { default: mammoth } = await import("mammoth/mammoth.browser.min.js");
        text = (await mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() })).value;
        from = "html";
      }
      if (!text.trim()) return { error: km("No text was found in this file. A scan has its words as pictures: OCR it first.") };
    } else if (from === "auto") from = sniffText(text);
    if (!text.trim()) return { error: km("Type, paste or open something to convert.") };
    if (to === "pdf") {
      const md = from === "html" ? await tfRun(tfOwn["html-to-markdown"], text, {}) : text, t = docOwn[from === "text" ? "text-to-pdf" : "markdown-to-pdf"];
      return t.run!({ ...c, text: md, files: [], o: { ...defaultsOf(t), paper: o.paper, font: o.font, size: o.size, margin: o.margin, num: o.num } });
    }
    if (to === "docx" || to === "rtf" || to === "epub") {
      const html = from === "html" ? text : from === "md" ? await tfRun(tfOwn["markdown-to-html"], text, { full: false, toc: false }) : text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${escHtml(p).replace(/\n/g, "<br>")}</p>`).join("\n");
      const m = await import("./lib/docout"), title = String(o.docTitle ?? "").trim() || m.headingOf(html) || (c.files[0]?.name.replace(/\.[^.]+$/, "") ?? "") || "Document";
      const name = `${title.replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 60) || "document"}.${to}`;
      const blob = to === "docx" ? await m.docxOf(html, title) : to === "rtf" ? m.rtfOf(html, title) : await m.epubOf(html, title);
      return { files: [{ name, blob }], note: km("{format} file ready", { format: DOC_OUT.find(([k]) => k === to)![1] }) };
    }
    return run0({ ...c, text, o: { ...o, from } });
  };
  // A batch of PDFs or Word files: each through the converter alone, saved as a file named after it.
  const EXT: Record<string, string> = { text: "txt", md: "md", html: "html" };
  const each = async (c: Parameters<NonNullable<KitTool["run"]>>[0]): Promise<Out> => {
    const files: { name: string; blob: Blob; original: Blob }[] = [], failed: { name: string; original: File; error: string }[] = [], to = String(c.o.to);
    for (const [i, f] of c.files.entries()) {
      if (c.signal?.aborted) break;
      c.onFile?.(f, { state: "working" });
      try {
        const r = await textConv.run!({ ...c, files: [f], progress: (p) => c.progress((i + p) / c.files.length) });
        const name = `${f.name.replace(/\.[^.]+$/, "")}.${EXT[to] ?? to}`;
        const blob = await (async function blobOf(x: Out): Promise<Blob> {
          if (typeof x === "string") return new Blob([x], { type: "text/plain" });
          if ("error" in x) throw new Error(x.error);
          if ("text" in x) return new Blob([x.text], { type: to === "html" ? "text/html" : "text/plain" });
          if ("pdf" in x) return x.pdf;
          if ("files" in x && x.files[0]) return x.files[0].blob;
          if ("parts" in x) { for (const p of [...x.parts].reverse()) { try { return await blobOf(p); } catch { /* the part before */ } } }
          throw new Error(km("Nothing came out to convert."));
        })(r);
        files.push({ name, blob, original: f });
        c.onFile?.(f, { state: "done", outputs: 1 });
      } catch (e) {
        failed.push({ name: f.name, original: f, error: (e as Error).message || String(e) });
        c.onFile?.(f, { state: "failed", error: failed[failed.length - 1].error });
      }
      c.progress((i + 1) / c.files.length);
    }
    // Two inputs with the same name would give two outputs with the same name: number the repeats.
    const seen = new Map<string, number>();
    for (const x of files) { const n = seen.get(x.name) ?? 0; seen.set(x.name, n + 1); if (n) x.name = x.name.replace(/(\.[^.]+)?$/, (e) => ` (${n + 1})${e}`); }
    const note = [km("{n} done", { n: files.length }), failed.length ? km("{n} failed", { n: failed.length }) : ""].filter(Boolean).join(" · ");
    return files.length ? { files, zip: "converted.zip", failed, note } : { error: failed[0]?.error ?? km("Add a file first."), failed };
  };
}
textConv.convert = { from: "from", to: "to", accept: { pdf: ".pdf,application/pdf", docx: ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" }, files: ["pdf", "docx"], many: true };
TEXT_TOOLS.splice(tfAt, 0, textConv);
TEXT_TOOLS.push(
  { ...pairOf(textConv, "markdown-to-html", tfOwn["markdown-to-html"].name, tfOwn["markdown-to-html"].desc, { from: "md", to: "html" }, tfOwn["markdown-to-html"].keywords), sample: MD_SAMPLE },
  { ...pairOf(textConv, "html-to-markdown", tfOwn["html-to-markdown"].name, tfOwn["html-to-markdown"].desc, { from: "html", to: "md" }, tfOwn["html-to-markdown"].keywords), sample: tfOwn["html-to-markdown"].sample },
  // The document pairs, by their old names (and with their own samples).
  pairOf(textConv, "pdf-to-text", docOwn["pdf-to-text"].name, docOwn["pdf-to-text"].desc, { from: "pdf", to: "text", marks: "line" }, docOwn["pdf-to-text"].keywords),
  pairOf(textConv, "pdf-to-html", docOwn["pdf-to-html"].name, docOwn["pdf-to-html"].desc, { from: "pdf", to: "html", full: true }, docOwn["pdf-to-html"].keywords),
  { ...pairOf(textConv, "text-to-pdf", docOwn["text-to-pdf"].name, docOwn["text-to-pdf"].desc, { from: "text", to: "pdf" }, docOwn["text-to-pdf"].keywords), sample: docOwn["text-to-pdf"].sample },
  { ...pairOf(textConv, "markdown-to-pdf", docOwn["markdown-to-pdf"].name, docOwn["markdown-to-pdf"].desc, { from: "md", to: "pdf" }, docOwn["markdown-to-pdf"].keywords), sample: docOwn["markdown-to-pdf"].sample },
  // Pairs the newer formats made possible.
  { ...pairOf(textConv, "markdown-to-word", "Markdown to Word", "Turn Markdown into a Word document (.docx) with real headings, lists, tables and links", { from: "md", to: "docx" }, "markdown to word md to docx convert"), sample: MD_SAMPLE },
  pairOf(textConv, "word-to-markdown", "Word to Markdown", "Turn a Word document (.docx) into clean Markdown, HTML or plain text", { from: "docx", to: "md" }, "word to markdown docx to md convert"),
  { ...pairOf(textConv, "markdown-to-epub", "Markdown to EPUB", "Turn Markdown into an EPUB e-book with a contents page from its headings", { from: "md", to: "epub" }, "markdown to epub ebook convert"), sample: MD_SAMPLE },
);
