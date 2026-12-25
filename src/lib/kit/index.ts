// Every kit tool, by family. Server pages read names and slugs from here;
// the workspace loads a family's code only when one of its tools opens.
import { FAMILIES, type FamilyId, type KitTool } from "./types";
import { TEXT_TOOLS } from "./text";
import { DEV_TOOLS } from "./developer";
import { DATA_TOOLS } from "./data";
import { UTILITY_TOOLS } from "./utilities";
import { BUSINESS_TOOLS } from "./business";
import { SECURITY_TOOLS } from "./security";
import { DESIGN_TOOLS } from "./design";
import { IMAGE_TOOLS } from "./images";
import { FILE_TOOLS } from "./files";
import { SOCIAL_TOOLS } from "./social";
import { MEDIA_TOOLS } from "./media";
import { PDF_EXTRA_TOOLS } from "./pdf";

const tools: KitTool[] = [
  ...IMAGE_TOOLS, ...PDF_EXTRA_TOOLS, ...DATA_TOOLS, ...DEV_TOOLS, ...TEXT_TOOLS, ...DESIGN_TOOLS,
  ...FILE_TOOLS, ...UTILITY_TOOLS, ...BUSINESS_TOOLS, ...SOCIAL_TOOLS, ...SECURITY_TOOLS, ...MEDIA_TOOLS,
];

// Keep family exports unchanged across repeated development reloads.
export const pairsOf = (slug: string) => tools.filter((t) => t.under === slug);
export const KIT: KitTool[] = tools.map((t) => {
  if (t.under) return t;
  const pairs = pairsOf(t.slug);
  if (!pairs.length) return t;
  const keywords = [t.keywords, ...pairs.map((x) => x.name.toLowerCase())].filter(Boolean).join(" ");
  return { ...t, keywords };
});
export const KIT_LISTED = KIT.filter((t) => !t.under);

const bySlug = new Map(KIT.map((t) => [t.slug, t]));
export const kitBySlug = (slug: string) => bySlug.get(slug);
export const familyBySlug = (slug: string) => FAMILIES.find((f) => f.slug === slug);
export const familyOf = (id: FamilyId) => FAMILIES.find((f) => f.id === id)!;
export const kitOf = (id: FamilyId) => KIT_LISTED.filter((t) => t.family === id);

// What the client needs to list and search tools, without their code.
export type KitMeta = Pick<KitTool, "slug" | "family" | "name" | "desc" | "featured"> & { keywords?: string };
export const kitMeta = (t: KitTool): KitMeta => ({ slug: t.slug, family: t.family, name: t.name, desc: t.desc, featured: t.featured, keywords: t.keywords });

export { FAMILIES };
