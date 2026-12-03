// What /{lang}/{slug} shows, by the page's English slug: the same pages
// src/app/[lang]/[slug]/page.tsx lists in generateStaticParams. The kit is
// written in English and lives under /en only. Shared with the server build's
// proxy (src/proxy.server.ts), which answers 404 for anything else before a
// page starts streaming (a streamed page has already sent 200).
import type { Locale } from "./i18n/locales";
import { englishSlug } from "./i18n/slugs";
import { INFO, type Info } from "./seo";
import { toolBySlug } from "./tools";
import { intentBySlug } from "./intents";
import { landingBySlug } from "./landings";
import { kitBySlug, familyBySlug } from "./kit";

export function pageOf(lang: Locale, slug: string) {
  const en = englishSlug(slug, lang);
  if (!en) return {};
  const english = lang === "en";
  return {
    en, tool: toolBySlug(en), intent: intentBySlug(en), landing: landingBySlug(en), info: (INFO as readonly string[]).includes(en) ? (en as Info) : undefined,
    kit: english ? kitBySlug(en) : undefined, family: english ? familyBySlug(en) : undefined,
  };
}

export function hasPage(lang: Locale, slug: string) {
  const { en, ...page } = pageOf(lang, slug);
  return !!en && Object.values(page).some(Boolean);
}
