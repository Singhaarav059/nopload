import { Glyph } from "@/components/Glyph";
import type { FamilyId } from "@/lib/kit/types";

// A family's hand-drawn icon on its tile, usable from client and server components alike.
export function FamilyChip({ id, size = 44 }: { id: FamilyId; size?: number }) {
  return <Glyph of={{ family: id }} size={size} />;
}
