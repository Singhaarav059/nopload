// The site's colours for each kind of tool: the signal part of a tool's 3D
// object, the mark beside its name and the wash behind its picture. One table,
// so the objects (rendered by scripts/render-objects.mjs) and the pages agree.
import type { CategoryId } from "./tools";
import type { FamilyId } from "./kit/types";

export const CATEGORY_COLOUR: Record<CategoryId, string> = {
  organize: "#cf533b",
  optimize: "#b0703a",
  convertTo: "#3b63d1",
  convertFrom: "#d19b23",
  edit: "#7a8fb8",
  security: "#5e5ebe",
};

export const FAMILY_COLOUR: Record<FamilyId, string> = {
  images: "#c4537b",
  pdf: "#cf533b",
  data: "#3f7fb0",
  developer: "#677485",
  text: "#3b63d1",
  design: "#a349a2",
  files: "#846b47",
  utilities: "#d19b23",
  business: "#9a7fb8",
  social: "#db6e50",
  security: "#5e5ebe",
  media: "#6952d2",
};

export const BRAND = "#e8743b";
