// The editor's tools: icon, name, key, and the group they sit in on the rail.
import {
  ArrowUpRight, Brush, Circle, Crop, Droplets, Focus, Hand, Hash, Highlighter, Lasso, Minus, MousePointer2, PaintBucket, Pencil, Pentagon, Smile, Square, SquareDashed, Type, Wand2, ZoomIn,
} from "lucide-react";
import { N_ } from "../../words";

export type Tool = "select" | "area" | "lasso" | "poly" | "brush" | "wand" | "text" | "rect" | "ellipse" | "arrow" | "line" | "pen" | "marker" | "step" | "blur" | "spot" | "lens" | "sticker" | "recolor" | "crop" | "hand";

export const TOOLS: { id: Tool; icon: React.ComponentType<{ size?: number; strokeWidth?: number }>; name: string; key: string; group: number }[] = [
  { id: "select", icon: MousePointer2, name: N_("Select and move"), key: "V", group: 0 },
  { id: "area", icon: SquareDashed, name: N_("Select a box"), key: "M", group: 0 },
  { id: "lasso", icon: Lasso, name: N_("Select freehand"), key: "Q", group: 0 },
  { id: "poly", icon: Pentagon, name: N_("Select with straight sides"), key: "Y", group: 0 },
  { id: "brush", icon: Brush, name: N_("Select with a brush"), key: "U", group: 0 },
  { id: "wand", icon: Wand2, name: N_("Select a colour"), key: "W", group: 0 },
  { id: "text", icon: Type, name: N_("Text"), key: "T", group: 1 },
  { id: "recolor", icon: PaintBucket, name: N_("Recolour"), key: "K", group: 1 },
  { id: "arrow", icon: ArrowUpRight, name: N_("Arrow"), key: "A", group: 2 },
  { id: "rect", icon: Square, name: N_("Rectangle"), key: "R", group: 2 },
  { id: "ellipse", icon: Circle, name: N_("Ellipse"), key: "O", group: 2 },
  { id: "line", icon: Minus, name: N_("Line"), key: "L", group: 2 },
  { id: "marker", icon: Highlighter, name: N_("Highlighter"), key: "H", group: 2 },
  { id: "pen", icon: Pencil, name: N_("Pen"), key: "P", group: 2 },
  { id: "step", icon: Hash, name: N_("Numbered step"), key: "N", group: 2 },
  { id: "sticker", icon: Smile, name: N_("Emoji"), key: "E", group: 2 },
  { id: "blur", icon: Droplets, name: N_("Blur or hide"), key: "B", group: 3 },
  { id: "spot", icon: Focus, name: N_("Spotlight"), key: "S", group: 3 },
  { id: "lens", icon: ZoomIn, name: N_("Magnifier"), key: "G", group: 3 },
  { id: "crop", icon: Crop, name: N_("Crop"), key: "C", group: 4 },
  { id: "hand", icon: Hand, name: N_("Move around"), key: "Space", group: 4 },
];
// The tools shown at first: choosing, typing and cropping. The rest wait under More tools.
export const SIMPLE_TOOLS = new Set<Tool>(["select", "area", "text", "crop"]);
export const toolByKey = (k: string) => TOOLS.find((t) => t.key.toLowerCase() === k.toLowerCase() && t.key.length === 1)?.id ?? null;

// What a tool does, said in the status line while it's on.
export const HINTS: Record<Tool, string> = {
  select: N_("Click text to edit it, Alt-click to choose one letter. Click anything else to pick it, drag to move it"),
  area: N_("Drag a box round any part, then drag it, copy it or press Delete"),
  lasso: N_("Draw round any part, then drag it, copy it or press Delete"),
  poly: N_("Click each corner; click the first again or press Enter to close. Shift adds, Alt takes away"),
  brush: N_("Paint over what to choose; Alt-paint takes away"),
  wand: N_("Click a colour to choose it and what's like it. Shift adds, Alt takes away"),
  text: N_("Click text in the picture to retype it, or anywhere else to add text"),
  recolor: N_("Click a colour in the picture to change it"),
  arrow: N_("Drag to draw an arrow; drag its middle to bend it"),
  rect: N_("Drag to draw a rectangle; Shift for a square"),
  ellipse: N_("Drag to draw an ellipse; Shift for a circle"),
  line: N_("Drag to draw a line"),
  marker: N_("Drag over what to highlight"),
  pen: N_("Draw freehand"),
  step: N_("Click to place the next number"),
  sticker: N_("Click to place the emoji"),
  blur: N_("Drag over what to blur or hide"),
  spot: N_("Drag round what to keep bright; the rest dims"),
  lens: N_("Click what to enlarge, then drag the lens where you want it"),
  crop: N_("Drag the edges, then press Enter"),
  hand: N_("Drag to move around; pinch or Ctrl + scroll to zoom"),
};

export const SWATCHES = ["#e5484d", "#f7941d", "#f5c518", "#2563eb", "#7c3aed", "#1f2b4d", "#111111", "#ffffff"];
export const EMOJI = ["👍", "✅", "❌", "⚠️", "⭐", "❤️", "🔥", "🎉", "👀", "💡", "👉", "❓"];

// The names of the steps in the history (the undo and redo buttons say what they'll undo).
export const STEPS = [
  N_("Move"), N_("Copy"), N_("Cut"), N_("Paste"), N_("Delete"), N_("Duplicate"), N_("Draw"), N_("Change"), N_("Nudge"), N_("Order"),
  N_("Protect"), N_("Replace"), N_("Text"), N_("Retype"), N_("Translate"), N_("Recolour"), N_("Step"), N_("Emoji"), N_("Magnifier"), N_("Picture"), N_("Crop"), N_("Turn"), N_("Flip"), N_("Resize"), N_("Beautify"),
];
