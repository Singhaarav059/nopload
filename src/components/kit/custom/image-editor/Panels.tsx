"use client";

// The image editor's docked panels: Edit (what the chosen tool or layer needs), Adjust (light,
// colour, looks), Canvas (turn, flip, size, frame) and Layers. The workspace owns all the
// state; the panels only read `ed` and call what it offers.
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  Copy, CopyPlus, Crop, Eye, EyeOff, FlipHorizontal2, FlipVertical2, GripVertical, ImagePlus, Lock, RotateCcw, RotateCw, ScanText, Trash2, Unlock, X, Eraser, Droplets, Replace, Scissors, SquareDashedMousePointer, Undo2,
} from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { decode, draw, type Cv } from "@/lib/kit/lib/img";
import type { Box, Layer, TextL } from "@/lib/kit/lib/layers";
import type { Doc } from "@/lib/kit/lib/editdoc";
import { canvasSize, flipDoc, rotateDoc, scaleDoc, straightenDoc } from "@/lib/kit/lib/editdoc";
import { NO_ADJ, PRESETS, isPlain, type Adj } from "@/lib/kit/lib/filters";
import { BACKDROPS, SIZES, frameDoc, sizeDoc, type FrameKind } from "@/lib/kit/lib/frames";
import type { Area } from "@/lib/kit/lib/areas";
import type { Found } from "@/lib/kit/lib/textmatch";
import { useKitT, type KitT } from "../../words";
import { Act, ApplyNum, Choice, Colours, FileAct, Group, Num, Segs, Toggle } from "./Fields";
import { BLENDS, LayerProps } from "./LayerProps";
import { BG_SIZE, bgCached, type BgModel } from "./bg";
import { EMOJI, ICONS, LANGS, nameOf, type Tool } from "./tools";

export type Tab = "edit" | "adjust" | "canvas" | "layers";

// What the tools draw with.
export type Settings = {
  ink: string; width: number; brush: number; marker: number; heal: number; eraser: number; clone: number;
  blurMode: "pixel" | "blur" | "solid" | "spot"; shape: "polygon" | "star"; sides: number; fill: string;
  wandTol: number; contiguous: boolean; sticker: { key?: string; emoji?: string }; penBrush: "pen" | "marker"; label: string;
};

type Hist = { undo: string[]; redo: string[] };
type Pick = { from: string; to: string; tol: number; all: boolean };
type Ocr = { busy: boolean; msg: string; lang: string };

// The workspace's state and actions, as the panels (and the export dialog) see them.
export type Ed = {
  t: KitT; kit: KitTool; file: File; doc: Doc; W: number; H: number; unit: number; lineW: number; tool: Tool; layer: Layer | null; area: Area | null;
  found: Found[] | null; foundSel: Found | null; virt: TextL | null; ocr: Ocr; pick: Pick; set: Settings; cropBox: Box | null; cropRatio: number; hist: Hist;
  cloneSrc: [number, number] | null; settingSrc: boolean; phone: boolean;
  setSettings: Dispatch<SetStateAction<Settings>>; setOcr: Dispatch<SetStateAction<Ocr>>; setPick: Dispatch<SetStateAction<Pick>>; setArea: Dispatch<SetStateAction<Area | null>>;
  setTool: (id: Tool) => void; setRatio: (r: number) => void; setSettingSrc: (v: boolean) => void; setNote: (s: string) => void; setErr: (s: string) => void;
  commit: (n: Doc, key?: string, label?: string) => void;
  patch: (id: string, p: Partial<Layer>, key?: string) => void; setFont: (id: string, key: string) => Promise<void>; startEdit: (id: string) => void;
  remove: (id: string) => void; duplicate: (l: Layer) => void; reorder: (id: string, to: "up" | "down" | "top" | "bottom") => void; moveTo: (id: string, index: number) => void;
  select: (id: string) => void; materialize: (p: Partial<TextL>) => void; readText: () => Promise<void>; stopOcr: () => void; hideFound: () => void;
  liftArea: (copy: boolean) => void; eraseArea: (fill?: string) => void; replaceArea: (f: File, mode: "cover" | "contain") => Promise<void>;
  blurArea: (mode: "pixel" | "blur" | "solid" | "spot") => void; applyRecolor: () => void; cropToArea: () => void;
  replacePic: (l: Extract<Layer, { kind: "image" }>, f: File, feather: boolean) => Promise<void>; addPicture: (f?: File | null) => Promise<void>;
  whole: (f: (d: Doc) => Doc, label: string) => void; applyCrop: () => void; goTo: (i: number) => void; undo: () => void; redo: () => void;
  restore: (l: Layer) => void; areaMask: () => Cv | null;
  bg: { busy: boolean; msg: string; bar?: { pct: number; done: number; total: number; eta: number | null; download: boolean } }; removeBg: (m: BgModel) => void; stopBg: () => void; selectSubject: () => void;
};

