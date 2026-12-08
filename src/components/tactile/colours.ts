import { FAMILY_COLOUR } from "@/lib/palette";

// Each family's folder (Bench, 12-08): the folders themselves are neutral; the
// family shows only as a small functional mark, the tab (src/lib/palette.ts).
// [mark, mark, ink] keeps the old tuple's shape for the pages that read it.
export const FOLDER_COLOUR: Record<string, [mark: string, back: string, ink: string]> = Object.fromEntries(
  Object.entries(FAMILY_COLOUR).map(([id, c]) => [id, [c, c, "var(--b-ink)"]]),
);

// The order on the bench.
export const FOLDER_ORDER = ["pdf", "images", "media", "text", "data", "developer", "design", "files", "utilities", "business", "social", "security"];
