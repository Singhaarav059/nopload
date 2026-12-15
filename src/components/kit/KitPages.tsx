import Link from "next/link";
import { FileUp, ShieldCheck } from "lucide-react";
import { FamilyChip } from "./FamilyChip";
import { KitWorkspace } from "./KitWorkspace";
import { KitSearch } from "./KitSearch";
import { ToolFrame } from "@/components/tactile/ToolFrame";
import { FAMILY_TINT, type FamilyId, type KitTool, type Family } from "@/lib/kit/types";
import { FAMILIES, KIT_LISTED, familyOf, kitBySlug, kitMeta, kitOf, pairsOf } from "@/lib/kit";
import type { Dict, DictKey } from "@/lib/i18n/dictionary";
import { TOOLS, descKey } from "@/lib/tools";
import { pageUrl } from "@/lib/seo";
import { DeskFamily, type DeskItem } from "@/components/tactile/DeskFamily";
import { FolderIcon } from "@/components/tactile/FolderIcon";
import { iconFor } from "@/lib/iconfor";
import { PILES, pileOf } from "@/components/tactile/piles";
import { FOLDER_COLOUR } from "@/components/tactile/colours";
import type { Locale } from "@/lib/i18n/locales";
import { kitGuide } from "@/lib/kit/guide";
import { pagePhrases } from "@/lib/kit/phrases";
import { kitStrings, kui, localizeFamily, localizeMeta, localizeTool, toolStrings } from "@/lib/kit/i18n";
import { STATIC } from "@/lib/mode";
import { toolJsonLd } from "@/lib/seo";
import { ToolStrip, around } from "@/components/tools/ToolStrip";
import { rampOf } from "@/lib/ramps";
import { HueStack } from "@/components/HueStack";

// Full editors (documents, sheets, slides, photos) take the whole width: no side tiles, no frame.
const WIDE = new Set(["docs", "sheet", "slideseditor", "imageeditor", "photo", "csv", "vframes", "playground", "redact"]);

export function FamilyIcon({ id, size = 40 }: { id: FamilyId; size?: number }) {
  return <span className="inline-flex transition-[rotate,scale] duration-500 ease-(--ease-spring) group-hover:-rotate-8 group-hover:scale-110"><FamilyChip id={id} size={size} /></span>;
}

// A kit page in a language. The static build has the kit's pages under /en
// only (a page per tool per language would pass the host's file limit); the
// server build renders each language's page when it's first asked for.
export const kitLang = (lang: Locale): Locale => (STATIC ? "en" : lang);
export const kitHref = (slug: string, lang: Locale = "en") => `/${kitLang(lang)}/${slug}`;
// A family's name inside a sentence: lower case in English ("More images tools").
export const famWord = (name: string, lang: Locale) => (lang === "en" ? name.toLowerCase() : name);