const RATIOS: [number, string][] = [[0, "Free"], [1, "1 : 1"], [4 / 3, "4 : 3"], [3 / 2, "3 : 2"], [16 / 9, "16 : 9"], [3 / 4, "3 : 4"], [9 / 16, "9 : 16"]];

export function Side({ ed, tab, setTab, close }: { ed: Ed; tab: Tab; setTab: (t: Tab) => void; close?: () => void }) {
  const { t } = ed;
  const tabs: [Tab, string][] = [["edit", t("Edit")], ["adjust", t("Adjust")], ["canvas", t("Canvas")], ["layers", t("Layers")]];
  return (
    <div className="ied-sheet-ui grid content-start gap-3">
      <div className="flex items-center gap-1" role="tablist" aria-label={t("Settings")}>
        {tabs.map(([id, name]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`ied-tab ${tab === id ? "ied-on" : ""}`} onClick={() => setTab(id)}>{name}</button>
        ))}
        <span className="flex-1" />
        {close && <button type="button" className="ied-ib" aria-label={t("Close")} onClick={close}><X size={17} /></button>}
      </div>
      <div role="tabpanel" className="grid gap-4">
        {tab === "edit" && <EditPanel ed={ed} />}
        {tab === "adjust" && <AdjustPanel ed={ed} />}
        {tab === "canvas" && <CanvasPanel ed={ed} />}
        {tab === "layers" && <LayersPanel ed={ed} />}
      </div>
    </div>
  );
}

// ---------- Edit ----------

