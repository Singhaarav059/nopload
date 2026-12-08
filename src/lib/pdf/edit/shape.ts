// Shaping and bidi for retyped text, shared by the page (caret) and the worker (writer):
//  - Arabic (and the other joining scripts written with Arabic letters): each letter's joining
//    form (isolated, initial, medial, final) from its neighbours, and the mandatory lam-alef
//    ligatures. A form is named by its Presentation Forms code point (U+FB50-FDFF, U+FE70-FEFF):
//    the font then maps that "key" to a glyph (its GSUB, its cmap, or a form seen on the page),
//    or the form is borrowed. Keys are glyph names only: the text stays the letters typed.
//  - Unicode bidi (UAX #9 without explicit embeddings): levels, the weak and neutral rules, the
//    trailing-whitespace rule and the reordering of a line into visual order, with mirrored
//    brackets in right-to-left runs.

export type Form = "isol" | "fina" | "init" | "medi";
const FORMS: Form[] = ["isol", "fina", "init", "medi"];

// letter -> its forms (presentation code points), built from Unicode's own compatibility
// decompositions: each letter's forms sit together, in the order isolated, final, initial, medial.
const formsOf = new Map<string, Partial<Record<Form, string>>>();
const ligOf = new Map<string, { isol: string; fina: string }>(); // "لا" -> forms
const baseOf = new Map<string, string>(); // presentation form -> the letter(s) it shows
(() => {
  const scan = (lo: number, hi: number) => {
    let group: string[] = [], key = "";
    const flush = () => {
      if (!group.length) return;
      if ([...key].length === 2 && group.length === 2) ligOf.set(key, { isol: group[0], fina: group[1] });
      else if ([...key].length === 1 && (group.length === 1 || group.length === 2 || group.length === 4) && !formsOf.has(key)) {
        const f: Partial<Record<Form, string>> = {};
        group.forEach((g, i) => (f[FORMS[i]] = g));
        formsOf.set(key, f);
      }
      group = [];
    };
    for (let cp = lo; cp <= hi; cp++) {
      const ch = String.fromCodePoint(cp);
      const n = ch.normalize("NFKC");
      if (n === ch || /[\sً-ٰٟ]/.test(n)) { flush(); key = ""; continue; }
      if (n !== key) { flush(); key = n; }
      group.push(ch);
      baseOf.set(ch, n);
    }
    flush();
  };
  scan(0xfe70, 0xfefc); // Presentation Forms-B first: the basic letters
  scan(0xfb50, 0xfbff); // then A: Persian, Urdu and other letters
})();

type Join = "D" | "R" | "U" | "C" | "T";
export function joiningType(ch: string): Join {
  const cp = ch.codePointAt(0)!;
  if (cp === 0x0640 || cp === 0x200d || cp === 0x07fa) return "C";
  if (/\p{Mn}|\p{Me}|\p{Cf}/u.test(ch) && cp !== 0x200c && cp !== 0x200d) return "T";
  const f = formsOf.get(ch);
  if (f) return f.medi ? "D" : f.fina ? "R" : "U";
  // letters with no presentation forms: by their block, the common case
  if (cp >= 0x0620 && cp <= 0x06ff && /\p{L}/u.test(ch)) return "D";
  if ((cp >= 0x0750 && cp <= 0x077f) || (cp >= 0x08a0 && cp <= 0x08c9)) return "D";
  return "U";
}

const isArabicLetter = (ch: string) => formsOf.has(ch);
// Every presentation-form key (forms of letters, then lam-alef ligatures).
export const presentationKeys = (): string[] => [...[...formsOf.values()].flatMap((f) => Object.values(f) as string[]), ...[...ligOf.entries()].filter(([k]) => k[0] === "ل").flatMap(([, f]) => [f.isol, f.fina])];
export const isPresentation = (ch: string) => baseOf.has(ch);
// The letters a presentation form shows (for ToUnicode). A lam-alef's two letters are given in
// visual order (alef first), because viewers (pdf.js, poppler) turn a right-to-left glyph's text
// around with the rest of the line.
export const textOfKey = (k: string) => [...k].map((c) => { const b = baseOf.get(c); return b && [...b].length > 1 ? [...b].reverse().join("") : b ?? c; }).join("");
export const presentationOf = (letter: string, form: Form) => formsOf.get(letter)?.[form] ?? null;
// The letter and form a presentation key stands for.
export function formOfKey(k: string): { letter: string; form: Form } | { lig: string; form: "isol" | "fina" } | null {
  for (const [letter, f] of formsOf) for (const form of FORMS) if (f[form] === k) return { letter, form };
  for (const [lig, f] of ligOf) { if (f.isol === k) return { lig, form: "isol" }; if (f.fina === k) return { lig, form: "fina" }; }
  return null;
}