export async function KitToolPage({ tool: en, t, lang }: { tool: KitTool; t: Dict; lang: Locale }) {
  const [meta, opts] = await Promise.all([kitStrings(lang, "meta"), kitStrings(lang, "opts")]);
  const s = { ...opts, ...meta };
  const tool = localizeTool(en, s);
  const fam = localizeFamily(familyOf(tool.family), meta);
  // A pair's page ("JPG to PNG") stands where its converter does.
  const home = en.under ?? en.slug;
  const related = kitOf(tool.family).filter((x) => x.slug !== home).slice(0, 12).map((x) => localizeMeta(kitMeta(x), meta));
  const siblings = kitOf(tool.family);
  const near = around(siblings, siblings.findIndex((x) => x.slug === home)).map((x) => localizeMeta(kitMeta(x), meta));
  const parent = en.under ? kitBySlug(en.under) : undefined;
  const pairs = pairsOf(home).filter((x) => x.slug !== en.slug && !x.alias).map((x) => localizeMeta(kitMeta(x), meta));
  const guide = kitGuide(tool, meta, lang);
  const ui = (k: Parameters<typeof kui>[1], v?: Record<string, string | number>) => kui(meta, k, v, lang);
  // Until the tool's code comes. A text tool shows its sample where the input will be: it's the
  // biggest thing on a phone's first screen, so the page counts as drawn with the HTML.
  // The Screenshot Editor's own first screen (a drop target) is drawn in the HTML, the same size
  // as when its code comes, so the page is drawn at once and nothing moves.
  const word = (en: string) => (s as Record<string, string>)[en] || en;
  const waiting = tool.custom === "imageeditor" ? (
    <div className="shot-intake" aria-hidden>
      <div className="dropzone shot-drop grid place-items-center gap-3 rounded-[24px] border-2 border-dashed border-line bg-surface p-10 text-center">
        <FileUp size={28} className="text-muted" />
        <span className="btn btn-primary">{word("Choose a picture")}</span>
        <span className="max-w-[40ch] text-[13.5px] text-muted">{word("Drop or paste (Ctrl+V) a screenshot or any picture. It stays on your device.")}</span>
      </div>
    </div>
  ) : tool.input === "none" || tool.custom ? <div className="kw-skel" aria-hidden><i /><i /><i /><b /></div>
    : tool.input === "text" && tool.sample ? (
      <div className="kw-tskel" aria-hidden>
        {en.convert && <i />}
        <div className="card kw-area">
          <span className="kw-area-head"><span className="kw-area-label">{tool.inputLabel ?? ui("ws.input")}</span></span>
          <pre className="field font-mono text-[14px] leading-relaxed">{tool.sample.slice(0, 900)}</pre>
        </div>
      </div>
    ) : <div className="kw-shell"><span className="kw-shell-ico" aria-hidden /><p className="kw-shell-step">{guide.steps[0]}</p></div>;
  const wide = WIDE.has(tool.custom ?? "") ? "bare" : tool.input === "two" ? "wide" : undefined;
  const item = (x: { slug: string; name: string; desc: string; family: string }) => ({ key: x.slug, name: x.name, desc: x.desc, href: kitHref(x.slug, lang), icon: iconFor(x.slug, x.family) });
  const privateTitle = tool.input === "file" || tool.input === "files" ? t["tp.private"] : ui("page.whyPrivate");
  return (
    <ToolFrame
      fam={tool.family}
      famName={fam.name}
      cat={FAMILY_TINT[tool.family]}
      jsonLd={toolJsonLd({ lang, slug: tool.slug, home: t["nav.allTools"], content: { name: tool.name, description: tool.desc, howTo: guide.howTo, steps: guide.steps, faq: guide.faq } })}
      crumbLabel={t["nav.breadcrumb"]}
      crumbs={[{ label: t["nav.allTools"], href: `/${lang}` }, { label: fam.name, href: kitHref(fam.slug, lang) }, { label: tool.name }]}
      title={tool.name}
      lede={tool.desc}
      badges={<p className="tk-badge"><ShieldCheck size={14} strokeWidth={2} aria-hidden /> {t["home.privateBadge"]}</p>}
      strip={<ToolStrip
        label={fam.name}
        items={near.map((r) => ({ key: r.slug, href: kitHref(r.slug, lang), name: r.name, glyph: { name: r.name, family: r.family, slug: r.slug } }))}
        all={{ href: kitHref(fam.slug, lang), label: ui("page.all", { n: siblings.length, family: famWord(fam.name, lang) }) }}
      />}
      wide={wide}
      work={<KitWorkspace slug={tool.slug} family={tool.family} strings={toolStrings(en, meta, opts, pagePhrases(en))} wait={waiting} />}
      next={{ title: t["tp.nextWith"], items: near.filter((x) => x.slug !== home).slice(0, 3).map(item) }}
      privacy={{ title: privateTitle, body: guide.privacy, icon: <ShieldCheck size={16} strokeWidth={2} aria-hidden /> }}
      steps={{ title: guide.howTo || t["tp.steps"], items: guide.steps }}
      faq={{ title: ui("page.faqTitle", { name: tool.name }), items: guide.faq }}
      extra={pairs.length > 0 && (
        <nav className="tk-pairs" aria-label={ui("page.pairs")}>
          <h2 className="tk-pairs-h">{ui("page.pairs")}</h2>
          <ul>
            {parent && <li><Link href={kitHref(parent.slug, lang)} className="tk-pair tk-pair-all">{localizeMeta(kitMeta(parent), meta).name}</Link></li>}
            {pairs.map((x) => <li key={x.slug}><Link href={kitHref(x.slug, lang)} className="tk-pair">{x.name}</Link></li>)}
          </ul>
        </nav>
      )}
      related={{ title: ui("page.more", { family: famWord(fam.name, lang) }), items: related.map(item), all: { href: kitHref(fam.slug, lang), label: ui("page.all", { n: siblings.length, family: famWord(fam.name, lang) }) } }}
    />
  );
}