function EditPanel({ ed }: { ed: Ed }) {
  const { t, tool, set, layer, area, foundSel, virt } = ed;
  const setS = (p: Partial<Settings>) => ed.setSettings((s) => ({ ...s, ...p }));
  const drawing = ["rect", "ellipse", "shape", "callout", "arrow", "line", "pen", "marker", "step", "sticker", "text", "blur", "eraser", "heal", "clone"].includes(tool);

  if (tool === "crop") {
    return (
      <Group title={t("Crop")}>
        <Segs label={t("Shape")} value={String(ed.cropRatio)} set={(v) => ed.setRatio(+v)} options={RATIOS.map(([r, n]) => [String(r), <span key={n} className="px-1 text-[12px]">{r ? n : t(n)}</span>, r ? n : t(n)])} />
        <Act primary icon={<Crop size={15} />} label={t("Crop")} onClick={ed.applyCrop} title={t("Crop (Enter)")} />
        <Act label={t("Cancel")} onClick={() => ed.setTool("select")} />
      </Group>
    );
  }

  if (foundSel && virt) {
    return (
      <Group title={t("Text in the picture")}>
        <p className="text-[12.5px] text-muted">{t("Type to change the words. The old letters are filled from around them.")}</p>
        <LayerProps l={virt} api={{ unit: ed.unit, patch: (p) => ed.materialize(p as Partial<TextL>), setFont: () => undefined }} />
      </Group>
    );
  }

  if (layer) {
    const l = layer;
    return (
      <LayerProps l={l} api={{
        unit: ed.unit,
        patch: (p, key) => ed.patch(l.id, p, key),
        setFont: (key) => { void ed.setFont(l.id, key); },
        startEdit: l.kind === "text" ? () => ed.startEdit(l.id) : undefined,
        remove: () => ed.remove(l.id),
        duplicate: () => ed.duplicate(l),
        reorder: (to) => ed.reorder(l.id, to),
        restore: (l.kind === "text" && l.cover) || (l.kind === "image" && l.hole) || l.kind === "erase" ? () => ed.restore(l) : undefined,
        replacePic: l.kind === "image" ? (f, feather) => { void ed.replacePic(l, f, feather); } : undefined,
        flipPic: undefined,
      }} />
    );
  }

  if (area) return <AreaActions ed={ed} area={area} />;

  if (tool === "pick") {
    const p = ed.pick;
    return (
      <Group title={t("Replace a colour")}>
        <p className="text-[12.5px] text-muted">{p.from ? t("Choose the new colour, then press Replace.") : t("Click a colour in the picture.")}</p>
        {p.from && (
          <>
            <label className="flex items-center justify-between gap-2 text-[12.5px] font-medium text-muted">{t("Colour to change")}
              <input type="color" aria-label={t("Colour to change")} value={p.from} onChange={(e) => ed.setPick((x) => ({ ...x, from: e.target.value }))} className="ied-colour" />
            </label>
            <Colours value={p.to} set={(v) => ed.setPick((x) => ({ ...x, to: v }))} label={t("New colour")} />
            <Num label={t("Tolerance")} value={p.tol} min={0} max={100} set={(v) => ed.setPick((x) => ({ ...x, tol: v }))} />
            <Toggle label={t("Everywhere in the picture")} on={p.all} set={(v) => ed.setPick((x) => ({ ...x, all: v }))} />
            <Act primary label={t("Replace")} onClick={ed.applyRecolor} />
          </>
        )}
      </Group>
    );
  }

  if (tool === "wand") {
    return (
      <Group title={t("Select by colour (magic wand)")}>
        <Num label={t("Tolerance")} value={set.wandTol} min={0} max={100} set={(v) => setS({ wandTol: v })} />
        <Toggle label={t("Only touching pixels")} on={set.contiguous} set={(v) => setS({ contiguous: v })} />
      </Group>
    );
  }

  if (drawing) {
    return (
      <Group title={t("Drawing settings")}>
        <Colours value={set.ink} set={(v) => setS({ ink: v })} label={t("Colour")} />
        {["rect", "ellipse", "shape", "callout", "arrow", "line"].includes(tool) && <Num label={t("Line width")} value={ed.lineW} min={1} max={Math.max(40, ed.unit * 20)} set={(v) => setS({ width: v })} />}
        {["rect", "ellipse", "shape"].includes(tool) && <Colours value={set.fill} set={(v) => setS({ fill: v })} label={t("Fill")} none />}
        {tool === "shape" && (
          <>
            <Segs label={t("Shape")} value={set.shape} set={(v) => setS({ shape: v })} options={[["polygon", t("Polygon"), t("Polygon")], ["star", t("Star"), t("Star")]]} />
            <Num label={set.shape === "star" ? t("Points") : t("Sides")} value={set.sides} min={3} max={24} set={(v) => setS({ sides: v })} />
          </>
        )}
        {tool === "callout" && <label className="grid gap-1 text-[12.5px] font-medium text-muted">{t("Words")}<input className="field h-9 text-[14px]" value={set.label} placeholder={t("Look here")} onChange={(e) => setS({ label: e.target.value })} /></label>}
        {tool === "pen" && (
          <>
            <Num label={t("Width")} value={set.brush || ed.lineW} min={1} max={Math.max(120, ed.unit * 60)} set={(v) => setS({ brush: v })} />
            <Segs label={t("Brush")} value={set.penBrush} set={(v) => setS({ penBrush: v })} options={[["pen", t("Pen"), t("Pen")], ["marker", t("Marker"), t("Marker")]]} />
          </>
        )}
        {tool === "marker" && <Num label={t("Width")} value={set.marker || ed.lineW * 6} min={1} max={Math.max(200, ed.unit * 80)} set={(v) => setS({ marker: v })} />}
        {tool === "eraser" && <Num label={t("Width")} value={set.eraser || ed.unit * 16} min={1} max={Math.max(200, ed.unit * 80)} set={(v) => setS({ eraser: v })} />}
        {tool === "heal" && <Num label={t("Width")} value={set.heal || ed.unit * 16} min={1} max={Math.max(200, ed.unit * 80)} set={(v) => setS({ heal: v })} />}
        {tool === "clone" && (
          <>
            <Num label={t("Width")} value={set.clone || ed.unit * 14} min={1} max={Math.max(200, ed.unit * 60)} set={(v) => setS({ clone: v })} />
            <Act icon={<Copy size={15} />} label={ed.settingSrc ? t("Now click the picture") : ed.cloneSrc ? t("Set a new source") : t("Set source")} onClick={() => ed.setSettingSrc(true)} />
          </>
        )}
        {tool === "blur" && (
          <Choice label={t("Hide with")} value={set.blurMode} set={(v) => setS({ blurMode: v })} options={[["pixel", t("Pixels")], ["blur", t("Blur")], ["solid", t("Solid box (redact)")], ["spot", t("Spotlight (dim the rest)")]]} />
        )}
        {tool === "sticker" && (
          <>
            <div className="ied-stickers grid grid-cols-6 gap-1" role="group" aria-label={t("Stickers")}>
              {ICONS.map(([key, Icon]) => <button key={key} type="button" aria-label={key} aria-pressed={!set.sticker.emoji && set.sticker.key === key} className={`ied-seg ${!set.sticker.emoji && set.sticker.key === key ? "ied-on" : ""}`} onClick={() => setS({ sticker: { key } })}><Icon size={17} /></button>)}
            </div>
            <div className="ied-stickers grid grid-cols-6 gap-1" role="group" aria-label={t("Emoji")}>
              {EMOJI.map((e) => <button key={e} type="button" aria-label={e} aria-pressed={set.sticker.emoji === e} className={`ied-seg ${set.sticker.emoji === e ? "ied-on" : ""}`} onClick={() => setS({ sticker: { emoji: e } })}>{e}</button>)}
            </div>
          </>
        )}
      </Group>
    );
  }

  // Nothing chosen: what can be started.
  return (
    <div className="grid gap-4">
      <Group title={t("Text in the picture")}>
        <Choice label={t("Language of the text")} value={ed.ocr.lang} set={(v) => ed.setOcr((o) => ({ ...o, lang: v }))} options={LANGS.map(([v, n]) => [v, t(n)])} />
        <Act primary icon={<ScanText size={15} />} label={ed.ocr.busy ? t("Reading…") : t("Edit text in picture")} onClick={() => { void ed.readText(); }} disabled={ed.ocr.busy} />
        {ed.ocr.busy && <Act label={t("Stop")} onClick={ed.stopOcr} />}
        {!!ed.found?.length && !ed.ocr.busy && <Act label={t("Hide boxes")} onClick={ed.hideFound} />}
      </Group>
      <BackgroundGroup ed={ed} />
      <Group title={t("New layers")}>
        <FileAct icon={<ImagePlus size={15} />} label={t("Add a picture")} accept="image/*,.heic,.heif" pick={(f) => { void ed.addPicture(f); }} />
      </Group>
    </div>
  );
}

