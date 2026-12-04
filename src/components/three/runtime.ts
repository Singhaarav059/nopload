// Everything heavy about the 3D objects, in one chunk that loads only when an
// object is about to be seen (see load.ts).
import { Stage } from "./engine";
import { Kit, type Tone } from "./kit";
import { MODELS } from "./models";
import { markAccent } from "@/lib/palette";

export { Stage, Kit, MODELS };

/** the page's colours where the object sits: its family's ink, and whether the theme is dark */
export function toneOf(el: Element): Tone {
  const cs = getComputedStyle(el);
  const accent = cs.getPropertyValue("--tint-ink").trim() || cs.getPropertyValue("--brand").trim() || "#3b6cf6";
  const th = document.documentElement.dataset.theme;
  const dark = th === "dark" || (th !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  return { accent: normalise(accent), dark };
}

/** three.js reads hex and rgb(); a computed colour may be oklch or color-mix, so let the browser resolve it */
function normalise(colour: string) {
  if (/^#|^rgb/.test(colour)) return colour;
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = colour;
  return c.fillStyle;
}

/** build a tool's object on a stage */
export function showTool(stage: Stage, tool: string, tone: Tone) {
  const entry = MODELS[tool];
  if (!entry) return false;
  // a mark is always in its own colour, lit the same in either theme (like its still)
  const kit = new Kit({ accent: markAccent(tool), dark: false });
  void tone;
  stage.show({ model: entry.build(kit), kit });
  return true;
}

export function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
