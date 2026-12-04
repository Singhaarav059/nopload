// Personal details stay on this device: before any text goes to the server
// AI (./cloud.ts), emails, phone numbers, card and bank numbers, Indian
// Aadhaar/PAN/IFSC, US SSNs, IP addresses, and names and birth dates that a
// label or title marks ("Name: …", "Mr …", "Date of birth: …") are swapped
// for placeholders like [EMAIL_1]. The AI is told to keep them, and the
// reply gets the real values back here. The same value always gets the same
// placeholder, in every field of one request, so the AI can still tell
// that two mentions are the same person.
//
// Numbers are checked, not just matched: cards by Luhn, IBANs by mod 97,
// Aadhaar by Verhoeff, so an amount or a reference number isn't taken for
// one.

export type Kind = "EMAIL" | "PHONE" | "CARD" | "IBAN" | "AADHAAR" | "PAN" | "IFSC" | "SSN" | "ACCOUNT" | "IP" | "NAME" | "DOB";
export const KINDS: Kind[] = ["EMAIL", "PHONE", "CARD", "IBAN", "AADHAAR", "PAN", "IFSC", "SSN", "ACCOUNT", "IP", "NAME", "DOB"];

const digits = (s: string) => s.replace(/\D/g, "");

function luhn(s: string) {
  const d = digits(s);
  if (d.length < 13 || d.length > 19 || /^(\d)\1+$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = +d[d.length - 1 - i];
    if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return sum % 10 === 0;
}

function iban(s: string) {
  const v = s.replace(/\s/g, "").toUpperCase();
  if (v.length < 15 || v.length > 34) return false;
  const moved = v.slice(4) + v.slice(0, 4);
  let rest = 0;
  for (const c of moved) {
    const n = c >= "A" ? String(c.charCodeAt(0) - 55) : c;
    for (const x of n) rest = (rest * 10 + +x) % 97;
  }
  return rest === 1;
}

// Verhoeff's check digit, which every Aadhaar number ends with.
const VD = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const VP = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
function verhoeff(s: string) {
  const d = digits(s);
  if (d.length !== 12 || /^(\d)\1+$/.test(d)) return false;
  let c = 0;
  for (let i = 0; i < d.length; i++) c = VD[c][VP[i % 8][+d[d.length - 1 - i]]];
  return c === 0;
}

// A name: one to four words, each capitalised (or all in capitals), on one line.
const NAME = String.raw`\p{Lu}[\p{L}'’.-]*(?:[ \t]+\p{Lu}[\p{L}'’.-]*){0,3}`;
const looksLikeName = (s: string) => s.split(/[ \t]+/).every((w) => /^\p{Lu}/u.test(w)) && !/\d/.test(s);
// Words a label may be followed by that aren't a name ("Name: Not given").
const NOT_NAME = /^(?:N\/?A|None|Nil|Not|Unknown|The|This|Your|Our|Same|Any|Date|Signature)\b/i;
// A form's next label on the same line ends the name: "Name: Asha Rao Date: …".
const NEXT_LABEL = /^(?:date|dob|address|addr|account|a\/c|phone|mobile|tel|email|e-mail|age|gender|sex|card|no|number|id|pan|aadhaar|branch|customer|father|mother|signature|place|city|state|pin|code|ref|reference|amount)$/i;
// Nor is a word that starts the next sentence, when lines were joined:
// "Name: Asha Rao You can write to us…".
const SENTENCE = /^(?:you|your|the|this|that|these|we|our|i|he|she|they|it|its|please|thank|thanks|dear|and|or|is|was|has|have|in|on|at|for|from|to|of|by|with|as|a|an|if|when|since|all|any|no|yes)$/i;
const cutAtLabel = (v: string) => {
  const words = v.split(/[ \t]+/);
  const end = words.findIndex((w, i) => NEXT_LABEL.test(w.replace(/[.:,]$/, "")) || (i > 0 && SENTENCE.test(w.replace(/[.:,]$/, ""))));
  return end < 0 ? v : words.slice(0, end).join(" ");
};
// A label matched in any case, while the name after it must be capitalised.
const anyCase = (s: string) => s.replace(/\p{L}/gu, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);

type Rule = { kind: Kind; re: RegExp; ok?: (v: string) => boolean; group?: number; trim?: (v: string) => string };
// In order: the more specific first, so a card number isn't taken for a phone number.
const RULES: Rule[] = [
  { kind: "EMAIL", re: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu },
  // Labelled values first: a label says what a number is.
  {
    kind: "ACCOUNT",
    re: /\b(?:a\/c|acct|account|customer id|cif)\.?(?:[ \t]*(?:no|number|num|#)\.?)?[ \t]*[:#-]?[ \t]*([0-9Xx*][0-9Xx* -]{5,22}[0-9])\b/gi,
    group: 1,
    ok: (v) => digits(v).length >= 4,
  },
  {
    kind: "PHONE",
    re: /\b(?:phone|tel|telephone|mobile|mob|cell|contact|whatsapp)\.?(?:[ \t]*(?:no|number)\.?)?[ \t]*[:#-]?[ \t]*(\+?\d[\d ().-]{6,18}\d)/gi,
    group: 1,
    ok: (v) => digits(v).length >= 7 && digits(v).length <= 15,
  },
  { kind: "IBAN", re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g, ok: iban },
  { kind: "CARD", re: /\b\d(?:[ -]?\d){12,18}\b/g, ok: luhn },
  { kind: "AADHAAR", re: /\b[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}\b/g, ok: verhoeff },
  { kind: "PAN", re: /\b[A-Z]{3}[PCHFATBLJG][A-Z]\d{4}[A-Z]\b/g },
  { kind: "IFSC", re: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g },
  { kind: "SSN", re: /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g },
  { kind: "PHONE", re: /(?<![\w+])\+\d{1,3}[ .-]?(?:\(?\d{1,5}\)?[ .-]?){1,4}\d{2,5}\b/g, ok: (v) => digits(v).length >= 8 && digits(v).length <= 15 },
  // An Indian mobile number: ten digits starting 6 to 9, maybe split 5 + 5.
  { kind: "PHONE", re: /(?<![\w.,])0?[6-9]\d{4}[ -]?\d{5}(?!\d)(?![.,]\d)/g },
  // A North American number written as one: (555) 123-4567, 555-123-4567.
  { kind: "PHONE", re: /(?<![\w.])(?:\(\d{3}\)[ ]?|\d{3}[-.])\d{3}[-.]\d{4}(?!\d)(?![.]\d)/g },
  // No leading zeros, so 1.000.000.000 stays an amount.
  { kind: "IP", re: /(?<![\d.])(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}(?![\d]|\.\d)/g },
  {
    kind: "DOB",
    re: /\b(?:date of birth|birth ?date|d\.?o\.?b\.?|born(?: on)?)[ \t]*[:#-]?[ \t]*(\d{1,2}[/.\- ](?:\d{1,2}|\p{L}{3,9})[/.\- ]\d{2,4}|\p{L}{3,9} \d{1,2},? \d{4}|\d{4}-\d{2}-\d{2})/giu,
    group: 1,
  },
  {
    kind: "NAME",
    re: new RegExp(String.raw`(?<![\p{L}])(?:${["full name", "customer name", "account name", "card name", "cardholder", "card holder", "name", "account holder", "holder", "applicant", "patient", "employee", "beneficiary", "payee", "insured", "nominee", "student", "candidate", "father's name", "mother's name", "spouse", "guardian", "signed by", "prepared by"].map(anyCase).join("|")})[ \t]*[:\-][ \t]*(${NAME})`, "gu"),
    group: 1,
    trim: cutAtLabel,
    ok: (v) => looksLikeName(v) && !NOT_NAME.test(v),
  },
  { kind: "NAME", re: new RegExp(String.raw`\b(?:Mr|Mrs|Ms|Mx|Miss|Dr|Prof|Shri|Smt|Sri|Kumari|Kum)\.?[ \t]+(${NAME})`, "gu"), group: 1, trim: cutAtLabel, ok: looksLikeName },
];

const TOKEN = new RegExp(String.raw`\[?\b(${KINDS.join("|")})_(\d+)\b\]?`, "gi");

export class Scrubber {
  private byValue = new Map<string, string>();
  private byToken = new Map<string, string>();
  private count: Partial<Record<Kind, number>> = {};

  private token(kind: Kind, value: string) {
    const key = `${kind}:${value}`;
    let t = this.byValue.get(key);
    if (!t) {
      this.count[kind] = (this.count[kind] ?? 0) + 1;
      t = `[${kind}_${this.count[kind]}]`;
      this.byValue.set(key, t);
      this.byToken.set(t.toUpperCase(), value);
    }
    return t;
  }

  // How many different details of each kind were kept back.
  counts(): Partial<Record<Kind, number>> {
    return { ...this.count };
  }
  get total() {
    return Object.values(this.count).reduce((a, b) => a + (b ?? 0), 0);
  }

  // One text with its details swapped for placeholders.
  scrub(text: string): string {
    let out = text;
    for (const r of RULES) {
      out = out.replace(r.re, (m: string, ...groups: unknown[]) => {
        const found = r.group ? (groups[r.group - 1] as string | undefined) : m;
        if (!found) return m;
        const v = (r.trim ? r.trim(found) : found).trim();
        if (!v || (r.ok && !r.ok(v))) return m;
        const t = this.token(r.kind, v);
        // The label before the value stays, and whatever the trim left after it.
        const at = r.group ? m.lastIndexOf(found) : 0;
        return m.slice(0, at) + t + m.slice(at + v.length);
      });
    }
    return out;
  }

  // Several texts of one request: a name found in one is swapped in all of
  // them (a label marks it once; the rest of the text just uses it).
  scrubAll(texts: string[]): string[] {
    const first = texts.map((t) => this.scrub(t));
    const names = [...this.byValue.keys()].filter((k) => k.startsWith("NAME:")).map((k) => k.slice(5)).sort((a, b) => b.length - a.length);
    if (!names.length) return first;
    const re = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\p{L}\p{N}])`, "gu");
    return first.map((t) => t.replace(re, (m) => this.token("NAME", m)));
  }

  // The real values back. A placeholder the AI changed the case or the
  // brackets of still counts; one this request didn't make stays as it is.
  restore(text: string): string {
    return text.replace(TOKEN, (m, kind: string, n: string) => this.byToken.get(`[${kind.toUpperCase()}_${n}]`) ?? m);
  }

  // The same for text still arriving: a placeholder cut off at the end waits.
  restorePartial(text: string): string {
    return this.restore(text.replace(/\[[A-Z_]*\d*$/, ""));
  }
}