// What can be done with a chosen part of the picture.
function AreaActions({ ed, area }: { ed: Ed; area: Area }) {
  const { t } = ed;
  return (
    <div className="grid gap-4">
      <Group title={t("Part of the picture")}>
        <p className="tabular text-[12.5px] text-muted">{Math.round(area.box.w)} × {Math.round(area.box.h)} px</p>
        <Act icon={<CopyPlus size={15} />} label={t("Move it")} onClick={() => ed.liftArea(false)} title={t("Lift the part so it can be moved")} />
        <Act icon={<Copy size={15} />} label={t("Copy it")} onClick={() => ed.liftArea(true)} />
        <Act icon={<Eraser size={15} />} label={t("Remove it (fill from around)")} onClick={() => ed.eraseArea()} />
        <Act label={t("Make it see-through")} onClick={() => ed.eraseArea("clear")} />
        <Act icon={<Crop size={15} />} label={t("Crop to it")} onClick={ed.cropToArea} />
        <FileAct icon={<Replace size={15} />} label={t("Replace with a picture")} accept="image/*,.heic,.heif" pick={(f) => { void ed.replaceArea(f, "cover"); }} />
      </Group>
      <Group title={t("Hide it")}>
        <div className="grid grid-cols-2 gap-1.5">
          <Act icon={<Droplets size={15} />} label={t("Pixels")} onClick={() => ed.blurArea("pixel")} />
          <Act label={t("Blur")} onClick={() => ed.blurArea("blur")} />
          <Act label={t("Solid box")} onClick={() => ed.blurArea("solid")} />
          <Act label={t("Spotlight")} onClick={() => ed.blurArea("spot")} />
        </div>
      </Group>
      <Act label={t("Clear the selection")} onClick={() => ed.setArea(null)} />
    </div>
  );
}

// ---------- Adjust ----------

const ADJ: [keyof Adj, string, number, number][] = [
  ["b", "Brightness", -100, 100], ["c", "Contrast", -100, 100], ["s", "Saturation", -100, 100], ["exp", "Exposure", -100, 100], ["temp", "Warmth", -100, 100], ["tint", "Tint", -100, 100],
  ["hue", "Hue", -100, 100], ["vib", "Vibrance", -100, 100], ["hi", "Highlights", -100, 100], ["sh", "Shadows", -100, 100], ["sharp", "Sharpen", 0, 100], ["blur", "Blur", 0, 100],
  ["vig", "Vignette", 0, 100], ["gray", "Grey", 0, 100], ["sepia", "Sepia", 0, 100], ["fade", "Fade", 0, 100], ["grain", "Grain", 0, 100], ["invert", "Invert", 0, 100],
];

