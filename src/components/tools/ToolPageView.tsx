// A main PDF tool's page (Tactile, 12-07): the opened note card on the desk
// (tactile/ToolFrame.tsx). The working drop area is the hero; what can leave
// the device, if anything, is said in the badge beside the title; below come
// its steps, privacy note and questions, its sub-pages and the rest of its
// group as paper objects.

import { IntentLink } from "@/components/IntentLink";
import { ArrowRight, MessageSquareText, Server, ShieldCheck } from "lucide-react";
import { Workspace } from "@/components/workspace/LazyWorkspace";
import { PrivacyChip } from "@/components/workspace/PrivacyChip";
import { contentOf } from "@/components/ToolContent";
import type { Dict, DictKey } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";
import { TOOLS, byRank, descKey, type Tool } from "@/lib/tools";
import { INTENTS } from "@/lib/intents";
import { LANDINGS } from "@/lib/landings";
import { landingText } from "@/components/LandingPage";
import { pageUrl, toolJsonLd } from "@/lib/seo";
import { ToolStrip, around } from "@/components/tools/ToolStrip";
import { ToolFrame } from "@/components/tactile/ToolFrame";
import { iconFor } from "@/lib/iconfor";
import { kitLang } from "@/components/kit/KitPages";

export function ToolPageView({ tool, t, lang }: { tool: Tool; t: Dict; lang: Locale }) {
  const k = (s: string) => t[s as DictKey];
  const c = contentOf(t, tool);
  const cloudAi = !!tool.ai;
  // no cloud: people read it as "my file gets uploaded" (Aarav 12-08); the chip says what goes, in words
  const Badge = cloudAi ? MessageSquareText : tool.runtime === "browser" ? ShieldCheck : Server;
  const intents = INTENTS.filter((i) => i.tools.includes(tool.id));
  const landings = LANDINGS.filter((l) => l.tool === tool.id);
  const steps = c.steps.length ? c.steps : [k(descKey(tool))];
  // This group in rank order: the strip under the title on phones, the next steps beside the tool, the objects below.
  const group = byRank(TOOLS.filter((x) => x.category === tool.category));
  const near = around(group, group.findIndex((x) => x.id === tool.id));
  const others = group.filter((x) => x.id !== tool.id);
  const item = (x: Tool) => ({ key: x.slug, name: k(`tool.${x.id}.name`), desc: k(descKey(x)), href: pageUrl(lang, `/${x.slug}`), icon: iconFor(x.slug) });
  // The PDF family's own page lists every PDF tool; where the kit is English-only, the home directory does.
  const famHref = kitLang(lang) === lang ? `/${lang}/pdf-extras` : `/${lang}#family-${tool.category}`;

  const label = cloudAi ? t["home.aiBadge"] : tool.runtime === "browser" ? t["home.privateBadge"] : t["home.serverBadge"];
  // Anything that can leave the device says what, why and what stays (Aarav 12-03).
  const lines = egressLines(tool, k);
  const badges = (
    <>
      {lines ? (
        <details className="tk-badge-more" data-egress>
          <summary className="tk-badge"><Badge size={14} strokeWidth={2} aria-hidden />{label}<span className="tk-badge-q">{k("srv.what")}</span></summary>
          <dl className="tk-egress">
            {lines.map(([dt, dd]) => <div key={dt}><dt>{dt}</dt><dd>{dd}</dd></div>)}
          </dl>
        </details>
      ) : <p className="tk-badge"><Badge size={14} strokeWidth={2} aria-hidden />{label}</p>}
      <PrivacyChip />
    </>
  );

  return (
    <ToolFrame
      fam="pdf"
      famName="PDF"
      cat={tool.category}
      appHead
      jsonLd={toolJsonLd({ lang, slug: tool.slug, home: t["nav.allTools"], content: c })}
      crumbLabel={t["nav.breadcrumb"]}
      crumbs={[{ label: t["nav.allTools"], href: `/${lang}` }, { label: k(`cat.${tool.category}`), href: `/${lang}#family-${tool.category}` }, { label: k(`tool.${tool.id}.name`) }]}
      title={k(`tool.${tool.id}.name`)}
      lede={k(descKey(tool))}
      badges={badges}
      strip={<ToolStrip
        label={k(`cat.${tool.category}`)}
        items={near.map((r) => ({ key: r.id, href: pageUrl(lang, `/${r.slug}`), name: k(`tool.${r.id}.name`), glyph: { id: r.id, category: r.category } }))}
        all={{ href: `/${lang}#family-${tool.category}`, label: k(`cat.${tool.category}`) }}
      />}
      wide={tool.id === "edit" ? "bare" : undefined}
      work={<Workspace toolId={tool.id} />}
      next={{ title: t["tp.nextWith"], items: near.filter((x) => x.id !== tool.id).slice(0, 3).map(item) }}
      privacy={{ title: t["tp.private"], body: c.privacy, icon: <Badge size={16} strokeWidth={2} aria-hidden /> }}
      steps={{ title: c.howTo, items: steps }}
      faq={{ title: k("tp.faq").replace("{name}", c.name), items: c.faq }}
      extra={(intents.length > 0 || landings.length > 0) && (
        <nav data-web-only aria-label={c.name} className="tk-pairs">
          <ul>
            {landings.map((l) => (
              <li key={l.slug}><IntentLink href={pageUrl(lang, `/${l.slug}`)} className="tk-pair">{landingText(t, l, "h1")} <ArrowRight size={14} aria-hidden className="rtl:rotate-180" /></IntentLink></li>
            ))}
            {intents.map((i) => (
              <li key={i.slug}><IntentLink href={pageUrl(lang, `/${i.slug}`)} className="tk-pair">{i.title[lang]} <ArrowRight size={14} aria-hidden className="rtl:rotate-180" /></IntentLink></li>
            ))}
          </ul>
        </nav>
      )}
      related={{ title: k(`cat.${tool.category}`), items: others.slice(0, 12).map(item), all: { href: famHref, label: t["home.seeAll"].replace("{n}", String(TOOLS.length)) } }}
    />
  );
}

// What a tool can send off the device: [label, text] rows, or null when nothing ever leaves.
// Office and HTML tools only send in the server build (the static build runs them here).
const OFFICE = ["wordToPdf", "pptToPdf", "excelToPdf"];
const AI_TOOLS = ["summarize", "chat", "translate"];
function egressLines(tool: Tool, k: (s: string) => string): [string, string][] | null {
  const rows = (sent: string, why: string, stays: string): [string, string][] => [[k("srv.sent"), k(sent)], [k("srv.why"), k(why)], [k("srv.stays"), k(stays)]];
  // The server build also converts Office files in the browser, when chosen: the badge says how.
  if (tool.runtime === "server" && OFFICE.includes(tool.id)) return [...rows(`srv.${tool.id}.sent`, "srv.office.why", "srv.office.stays"), ...(tool.options.some((o) => o.key === "officeWhere") ? [[k("srv.instead"), k("srv.office.local")] as [string, string]] : [])];
  if (tool.runtime === "server" && tool.id === "htmlToPdf") return rows("srv.htmlToPdf.sent", "srv.htmlToPdf.why", "srv.htmlToPdf.stays");
  if (tool.ai && AI_TOOLS.includes(tool.id)) return rows(`srv.${tool.id}.sent`, "srv.ai.why", "srv.ai.stays");
  if (tool.id === "listen") return rows("srv.listen.sent", "srv.listen.why", "srv.listen.stays");
  return null;
}
