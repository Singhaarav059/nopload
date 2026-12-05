// The kit's translations (src/lib/kit/strings/<locale>.<part>.json, see src/lib/kit/i18n.ts).
//
//   node scripts/kit-i18n.mjs [check]          every string in every language, placeholders kept
//   node scripts/kit-i18n.mjs todo <locale> <part> [from] [count]
//                                              what is left to translate, numbered (saved for merge)
//   node scripts/kit-i18n.mjs merge <locale> <part> <file>
//                                              adds "N<TAB>translation" lines to the language's file
//   node scripts/kit-i18n.mjs prune            drops phrases nothing uses any more, from every language
//
// check skips a language not started yet (English shown) and fails when a started one misses a phrase, gives two tools one name, keeps a phrase nothing uses any
// more, or changes a placeholder ({name}, {n}, a plural block) or a code-like token.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { moduleForNode } from "../tests/qa/lib/bundle.mjs";
import { root, RESULTS } from "../tests/qa/lib/common.mjs";

const DIR = join(root, "src/lib/kit/strings");
const PARTS = ["meta", "opts"];

const { KIT, FAMILIES } = await moduleForNode("src/lib/kit/index.ts", "kit-index");
const { kitEntries, familyEntries, KIT_UI } = await moduleForNode("src/lib/kit/i18n.ts", "kit-i18n");
const { LOCALE_CODES } = await moduleForNode("src/lib/i18n/locales.ts", "locales");
const LOCALES = LOCALE_CODES.filter((l) => l !== "en");

// Each part's phrases in a fixed order: English → the first id that uses it.
export function catalogue(part) {
  const m = new Map();
  const put = (id, en) => { if (!m.has(en)) m.set(en, id); };
  if (part === "meta") {
    for (const f of FAMILIES) for (const [id, en] of familyEntries(f)) put(id, en);
    for (const [k, en] of Object.entries(KIT_UI)) m.set(`@${k}`, `@${k}`);
  }
  for (const t of KIT) for (const [id, en] of kitEntries(t, part)) put(id, en);
  return m;
}
// The English a key stands for ("@x" is page wording).
const english = (k) => (k.startsWith("@") && k.slice(1) in KIT_UI ? KIT_UI[k.slice(1)] : k);

const file = (lang, part) => join(DIR, `${lang}.${part}.json`);
const load = (lang, part) => (existsSync(file(lang, part)) ? JSON.parse(readFileSync(file(lang, part), "utf8")) : {});

// Placeholders and tokens a translation must keep: {x} (a plural block counts as {x}), and {} as written.
const vars = (s) => [...new Set([...s.matchAll(/\{(\w*)[}|]/g)].map((m) => m[1]))].sort().join(",");
const pluralOk = (s, lang) => {
  const allowed = new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
  return [...s.matchAll(/\{\w+\|([^{}]*)\}/g)].every(([, body]) => {
    const cats = body.split("|").map((p) => p.slice(0, p.indexOf(":")).trim());
    return cats.includes("other") && cats.every((c) => allowed.includes(c));
  });
};

const [cmd = "check", ...args] = process.argv.slice(2);