function AdjustPanel({ ed }: { ed: Ed }) {
  const { t, doc } = ed;
  const setAdj = (a: Adj, key: string) => ed.commit({ ...doc, adj: a }, key, t("Adjust"));
  return (
    <div className="grid gap-4">
      <Group title={t("Looks")}>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map(([key, name, p]) => <button key={key} type="button" className="ied-act !w-auto px-3" onClick={() => ed.commit({ ...doc, adj: { ...NO_ADJ, ...p } }, undefined, t(name))}>{t(name)}</button>)}
        </div>
      </Group>
      <Group title={t("Light and colour")} aside={!isPlain(doc.adj) ? <button type="button" className="ied-link" onClick={() => ed.commit({ ...doc, adj: { ...NO_ADJ } }, undefined, t("Reset adjustments"))}>{t("Reset")}</button> : undefined}>
        {ADJ.map(([k, name, min, max]) => <Num key={k} label={t(name)} value={doc.adj[k]} min={min} max={max} set={(v) => setAdj({ ...doc.adj, [k]: Math.max(min, Math.min(max, v)) }, `adj:${k}`)} />)}
      </Group>
    </div>
  );
}

// ---------- Canvas ----------

function CanvasPanel({ ed }: { ed: Ed }) {
  const { t } = ed;
  return (
    <div className="grid gap-4">
      <Group title={t("Turn and flip")}>
        <div className="flex flex-wrap gap-1">
          <button type="button" className="ied-seg" aria-label={t("Turn left")} title={t("Turn left")} onClick={() => ed.whole((d) => rotateDoc(d, -1), t("Turn left"))}><RotateCcw size={16} /></button>
          <button type="button" className="ied-seg" aria-label={t("Turn right")} title={t("Turn right")} onClick={() => ed.whole((d) => rotateDoc(d, 1), t("Turn right"))}><RotateCw size={16} /></button>
          <button type="button" className="ied-seg" aria-label={t("Mirror across")} title={t("Mirror across")} onClick={() => ed.whole((d) => flipDoc(d, true), t("Mirror"))}><FlipHorizontal2 size={16} /></button>
          <button type="button" className="ied-seg" aria-label={t("Mirror up and down")} title={t("Mirror up and down")} onClick={() => ed.whole((d) => flipDoc(d, false), t("Mirror"))}><FlipVertical2 size={16} /></button>
        </div>
        <ApplyNum label={t("Straighten")} neutral={0} min={-45} max={45} step={0.5} unit="°" apply={(v) => ed.whole((d) => straightenDoc(d, v), t("Straighten"))} />
      </Group>
      <SizeGroup key={`s${ed.W}x${ed.H}`} ed={ed} />
      <CanvasGroup key={`c${ed.W}x${ed.H}`} ed={ed} />
      <BackgroundGroup ed={ed} />
      <Group title={t("Social sizes")}>
        <Choice label={t("Fit the picture to")} value="" set={(v) => { const s = SIZES.find((x) => x[0] === v); if (s) ed.whole((d) => sizeDoc(d, s[2], s[3], "fit", "#ffffff"), t(s[1])); }} options={[["", t("Choose a size…")], ...SIZES.map(([k, n]): [string, string] => [k, t(n)])]} />
      </Group>
      <FrameGroup ed={ed} />
    </div>
  );
}

// Width and height that apply together (Enter or the button), never on each key.
function PxPair({ w, h, setW, setH, go }: { w: string; h: string; setW: (v: string) => void; setH: (v: string) => void; go: () => void }) {
  const t = useKitT();
  const key = (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); go(); } };
  return (
    <div className="grid grid-cols-2 gap-2">
      <label className="grid gap-1 text-[12.5px] font-medium text-muted">{t("Width")}<input type="number" min={1} className="field ied-mini h-8 px-2 text-[13.5px] tabular" value={w} onChange={(e) => setW(e.target.value)} onKeyDown={key} /></label>
      <label className="grid gap-1 text-[12.5px] font-medium text-muted">{t("Height")}<input type="number" min={1} className="field ied-mini h-8 px-2 text-[13.5px] tabular" value={h} onChange={(e) => setH(e.target.value)} onKeyDown={key} /></label>
    </div>
  );
}
const px = (v: string) => (Number.isFinite(+v) && +v >= 1 ? Math.min(20000, Math.round(+v)) : 0);

