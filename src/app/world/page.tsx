import { KIT_LISTED as KIT, FAMILIES } from "@/lib/kit";
import { TOOLS } from "@/lib/tools";
import { WorldHome } from "@/components/world/WorldHome";

const TAG: Record<string, string> = {
  pdf: "Merge · Split · Compress", images: "Resize · Convert · Crop", data: "CSV · JSON · Excel", developer: "Format · Diff · Regex",
  text: "Count · Case · Compare", design: "Colour · Gradient · Palette", files: "Zip · Rename · Hash", utilities: "Convert · Calculate · Time",
  business: "Invoice · QR · Tax", social: "Captions · Sizes · Preview", security: "Password · Encrypt · Hash", media: "Trim · Convert · Extract",
};

export default function WorldPage() {
  const total = TOOLS.length + KIT.length;
  const families = FAMILIES.map(({ id, slug, name }) => ({
    id, name, tagline: TAG[id] ?? "",
    n: KIT.filter((k) => k.family === id).length + (id === "pdf" ? TOOLS.length : 0),
    href: id === "pdf" ? "/en#family-pdf" : `/en/${slug}`,
  })).sort((a, b) => (a.id === "pdf" ? -1 : b.id === "pdf" ? 1 : 0));
  return <WorldHome families={families} total={total} homeHref="/en" privacyHref="/en/security" toolsHref="/en#tools" />;
}
