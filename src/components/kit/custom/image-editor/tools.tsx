"use client";

// The image editor's tools, their shortcuts and hints, the layers' names and the stickers.
import {
  ArrowUpRight, Ban, Bandage, Bell, Bookmark, Calendar, Camera, Check, Circle, CircleAlert, CircleCheck, CircleHelp, CircleX, Clock, Crop, Crown, Droplets, Eraser, Eye, Flag, Flame, Gift, Hand, Hash, Heart,
  Highlighter, Info, Lasso, Lightbulb, Lock, Mail, MapPin, MessageCircle, MessageSquare, Minus, MousePointer2, Pencil, Pentagon, Phone, Pipette, Pointer, Rocket, Search, Settings, Smile, Sparkles,
  Square, SquareDashed, Stamp, Star, Sticker, Target, ThumbsDown, ThumbsUp, TriangleAlert, Trophy, Type, WandSparkles, X, Zap, ArrowRight, ArrowLeft, ArrowUp, ArrowDown, Download, Trash2,
  type LucideIcon,
} from "lucide-react";
import type { IconNode, Layer } from "@/lib/kit/lib/layers";
import { N_, type KitT } from "../../words";

export type Tool =
  | "select" | "area" | "lasso" | "wand" | "hand" | "crop" | "pick"
  | "text" | "rect" | "ellipse" | "shape" | "callout" | "arrow" | "line"
  | "pen" | "marker" | "eraser" | "heal" | "clone" | "blur" | "step" | "sticker";

// [tool, icon, name, key]
export const TOOLS: [Tool, LucideIcon, string, string][] = [
  ["select", MousePointer2, N_("Select and move"), "V"], ["hand", Hand, N_("Move around"), "Space"],
  ["area", SquareDashed, N_("Select part of the picture"), "M"], ["lasso", Lasso, N_("Select freehand"), "Q"],
  ["wand", WandSparkles, N_("Select by colour (magic wand)"), "W"], ["pick", Pipette, N_("Pick and replace a colour"), "I"],
  ["text", Type, N_("Text"), "T"], ["callout", MessageSquare, N_("Callout"), "U"],
  ["rect", Square, N_("Rectangle"), "R"], ["ellipse", Circle, N_("Ellipse"), "O"],
  ["shape", Pentagon, N_("Polygon or star"), "G"], ["arrow", ArrowUpRight, N_("Arrow"), "A"],
  ["line", Minus, N_("Line"), "L"], ["step", Hash, N_("Numbered step"), "N"],
  ["pen", Pencil, N_("Pen or marker"), "P"], ["marker", Highlighter, N_("Highlighter"), "H"],
  ["eraser", Eraser, N_("Eraser (to see-through)"), "X"], ["heal", Bandage, N_("Remove or heal (fill from around)"), "E"],
  ["clone", Stamp, N_("Clone stamp"), "S"], ["blur", Droplets, N_("Blur, pixelate or redact"), "B"],
  ["sticker", Sticker, N_("Stickers and emoji"), "K"], ["crop", Crop, N_("Crop"), "C"],
];
// The rail's groups, each with a plain heading, so a first-time visitor can tell what a tool is for.
export const GROUPS: [string, Tool[]][] = [
  [N_("Move and select"), ["select", "hand"]],
  [N_("Pick a part"), ["area", "lasso", "wand", "pick"]],
  [N_("Words"), ["text", "callout"]],
  [N_("Shapes and lines"), ["rect", "ellipse", "shape", "arrow", "line", "step"]],
  [N_("Draw"), ["pen", "marker", "sticker"]],
  [N_("Fix up"), ["eraser", "heal", "clone", "blur", "crop"]],
];
// A tool's name without its explanation in brackets ("Remove or heal (fill from around)" → "Remove or heal"); the whole is its tooltip.
export const shortName = (label: string) => label.replace(/\s*[(（][^)）]*[)）]\s*$/, "");
export const toolKey = (k: string) => TOOLS.find((x) => x[3].toLowerCase() === k)?.[0];

export const HINT: Record<Tool, string> = {
  select: N_("Click a layer or a line of text to select it; drag to move it. Double-click text to type. Delete removes, Ctrl+D duplicates, arrows nudge."),
  hand: N_("Drag to move around. Pinch or Ctrl + scroll to zoom. Hold Space to do this with any tool."),
  area: N_("Drag over any part: a button, a word, a logo. Then move, copy, delete, recolour or replace it. Shift adds, Alt takes away."),
  lasso: N_("Draw round any part of the picture. Shift adds, Alt takes away."),
  wand: N_("Click a colour to select everything like it. Shift adds, Alt takes away."),
  pick: N_("Click a colour in the picture, like a button or a background, then choose its new colour."),
  text: N_("Click where the text should go and type. Click text in the picture to retype it."),
  callout: N_("Drag to draw a speech bubble, then write in it."),
  rect: N_("Drag to draw a rectangle. Shift keeps it square."), ellipse: N_("Drag to draw an ellipse. Shift keeps it round."),
  shape: N_("Drag to draw a polygon or a star."),
  arrow: N_("Drag from the tail to the point. Shift snaps to 45°."), line: N_("Drag to draw a line. Shift snaps to 45°."),
  step: N_("Click to place numbered steps: 1, 2, 3…"),
  pen: N_("Draw freely."), marker: N_("Drag over words to highlight them."), eraser: N_("Paint to make the picture see-through there."),
  heal: N_("Paint over a spot, a person or an object: it's filled from what's around it."),
  clone: N_("Alt-click (or use Set source) where to copy from, then paint where to copy to."),
  blur: N_("Drag over what to hide: faces, names, numbers."),
  sticker: N_("Choose a sticker, then click the picture to place it."),
  crop: N_("Drag the edges or corners, or choose a shape, then press Crop (Enter)."),
};