// Joining forms for a run of characters (logical order). Returns, per character, the key the
// font is asked for: a presentation form, "" for the second letter of a lam-alef ligature (it
// has no glyph of its own), or the character itself.
export function shapeKeys(chars: string[]): string[] {
  const out = chars.slice();
  if (!chars.some(isArabicLetter)) return out;
  const types = chars.map(joiningType);
  const prevOf = (i: number) => { for (let j = i - 1; j >= 0; j--) if (types[j] !== "T") return j; return -1; };
  const nextOf = (i: number) => { for (let j = i + 1; j < chars.length; j++) if (types[j] !== "T") return j; return -1; };
  const form: (Form | null)[] = chars.map((c, i) => {
    const t = types[i];
    if (t === "T" || t === "U" || t === "C") return null;
    const p = prevOf(i), n = nextOf(i);
    const joinsPrev = p >= 0 && (types[p] === "D" || types[p] === "C");
    const joinsNext = t === "D" && n >= 0 && (types[n] === "D" || types[n] === "R" || types[n] === "C");
    return joinsPrev && joinsNext ? "medi" : joinsPrev ? "fina" : joinsNext ? "init" : "isol";
  });
  for (let i = 0; i < chars.length; i++) {
    const f = form[i];
    if (!f) continue;
    // lam + alef: one glyph, isolated or final as the lam joins what comes before
    const n = nextOf(i);
    if (chars[i] === "ل" && n >= 0) {
      const lig = ligOf.get("ل" + chars[n]);
      if (lig) { out[i] = f === "medi" || f === "fina" ? lig.fina : lig.isol; out[n] = ""; i = n; continue; }
    }
    const fs = formsOf.get(chars[i]);
    out[i] = fs?.[f] ?? fs?.isol ?? chars[i];
  }
  return out;
}

// ---- bidi ----
type Bc = "L" | "R" | "AL" | "EN" | "AN" | "ES" | "ET" | "CS" | "NSM" | "BN" | "B" | "S" | "WS" | "ON";
export function bidiClass(ch: string): Bc {
  const c = ch.codePointAt(0)!;
  if (c === 10 || c === 13 || c === 0x2029 || c === 0x1c || c === 0x1d || c === 0x1e || c === 0x85) return "B";
  if (c === 9 || c === 0x0b || c === 0x1f) return "S";
  if (c === 32 || c === 12 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x205f || c === 0x3000) return "WS";
  if ((c >= 0x200b && c <= 0x200d) || c === 0xfeff || (c >= 0x2060 && c <= 0x2064)) return "BN";
  if (c >= 0x30 && c <= 0x39) return "EN";
  if (c === 0xb2 || c === 0xb3 || c === 0xb9 || (c >= 0x2070 && c <= 0x2079) || (c >= 0x2080 && c <= 0x2089) || (c >= 0x06f0 && c <= 0x06f9)) return "EN";
  if ((c >= 0x0660 && c <= 0x0669) || c === 0x066b || c === 0x066c || (c >= 0x0600 && c <= 0x0605) || c === 0x06dd) return "AN";
  if (c === 0x2b || c === 0x2d || c === 0x207a || c === 0x207b || c === 0xff0b || c === 0xff0d) return "ES";
  if ((c >= 0x23 && c <= 0x25) || (c >= 0xa2 && c <= 0xa5) || c === 0xb0 || c === 0xb1 || c === 0x066a || (c >= 0x2030 && c <= 0x2034) || (c >= 0x20a0 && c <= 0x20cf) || c === 0x212e) return "ET";
  if (c === 0x2c || c === 0x2e || c === 0x2f || c === 0x3a || c === 0xa0 || c === 0x060c || c === 0x202f || c === 0x2044 || c === 0xff0c || c === 0xff0e || c === 0xff1a) return "CS";
  if (/\p{M}/u.test(ch)) return "NSM";
  if ((c >= 0x0590 && c <= 0x05ff) || (c >= 0x07c0 && c <= 0x085f) || (c >= 0xfb1d && c <= 0xfb4f) || (c >= 0x10800 && c <= 0x10fff)) return "R";
  if ((c >= 0x0600 && c <= 0x07bf) || (c >= 0x0860 && c <= 0x08ff) || (c >= 0xfb50 && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfeff) || (c >= 0x1ee00 && c <= 0x1eeff)) return "AL";
  if (/[\p{L}\p{Nd}\p{Mc}]/u.test(ch)) return "L";
  return "ON";
}
const strong = (b: Bc) => b === "L" || b === "R" || b === "AL";
export const hasRtl = (s: string | string[]) => [...(typeof s === "string" ? s : s.join(""))].some((ch) => { const b = bidiClass(ch); return b === "R" || b === "AL"; });

// The paragraph direction from its first strong character (rules P2, P3).
export function baseLevel(chars: string[]): 0 | 1 {
  for (const ch of chars) { const b = bidiClass(ch); if (b === "L") return 0; if (b === "R" || b === "AL") return 1; }
  return 0;
}

