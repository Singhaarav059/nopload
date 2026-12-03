import { diffLines, diffWordsWithSpace } from "diff";
import { type KitTool, type Out, lines, fmt, sel, tog, nm, tx } from "./types";
import { markdownToHtml, markdownToc, htmlToMarkdown, formatMarkdown, MD_CSS } from "./lib/markdown";

// User-perceived characters, so 👍🏽, flags and accents stay whole when reversed.
const graphemes = (s: string) => typeof Intl.Segmenter === "function" ? Array.from(new Intl.Segmenter().segment(s), (x) => x.segment) : [...s];

const SAMPLE = `The quick brown fox jumps over the lazy dog.  It was a bright, cold day in April.
Visit https://example.com or write to hello@example.com — #privacy matters, says @nopload.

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

[Nopload](https://nopload.com)
`;

// Word splitting that respects letters in any script.
const words = (s: string) => s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];
const sentences = (s: string) => s.split(/(?<=[.!?…])\s+(?=\S)/u).filter((x) => /[\p{L}\p{N}]/u.test(x));
const paragraphs = (s: string) => s.split(/\n\s*\n/).filter((p) => p.trim());
const tokens = (s: string) => s
  .replace(/([a-z\d])([A-Z])/g, "$1 $2")
  .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
  .split(/[^\p{L}\p{N}]+/u)
  .filter(Boolean);
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
const SMALL = new Set("a an and as at but by for in nor of on or per the to vs via with".split(" "));
export const caseOf = (s: string, kind: string) => s.split(/\n/).map((line) => {
  const t = tokens(line);
  switch (kind) {
    case "camel": return t.map((w, i) => (i ? cap(w) : w.toLowerCase())).join("");
    case "pascal": return t.map(cap).join("");
    case "snake": return t.map((w) => w.toLowerCase()).join("_");
    case "kebab": return t.map((w) => w.toLowerCase()).join("-");
    case "constant": return t.map((w) => w.toUpperCase()).join("_");
    case "dot": return t.map((w) => w.toLowerCase()).join(".");
    case "path": return t.map((w) => w.toLowerCase()).join("/");
    case "train": return t.map(cap).join("-");
    case "lower": return line.toLowerCase();
    case "upper": return line.toUpperCase();
    case "title": return line.toLowerCase().replace(/[\p{L}\p{N}][\p{L}\p{N}'’]*/gu, (w, i) => (i > 0 && SMALL.has(w) ? w : cap(w)));
    case "sentence": return line.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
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
export const slug = (s: string, sep = "-") => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").normalize("NFC").toLowerCase()
  .replace(/[^\x00-\x7f]/g, (c) => TRANSLIT[c] ?? c)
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

const count = (s: string): Out => {
  const w = words(s);
  return {
    stats: [
      ["Words", fmt(w.length)],
      ["Characters", fmt([...s].length)],
      ["Without spaces", fmt([...s.replace(/\s/g, "")].length)],
      ["Sentences", fmt(sentences(s).length)],
      ["Paragraphs", fmt(paragraphs(s).length)],
      ["Lines", fmt(s ? lines(s).length : 0)],
      ["Reading time", `${Math.max(1, Math.round(w.length / 238))} min`],
      ["Speaking time", `${Math.max(1, Math.round(w.length / 150))} min`],
    ],
  };
};

const extract = (re: RegExp, uniq = true) => (s: string, o: Record<string, unknown>) => {
  let m: string[] = [...(s.match(re) ?? [])];
  if (uniq || o.unique) m = [...new Set(m)];
  if (o.sort) m = [...m].sort((a, b) => a.localeCompare(b));
  return m.join("\n");
};

const t = (x: Omit<KitTool, "family" | "input" | "live"> & Partial<Pick<KitTool, "input" | "live">>): KitTool =>
  ({ family: "text", input: "text", live: true, sample: SAMPLE, ...x });

const lineTool = (slugName: string, name: string, desc: string, fn: (l: string[], o: Record<string, unknown>) => string[], opts?: KitTool["opts"]) =>
  t({ slug: slugName, name, desc, opts, run: ({ text, o }) => fn(lines(text), o).join("\n") });

const caseTool = (slugName: string, name: string, kind: string, example: string) =>
  t({ slug: slugName, name, desc: `Convert text to ${example}`, run: ({ text }) => caseOf(text, kind), sample: "hello world from Nopload\nuser account ID" });

const fancyTool = (slugName: string, name: string, key: string, desc: string) =>
  t({ slug: slugName, name, desc, sample: "Nopload makes files feel light", run: ({ text }) => FANCY[key](text) });

const stat = (slugName: string, name: string, desc: string, pick: (s: string) => [string, string | number][]) =>
  t({ slug: slugName, name, desc, run: ({ text }) => ({ stats: pick(text) }) });

export const TEXT_TOOLS: KitTool[] = [
  t({
    slug: "markdown-editor", name: "Markdown Editor", desc: "Write Markdown with a live, safe preview", featured: true, sample: MD_SAMPLE,
    run: ({ text }) => ({ html: `<style>${MD_CSS}</style>${markdownToHtml(text)}`, name: "document.html" }),
  }),
  t({
    slug: "text-cleaner", name: "Text Cleaner", desc: "Trim, dedupe, sort and clean up messy text", featured: true,
    opts: [tog("trim", "Trim each line", true), tog("spaces", "Collapse repeated spaces", true), tog("empty", "Remove empty lines", true), tog("dedupe", "Remove duplicate lines"), tog("sort", "Sort lines"), tog("smart", "Straighten smart quotes"), tog("strip", "Strip HTML tags"), tog("nonPrint", "Remove invisible characters", true)],
    run: ({ text, o }) => {
      let s = text;
      if (o.strip) s = s.replace(/<[^>]*>/g, "");
      if (o.smart) s = s.replace(/[“”„]/g, '"').replace(/[‘’‚]/g, "'");
      if (o.nonPrint) s = s.replace(/[​-‍﻿­]/g, "");
      let l = lines(s);
      if (o.spaces) l = l.map((x) => x.replace(/[ \t]{2,}/g, " "));
      if (o.trim) l = l.map((x) => x.trim());
      if (o.empty) l = l.filter((x) => x.trim());
      if (o.dedupe) l = [...new Set(l)];
      if (o.sort) l = [...l].sort((a, b) => a.localeCompare(b));
      return l.join("\n");
    },
  }),
  t({ slug: "text-analyzer", name: "Text Analyzer", desc: "Words, sentences, paragraphs, reading time and top words", run: ({ text }) => {
    const w = words(text.toLowerCase());
    const freq = new Map<string, number>();
    for (const x of w) if (x.length > 3) freq.set(x, (freq.get(x) ?? 0) + 1);
    const top = [...freq].sort((a, b) => b[1] - a[1]).slice(0, 15);
    const avg = w.length ? w.reduce((a, x) => a + x.length, 0) / w.length : 0;
    const sents = sentences(text);
    const syll = (x: string) => Math.max(1, (x.toLowerCase().replace(/e$/, "").match(/[aeiouy]+/g) ?? []).length);
    const fk = w.length && sents.length ? 206.835 - 1.015 * (w.length / sents.length) - 84.6 * (w.reduce((a, x) => a + syll(x), 0) / w.length) : 0;
    return { parts: [count(text), { stats: [["Average word length", fmt(avg, 1)], ["Unique words", fmt(new Set(w).size)], ["Reading ease (Flesch)", fmt(fk, 0)], ["Longest word", w.reduce((a, x) => (x.length > a.length ? x : a), "") || "—"]] }, { table: { head: ["Word", "Count"], rows: top } }] };
  } }),
  t({ slug: "word-counter", name: "Word Counter", desc: "Count words as you type or paste", featured: true, run: ({ text }) => count(text) }),
  stat("character-counter", "Character Counter", "Characters with and without spaces, bytes", (s) => [["Characters", fmt([...s].length)], ["Without spaces", fmt([...s.replace(/\s/g, "")].length)], ["Letters", fmt((s.match(/\p{L}/gu) ?? []).length)], ["Digits", fmt((s.match(/\p{N}/gu) ?? []).length)], ["Spaces", fmt((s.match(/ /g) ?? []).length)], ["UTF-8 bytes", fmt(new TextEncoder().encode(s).length)], ["UTF-16 units", fmt(s.length)]]),
  stat("reading-time", "Reading Time", "Estimate reading and speaking time", (s) => { const n = words(s).length; const m = (wpm: number) => { const sec = Math.round((n / wpm) * 60); return sec < 60 ? `${sec} s` : `${Math.floor(sec / 60)} min ${sec % 60} s`; }; return [["Words", fmt(n)], ["Reading (238 wpm)", m(238)], ["Skimming (450 wpm)", m(450)], ["Speaking (150 wpm)", m(150)]]; }),
  stat("sentence-counter", "Sentence Counter", "Count sentences and their average length", (s) => { const x = sentences(s); return [["Sentences", fmt(x.length)], ["Average words per sentence", fmt(x.length ? words(s).length / x.length : 0, 1)], ["Longest sentence (words)", fmt(Math.max(0, ...x.map((y) => words(y).length)))]]; }),
  stat("paragraph-counter", "Paragraph Counter", "Count paragraphs separated by blank lines", (s) => { const p = paragraphs(s); return [["Paragraphs", fmt(p.length)], ["Average words per paragraph", fmt(p.length ? words(s).length / p.length : 0, 1)]]; }),
  stat("line-counter", "Line Counter", "Count lines, empty lines and the longest line", (s) => { const l = s ? lines(s) : []; return [["Lines", fmt(l.length)], ["Non-empty", fmt(l.filter((x) => x.trim()).length)], ["Empty", fmt(l.filter((x) => !x.trim()).length)], ["Longest (characters)", fmt(Math.max(0, ...l.map((x) => x.length)))]]; }),
  lineTool("remove-duplicate-lines", "Remove Duplicate Lines", "Keep the first of every repeated line", (l, o) => { const seen = new Set<string>(); return l.filter((x) => { const k = o.ci ? x.toLowerCase().trim() : x; if (seen.has(k)) return false; seen.add(k); return true; }); }, [tog("ci", "Ignore case and edge spaces")]),
  lineTool("sort-lines", "Sort Lines", "Alphabetical, natural, by length, or reversed", (l, o) => {
    const coll = new Intl.Collator(undefined, { numeric: o.mode === "natural", sensitivity: "base" });
    const s = [...l].sort(o.mode === "length" ? (a, b) => a.length - b.length : (a, b) => coll.compare(a, b));
    return o.desc ? s.reverse() : s;
  }, [sel("mode", "Order", [["alpha", "Alphabetical"], ["natural", "Natural (2 before 10)"], ["length", "By length"]]), tog("desc", "Descending")]),
  lineTool("reverse-lines", "Reverse Lines", "Flip the order of lines", (l) => [...l].reverse()),
  lineTool("remove-empty-lines", "Remove Empty Lines", "Delete blank lines", (l) => l.filter((x) => x.trim())),
  lineTool("shuffle-lines", "Shuffle Lines", "Put lines in random order", (l) => { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }),
  lineTool("line-numbers", "Add Line Numbers", "Number every line", (l, o) => { const w = String(l.length).length; let n = 0; return l.map((x) => (o.skip && !x.trim() ? x : `${o.pad ? String(++n).padStart(w, "0") : ++n}${o.sep}${x}`)); }, [tx("sep", "Separator", ". "), tog("pad", "Pad with zeros"), tog("skip", "Skip empty lines")]),
  lineTool("trim-whitespace", "Trim Whitespace", "Remove spaces at the start and end of each line", (l) => l.map((x) => x.trim())),
  t({ slug: "remove-extra-spaces", name: "Remove Extra Spaces", desc: "Collapse runs of spaces and tabs into one", run: ({ text }) => text.replace(/[ \t]{2,}/g, " ").replace(/ +$/gm, "") }),
  t({ slug: "strip-html-tags", name: "Strip HTML Tags", desc: "Turn HTML into plain text", sample: "<p>Hello <b>world</b> &amp; friends</p>", run: ({ text }) => text.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim() }), // &amp; last, so "&amp;lt;" stays "&lt;"
  t({ slug: "smart-quotes", name: "Smart Quotes", desc: "Curl straight quotes, or straighten curly ones", opts: [sel("dir", "Direction", [["curl", "Straight → curly"], ["straight", "Curly → straight"]])], sample: `"Hello," she said. It's 'fine'.`, run: ({ text, o }) => o.dir === "straight" ? text.replace(/[“”„]/g, '"').replace(/[‘’‚]/g, "'") : text.replace(/(^|[\s([{-])"/g, "$1“").replace(/"/g, "”").replace(/(^|[\s([{-])'/g, "$1‘").replace(/'/g, "’").replace(/--/g, "—") }),
  t({ slug: "whitespace-visualizer", name: "Whitespace Visualizer", desc: "Show spaces, tabs, line ends and invisible characters", run: ({ text }) => text.replace(/ /g, "·").replace(/\t/g, "→   ").replace(/[​-‍﻿]/g, "⟨ZW⟩").replace(/ /g, "⍽").replace(/\r/g, "␍").replace(/\n/g, "↵\n") }),
  t({ slug: "extract-urls", name: "Extract URLs", desc: "Pull every link out of text", opts: [tog("sort", "Sort")], run: ({ text, o }) => extract(/\bhttps?:\/\/[^\s<>"')\]]+/gi)(text, o) }),
  t({ slug: "extract-emails", name: "Extract Emails", desc: "Find every email address", opts: [tog("sort", "Sort")], run: ({ text, o }) => extract(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)(text, o) }),
  t({ slug: "extract-hashtags", name: "Extract Hashtags", desc: "Collect #hashtags from posts", opts: [tog("sort", "Sort")], run: ({ text, o }) => extract(/#[\p{L}\p{N}_]+/gu)(text, o) }),
  t({ slug: "extract-mentions", name: "Extract Mentions", desc: "Collect @mentions from posts", opts: [tog("sort", "Sort")], run: ({ text, o }) => extract(/(?<![\w.])@[\w.]{1,30}\w/g)(text, o) }),
  t({ slug: "extract-numbers", name: "Extract Numbers", desc: "Every number in the text, one per line", opts: [tog("sum", "Show the total")], run: ({ text, o }) => { const n = (text.match(/(?:(?<![\w.])-)?\d[\d,]*(\.\d+)?/g) ?? []) /* the hyphens in 2026-11-02 aren't minus signs */.map((x) => x.replace(/,/g, "")); return o.sum ? `${n.join("\n")}\n\nTotal: ${fmt(n.reduce((a, x) => a + parseFloat(x), 0), 6)}` : n.join("\n"); } }),
  t({ slug: "extract-phone-numbers", name: "Extract Phone Numbers", desc: "Find phone numbers in any common format", run: ({ text }) => extract(/(?:\+?\d{1,3}[\s.-]?)?\(\d{1,4}\)[\s.-]?\d{3,4}[\s.-]?\d{3,4}|(?:\+?\d{1,3}[\s.-]?)?\d{2,4}[\s.-]?\d{3,4}[\s.-]?\d{3,4}/g)(text, {}) }),
  t({ slug: "case-converter", name: "Case Converter", desc: "UPPER, lower, Title, Sentence, camelCase, snake_case and more", sample: "the quick brown fox\nuser account id", opts: [sel("kind", "Case", [["upper", "UPPER CASE"], ["lower", "lower case"], ["title", "Title Case"], ["sentence", "Sentence case"], ["camel", "camelCase"], ["pascal", "PascalCase"], ["snake", "snake_case"], ["kebab", "kebab-case"], ["constant", "CONSTANT_CASE"], ["dot", "dot.case"], ["path", "path/case"], ["train", "Train-Case"], ["alternating", "aLtErNaTiNg"], ["inverse", "iNVERSE"]])], run: ({ text, o }) => caseOf(text, String(o.kind)) }),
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
  t({ slug: "slug-generator", name: "Slug Generator", desc: "URL-friendly slugs from any title", sample: "Ten Tips for Café Owners — 2026 Edition!", opts: [sel("sep", "Separator", [["-", "Hyphen"], ["_", "Underscore"]]), nm("max", "Max length (0 = no limit)", 0, 0, 200)], run: ({ text, o }) => lines(text).map((l) => { const s = slug(l, String(o.sep)); return o.max ? s.slice(0, +o.max).replace(/[-_]+$/, "") : s; }).join("\n") }),
  t({ slug: "lorem-ipsum", name: "Lorem Ipsum Generator", desc: "Placeholder paragraphs, sentences or words", input: "none", live: false, opts: [sel("unit", "Generate", [["p", "Paragraphs"], ["s", "Sentences"], ["w", "Words"]]), nm("n", "How many", 3, 1, 200), tog("classic", "Start with “Lorem ipsum dolor sit amet”", true)], run: ({ o }) => {
    const n = Math.max(1, +o.n);
    let out = o.unit === "w" ? Array.from({ length: n }, () => LOREM[rnd(LOREM.length)]).join(" ") : o.unit === "s" ? Array.from({ length: n }, loremSentence).join(" ") : Array.from({ length: n }, () => Array.from({ length: 4 + rnd(4) }, loremSentence).join(" ")).join("\n\n");
    if (o.classic) out = "Lorem ipsum dolor sit amet, " + out.charAt(0).toLowerCase() + out.slice(1);
    return out;
  } }),
  t({ slug: "text-diff", name: "Text Diff", desc: "Compare two texts and highlight what changed", input: "two", sample: "The cat sat on the mat.\nIt was happy.", sample2: "The cat sat on the red mat.\nIt was very happy.\nThe end.", opts: [sel("by", "Compare by", [["words", "Words"], ["lines", "Lines"]])], run: ({ text, text2, o }) => diffHtml(text, text2, String(o.by)) }),
  t({ slug: "markdown-diff", name: "Markdown Diff", desc: "Compare two Markdown documents line by line", input: "two", sample: "# Notes\n- one\n- two", sample2: "# Notes\n- one\n- two and a half\n- three", run: ({ text, text2 }) => diffHtml(text, text2, "lines") }),
  t({ slug: "find-replace", name: "Find and Replace", desc: "Replace words or regular-expression matches", opts: [tx("find", "Find", "fox"), tx("replace", "Replace with", "cat"), tog("regex", "Regular expression"), tog("ci", "Ignore case", true), tog("whole", "Whole words only")], run: ({ text, o }) => {
    if (!o.find) return text;
    let src = o.regex ? String(o.find) : String(o.find).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // \b only knows ASCII letters; these boundaries also work for "café" or "Straße".
    if (o.whole) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
    try { return text.replace(new RegExp(src, (o.ci ? "gi" : "g") + (o.whole ? "u" : "")), String(o.replace).replace(/\\n/g, "\n")); } catch (e) { return { error: (e as Error).message }; }
  } }),
  t({ slug: "markdown-preview", name: "Markdown Preview", desc: "Render Markdown full-width", sample: MD_SAMPLE, run: ({ text }) => ({ html: `<style>${MD_CSS}</style>${markdownToHtml(text)}`, name: "preview.html" }) }),
  t({ slug: "markdown-to-html", name: "Markdown to HTML", desc: "Convert Markdown into clean HTML code", sample: MD_SAMPLE, opts: [tog("full", "Full HTML page")], run: ({ text, o }) => ({ text: o.full ? `<!doctype html>\n<html><head><meta charset="utf-8"><title>Document</title><style>${MD_CSS}</style></head><body>\n${markdownToHtml(text)}\n</body></html>` : markdownToHtml(text), lang: "html", name: "document.html" }) }),
  t({ slug: "html-to-markdown", name: "HTML to Markdown", desc: "Turn HTML into readable Markdown", sample: "<h1>Hello</h1><p>Some <strong>bold</strong> and <a href=\"https://example.com\">a link</a>.</p><ul><li>One</li><li>Two</li></ul>", run: ({ text }) => ({ text: htmlToMarkdown(text), lang: "markdown", name: "document.md" }) }),
  t({ slug: "markdown-toc", name: "Markdown Table of Contents", desc: "A linked contents list from your headings", sample: MD_SAMPLE, opts: [nm("depth", "Deepest heading level", 3, 1, 6)], run: ({ text, o }) => markdownToc(text, +o.depth) }),
  t({ slug: "markdown-link-extractor", name: "Markdown Link Extractor", desc: "List every link and image in a Markdown file", sample: MD_SAMPLE, run: ({ text }) => {
    const rows = [...text.matchAll(/(!?)\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g)].map((m) => [m[1] ? "Image" : "Link", m[2], m[3]]);
    return { table: { head: ["Type", "Text", "URL"], rows } };
  } }),
  t({ slug: "markdown-formatter", name: "Markdown Formatter", desc: "Tidy headings, bullets and spacing", sample: "#Title\n\n\n\n* one\n+ two   \n##Next", run: ({ text }) => ({ text: formatMarkdown(text), lang: "markdown", name: "document.md" }) }),
  t({ slug: "duplicate-word-finder", name: "Duplicate Word Finder", desc: "Spot words typed twice in a row and the most repeated words", sample: "This is is a test of the the tool.", run: ({ text }) => {
    const twice = [...text.matchAll(/\b([\p{L}\p{N}']+)\s+\1\b/giu)].map((m) => m[0]);
    const f = new Map<string, number>();
    for (const w of words(text.toLowerCase())) f.set(w, (f.get(w) ?? 0) + 1);
    return { parts: [{ stats: [["Doubled words", twice.length]] }, { table: { head: ["Doubled", ""], rows: twice.map((x) => [x, ""]) } }, { table: { head: ["Word", "Times"], rows: [...f].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]) } }] };
  } }),
  t({ slug: "repeated-phrase-finder", name: "Repeated Phrase Finder", desc: "Phrases of 2 to 6 words used more than once", opts: [nm("n", "Words per phrase", 3, 2, 8)], run: ({ text, o }) => {
    const w = words(text.toLowerCase());
    const f = new Map<string, number>();
    for (let i = 0; i + +o.n <= w.length; i++) { const p = w.slice(i, i + +o.n).join(" "); f.set(p, (f.get(p) ?? 0) + 1); }
    return { table: { head: ["Phrase", "Times"], rows: [...f].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 50) } };
  } }),
  t({ slug: "reverse-text", name: "Reverse Text", desc: "Reverse characters, words or lines", opts: [sel("by", "Reverse", [["chars", "Characters"], ["words", "Word order"], ["each", "Each word"]])], run: ({ text, o }) => o.by === "words" ? lines(text).map((l) => l.split(/\s+/).reverse().join(" ")).join("\n") : o.by === "each" ? text.replace(/\S+/g, (w) => graphemes(w).reverse().join("")) : graphemes(text).reverse().join("") }),
  t({ slug: "add-prefix-suffix", name: "Add Prefix and Suffix", desc: "Wrap every line in text you choose", opts: [tx("pre", "Prefix", "- "), tx("suf", "Suffix", "")], run: ({ text, o }) => lines(text).map((l) => `${o.pre}${l}${o.suf}`).join("\n") }),
  t({ slug: "join-lines", name: "Join Lines", desc: "Merge lines with a separator, or split text into lines", opts: [sel("mode", "Mode", [["join", "Join lines"], ["split", "Split into lines"]]), tx("sep", "Separator", ", ")], run: ({ text, o }) => o.mode === "split" ? text.split(String(o.sep) || ",").map((x) => x.trim()).join("\n") : lines(text).filter((x) => x.trim()).join(String(o.sep).replace(/\\n/g, "\n")) }),
  t({ slug: "word-frequency", name: "Word Frequency", desc: "How often each word appears", opts: [nm("min", "Shortest word", 1, 1, 20), tog("stop", "Skip common English words", true), tx("extra", "Also skip (any language, comma-separated)", "")], run: ({ text, o }) => {
    const stop = new Set(o.stop ? "the a an and or of to in on at for is it this that with as by be are was were from i you he she we they not but".split(" ") : []);
    for (const w of String(o.extra ?? "").toLowerCase().split(/[,\n]/)) if (w.trim()) stop.add(w.trim());
    const f = new Map<string, number>(), all = words(text.toLowerCase());
    for (const w of all) if (w.length >= +o.min && !stop.has(w)) f.set(w, (f.get(w) ?? 0) + 1);
    const total = Math.max(1, all.length); // counted once, not once per distinct word
    return { table: { head: ["Word", "Count", "Share"], rows: [...f].sort((a, b) => b[1] - a[1]).map(([w, n]) => [w, n, `${fmt((n / total) * 100, 1)}%`]) }, csv: true };
  } }),
  t({ slug: "text-repeater", name: "Text Repeater", desc: "Repeat text any number of times", sample: "Hello", opts: [nm("n", "Times", 5, 1, 10000), tx("sep", "Separator (\\n for new line)", "\\n")], run: ({ text, o }) => Array(Math.max(1, +o.n)).fill(text).join(String(o.sep).replace(/\\n/g, "\n")) }),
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
  t({ slug: "fancy-text-styles", name: "All Fancy Text Styles", desc: "Every Unicode style at once, ready to copy", sample: "Nopload", run: ({ text }) => ({ table: { head: ["Style", "Text"], rows: Object.entries(FANCY).map(([k, f]) => [k.replace(/([A-Z])/g, " $1").toLowerCase(), f(text)]) } }) }),
  t({ slug: "fancy-to-plain-text", name: "Fancy to Plain Text", desc: "Turn styled Unicode letters back into normal text", sample: "𝐍𝐨𝐩𝐥𝐨𝐚𝐝 ｗｏｒｋｓ ⓞⓕⓕⓛⓘⓝⓔ", run: ({ text }) => plain(text) }),
  t({ slug: "unique-words", name: "Unique Words", desc: "Unique words, in order of first appearance", run: ({ text }) => [...new Set(words(text.toLowerCase()))].join("\n") }),
  t({ slug: "nato-alphabet", name: "NATO Phonetic Alphabet", desc: "Spell text out as Alfa, Bravo, Charlie", sample: "Nopload 42", run: ({ text }) => {
    const N = "Alfa Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu".split(" ");
    const D = "Zero One Two Three Four Five Six Seven Eight Niner".split(" ");
    return [...text.toUpperCase()].map((c) => (/[A-Z]/.test(c) ? N[c.charCodeAt(0) - 65] : /\d/.test(c) ? D[+c] : c === " " ? "/" : c)).join(" ");
  } }),
  t({ slug: "remove-line-breaks", name: "Remove Line Breaks", desc: "Join wrapped lines into flowing paragraphs", opts: [tog("keepPara", "Keep paragraph breaks", true)], run: ({ text, o }) => o.keepPara ? paragraphs(text).map((p) => p.replace(/\s*\n\s*/g, " ").trim()).join("\n\n") : text.replace(/\s*\n\s*/g, " ").trim() }),
  t({ slug: "wrap-text", name: "Wrap Text", desc: "Hard-wrap lines at a set width", opts: [nm("w", "Width (characters)", 72, 10, 400)], run: ({ text, o }) => paragraphs(text).map((p) => { const out: string[] = []; let line = ""; for (const w of p.split(/\s+/)) { if ((line + " " + w).trim().length > +o.w && line) { out.push(line); line = w; } else line = (line + " " + w).trim(); } if (line) out.push(line); return out.join("\n"); }).join("\n\n") }),
];

export function diffHtml(a: string, b: string, by: string): Out {
  const parts = by === "lines" ? diffLines(a, b) : diffWordsWithSpace(a, b);
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  let add = 0, del = 0;
  // Words are counted as words: the diff's own count includes the spaces between them.
  const n = (p: { value: string; count?: number }) => by === "lines" ? p.count ?? 1 : p.value.split(/\s+/).filter(Boolean).length;
  const body = parts.map((p) => {
    if (p.added) { add += n(p); return `<ins>${esc(p.value)}</ins>`; }
    if (p.removed) { del += n(p); return `<del>${esc(p.value)}</del>`; }
    return esc(p.value);
  }).join("");
  const unit = by === "lines" ? "lines" : "words";
  return { parts: [
    { stats: [[`Added ${unit}`, add], [`Removed ${unit}`, del], ["Identical", a === b ? "Yes" : "No"]] },
    { html: `<style>body{font:14px/1.6 ui-monospace,monospace;white-space:pre-wrap;padding:12px;margin:0;color:#1d1d1b}ins{background:#d8f5dc;color:#0d5a1d;text-decoration:none}del{background:#fbdada;color:#8a1616}@media (prefers-color-scheme:dark){body{color:#eee;background:#1b1b1a}ins{background:#1d4a27;color:#bff0c8}del{background:#4f1f1f;color:#ffc9c9}}</style>${body}` },
  ] };
}
