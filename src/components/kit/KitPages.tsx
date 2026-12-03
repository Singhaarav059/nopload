import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { FamilyChip } from "./FamilyChip";
import { KitWorkspace } from "./KitWorkspace";
import { KitSearch } from "./KitSearch";
import { Words } from "@/components/Motion";
import { Sparkle } from "@/components/Studio";
import { ToolObject } from "@/components/three/ToolObject";
import { FAMILY_TINT, type FamilyId, type KitTool, type Family } from "@/lib/kit/types";
import { FAMILIES, KIT, familyOf, kitMeta, kitOf } from "@/lib/kit";
import type { Dict } from "@/lib/i18n/dictionary";
import type { Locale } from "@/lib/i18n/locales";

export function FamilyIcon({ id, size = 40 }: { id: FamilyId; size?: number }) {
  return <span className="inline-flex transition-[rotate,scale] duration-500 ease-(--ease-spring) group-hover:-rotate-8 group-hover:scale-110"><FamilyChip id={id} size={size} /></span>;
}

// Kit tools are written in English; their pages live under /en (see generateStaticParams).
export const kitHref = (slug: string) => `/en/${slug}`;

export function KitToolPage({ tool, t, lang }: { tool: KitTool; t: Dict; lang: Locale }) {
  const fam = familyOf(tool.family);
  const related = kitOf(tool.family).filter((x) => x.slug !== tool.slug).slice(0, 8);
  return (
    <div data-cat={FAMILY_TINT[tool.family]} className="mx-auto max-w-[1240px] px-4 sm:px-6">
      <header className="relative isolate mx-auto flex max-w-[760px] flex-col items-center pb-6 pt-6 text-center sm:pt-8">
        <div aria-hidden className="pointer-events-none absolute start-1/2 -top-10 -z-10 h-[360px] w-[min(760px,100%)] -translate-x-1/2 bg-[radial-gradient(closest-side,var(--tint),transparent)] rtl:translate-x-1/2" />
        <Sparkle className="absolute start-[8%] top-16 hidden w-5 text-coral md:block" delay="-0.5s" />
        <nav aria-label={t["nav.breadcrumb"]} className="flex items-center gap-1.5 text-[13px]">
          <Link href={`/${lang}`} className="rounded-full px-2.5 py-1 font-medium text-muted transition-colors hover:bg-surface hover:text-ink">{t["nav.allTools"]}</Link>
          <span aria-hidden className="text-line-strong">/</span>
          <Link href={kitHref(fam.slug)} className="pill h-7 hover:text-ink">{fam.name}</Link>
        </nav>
        <div className="mt-4 flex items-center justify-center gap-3 sm:gap-4">
          <span className="hop shrink-0"><span className="block rounded-[18px] bg-surface p-1 shadow-lift"><FamilyIcon id={tool.family} size={44} /></span></span>
          <h1 className="display text-start text-[2.1rem] sm:text-[3rem]"><Words text={tool.name} /></h1>
        </div>
        <p className="fade-up mt-3 max-w-[540px] text-pretty text-[17px] leading-relaxed text-ink-2">{tool.desc}</p>
        <p data-cat="organize" className="fade-up pill mt-4" style={{ "--d": "420ms" } as React.CSSProperties}>
          <ShieldCheck size={14} strokeWidth={2} aria-hidden /> {t["home.privateBadge"]}
        </p>
        {/* the family's own object: a receipt printer for invoices, a calculator for the calculators */}
        <div data-web-only className="kit-art kit-art-wide">
          <ToolObject tool={`kit-${tool.family}`} mode="play" className="kit-art-object" fallback={<FamilyChip id={tool.family} size={64} />} />
        </div>
      </header>

      <KitWorkspace slug={tool.slug} family={tool.family} />

      {related.length > 0 && (
        <section className="mx-auto mt-24 max-w-[1080px]">
          <div className="mb-4 flex items-end justify-between gap-4">
            <h2 className="text-[1.25rem] font-semibold tracking-[-0.02em]">More {fam.name.toLowerCase()} tools</h2>
            <Link href={kitHref(fam.slug)} className="link-u text-[14px] font-medium text-ink-2">All {kitOf(tool.family).length}</Link>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {related.map((r) => (
              <li key={r.slug}>
                <Link href={kitHref(r.slug)} className="group card flex h-full items-center gap-3 p-3 transition-[border-color,box-shadow,translate] duration-500 ease-(--ease-out) hover:-translate-y-1 hover:border-line-strong hover:shadow-lift">
                  <FamilyIcon id={r.family} size={32} />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{r.name}</span>
                  <ArrowRight size={14} className="text-muted opacity-0 transition-opacity group-hover:opacity-100 rtl:rotate-180" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function FamilyPage({ fam, t, lang }: { fam: Family; t: Dict; lang: Locale }) {
  const tools = kitOf(fam.id);
  return (
    <div data-cat={FAMILY_TINT[fam.id]} className="mx-auto max-w-[1240px] px-4 pb-10 pt-10 sm:px-6 sm:pt-14">
      <nav aria-label={t["nav.breadcrumb"]} className="eyebrow"><Link href={`/${lang}`} className="hover:text-ink">{t["nav.allTools"]}</Link></nav>
      <div className="kit-family-head">
        <div>
          <div className="mt-5 flex items-center gap-4">
            <FamilyIcon id={fam.id} size={56} />
            <h1 className="display text-[2.4rem] sm:text-[3.4rem]"><Words text={`${fam.name} tools`} /></h1>
          </div>
          <p className="mt-4 max-w-[640px] text-pretty text-[17px] leading-relaxed text-ink-2">{fam.blurb} {tools.length} tools, all running in your browser.</p>
        </div>
        <div data-web-only className="kit-art">
          <ToolObject tool={`kit-${fam.id}`} mode="play" className="kit-art-object" fallback={<FamilyChip id={fam.id} size={64} />} />
        </div>
      </div>
      <div className="mt-10">
        <KitSearch tools={tools.map(kitMeta)} families={[fam]} compact />
      </div>
    </div>
  );
}

// The home page's "everything else" section: every family, searchable.
export function KitHome() {
  return <KitSearch tools={KIT.map(kitMeta)} families={FAMILIES} />;
}
