// Bundled by scripts/render-objects.mjs: renders one tool object to a PNG data URL.
import { Stage } from "@/components/three/engine";
import { Kit } from "@/components/three/kit";
import { MODELS } from "@/components/three/models";
import { markAccent as accentOf } from "@/lib/palette";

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
