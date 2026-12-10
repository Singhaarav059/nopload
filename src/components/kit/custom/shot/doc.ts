// The Screenshot Editor's document: the original picture (an asset) and a stack of edit objects
// over it, immutable. Every change makes a new Doc that shares what didn't change, so a history
// of docs is cheap and undo/redo is exact. Bitmaps live in the asset table (assets.ts) and are
// never changed once made.

export type Pt = [number, number];
export type Rect = { x: number; y: number; w: number; h: number };

type Common = { id: string; hidden?: boolean };
// Pixels set on the picture itself: a rebuilt background under a moved or retyped part, or a
// recolour. Drawn before everything else, in order.
export type PatchO = Common & Rect & { kind: "patch"; asset: string; why: "fill" | "recolor" };
// A moved or copied part of the picture (soft-edged), or a picture added from a file.
export type ImageO = Common & Rect & { kind: "image"; asset: string; rot: number; flip: boolean; op: number; from: "lift" | "file" };
// Text. (x, y) is the left end of the first baseline; `w` > 0 wraps at that width. A retype has
// `orig` (the words as read) and `under` (the background under the old letters): while its
// words are the original's it draws nothing, so the picture is untouched.
export type TextO = Common & {
  kind: "text"; x: number; y: number; w: number; rot: number; text: string;
  font: string; family: string; size: number; weight: number; italic: boolean; under_line: boolean;
  color: string; align: "left" | "center" | "right"; ls: number; lh: number;
  bg: string; pad: number; radius: number; gamma: number;
  // Drawn the way pages draw big text (kerning and ligatures on: text-rendering optimizeLegibility).
  legible?: boolean;
  // The screen's pixel ratio the text was set at (text.ts): letters shaped at size ÷ dpr.
  dpr?: number;
  orig?: string; under?: Rect & { asset: string };
  // A retyped line that was centred (or set right) in its box or the picture: as its words or
  // size change, its middle ("c") or end ("e") stays put, so longer words don't run off to one
  // side (text.ts anchored). `w`: its width when last placed (a move just moves it). `max`: the
  // widest it may grow while typing (the room the old line had in its box or the picture).
  // `s`: the size it's set at while it fits (the matched size, or one chosen in the options).
  anc?: { k: "c" | "e"; w: number; max?: number; s?: number };
  // Set on a circle (a banner's curved name): the baseline's radius R (over 0, the centre below;
  // under 0, above) and the angle of the text's middle (radians, clockwise from straight up).
  // The text is laid out straight, its middle at (x + width/2, y), and bent round that point.
  arc?: { R: number; a: number };
};
export type BoxO = Common & Rect & { kind: "rect" | "ellipse"; rot: number; stroke: string; fill: string; sw: number; radius: number };
// `c`: a point the curve passes through (its middle), for a curved arrow or line.
export type LineO = Common & { kind: "line" | "arrow"; a: Pt; b: Pt; c: Pt | null; color: string; sw: number; head: "end" | "both"; dash: boolean };
export type PenO = Common & { kind: "pen" | "marker"; pts: Pt[]; color: string; sw: number };
export type StepO = Common & { kind: "step"; x: number; y: number; r: number; n: number; color: string };
export type BlurO = Common & Rect & { kind: "blur"; mode: "blur" | "pixel" | "redact"; amt: number; color: string };
export type SpotO = Common & Rect & { kind: "spot"; round: boolean; dim: number };
// A magnifier: a circle at (x, y) of radius r showing the picture round (sx, sy) enlarged.
export type LensO = Common & { kind: "lens"; x: number; y: number; r: number; zoom: number; sx: number; sy: number };
export type StickerO = Common & { kind: "sticker"; x: number; y: number; size: number; ch: string; rot: number };

export type Obj = PatchO | ImageO | TextO | BoxO | LineO | PenO | StepO | BlurO | SpotO | LensO | StickerO;
export type Kind = Obj["kind"];

// The look round the picture when saved (beautify): padding, a background in one hue, rounded
// corners and a shadow.
export type Frame = { on: boolean; pad: number; bg: string; radius: number; shadow: number };

// `protect`: the picture's own pixels where nothing may change them (alpha marks where), drawn over
// every change to the picture (patches, rebuilt backgrounds), under what's drawn on it.
export type Doc = { w: number; h: number; base: string; objects: Obj[]; crop: Rect | null; frame: Frame; protect?: Rect & { asset: string } };

let n = 0;
export const newId = () => `o${Date.now().toString(36)}${(n++).toString(36)}`;

export const newDoc = (base: string, w: number, h: number): Doc => ({
  w, h, base, objects: [], crop: null, frame: { on: false, pad: 64, bg: "sapphire", radius: 14, shadow: 40 },
});

export const find = (d: Doc, id: string | null) => (id ? d.objects.find((o) => o.id === id) ?? null : null);
export const put = (d: Doc, o: Obj): Doc => ({ ...d, objects: d.objects.map((x) => (x.id === o.id ? o : x)) });
export const add = (d: Doc, ...o: Obj[]): Doc => ({ ...d, objects: [...d.objects, ...o] });
export const remove = (d: Doc, id: string): Doc => ({ ...d, objects: d.objects.filter((o) => o.id !== id) });
export function restack(d: Doc, id: string, to: "front" | "back" | 1 | -1): Doc {
  const i = d.objects.findIndex((o) => o.id === id);
  if (i < 0) return d;
  const list = [...d.objects], [o] = list.splice(i, 1);
  const j = to === "front" ? list.length : to === "back" ? list.findIndex((x) => x.kind !== "patch") : Math.max(0, Math.min(list.length, i + to));
  list.splice(j < 0 ? list.length : j, 0, o);
  return { ...d, objects: list };
}

// Moves an object by (dx, dy).
export function shift(o: Obj, dx: number, dy: number): Obj {
  switch (o.kind) {
    case "line": case "arrow": return { ...o, a: [o.a[0] + dx, o.a[1] + dy], b: [o.b[0] + dx, o.b[1] + dy], c: o.c && [o.c[0] + dx, o.c[1] + dy] };
    case "pen": case "marker": return { ...o, pts: o.pts.map(([x, y]) => [x + dx, y + dy] as Pt) };
    case "lens": return { ...o, x: o.x + dx, y: o.y + dy };
    case "text": return { ...o, x: o.x + dx, y: o.y + dy };
    default: return { ...o, x: o.x + dx, y: o.y + dy } as Obj;
  }
}

// What saving needs to know: which assets a doc uses.
export const assetsOf = (d: Doc) => [d.base, ...(d.protect ? [d.protect.asset] : []), ...d.objects.flatMap((o) => (o.kind === "patch" || o.kind === "image" ? [o.asset] : o.kind === "text" && o.under ? [o.under.asset] : []))];