// Resize the picture (and everything on it).
function SizeGroup({ ed }: { ed: Ed }) {
  const { t, W, H } = ed;
  const [w, setW] = useState(String(W)), [h, setH] = useState(String(H)), [keep, setKeep] = useState(true);
  const go = (nw = px(w), nh = px(h)) => { if (nw && nh && (nw !== W || nh !== H)) ed.whole((d) => scaleDoc(d, nw, nh), t("Resize")); };
  const ready = !!px(w) && !!px(h) && (px(w) !== W || px(h) !== H);
  return (
    <Group title={t("Picture size")} aside={<span className="tabular text-[12px] font-normal text-muted">{W} × {H} px</span>}>
      <PxPair w={w} h={h} go={() => go()}
        setW={(v) => { setW(v); if (keep && px(v)) setH(String(Math.max(1, Math.round((px(v) * H) / W)))); }}
        setH={(v) => { setH(v); if (keep && px(v)) setW(String(Math.max(1, Math.round((px(v) * W) / H)))); }} />
      <Toggle label={t("Keep the shape")} on={keep} set={setKeep} />
      {ready && <button type="button" className="ied-act ied-primary" onClick={() => go()}>{t("Resize to {w} × {h}", { w: px(w), h: px(h) })}</button>}
      <ApplyNum label={t("Scale")} neutral={100} min={5} max={400} unit="%" apply={(v) => go(Math.max(1, Math.round((W * v) / 100)), Math.max(1, Math.round((H * v) / 100)))} />
    </Group>
  );
}

// Grow (or trim) the canvas round the picture, the picture placed by the anchor.
function CanvasGroup({ ed }: { ed: Ed }) {
  const { t, W, H } = ed;
  const [w, setW] = useState(String(W)), [h, setH] = useState(String(H)), [at, setAt] = useState(4), [fill, setFill] = useState("#ffffff");
  const nw = px(w), nh = px(h), changed = !!nw && !!nh && (nw !== W || nh !== H);
  const go = () => { if (changed) ed.whole((d) => canvasSize(d, nw, nh, (at % 3) / 2, Math.floor(at / 3) / 2, fill), t("Canvas size")); };
  const names = [t("Top left"), t("Top"), t("Top right"), t("Left"), t("Middle"), t("Right"), t("Bottom left"), t("Bottom"), t("Bottom right")];
  return (
    <Group title={t("Canvas size")}>
      <PxPair w={w} h={h} setW={setW} setH={setH} go={go} />
      <div className="flex flex-wrap gap-1">
        {([[0.1, "+10%"], [0.25, "+25%"]] as const).map(([k, n]) => <button key={n} type="button" className="ied-seg ied-seg-text" onClick={() => { setW(String(Math.round(W * (1 + k)))); setH(String(Math.round(H * (1 + k)))); }}>{n}</button>)}
        <button type="button" className="ied-seg ied-seg-text" onClick={() => { const s = Math.max(W, H); setW(String(s)); setH(String(s)); }}>{t("Square")}</button>
      </div>
      <div className="flex items-start gap-3">
        <div className="grid gap-1 text-[12.5px] font-medium text-muted">{t("Picture sits")}
          <div className="ied-anchor" role="radiogroup" aria-label={t("Picture sits")}>
            {names.map((n, i) => <button key={i} type="button" role="radio" aria-checked={at === i} aria-label={n} title={n} className={at === i ? "ied-on" : ""} onClick={() => setAt(i)} />)}
          </div>
        </div>
        <div className="min-w-0 flex-1"><Colours value={fill} set={setFill} label={t("New space")} none /></div>
      </div>
      <button type="button" className="ied-act ied-primary" disabled={!changed} onClick={go}>{t("Apply canvas size")}</button>
    </Group>
  );
}