// A family's page (Tactile, 12-07): A's desk. The family's tools lie as paper
// objects in piles with sticky notes (DeskFamily), filterable. The PDF family
// carries the main PDF tools too.
export async function FamilyPage({ fam: en, t, lang }: { fam: Family; t: Dict; lang: Locale }) {
  const meta = await kitStrings(lang, "meta");
  const fam = localizeFamily(en, meta);
  const kit = kitOf(fam.id).map((x) => localizeMeta(kitMeta(x), meta));
  const main = fam.id === "pdf" ? TOOLS.map((x) => ({ key: x.slug, name: t[`tool.${x.id}.name` as DictKey], desc: t[descKey(x) as DictKey], href: pageUrl(lang, `/${x.slug}`) })) : [];
  const all = [...main, ...kit.map((x) => ({ key: x.slug, name: x.name, desc: x.desc, href: kitHref(x.slug, lang), keywords: x.keywords }))];
  const canonical = new Map<string, string>([
    ...kitOf(fam.id).map((x): [string, string] => [x.slug, x.name]),
    ...(fam.id === "pdf" ? TOOLS.map((x): [string, string] => [x.slug, x.slug.replace(/-/g, " ")]) : []),
  ]);
  const items: DeskItem[] = all.map((x) => ({ ...x, icon: iconFor(x.key, fam.id), pile: pileOf(x.key, canonical.get(x.key) ?? x.name) }));
  const piles = PILES.filter((id) => items.some((x) => x.pile === id)).map((id) => ({ id, label: t[`desk.pile.${id}` as DictKey] }));
  const [c, , tc] = FOLDER_COLOUR[fam.id];
  const name = fam.id === "pdf" ? "PDF" : fam.name;
  return (
    <div className="tk-page tk-fam" data-ramp={rampOf(fam.id)} style={{ "--fam": c } as React.CSSProperties}>
      <header className="tk-fam-head">
        <HueStack />
        <nav aria-label={t["nav.breadcrumb"]} className="tk-crumbs"><Link href={`/${lang}`}>{t["nav.allTools"]}</Link><span aria-hidden>›</span><span>{name}</span></nav>
        <div className="tk-fam-title">
          <span className="tk-fam-folder" aria-hidden style={{ "--c": c, "--tc": tc } as React.CSSProperties}><FolderIcon id={fam.id} size={22} /></span>
          <div>
            <h1 className="tk-display tk-fam-h1">{fam.id === "pdf" ? name : kui(meta, "page.famH1", { family: fam.name }, lang)}</h1>
            <p className="tk-fam-lede">{kui(meta, "page.famLede", { blurb: fam.blurb, n: items.length }, lang)}</p>
          </div>
        </div>
      </header>
      <DeskFamily items={items} piles={piles}
        labels={{ view: t["gal.view"], grid: t["gal.grid"], list: t["gal.list"], filter: t["desk.filter"], shown: t["desk.shown"], none: t["desk.none"], all: t["desk.all"], tools: t["home.toolsWord"], clear: t["nav.close"],
          pinned: kui(meta, "search.favs", undefined, lang), recent: kui(meta, "search.recent", undefined, lang),
          pin: kui(meta, "search.pin", undefined, lang), unpin: kui(meta, "search.unpin", undefined, lang) }} />
    </div>
  );
}

// The home page's "everything else" section: every family, searchable.
export function KitHome() {
  return <KitSearch tools={KIT_LISTED.map(kitMeta)} families={FAMILIES} lang="en" ui={{}} />;
}