// Embedding levels per character (logical order) of one line.
export function bidiLevels(chars: string[], base: 0 | 1): number[] {
  const n = chars.length;
  const orig = chars.map(bidiClass);
  const t: Bc[] = orig.slice();
  const sos: Bc = base ? "R" : "L";
  // W1: NSM takes the type of what precedes it
  for (let i = 0; i < n; i++) if (t[i] === "NSM") t[i] = i ? (t[i - 1] === "BN" ? "ON" : t[i - 1]) : sos;
  // W2: EN after AL is AN
  let last: Bc = sos;
  for (let i = 0; i < n; i++) {
    if (t[i] === "EN" && last === "AL") t[i] = "AN";
    if (strong(t[i])) last = t[i];
  }
  // W3
  for (let i = 0; i < n; i++) if (t[i] === "AL") t[i] = "R";
  // W4: a single separator between numbers of the same kind
  for (let i = 1; i < n - 1; i++) {
    if (t[i] === "ES" && t[i - 1] === "EN" && t[i + 1] === "EN") t[i] = "EN";
    else if (t[i] === "CS" && t[i - 1] === t[i + 1] && (t[i - 1] === "EN" || t[i - 1] === "AN")) t[i] = t[i - 1];
  }
  // W5: terminators next to European numbers
  for (let i = 0; i < n; i++) {
    if (t[i] !== "ET") continue;
    let j = i;
    while (j < n && t[j] === "ET") j++;
    const touch = (i > 0 && t[i - 1] === "EN") || (j < n && t[j] === "EN");
    for (let k = i; k < j; k++) if (touch) t[k] = "EN";
    i = j - 1;
  }
  // W6: the remaining separators and terminators are neutral
  for (let i = 0; i < n; i++) if (t[i] === "ES" || t[i] === "ET" || t[i] === "CS") t[i] = "ON";
  // W7: EN after L (or at a left-to-right start) is L
  last = sos;
  for (let i = 0; i < n; i++) {
    if (t[i] === "EN" && last === "L") t[i] = "L";
    if (t[i] === "L" || t[i] === "R") last = t[i];
  }
  // N1, N2: neutrals take the direction around them, else the embedding direction
  const dirOf = (b: Bc): "L" | "R" | null => (b === "L" ? "L" : b === "R" || b === "EN" || b === "AN" ? "R" : null);
  for (let i = 0; i < n; i++) {
    if (dirOf(t[i])) continue;
    let j = i;
    while (j < n && !dirOf(t[j])) j++;
    const before = i ? dirOf(t[i - 1])! : (base ? "R" : "L");
    const after = j < n ? dirOf(t[j])! : (base ? "R" : "L");
    const d = before === after ? before : base ? "R" : "L";
    for (let k = i; k < j; k++) t[k] = d;
    i = j - 1;
  }
  // I1, I2
  const lv = t.map((b) => (base === 0 ? (b === "R" ? 1 : b === "AN" || b === "EN" ? 2 : 0) : b === "L" || b === "EN" || b === "AN" ? 2 : 1));
  // L1: whitespace at the line's end (and before separators) goes back to the paragraph level
  for (let i = n - 1; i >= 0 && (orig[i] === "WS" || orig[i] === "BN" || orig[i] === "S" || orig[i] === "B"); i--) lv[i] = base;
  for (let i = 0; i < n; i++) if (orig[i] === "S" || orig[i] === "B") { lv[i] = base; for (let j = i - 1; j >= 0 && (orig[j] === "WS" || orig[j] === "BN"); j--) lv[j] = base; }
  return lv;
}

// Visual order (indices into the line, left to right), rule L2.
export function visualOrder(levels: number[]): number[] {
  const idx = levels.map((_, i) => i);
  if (!levels.length) return idx;
  const max = Math.max(...levels);
  const minOdd = Math.min(...levels.filter((l) => l & 1), Infinity);
  for (let level = max; level >= minOdd && level >= 1; level--) {
    for (let i = 0; i < idx.length; i++) {
      if (levels[idx[i]] < level) continue;
      let j = i;
      while (j < idx.length && levels[idx[j]] >= level) j++;
      const seg = idx.slice(i, j).reverse();
      for (let k = 0; k < seg.length; k++) idx[i + k] = seg[k];
      i = j;
    }
  }
  return idx;
}

const MIRROR: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«", "‹": "›", "›": "‹" };
export const mirrored = (ch: string) => MIRROR[ch] ?? ch;

// Logical text from glyphs read in visual (left to right) order on a right-to-left line.
export function visualToLogical(s: string, base: 0 | 1 = 1): string {
  const chars = [...s];
  // the visual string, read as if it were logical, gives the same runs; reordering is its own
  // inverse for them (mirrored brackets are left as the page shows them)
  const lv = bidiLevels(chars, base);
  return visualOrder(lv).map((i) => chars[i]).join("");
}
