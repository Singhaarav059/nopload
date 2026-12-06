import { KIT_LISTED as KIT, kitMeta } from "@/lib/kit";
import { kitStrings, localizeMeta } from "@/lib/kit/i18n";
import { LOCALE_CODES, hasLocale } from "@/lib/i18n/locales";

// The home directory's full search index, one static JSON file per language (kit-index/en.json …). The home
// page ships only the tools it previews; this is fetched the first time someone types in its search.
export function generateStaticParams() {
  return LOCALE_CODES.map((lang) => ({ file: `${lang}.json` }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const lang = file.replace(/\.json$/, "");
  if (!hasLocale(lang)) return new Response("Not found", { status: 404 });
  const meta = await kitStrings(lang, "meta");
  const list = KIT.map((x) => { const m = localizeMeta(kitMeta(x), meta); return m.featured ? m : { ...m, featured: undefined }; });
  return new Response(JSON.stringify(list), { headers: { "content-type": "application/json; charset=utf-8" } });
}
