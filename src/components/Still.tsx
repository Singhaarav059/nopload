import { Glyph } from "./Glyph";
import { TOOLS } from "@/lib/tools";

// A tool's or family's mark beside its name: its hand-drawn icon (Glyph.tsx).
// `id` is a main tool's id, or "kit-" + a family. Decoration only.
export function Still({ id, className = "" }: { id: string; big?: boolean; className?: string }) {
  if (id.startsWith("kit-")) return <Glyph of={{ family: id.slice(4) }} size={0} className={`still ${className}`} />;
  const tool = TOOLS.find((x) => x.id === id);
  return <Glyph of={{ id, category: tool?.category }} size={0} className={`still ${className}`} />;
}
