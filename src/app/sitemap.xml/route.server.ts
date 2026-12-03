import { FAMILIES, KIT } from "@/lib/kit";
import { sitemapXml } from "@/lib/seo";

// The kit's pages are English only.
const KIT_PAGES = [...FAMILIES.map((f) => f.slug), ...KIT.map((t) => t.slug)];

// Server build; the static build has route.static.tsx.
export function GET() {
  return new Response(sitemapXml(KIT_PAGES), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
