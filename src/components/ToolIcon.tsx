import { Glyph } from "./Glyph";
import type { Tool } from "@/lib/tools";

// A main tool's hand-drawn icon on its tile (Glyph.tsx), at a fixed size.
// Inside a link or button, its action mark plays when hovered.
export function ToolIcon({ tool, size = 40 }: { tool: Tool; size?: number }) {
  return <Glyph of={{ id: tool.id, category: tool.category }} size={size} />;
}
