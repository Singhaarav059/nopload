import { FAMILY_COLOUR } from "@/lib/palette";

// Each family's folder (Hue, 12-08): the folder is drawn in its family's tonal
// ramp (src/lib/ramps.ts, src/app/hue.css); this is the plain mark (palette.ts).
// [mark, mark, ink] keeps the old tuple's shape for the pages that read it.
export const FOLDER_COLOUR: Record<string, [mark: string, back: string, ink: string]> = Object.fromEntries(
  Object.entries(FAMILY_COLOUR).map(([id, c]) => [id, [c, c, "var(--b-ink)"]]),
);

// The order on the bench.
export const FOLDER_ORDER = ["pdf", "images", "media", "text", "data", "developer", "design", "files", "utilities", "business", "social", "security"];
