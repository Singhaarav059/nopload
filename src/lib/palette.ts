// The site's colours for each kind of tool (Hue, 12-08): each family's mark is
// step 3 of its tonal ramp (src/lib/ramps.ts), the deepest step that still
// reads as the hue. The PDF groups take copper's steps and its neighbours (gold, coral, steel).
// One table, so every page agrees.
import type { CategoryId } from "./tools";
import type { FamilyId } from "./kit/types";
import { FAMILY_RAMP, RAMPS } from "./ramps";

export const CATEGORY_COLOUR: Record<CategoryId, string> = {
  organize: RAMPS.copper[2],
  optimize: RAMPS.gold[2],
  convertTo: RAMPS.copper[3],
  convertFrom: RAMPS.coral[2],
  edit: RAMPS.copper[1],
  security: RAMPS.steel[2],
};

export const FAMILY_COLOUR = Object.fromEntries(
  (Object.keys(FAMILY_RAMP) as FamilyId[]).map((id) => [id, RAMPS[FAMILY_RAMP[id]][2]]),
) as Record<FamilyId, string>;

export const BRAND = RAMPS.copper[2];
