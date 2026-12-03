import { FAMILIES, KIT } from "@/lib/kit";
import { sitemapXml } from "@/lib/seo";

// The kit's pages are English only.
const KIT_PAGES = [...FAMILIES.map((f) => f.slug), ...KIT.map((t) => t.slug)];

// Static build: written to out/sitemap.xml. output: "export" only writes routes
// marked static; the server build has route.server.ts, without the marker,
// which Cache Components rule out.
export const dynamic = "force-static";

export function GET() {
  return new Response(sitemapXml(KIT_PAGES), { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
