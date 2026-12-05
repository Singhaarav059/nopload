// Lists every page title over 70 characters (where search results cut them
// off) in the given languages, Tamil and Telugu by default, built as
// src/app/[lang] builds them: the home page, workflows, contact, tools,
// intent and landing pages, info pages, and the kit's tools and families
// (in other languages than English on the server build only). " · AllKit" is
// added the way searchText (src/lib/seo.ts) adds it. Exits 1 if any is over.
//
//   node tests/title-length.mjs [lang …]
import { moduleForNode } from "./qa/lib/bundle.mjs";

const langs = process.argv.slice(2).length ? process.argv.slice(2) : ["ta", "te"];
const MAX = 70;

const [{ getDictionary, format }, { TOOLS, LIMITS }, { INTENTS }, { LANDINGS }, { searchText, INFO }, { LEGAL }, { BRAND }, { KIT, FAMILIES }, kitI18n] = await Promise.all([
  moduleForNode("src/lib/i18n/dictionary.ts", "titles-dict"),
  moduleForNode("src/lib/tools.ts", "titles-tools"),
  moduleForNode("src/lib/intents.ts", "titles-intents"),
  moduleForNode("src/lib/landings.ts", "titles-landings"),
  moduleForNode("src/lib/seo.ts", "titles-seo"),
  moduleForNode("src/lib/legal.ts", "titles-legal"),
  moduleForNode("src/lib/brand.ts", "titles-brand"),
  moduleForNode("src/lib/kit/index.ts", "titles-kit"),
  moduleForNode("src/lib/kit/i18n.ts", "titles-kit-i18n"),
]);
const { kitStrings, kui, localizeMeta, localizeFamily } = kitI18n;

const len = (s) => Array.from(s).length;
// What the browser tab shows: searchText's title, or the layout's "%s · AllKit" template.
const shown = (title) => { const t = searchText(title, "").title; return typeof t === "string" ? `${t} · ${BRAND.name}` : t.absolute; };
const VARS = { brand: BRAND.name, files: LIMITS.files, mb: LIMITS.mb };

let over = 0;
for (const lang of langs) {
  const t = await getDictionary(lang);
  const pages = [];
  pages.push(["/", `${BRAND.name}: ${t["home.allTitle"]}`]);
  pages.push(["/workflows", shown(t["wf.title"])], ["/contact", shown(t["contact.title"])], ["/open", `${t["open.title"]} · ${BRAND.name}`]);
  for (const tool of TOOLS) pages.push([`/${tool.slug}`, shown(format(t[`tool.${tool.id}.title`] ?? "", VARS) || t[`tool.${tool.id}.name`])]);
  for (const i of INTENTS) pages.push([`/${i.slug}`, shown(i.title[lang])]);
  for (const l of LANDINGS) pages.push([`/${l.slug}`, shown(format(t["intent.title"] ?? "", { kb: l.kb, bytes: (l.kb * 1024).toLocaleString("en"), brand: BRAND.name }))]);
  const infoKey = { features: "feat.title", faq: "faq.title", security: "sec.title", about: "about.title", guide: "guide.title", licenses: "lic.title" };
  for (const s of INFO) pages.push([`/${s}`, shown(LEGAL[s]?.title ?? t[infoKey[s]])]);
  const meta = await kitStrings(lang, "meta");
  const main = new Set(TOOLS.map((x) => x.slug));
  for (const k of KIT) if (!main.has(k.slug)) pages.push([`/${k.slug} (kit)`, shown(kui(meta, "page.title", { name: localizeMeta(k, meta).name }, lang))]);
  for (const f of FAMILIES) pages.push([`/${f.slug} (kit family)`, shown(kui(meta, "page.famTitle", { family: localizeFamily(f, meta).name }, lang))]);

  const long = pages.filter(([, title]) => len(title) > MAX);
  over += long.length;
  console.log(`${lang}: ${pages.length} titles, ${long.length} over ${MAX} characters`);
  for (const [path, title] of long) console.log(`  ${len(title)}  /${lang}${path}  ${title}`);
}
process.exit(over ? 1 : 0);