// The subject cut out on this device; behind it: nothing, a colour, the photo blurred or another picture.
function BackgroundGroup({ ed }: { ed: Ed }) {
  const { t, doc } = ed;
  const cut = doc.cut;
  const [model, setModel] = useState<BgModel>("birefnet");
  const [cached, setCached] = useState<boolean | null>(null);
  useEffect(() => { let live = true; void bgCached(model).then((c) => { if (live) setCached(c); }); return () => { live = false; }; }, [model, ed.bg.busy]);
  const setCut = (p: Partial<NonNullable<Doc["cut"]>>, key?: string, label = t("Background")) => { if (cut) ed.commit({ ...doc, cut: { ...cut, ...p } }, key, label); };
  if (!cut) {
    return (
      <Group title={t("Background")}>
        <Choice label={t("Subject")} value={model} set={(v) => setModel(v as BgModel)} options={[["birefnet", t("Anything: people, products, animals")], ["modnet", t("People only, faster")]]} />
        <p className="ied-help">{cached ? t("The model is on this device, so this works offline.") : t("The model ({size}) downloads once, only when you press the button, and stays on this device. The picture never leaves it.", { size: BG_SIZE[model] })}</p>
        {ed.bg.busy
          ? <>
            <p className="ied-help" role="status">{ed.bg.msg}</p>
            {ed.bg.bar && (
              <div className="grid gap-1">
                <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={ed.bg.bar.pct}><div className="h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${ed.bg.bar.pct}%` }} /></div>
                <div className="flex justify-between text-[12px] tabular-nums text-muted">
                  <span>{ed.bg.bar.download ? `${(ed.bg.bar.done / 1e6).toFixed(0)} / ${(ed.bg.bar.total / 1e6).toFixed(0)} MB` : `${ed.bg.bar.pct}%`}</span>
                  <span>{ed.bg.bar.eta !== null ? `≈ ${Math.floor(ed.bg.bar.eta / 60)}:${String(Math.round(ed.bg.bar.eta % 60)).padStart(2, "0")}` : ""}</span>
                </div>
              </div>
            )}
            <Act label={t("Stop")} onClick={ed.stopBg} />
          </>
          : <Act primary icon={<Scissors size={15} />} label={cached ? t("Remove background") : t("Download ({size}) and remove", { size: BG_SIZE[model] })} onClick={() => ed.removeBg(model)} />}
      </Group>
    );
  }
  return (
    <Group title={t("Background")}>
      <Segs label={t("Behind the subject")} value={cut.mode} set={(v) => setCut({ mode: v })} wide options={[["clear", t("None"), t("See-through")], ["color", t("Colour"), t("A colour")], ["blur", t("Blur"), t("The photo, blurred")], ["image", t("Picture"), t("Another picture")]]} />
      {cut.mode === "color" && <Colours value={cut.color} set={(v) => setCut({ color: v }, "cut:color")} label={t("Colour")} />}
      {cut.mode === "blur" && <Num label={t("Blur")} value={cut.blur} min={2} max={80} unit="px" set={(v) => setCut({ blur: v }, "cut:blur")} />}
      {cut.mode === "image" && <FileAct icon={<ImagePlus size={15} />} label={cut.img ? t("Choose another picture") : t("Choose a picture")} accept="image/*,.heic,.heif" pick={(f) => { void decode(f).then((b) => { const img = draw(b); b.close?.(); setCut({ img }, undefined, t("Background picture")); }).catch((e) => ed.setErr((e as Error).message)); }} />}
      <Act icon={<SquareDashedMousePointer size={15} />} label={t("Select the subject")} onClick={ed.selectSubject} title={t("To move, copy or recolour it")} />
      <Act icon={<Undo2 size={15} />} label={t("Put the background back")} onClick={() => ed.commit({ ...doc, cut: undefined }, undefined, t("Background back"))} />
    </Group>
  );
}

function FrameGroup({ ed }: { ed: Ed }) {
  const { t, unit } = ed;
  const frames: [FrameKind, string][] = [["browser", t("Browser window")], ["browser-dark", t("Dark browser window")], ["phone", t("Phone")], ["window", t("Window")], ["shadow", t("Shadow only")]];
  return (
    <Group title={t("Frame")}>
      <div className="grid gap-1.5">
        {frames.map(([kind, name]) => (
          <div key={kind} className="flex flex-wrap items-center gap-1">
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">{name}</span>
            {BACKDROPS.map(([key, stops]) => (
              <button key={key} type="button" aria-label={`${name}: ${key}`} title={key} className="ie-swatch" style={{ background: stops.length ? `linear-gradient(135deg, ${stops.join(",")})` : "transparent" }}
                onClick={() => ed.whole((d) => frameDoc(d, kind, Math.round(unit * 40), stops, Math.round(unit * 10)), t("Frame"))} />
            ))}
          </div>
        ))}
      </div>
    </Group>
  );
}

// ---------- Layers ----------

