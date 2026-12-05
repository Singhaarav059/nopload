// The image format picker every image tool shares, built from the format
// table (src/lib/formats.ts), with each format's own controls beside it.
import { type Opt, type OptNote, type Vals, sel, tog, nm, rg, own } from "./types";
import { squeezeLevel, roughTime, squeezeSeconds } from "./lib/squeeze-time";
import { km } from "./msg";
import { IMAGE_FORMATS, IMAGE_FORMAT_IDS, imageWritable, type ImageControl, type ImageFormatId } from "../formats";
import type { EncOpts } from "./lib/encoders";
import type { Fmt } from "./lib/img";

// Every format in the shared table (src/lib/formats.ts), and the choices each one takes.
// A format this browser can't write is shown disabled, with why (see Options in KitWorkspace).
const check = (v: string) => (v in IMAGE_FORMATS ? imageWritable(v as ImageFormatId) : true);
export const fmtOpt: Opt = { ...sel("fmt", "Save as", [["same", "Same as original"], ...IMAGE_FORMAT_IDS.map((f) => [f, IMAGE_FORMATS[f].label] as [string, string])]), check } as Opt;
const takes = (c: ImageControl) => IMAGE_FORMAT_IDS.filter((f) => IMAGE_FORMATS[f].controls.includes(c));
// The per-format controls, each shown only while the format option (`key`) is on a format
// that takes it; with `fixed`, just that format's. Quality and EXIF also apply to "Same as original".
export const fmtCheck = check;

// The squeeze level in words, and how long it will take on the pictures in hand
// (or on a 1080p one before any is added), before the run.
const levelNote: OptNote = (o, { files, pixels }) => {
  const lv = Math.max(0, Math.min(6, Math.round(+o.e_level || 0)));
  if (!lv) return squeezeLevel(0);
  const palette = +String(o.e_colors ?? 0) > 0, px = pixels || 1920 * 1080;
  const time = roughTime(squeezeSeconds(px, lv, palette));
  const when = pixels ? (files > 1 ? km("{time} for these {n} pictures", { time, n: files }) : km("{time} for this picture", { time })) : km("{time} for a 1080p picture", { time });
  const slow = lv >= 4 ? km("Level 2 takes {time} and saves nearly as much.", { time: roughTime(squeezeSeconds(px, 2, palette)) }) : "";
  return `${squeezeLevel(lv)} · ${when}.${slow ? ` ${slow}` : ""}`;
};

export function encControls(key = "fmt", fixed?: Fmt): Opt[] {
  const on = (c: ImageControl, same = false) => (fixed ? (fixed !== "same" && IMAGE_FORMATS[fixed]?.controls.includes(c) ? {} : null) : { when: { key, is: [...takes(c), ...(same ? ["same"] : [])] } });
  const g = { group: "Format" };
  const list: [ImageControl, Opt, boolean?][] = [
    ["quality", { ...rg("q", "Quality", 0.9, 0.1, 1, 0.01), help: "0.8–0.9 looks the same as the original at a fraction of the size." }, true],
    ["lossless", { ...tog("e_lossless", "Lossless (every pixel kept; bigger file)"), help: "Quality is ignored while this is on." }],
    ["progressive", { ...tog("e_prog", "Progressive (shows blurry first, then sharp)", true) }],
    ["subsample", { ...sel("e_sub", "Colour detail", [["auto", "Automatic (full at quality 0.9 and above)"], ["420", "Reduced (4:2:0, smaller)"], ["444", "Full (4:4:4, crisp coloured text and edges)"]]) }],
    ["speed", { ...rg("e_speed", "Encoding speed", 6, 0, 10, 1), help: "0 is the slowest and smallest; 10 the fastest." }],
    ["effort", { ...rg("e_effort", "Effort", 7, 1, 9, 1), help: "Higher is smaller and slower." }],
    ["colors", { ...own(sel("e_colors", "Colours", [["0", "All (true colour)"], ["256", "256"], ["128", "128"], ["64", "64"], ["32", "32"], ["16", "16"], ["8", "8"], ["2", "2"]], "0"), { kind: "number", min: 2, max: 256, default: "48" }), help: "Fewer colours make a much smaller file (a palette PNG). GIF always has 256 at most." }],
    ["dither", { ...tog("e_dither", "Dither (smooth gradients with fewer colours)", true) }],
    ["level", { ...rg("e_level", "Squeeze (oxipng)", 2, 0, 6, 1), help: "Makes the PNG smaller without changing a pixel. Level 2 gets nearly all of the saving; 5 and 6 take several times longer for under 1% more.", note: levelNote }],
    ["tiffZip", { ...tog("e_tiffz", "Compress (Deflate, lossless)", true) }],
    ["target", { ...nm("e_kb", "Target size (0 = off)", 0, 0, 1000000, 1, "KB"), help: "Lowers the quality, then the size, until each file fits." }],
    ["meta", { ...sel("e_meta", "Photo details (EXIF)", [["strip", "Remove (camera, date, location)"], ["keep", "Keep"]]), help: "Keeping them keeps the GPS location too, if the photo has one. The picture is always saved upright." }, true],
  ];
  return list.flatMap(([c, opt, same]) => { const w = on(c, same); return w ? [{ ...opt, ...g, ...w } as Opt] : []; });
}
// The choices above, as the encoder takes them.
export const encFrom = (o: Vals, source?: Blob): EncOpts => ({
  lossless: !!o.e_lossless, progressive: o.e_prog === undefined ? undefined : !!o.e_prog, subsample: o.e_sub === "444" || o.e_sub === "420" ? o.e_sub : undefined,
  speed: o.e_speed === undefined ? undefined : +o.e_speed, effort: o.e_effort === undefined ? undefined : +o.e_effort,
  colors: +(o.e_colors ?? 0) || undefined, dither: o.e_dither === undefined ? undefined : !!o.e_dither,
  level: o.e_level === undefined ? undefined : +o.e_level, tiffZip: o.e_tiffz === undefined ? undefined : !!o.e_tiffz,
  keepMeta: o.e_meta === "keep", source,
});

// A tool's own "Save as": every format in the table (the first one `first`), its per-format controls, and any `extra` choices.
export const imgFmt = (label: string, first: ImageFormatId, extra: [string, string][] = []): Opt[] => [
  { ...sel("fmt", label, [[first, IMAGE_FORMATS[first].label], ...IMAGE_FORMAT_IDS.filter((f) => f !== first).map((f) => [f, IMAGE_FORMATS[f].label] as [string, string]), ...extra]), check } as Opt,
  ...encControls("fmt"),
];
