// Bundled by scripts/render-objects.mjs: renders one tool object to a PNG data URL.
import { Stage } from "@/components/three/engine";
import { Kit } from "@/components/three/kit";
import { MODELS } from "@/components/three/models";
import { TOOLS } from "@/lib/tools";
import { CATEGORY_COLOUR, FAMILY_COLOUR, BRAND } from "@/lib/palette";
import type { FamilyId } from "@/lib/kit/types";

const accentOf = (id: string) => id.startsWith("kit-") ? FAMILY_COLOUR[id.slice(4) as FamilyId] ?? BRAND : CATEGORY_COLOUR[TOOLS.find((t) => t.id === id)?.category ?? "organize"] ?? BRAND;

declare global { interface Window { renderObject: (o: { tool: string; w: number; h: number; spp: number; p: number; t: number }) => string; tools: string[] } }

window.tools = Object.keys(MODELS);
window.renderObject = ({ tool, w, h, spp, p, t }) => {
  const cv = document.createElement("canvas");
  const stage = new Stage(cv, { dark: false });
  const kit = new Kit({ accent: accentOf(tool), dark: false });
  stage.show({ model: MODELS[tool].build(kit), kit });
  stage.size(w, h, 1);
  stage.still(p, t, spp);
  const url = cv.toDataURL("image/png");
  stage.dispose();
  return url;
};