export const NAMES: Record<Layer["kind"], string> = {
  text: N_("Text"), rect: N_("Rectangle"), ellipse: N_("Ellipse"), polygon: N_("Polygon"), star: N_("Star"), bubble: N_("Callout"), arrow: N_("Arrow"), line: N_("Line"),
  pen: N_("Drawing"), blur: N_("Blur"), erase: N_("Removed area"), clone: N_("Clone"), step: N_("Step"), icon: N_("Sticker"), image: N_("Picture"), recolor: N_("Colour change"),
};
// A layer's name in the list: its own name, its words for a text.
export function nameOf(l: Layer, t: KitT): string {
  if (l.name) return l.name;
  if (l.kind === "text") return l.text.trim() || (l.cover ? t("Erased text") : t("Text"));
  if (l.kind === "step") return t("Step {n}", { n: l.n });
  if (l.kind === "image" && l.hole) return t("Part of the picture");
  if (l.kind === "erase" && l.fill === "clear") return t("See-through area");
  if (l.kind === "blur") return l.mode === "spot" ? t("Spotlight") : l.mode === "solid" ? t("Redaction") : l.mode === "pixel" ? t("Pixelated area") : t("Blur");
  if (l.kind === "pen") return l.brush === "highlighter" ? t("Highlight") : l.brush === "eraser" ? t("Erased stroke") : t("Drawing");
  if (l.kind === "icon" && l.emoji) return l.emoji;
  return t(NAMES[l.kind]);
}

// Tesseract's language codes; data is fetched on first use.
export const LANGS: [string, string][] = [["eng", N_("English")], ["hin", N_("Hindi")], ["spa", N_("Spanish")], ["fra", N_("French")], ["deu", N_("German")], ["por", N_("Portuguese")], ["ita", N_("Italian")], ["nld", N_("Dutch")], ["rus", N_("Russian")], ["ara", N_("Arabic")], ["ben", N_("Bengali")], ["tam", N_("Tamil")], ["tel", N_("Telugu")], ["mar", N_("Marathi")], ["chi_sim", N_("Chinese (simplified)")], ["jpn", N_("Japanese")], ["kor", N_("Korean")], ["tur", N_("Turkish")], ["pol", N_("Polish")], ["ind", N_("Indonesian")], ["vie", N_("Vietnamese")]];

// Line icons for stickers: [key, component].
export const ICONS: [string, LucideIcon][] = [
  ["star", Star], ["heart", Heart], ["check", Check], ["x", X], ["circle-check", CircleCheck], ["circle-x", CircleX], ["alert", TriangleAlert], ["circle-alert", CircleAlert],
  ["info", Info], ["help", CircleHelp], ["thumbs-up", ThumbsUp], ["thumbs-down", ThumbsDown], ["smile", Smile], ["flame", Flame], ["zap", Zap], ["sparkles", Sparkles],
  ["arrow-right", ArrowRight], ["arrow-left", ArrowLeft], ["arrow-up", ArrowUp], ["arrow-down", ArrowDown], ["pointer", MousePointer2], ["hand-pointer", Pointer], ["target", Target], ["search", Search],
  ["bell", Bell], ["bookmark", Bookmark], ["flag", Flag], ["lock", Lock], ["eye", Eye], ["settings", Settings], ["trash", Trash2], ["download", Download],
  ["mail", Mail], ["phone", Phone], ["map-pin", MapPin], ["calendar", Calendar], ["clock", Clock], ["camera", Camera], ["gift", Gift], ["crown", Crown],
  ["trophy", Trophy], ["lightbulb", Lightbulb], ["rocket", Rocket], ["ban", Ban], ["message", MessageCircle],
];
export const EMOJI = ["😀", "😂", "😍", "😎", "🤔", "😮", "😢", "😡", "👍", "👎", "👏", "🙌", "🔥", "✨", "⭐", "❤️", "💯", "✅", "❌", "⚠️", "💡", "🎉", "🚀", "👉", "👈", "👆", "👇", "📌", "🎯", "💬", "🏆", "📣"];

// A lucide icon's drawing (24 × 24 units), for the canvas.
export function nodeOf(I: LucideIcon): IconNode | undefined {
  const el = (I as unknown as { render?: (p: object, r: null) => { props?: { icon?: { node?: IconNode }; iconNode?: IconNode } } }).render?.({}, null);
  return el?.props?.icon?.node ?? el?.props?.iconNode;
}