if (cmd === "check") {
  let bad = 0;
  const cats = Object.fromEntries(PARTS.map((p) => [p, catalogue(p)]));
  for (const p of PARTS) console.log(`${p}: ${cats[p].size} phrases`);
  const waiting = [];
  for (const lang of LOCALES) {
    // A language nobody has started (both files {}) shows the English and
    // isn't counted against; once started it must be whole.
    if (PARTS.every((part) => !Object.keys(load(lang, part)).length)) { waiting.push(lang); continue; }
    const line = [];
    for (const part of PARTS) {
      const want = cats[part], have = load(lang, part);
      const missing = [...want.keys()].filter((k) => !have[k]);
      const extra = Object.keys(have).filter((k) => !k.startsWith("#") && !want.has(k));
      const broken = Object.entries(have).filter(([k, v]) => want.has(k) && (vars(v) !== vars(english(k)) || !pluralOk(v, lang)));
      // Two tools with different English names must not end up with the same name.
      const named = new Map(), same = [];
      if (part === "meta") for (const t of KIT) for (const [id, en] of kitEntries(t, "meta")) {
        if (!id.endsWith(".name")) continue;
        const v = (have[`#${id}`] ?? have[en] ?? en).toLowerCase(), prev = named.get(v);
        if (prev && prev !== en) same.push(`${prev} = ${en}`); else named.set(v, en);
      }
      if (missing.length || extra.length || broken.length || same.length) bad++;
      line.push(`${part} ${String(Object.keys(have).length).padStart(4)}/${want.size}` +
        (same.length ? ` same name: ${same.slice(0, 3).join("; ")}` : "") +
        (missing.length ? ` missing ${missing.length} (${missing.slice(0, 3).map((k) => JSON.stringify(english(k).slice(0, 40))).join(", ")})` : "") +
        (extra.length ? ` unused ${extra.length} (${extra.slice(0, 3).map((k) => JSON.stringify(k.slice(0, 40))).join(", ")})` : "") +
        (broken.length ? ` placeholders: ${broken.slice(0, 4).map(([k]) => JSON.stringify(english(k).slice(0, 50))).join(", ")}` : ""));
    }
    console.log(`${lang.padEnd(6)} ${line.join("  ")}`);
  }
  if (waiting.length) console.log(`not started (English shown): ${waiting.join(", ")}`);
  process.exit(bad ? 1 : 0);
}

if (cmd === "todo") {
  const [lang, part, from = "0", count = "100000"] = args;
  const have = load(lang, part);
  const left = [...catalogue(part).keys()].filter((k) => !have[k]);
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(join(RESULTS, `kit-todo-${lang}-${part}.json`), JSON.stringify(left));
  const slice = left.slice(+from, +from + +count);
  console.log(`# ${lang} ${part}: ${left.length} left; ${from}..${+from + slice.length - 1}`);
  slice.forEach((k, i) => console.log(`${+from + i}\t${english(k).replace(/\n/g, "\\n")}`));
  process.exit(0);
}

if (cmd === "merge") {
  const [lang, part, src] = args;
  const left = JSON.parse(readFileSync(join(RESULTS, `kit-todo-${lang}-${part}.json`), "utf8"));
  const have = load(lang, part);
  let n = 0;
  const problems = [];
  for (const row of readFileSync(src, "utf8").split("\n")) {
    if (!row.trim() || row.startsWith("#")) continue;
    // "N<TAB>text" or "N text"
    const m = row.match(/^(\d+)[\t ]+(.*)$/);
    const i = m ? Number(m[1]) : NaN;
    const v = m ? m[2].replace(/\\n/g, "\n").trim() : "";
    if (!m || !left[i] || !v) { problems.push(`bad line: ${row.slice(0, 60)}`); continue; }
    if (vars(v) !== vars(english(left[i]))) problems.push(`${i}: placeholders differ: ${english(left[i]).slice(0, 60)} → ${v.slice(0, 60)}`);
    have[left[i]] = v;
    n++;
  }
  // Written in the catalogue's order, so diffs stay small.
  const order = [...catalogue(part).keys()];
  const sorted = Object.fromEntries([...order.filter((k) => k in have).map((k) => [k, have[k]]), ...Object.entries(have).filter(([k]) => !order.includes(k))]);
  mkdirSync(DIR, { recursive: true });
  writeFileSync(file(lang, part), `{\n${Object.entries(sorted).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}\n`);
  console.log(`${lang} ${part}: +${n}, ${Object.keys(sorted).length}/${order.length}`);
  for (const p of problems) console.log("  " + p);
  process.exit(problems.length ? 1 : 0);
}

if (cmd === "prune") {
  for (const part of PARTS) {
    const want = catalogue(part);
    for (const lang of LOCALES) {
      const have = load(lang, part);
      const gone = Object.keys(have).filter((k) => !k.startsWith("#") && !want.has(k));
      if (!gone.length) continue;
      for (const k of gone) delete have[k];
      writeFileSync(file(lang, part), `{\n${Object.entries(have).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}\n`);
      console.log(`${lang} ${part}: -${gone.length}`);
    }
  }
  process.exit(0);
}

console.error("usage: kit-i18n.mjs [check | todo <locale> <part> [from] [count] | merge <locale> <part> <file> | prune]");
process.exit(2);