// Top first, as they are stacked. Drag the grip (or press its arrow keys) to change the order.
function LayersPanel({ ed }: { ed: Ed }) {
  const { t, doc, layer } = ed;
  const list = [...doc.layers].reverse(), n = list.length;
  const ul = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ id: string; from: number; slot: number } | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  // How many of the other rows lie above the pointer: the place the dragged one goes.
  const slotAt = (id: string, y: number) => {
    const rows = [...(ul.current?.querySelectorAll<HTMLElement>("li[data-id]") ?? [])].filter((r) => r.dataset.id !== id);
    return rows.filter((r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2 < y; }).length;
  };
  const end = () => {
    if (drag && drag.slot !== drag.from) ed.moveTo(drag.id, n - 1 - drag.slot);
    setDrag(null);
  };
  // Where it would land: a line over the row it goes before (or under the last).
  const moving = drag && drag.slot !== drag.from;
  const rest = drag ? list.filter((l) => l.id !== drag.id) : [];
  const before = moving ? rest[drag.slot]?.id ?? null : null, after = moving && drag.slot >= rest.length ? rest[rest.length - 1]?.id ?? null : null;
  return (
    <div className="grid gap-2">
      {!n && <p className="ied-help">{t("Nothing added yet. Pick a tool and draw on the picture.")}</p>}
      <ul ref={ul} className="ied-layers" aria-label={t("Layers")}>
        {list.map((l, i) => {
          const on = layer?.id === l.id, mix = l.kind !== "erase" && l.kind !== "recolor" && l.kind !== "clone";
          return (
            <li key={l.id} data-id={l.id} className={`ied-row ${on ? "ied-on" : ""} ${drag?.id === l.id ? "ied-dragging" : ""} ${before === l.id ? "ied-drop-before" : ""} ${after === l.id ? "ied-drop-after" : ""} ${l.hidden ? "ied-off" : ""}`}>
              <div className="ied-row-main">
                <button type="button" className="ied-grip" aria-label={t("Move {name} up or down", { name: nameOf(l, t) })} title={t("Drag to change the order")}
                  onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ id: l.id, from: i, slot: i }); }}
                  onPointerMove={(e) => { if (drag?.id === l.id) { const slot = slotAt(l.id, e.clientY); if (slot !== drag.slot) setDrag({ ...drag, slot }); } }}
                  onPointerUp={end} onPointerCancel={() => setDrag(null)}
                  onKeyDown={(e) => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); ed.reorder(l.id, e.key === "ArrowUp" ? "up" : "down"); } }}><GripVertical size={14} /></button>
                {naming === l.id
                  ? <input autoFocus className="field ied-mini h-7 min-w-0 flex-1 px-1.5 text-[13px]" defaultValue={nameOf(l, t)} aria-label={t("Layer name")}
                      onBlur={(e) => { const v = e.target.value.trim(); if (v !== nameOf(l, t)) ed.patch(l.id, { name: v || undefined }); setNaming(null); }}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setNaming(null); }} />
                  : <button type="button" className="ied-name" aria-pressed={on} onClick={() => ed.select(l.id)} onDoubleClick={() => setNaming(l.id)} title={t("Double-click to rename")}>{nameOf(l, t)}</button>}
                <button type="button" className="ied-ib ied-ib-sm" aria-label={l.hidden ? t("Show") : t("Hide")} title={l.hidden ? t("Show") : t("Hide")} aria-pressed={!!l.hidden} onClick={() => ed.patch(l.id, { hidden: !l.hidden })}>{l.hidden ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                <button type="button" className="ied-ib ied-ib-sm" aria-label={l.locked ? t("Unlock") : t("Lock")} title={l.locked ? t("Unlock") : t("Lock")} aria-pressed={!!l.locked} onClick={() => ed.patch(l.id, { locked: !l.locked })}>{l.locked ? <Lock size={14} /> : <Unlock size={14} />}</button>
                <button type="button" className="ied-ib ied-ib-sm" aria-label={t("Delete")} title={t("Delete")} onClick={() => ed.remove(l.id)}><Trash2 size={14} /></button>
              </div>
              {on && mix && (
                <div className="ied-row-more">
                  <Num label={t("Opacity")} value={l.op} min={0} max={100} unit="%" set={(v) => ed.patch(l.id, { op: Math.min(100, v) }, `${l.id}:op`)} />
                  {l.kind !== "blur" && <Choice label={t("Blend")} value={l.blend ?? "source-over"} set={(v) => ed.patch(l.id, { blend: v as typeof l.blend })} options={BLENDS.map(([v, nm]) => [v, t(nm)])} />}
                </div>
              )}
            </li>
          );
        })}
        <li className="ied-row ied-base">
          <div className="ied-row-main"><span className="ied-grip" aria-hidden><Lock size={12} /></span><span className="ied-name">{doc.cut ? t("Picture (background removed)") : t("Picture")}</span><span className="tabular pe-2 text-[12px] text-muted">{ed.W} × {ed.H}</span></div>
        </li>
      </ul>
      {n > 1 && <p className="ied-help">{t("Drag a layer by its grip to change the order. Double-click a name to rename it.")}</p>}
    </div>
  );
}
