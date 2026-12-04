// The site's colours for each kind of tool: the signal part of a tool's 3D
// object, the mark beside its name and the wash behind its picture. One table,
// so the objects (rendered by scripts/render-objects.mjs) and the pages agree.
import { TOOLS, type CategoryId } from "./tools";
import type { FamilyId } from "./kit/types";

export const CATEGORY_COLOUR: Record<CategoryId, string> = {
  organize: "#e8492b",
  optimize: "#159a63",
  convertTo: "#2f63f0",
  convertFrom: "#e09a00",
  edit: "#0d9aa8",
  security: "#3c4350",
};

export const FAMILY_COLOUR: Record<FamilyId, string> = {
  images: "#d9487c",
  pdf: "#e8492b",
  data: "#159a63",
  developer: "#3c4350",
  text: "#2f63f0",
  design: "#b23fb0",
  files: "#8a6a3c",
  utilities: "#e09a00",
  business: "#0d9aa8",
  social: "#f2663f",
  security: "#3c4350",
  media: "#6a4cf0",
};

export const BRAND = "#ff4f1a";

// A tool's or family's 3D object still (rendered by scripts/render-objects.mjs
// into public/objects; a 200 px copy in objects/sm for icons and rows).
// Bump OBJECTS_V after a re-render: the service worker keeps them by URL.
const OBJECTS_V = 2;
export const stillSrc = (id: string, big = false) => `/objects/${big ? "" : "sm/"}${id}.webp?v=${OBJECTS_V}`;

/** a tool's or family's mark colour: its category's, or its family's for "kit-" + family */
export const markAccent = (id: string) =>
  id.startsWith("kit-") ? FAMILY_COLOUR[id.slice(4) as FamilyId] ?? BRAND : CATEGORY_COLOUR[TOOLS.find((t) => t.id === id)?.category ?? "organize"] ?? BRAND;
