// The site's colours for each kind of tool (Bench, 12-08): muted and close in
// lightness, used only as small functional marks (a folder's tab, a dot, the
// action stroke in a pictogram), never as a background. One table, so every
// page agrees. No purple, no green.
import type { CategoryId } from "./tools";
import type { FamilyId } from "./kit/types";

export const CATEGORY_COLOUR: Record<CategoryId, string> = {
  organize: "#C9733A",
  optimize: "#B08A3E",
  convertTo: "#4F7CB0",
  convertFrom: "#A8667E",
  edit: "#6F86A3",
  security: "#5D6478",
};

export const FAMILY_COLOUR: Record<FamilyId, string> = {
  pdf: "#C9733A",
  images: "#4F7CB0",
  media: "#B8604E",
  text: "#B08A3E",
  data: "#4D7F93",
  developer: "#4A5570",
  design: "#A8667E",
  files: "#8F7B5B",
  utilities: "#6F86A3",
  business: "#7A7D87",
  social: "#BE7A66",
  security: "#5D6478",
};

export const BRAND = "#C9733A";
