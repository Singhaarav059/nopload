// Shapes shared by the editor's worker (parsing, writing) and its page (drawing, typing).
// Page space: PDF default user space of the page (points, y up), before /Rotate.

export type Mat = [number, number, number, number, number, number];
export type Pt = [number, number];
export type Quad = [Pt, Pt, Pt, Pt]; // bottom-left, bottom-right, top-right, top-left (in reading direction)

export type Color = { space: "g" | "rg" | "k" | "cs"; c: number[]; cs?: string; pattern?: string };
export type Align = "left" | "right" | "center" | "justify";

// A character's place on the page: its origin and advance along the baseline (page space).
export type CharBox = { u: string; x: number; w: number };

// One style of text (a run of characters that share it).
export type TextStyle = {
  font: string;       // font id (indirect ref "12 0" or inline:<name>)
  size: number;       // Tf size
  color: Color;
  stroke?: Color;
  mode: number;       // Tr
  tc: number; tw: number; tz: number; rise: number;
  bold?: boolean;     // a bold made by stroking (when no bold face exists)
};

export type Line = {
  origin: Pt;         // baseline start, page space
  chars: CharBox[];   // x along the line from origin, page units
  styles: number[];   // style index per char
  width: number;
};

export type Para = {
  id: string;
  stream: number;
  lines: Line[];
  styles: TextStyle[];
  text: string;       // lines joined with "\n" only where a line ends with a hard break; else " "
  dir: Pt;            // baseline direction (unit, page space)
  up: Pt;             // up direction (unit, page space)
  em: number;         // dominant font size in page units
  lineGap: number;    // baseline to baseline, page units
  align: Align;
  indent: number;     // first line's offset from the box's left edge, page units
  rest: number;       // the other lines' offset (a hanging list indent)
  k: number;          // page units per text-space unit along the baseline
  width: number;      // the box the text wraps in, page units
  left: number;       // the box's left edge as an offset along dir from lines[0].origin
  quad: Quad;
  ours?: boolean;     // written by this editor (its own layout is kept)
  list?: string;      // a list marker at the start ("•", "1.")
  rtl?: boolean;
  vertical?: boolean;
  invisible?: boolean;
};

export type ImageObj = { id: string; kind: "image" | "form"; stream: number; quad: Quad; w: number; h: number; inline?: boolean };
export type PathObj = { id: string; stream: number; quad: Quad; fill: Color | null; stroke: Color | null; lineWidth: number; closed: boolean };

export type FontInfo = {
  id: string;
  name: string;        // the PDF's name without subset prefix
  family: string;
  kind: string;        // TrueType, Type1, CFF, Type3, CID TrueType…
  embedded: boolean;
  subset: boolean;
  style: { serif: boolean; fixed: boolean; italic: boolean; bold: boolean };
  ascent: number; descent: number; capHeight: number; xHeight: number;
  problem: string | null;
};

// What the editor's page needs to lay text out exactly as the writer will: per character, the
// width (text space per unit size, before Tc/Tw/Tz) in the font itself, or in its stand-in.
export type FontMetrics = {
  id: string;
  widths: Record<string, number>;   // characters (or ligature strings) the font itself has
  standin: Record<string, number>;  // characters only the matched stand-in has (fitted widths)
  spaceW: number;                   // the font's space (or the gap the page used between words)
  synth: string;                    // characters made from the font's own letter + accent
  twSpace: boolean;                 // word spacing (Tw) applies to its space (one-byte codes)
  name: string;
  ligs?: Record<string, number>;    // ligatures only its GSUB makes (fi, fl…): their widths
  gpos?: boolean;                   // it positions glyphs itself (GPOS or kern): ask the worker
};

export type PageModel = {
  index: number;
  box: [number, number, number, number]; // the visible box (CropBox ∩ MediaBox)
  rotate: number;
  paras: Para[];
  images: ImageObj[];
  paths: PathObj[];
  fonts: FontInfo[];
  scan: boolean;          // a picture of a page, no real text: OCR to edit
  links: { quad: Quad; uri: string }[];
};

// ---- edits ----
export type RichChar = { u: string; s: number }; // a character and its style index
export type ParaLayout = { align: Align; width: number; lineGap: number; indent: number; rest: number };

export type Op =
  | { k: "text"; page: number; para: string; chars: RichChar[]; styles: TextStyle[]; layout: ParaLayout; move?: Pt; push?: { x0: number; x1: number; below: number; dy: number } }
  | { k: "addText"; page: number; at: Pt; chars: RichChar[]; styles: TextStyle[]; layout: ParaLayout; family?: string }
  | { k: "delete"; page: number; ids: string[] }
  | { k: "move"; page: number; id: string; m: Mat }        // page-space transform of an image, form or shape
  | { k: "restyle"; page: number; id: string; fill?: Color | null; stroke?: Color | null; lineWidth?: number }
  | { k: "replaceImage"; page: number; id: string; image: NewImage }
  | { k: "editImage"; page: number; id: string; image: NewImage }
  | { k: "addImage"; page: number; quad: Quad; image: NewImage }
  | { k: "addPath"; page: number; d: PathCmd[]; fill: Color | null; stroke: Color | null; lineWidth: number; opacity?: number }
  | { k: "addLink"; page: number; rect: [number, number, number, number]; uri: string }
  | { k: "erase"; page: number; rect: [number, number, number, number] }
  | { k: "stamp"; page: number; at: Pt; word: string; color: Color; size?: number }
  | { k: "note"; page: number; at: Pt; text: string }
  | { k: "shift"; page: number; x0: number; x1: number; below: number; dy: number }
  | { k: "scanLine"; page: number; box: [number, number, number, number]; patch: NewImage; text: string; size: number }
  | { k: "pages"; order: number[]; rotate: Record<number, number>; blank: number[] };

export type NewImage = { kind: "jpeg" | "png"; bytes: Uint8Array; w: number; h: number };
export type PathCmd = ["m" | "l", number, number] | ["c", number, number, number, number, number, number] | ["h"];
