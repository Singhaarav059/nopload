// Which pictogram a tool gets (components/Glyph.tsx), from its address: a main
// PDF tool by its id and category, a kit tool by its English name and family,
// so the picture is the same in every language.
import { TOOLS } from "@/lib/tools";
import { kitBySlug } from "@/lib/kit";

export type GlyphOf = { id: string; category?: string } | { name: string; family: string; slug: string } | { family: string };

export function iconFor(slug: string, family = "pdf"): GlyphOf {
  const main = TOOLS.find((x) => x.slug === slug);
  if (main) return { id: main.id, category: main.category };
  const kit = kitBySlug(slug);
  return kit ? { name: kit.name, family: kit.family, slug } : { family };
}
