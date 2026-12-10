"use client";

// The options at the side: for what's chosen (a drawn object, a part of the picture, a box), else
// for the tool in hand, then the whole picture (turn, flip, size, crop, beautify, text language).
// Changing an option never moves anything on the screen.
import { useState } from "react";
import {
  AlignCenter, AlignLeft, AlignRight, Bold, BringToFront, Copy, CopyPlus, FlipHorizontal2, FlipVertical2, ImagePlus, Italic, Languages, PaintBucket, ScanText, Shield, ShieldOff, RotateCcw, RotateCw, SendToBack, Trash2, Type, Underline,
} from "lucide-react";
import type { Elem } from "@/lib/kit/lib/shot-vision";
import { MORE_FONTS } from "@/lib/kit/lib/editfonts";
import type { KitT } from "../../words";
import { N_ } from "../../words";
import { add, newId, remove, restack, shift, type Doc, type Obj, type Rect } from "./doc";
import { flipDoc, resizeDoc, turnDoc } from "./ops";
import type { Reading } from "./Editor";
import type { Sel, Style } from "./Stage";
import { EMOJI, SWATCHES, type Tool } from "./tools";

type Ed = {
  t: KitT; doc: Doc; sel: Sel; selected: Obj | null; selEl: Elem | null; tool: Tool; style: Style; setStyle: (s: Partial<Style>) => void;
  recolor: { to: string; tol: number; all: boolean }; setRecolor: (r: Partial<{ to: string; tol: number; all: boolean }>) => void;
  change: (o: Obj, label?: string) => void; commit: (d: Doc, label: string) => void; select: (s: Sel) => void; partDo: (w: "delete" | "copy" | "dup" | "cut") => Promise<void>;
  replaceWith: (f: File) => Promise<void>;
  translate: (to: string, server: boolean) => Promise<"ok" | "none" | "server" | "unable">; typeOver: () => void; readHere: () => void; protect: () => void; clearProtect: () => void;
  retype: (el: Elem) => void; recolorEl: (el: Elem) => void; reading: Reading; readText: (lang: string) => Promise<void>; swapDoc: (d: Doc, label: string) => void;
  cropBox: Rect | null; setCrop: (r: Rect) => void; applyCrop: () => void; setTool: (t: Tool) => void; addPicture: (f: File) => Promise<void>; elems: Elem[]; editing: string | null;
};

const KIND: Record<Obj["kind"], string> = {
  patch: N_("Change to the picture"), image: N_("Picture"), text: N_("Text"), rect: N_("Rectangle"), ellipse: N_("Ellipse"), line: N_("Line"), arrow: N_("Arrow"),
  pen: N_("Drawing"), marker: N_("Highlight"), step: N_("Step"), blur: N_("Blur"), spot: N_("Spotlight"), lens: N_("Magnifier"), sticker: N_("Emoji"),
};
const PART: Record<Elem["kind"], string> = { text: N_("Line of text"), box: N_("Box or button"), icon: N_("Icon or picture") };
const LANGS: [string, string][] = [["eng", N_("English")], ["hin", N_("Hindi")], ["spa", N_("Spanish")], ["fra", N_("French")], ["deu", N_("German")], ["por", N_("Portuguese")], ["ita", N_("Italian")], ["rus", N_("Russian")], ["jpn", N_("Japanese")], ["chi_sim", N_("Chinese (simplified)")], ["kor", N_("Korean")], ["ara", N_("Arabic")]];
const FRAMES = ["sapphire", "arctic", "amethyst", "coral", "gold", "steel"];
const FRAME_CSS: Record<string, string> = { sapphire: "#1746A2, #7DB2FF", arctic: "#104E6F, #A9E4F7", amethyst: "#4B1E7A, #D6B6F5", coral: "#A52E36, #FFB29D", gold: "#A66B2E, #F2D7A4", steel: "#1E2B3C, #B4C3D6" };

function Colours({ t, value, set, label, none }: { t: KitT; value: string; set: (c: string) => void; label: string; none?: boolean }) {
  return (
    <div className="shot-row" role="group" aria-label={label}>
      <span className="shot-lab">{label}</span>
      <div className="shot-sw">
        {none && <button type="button" className="shot-swatch shot-none" aria-label={t("None")} aria-pressed={!value} onClick={() => set("")} />}
        {SWATCHES.map((c) => <button key={c} type="button" className="shot-swatch" style={{ background: c }} aria-label={c} aria-pressed={value.toLowerCase() === c} onClick={() => set(c)} />)}
        <label className="shot-swatch shot-any" title={t("Any colour")}><input type="color" aria-label={`${label}: ${t("any colour")}`} value={value || "#000000"} onChange={(e) => set(e.target.value)} /></label>
      </div>
    </div>
  );
}
function Slider({ label, value, set, min, max, step = 1, unit = "" }: { label: string; value: number; set: (v: number) => void; min: number; max: number; step?: number; unit?: string }) {
  return (
    <label className="shot-row shot-slider">
      <span className="shot-lab">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(+e.target.value)} aria-label={label} />
      <span className="shot-val tabular">{Math.round(value * 10) / 10}{unit}</span>
    </label>
  );
}
function Seg<T extends string>({ label, value, set, opts }: { label: string; value: T; set: (v: T) => void; opts: [T, React.ReactNode, string][] }) {
  return (
    <div className="shot-row" role="group" aria-label={label}>
      <span className="shot-lab">{label}</span>
      <div className="shot-seg">{opts.map(([v, n, a]) => <button key={v} type="button" aria-pressed={value === v} aria-label={a} title={a} onClick={() => set(v)}>{n}</button>)}</div>
    </div>
  );
}
// Replace with a picture file (a part of the picture, a chosen area, or a picture added).
const ReplaceAct = ({ ed }: { ed: Ed }) => (
  <label className="shot-act shot-file"><ImagePlus size={16} /><span>{ed.t("Replace with a picture")}</span><input type="file" accept="image/*" className="sr-only" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) void ed.replaceWith(x); }} /></label>
);
const Act = ({ icon, label, on, danger }: { icon: React.ReactNode; label: string; on: () => void; danger?: boolean }) => (
  <button type="button" className="shot-act" data-danger={danger ? "1" : undefined} onClick={on}>{icon}<span>{label}</span></button>
);

export function Panel({ ed }: { ed: Ed }) {
  const { t, selected: o, selEl, sel, tool } = ed;
  return (
    <div className="shot-panel">
      {o ? <ObjPanel ed={ed} o={o} /> : selEl ? <PartPanel ed={ed} el={selEl} /> : sel?.k === "area" ? (
        <section className="shot-sec">
          <h3 className="shot-h">{t("Selected part")}</h3>
          <p className="shot-tip">{t("Drag it to move it; Alt-drag leaves a copy. Only what stands out from the background moves.")}</p>
          <div className="shot-acts">
            <ReplaceAct ed={ed} />
            <Act icon={<ScanText size={16} />} label={t("Read text here")} on={() => ed.readHere()} />
            <Act icon={<Type size={16} />} label={t("Type over it")} on={() => ed.typeOver()} />
            <Act icon={<Shield size={16} />} label={t("Protect this area")} on={() => ed.protect()} />
            <Act icon={<CopyPlus size={16} />} label={t("Duplicate")} on={() => void ed.partDo("dup")} />
            <Act icon={<Copy size={16} />} label={t("Copy")} on={() => void ed.partDo("copy")} />
            <Act icon={<Trash2 size={16} />} label={t("Delete")} on={() => void ed.partDo("delete")} danger />
          </div>
        </section>
      ) : tool === "crop" ? <CropPanel ed={ed} /> : <ToolPanel ed={ed} />}
      {!o && !selEl && !sel && tool !== "crop" && <DocPanel ed={ed} />}
    </div>
  );
}

function PartPanel({ ed, el }: { ed: Ed; el: Elem }) {
  const { t } = ed;
  const parent = el.parent ? ed.elems.find((e) => e.id === el.parent) : null;
  return (
    <section className="shot-sec">
      <h3 className="shot-h">{t(PART[el.kind])}</h3>
      <p className="shot-tip">{el.kind === "text" ? t("Click or press Enter to retype it. Drag to move it; Alt-drag leaves a copy.") : t("Drag to move it; Alt-drag leaves a copy. The background behind it is rebuilt.")}</p>
      <div className="shot-acts">
        {el.kind === "text" ? <Act icon={<Type size={16} />} label={t("Retype")} on={() => ed.retype(el)} /> : <ReplaceAct ed={ed} />}
        <Act icon={<CopyPlus size={16} />} label={t("Duplicate")} on={() => void ed.partDo("dup")} />
        <Act icon={<Copy size={16} />} label={t("Copy")} on={() => void ed.partDo("copy")} />
        <Act icon={<Trash2 size={16} />} label={t("Delete")} on={() => void ed.partDo("delete")} danger />
        {parent && <Act icon={<BringToFront size={16} />} label={t("Select the box around it")} on={() => ed.select({ k: "el", id: parent.id })} />}
      </div>
      {el.kind === "box" && (
        <>
          <h3 className="shot-h">{t("Recolour")}</h3>
          <Colours t={t} label={t("New colour")} value={ed.recolor.to} set={(c) => ed.setRecolor({ to: c })} />
          <Act icon={<PaintBucket size={16} />} label={t("Recolour this box")} on={() => ed.recolorEl(el)} />
        </>
      )}
    </section>
  );
}

function ObjPanel({ ed, o }: { ed: Ed; o: Obj }) {
  const { t, doc } = ed;
  const ch = (p: Partial<Obj>) => ed.change({ ...o, ...p } as Obj);
  const fonts: [string, string][] = MORE_FONTS.map(([k, n]) => [k, n]);
  return (
    <section className="shot-sec">
      <h3 className="shot-h">{t(KIND[o.kind])}{o.kind === "text" && o.orig !== undefined ? <span className="shot-badge">{t("matched")}</span> : null}</h3>
      {o.kind === "text" && (
        <>
          <label className="shot-row"><span className="shot-lab">{t("Font")}</span>
            <select className="shot-in" value={o.font} onChange={(e) => { const f = MORE_FONTS.find((x) => x[0] === e.target.value); if (f) ch({ font: f[0], family: f[2].startsWith("var:") ? `${getComputedStyle(document.body).getPropertyValue(f[2].slice(4)).trim() || "system-ui"}, system-ui, sans-serif` : f[2] }); }}>
              {!fonts.some(([k]) => k === o.font) && <option value={o.font}>{o.family.split(",")[0]}</option>}
              {fonts.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
          </label>
          <Slider label={t("Size")} value={o.size} min={6} max={200} step={0.5} set={(v) => ch({ size: v })} unit=" px" />
          <div className="shot-row" role="group" aria-label={t("Style")}>
            <span className="shot-lab">{t("Style")}</span>
            <div className="shot-seg">
              <button type="button" aria-label={t("Bold")} title={t("Bold")} aria-pressed={o.weight >= 600} onClick={() => ch({ weight: o.weight >= 600 ? 400 : 700 })}><Bold size={15} /></button>
              <button type="button" aria-label={t("Italic")} title={t("Italic")} aria-pressed={o.italic} onClick={() => ch({ italic: !o.italic })}><Italic size={15} /></button>
              <button type="button" aria-label={t("Underline")} title={t("Underline")} aria-pressed={o.under_line} onClick={() => ch({ under_line: !o.under_line })}><Underline size={15} /></button>
            </div>
          </div>
          <Slider label={t("Weight")} value={o.weight} min={100} max={900} step={100} set={(v) => ch({ weight: v })} />
          <Colours t={t} label={t("Colour")} value={o.color} set={(c) => ch({ color: c })} />
          <Seg label={t("Align")} value={o.align} set={(v) => ch({ align: v })} opts={[["left", <AlignLeft key="l" size={15} />, t("Left")], ["center", <AlignCenter key="c" size={15} />, t("Centre")], ["right", <AlignRight key="r" size={15} />, t("Right")]]} />
          <Slider label={t("Letter spacing")} value={o.ls} min={-5} max={20} step={0.1} set={(v) => ch({ ls: v })} unit=" px" />
          <Colours t={t} label={t("Background")} value={o.bg} set={(c) => ch({ bg: c, pad: c && !o.pad ? Math.round(o.size * 0.35) : o.pad })} none />
          {o.bg && <Slider label={t("Rounding")} value={o.radius} min={0} max={60} set={(v) => ch({ radius: v })} />}
          {o.orig !== undefined && <p className="shot-tip">{t("Font, size, weight, spacing, colour and position were matched to the original line.")}</p>}
        </>
      )}
      {(o.kind === "rect" || o.kind === "ellipse") && (
        <>
          <Colours t={t} label={t("Outline")} value={o.stroke} set={(c) => ch({ stroke: c })} />
          <Slider label={t("Thickness")} value={o.sw} min={0} max={40} set={(v) => ch({ sw: v })} />
          <Colours t={t} label={t("Fill")} value={o.fill} set={(c) => ch({ fill: c })} none />
          {o.kind === "rect" && <Slider label={t("Rounding")} value={o.radius} min={0} max={80} set={(v) => ch({ radius: v })} />}
        </>
      )}
      {(o.kind === "arrow" || o.kind === "line") && (
        <>
          <Colours t={t} label={t("Colour")} value={o.color} set={(c) => ch({ color: c })} />
          <Slider label={t("Thickness")} value={o.sw} min={1} max={40} set={(v) => ch({ sw: v })} />
          {o.kind === "arrow" && <Seg label={t("Heads")} value={o.head} set={(v) => ch({ head: v })} opts={[["end", "→", t("One end")], ["both", "↔", t("Both ends")]]} />}
          <Seg label={t("Shape")} value={o.c ? "curve" : "straight"} set={(v) => ch({ c: v === "curve" ? [(o.a[0] + o.b[0]) / 2 - (o.b[1] - o.a[1]) * 0.2, (o.a[1] + o.b[1]) / 2 + (o.b[0] - o.a[0]) * 0.2] : null })} opts={[["straight", t("Straight"), t("Straight")], ["curve", t("Curved"), t("Curved")]]} />
          <Seg label={t("Line")} value={o.dash ? "dash" : "solid"} set={(v) => ch({ dash: v === "dash" })} opts={[["solid", t("Solid"), t("Solid")], ["dash", t("Dashed"), t("Dashed")]]} />
        </>
      )}
      {(o.kind === "pen" || o.kind === "marker") && (
        <>
          <Colours t={t} label={t("Colour")} value={o.color} set={(c) => ch({ color: c })} />
          <Slider label={t("Thickness")} value={o.sw} min={1} max={80} set={(v) => ch({ sw: v })} />
        </>
      )}
      {o.kind === "step" && (
        <>
          <Colours t={t} label={t("Colour")} value={o.color} set={(c) => ch({ color: c })} />
          <Slider label={t("Size")} value={o.r} min={8} max={80} set={(v) => ch({ r: v })} />
          <Slider label={t("Number")} value={o.n} min={1} max={99} set={(v) => ch({ n: v })} />
        </>
      )}
      {o.kind === "blur" && (
        <>
          <Seg label={t("Hide with")} value={o.mode} set={(v) => ch({ mode: v })} opts={[["pixel", t("Pixels"), t("Pixels")], ["blur", t("Blur"), t("Blur")], ["redact", t("Solid"), t("Solid")]]} />
          {o.mode !== "redact" ? <Slider label={t("Strength")} value={o.amt} min={2} max={40} set={(v) => ch({ amt: v })} /> : <Colours t={t} label={t("Colour")} value={o.color} set={(c) => ch({ color: c })} />}
        </>
      )}
      {o.kind === "spot" && (
        <>
          <Slider label={t("Dim the rest")} value={o.dim} min={10} max={90} set={(v) => ch({ dim: v })} unit="%" />
          <Seg label={t("Shape")} value={o.round ? "round" : "box"} set={(v) => ch({ round: v === "round" })} opts={[["box", t("Box"), t("Box")], ["round", t("Round"), t("Round")]]} />
        </>
      )}
      {o.kind === "lens" && (
        <>
          <Slider label={t("Enlarge")} value={o.zoom} min={1.25} max={6} step={0.25} set={(v) => ch({ zoom: v })} unit="×" />
          <Slider label={t("Size")} value={o.r} min={16} max={400} set={(v) => ch({ r: v })} />
          <p className="shot-tip">{t("Drag the small circle to choose what it enlarges.")}</p>
        </>
      )}
      {o.kind === "sticker" && (
        <div className="shot-emoji" role="group" aria-label={t("Emoji")}>{EMOJI.map((e) => <button key={e} type="button" aria-pressed={o.ch === e} onClick={() => ch({ ch: e })}>{e}</button>)}</div>
      )}
      {o.kind === "image" && <Slider label={t("Opacity")} value={o.op} min={5} max={100} set={(v) => ch({ op: v })} unit="%" />}
      {"rot" in o && o.kind !== "sticker" && <Slider label={t("Turn")} value={o.rot} min={0} max={359} set={(v) => ch({ rot: v })} unit="°" />}
      <div className="shot-acts">
        {o.kind === "image" && <ReplaceAct ed={ed} />}
        <Act icon={<BringToFront size={16} />} label={t("To front")} on={() => ed.commit(restack(doc, o.id, "front"), "Order")} />
        <Act icon={<SendToBack size={16} />} label={t("To back")} on={() => ed.commit(restack(doc, o.id, "back"), "Order")} />
        <Act icon={<CopyPlus size={16} />} label={t("Duplicate")} on={() => { const c = { ...shift(o, 16, 16), id: newId() } as Obj; ed.commit(add(doc, c), "Duplicate"); ed.select({ k: "obj", id: c.id }); }} />
        <Act icon={<Trash2 size={16} />} label={t("Delete")} on={() => { ed.commit(remove(doc, o.id), "Delete"); ed.select(null); }} danger />
      </div>
    </section>
  );
}

function ToolPanel({ ed }: { ed: Ed }) {
  const { t, tool, style: s, setStyle } = ed;
  if (tool === "select" || tool === "hand") return null;
  // The selecting tools: what's chosen is one shape, added to and taken from.
  if (tool === "area" || tool === "lasso" || tool === "poly" || tool === "brush" || tool === "wand") return (
    <section className="shot-sec">
      <h3 className="shot-h">{t("Choose")}</h3>
      {tool === "brush" && <Slider label={t("Brush size")} value={s.brush} min={2} max={120} set={(v) => setStyle({ brush: v })} unit=" px" />}
      {tool === "wand" && (
        <>
          <Slider label={t("Match colours within")} value={s.tol} min={2} max={80} set={(v) => setStyle({ tol: v })} />
          <label className="shot-row shot-check"><input type="checkbox" checked={s.wandAll} onChange={(e) => setStyle({ wandAll: e.target.checked })} /><span>{t("Everywhere in the picture, not just the touching area")}</span></label>
        </>
      )}
      <p className="shot-tip">{t("Hold Shift to add to what's chosen, Alt to take away.")}</p>
    </section>
  );
  return (
    <section className="shot-sec">
      <h3 className="shot-h">{t("New")}</h3>
      {tool === "text" && (<><Colours t={t} label={t("Colour")} value={s.textColor} set={(c) => setStyle({ textColor: c })} /><Slider label={t("Size")} value={s.size} min={8} max={120} set={(v) => setStyle({ size: v })} unit=" px" /></>)}
      {(tool === "arrow" || tool === "line" || tool === "rect" || tool === "ellipse" || tool === "pen" || tool === "step") && <Colours t={t} label={t("Colour")} value={s.color} set={(c) => setStyle({ color: c })} />}
      {(tool === "arrow" || tool === "line" || tool === "rect" || tool === "ellipse" || tool === "pen") && <Slider label={t("Thickness")} value={s.sw} min={1} max={30} set={(v) => setStyle({ sw: v })} />}
      {(tool === "rect" || tool === "ellipse") && <Colours t={t} label={t("Fill")} value={s.fill} set={(c) => setStyle({ fill: c })} none />}
      {tool === "marker" && <Colours t={t} label={t("Colour")} value={s.marker} set={(c) => setStyle({ marker: c })} />}
      {tool === "blur" && <Seg label={t("Hide with")} value={s.blur} set={(v) => setStyle({ blur: v })} opts={[["pixel", t("Pixels"), t("Pixels")], ["blur", t("Blur"), t("Blur")], ["redact", t("Solid"), t("Solid")]]} />}
      {tool === "sticker" && <div className="shot-emoji" role="group" aria-label={t("Emoji")}>{EMOJI.map((e) => <button key={e} type="button" aria-pressed={s.emoji === e} onClick={() => setStyle({ emoji: e })}>{e}</button>)}</div>}
      {tool === "recolor" && (
        <>
          <Colours t={t} label={t("New colour")} value={ed.recolor.to} set={(c) => ed.setRecolor({ to: c })} />
          <Slider label={t("Match colours within")} value={ed.recolor.tol} min={2} max={80} set={(v) => ed.setRecolor({ tol: v })} />
          <label className="shot-row shot-check"><input type="checkbox" checked={ed.recolor.all} onChange={(e) => ed.setRecolor({ all: e.target.checked })} /><span>{t("Everywhere in the picture, not just the touching area")}</span></label>
        </>
      )}
      <p className="shot-tip">{t("Hold Shift to keep lines straight and shapes even.")}</p>
    </section>
  );
}

function CropPanel({ ed }: { ed: Ed }) {
  const { t, doc } = ed;
  const c = ed.cropBox ?? { x: 0, y: 0, w: doc.w, h: doc.h };
  const ratio = (a: number) => {
    let w = doc.w, h = Math.round(w / a);
    if (h > doc.h) { h = doc.h; w = Math.round(h * a); }
    ed.setCrop({ x: Math.round((doc.w - w) / 2), y: Math.round((doc.h - h) / 2), w, h });
  };
  return (
    <section className="shot-sec">
      <h3 className="shot-h">{t("Crop")}</h3>
      <div className="shot-row"><span className="shot-lab">{t("Size")}</span><span className="tabular">{Math.round(c.w)} × {Math.round(c.h)}</span></div>
      <div className="shot-acts">
        <Act icon={null} label={t("Whole picture")} on={() => ed.setCrop({ x: 0, y: 0, w: doc.w, h: doc.h })} />
        <Act icon={null} label="1:1" on={() => ratio(1)} />
        <Act icon={null} label="16:9" on={() => ratio(16 / 9)} />
        <Act icon={null} label="4:3" on={() => ratio(4 / 3)} />
      </div>
      <div className="shot-acts">
        <button type="button" className="shot-pill shot-primary" onClick={ed.applyCrop}>{t("Apply crop")}</button>
        <button type="button" className="shot-pill" onClick={() => ed.setTool("select")}>{t("Cancel")}</button>
      </div>
    </section>
  );
}

function DocPanel({ ed }: { ed: Ed }) {
  const { t, doc } = ed;
  const [w, setW] = useState(String(doc.w)), [h, setH] = useState(String(doc.h)), [lock, setLock] = useState(true);
  const [at, setAt] = useState(`${doc.w}×${doc.h}`);
  if (at !== `${doc.w}×${doc.h}`) { setAt(`${doc.w}×${doc.h}`); setW(String(doc.w)); setH(String(doc.h)); }
  const f = doc.frame, fr = (p: Partial<typeof f>) => ed.commit({ ...doc, frame: { ...f, ...p } }, "Beautify");
  return (
    <>
      <p className="shot-start">{t("Click any text to change it, keeping its look. Click a logo or photo to replace it.")}</p>
      <section className="shot-sec">
        <h3 className="shot-h">{t("Picture")}</h3>
        <div className="shot-acts shot-acts-4">
          <button type="button" className="shot-ib" aria-label={t("Turn left")} title={t("Turn left")} onClick={() => ed.swapDoc(turnDoc(doc, -1), "Turn")}><RotateCcw size={17} /></button>
          <button type="button" className="shot-ib" aria-label={t("Turn right")} title={t("Turn right")} onClick={() => ed.swapDoc(turnDoc(doc, 1), "Turn")}><RotateCw size={17} /></button>
          <button type="button" className="shot-ib" aria-label={t("Flip sideways")} title={t("Flip sideways")} onClick={() => ed.swapDoc(flipDoc(doc, true), "Flip")}><FlipHorizontal2 size={17} /></button>
          <button type="button" className="shot-ib" aria-label={t("Flip upside down")} title={t("Flip upside down")} onClick={() => ed.swapDoc(flipDoc(doc, false), "Flip")}><FlipVertical2 size={17} /></button>
        </div>
        <form className="shot-row shot-size" onSubmit={(e) => { e.preventDefault(); const nw = +w, nh = +h; if (nw > 0 && nh > 0 && (nw !== doc.w || nh !== doc.h)) ed.swapDoc(resizeDoc(doc, nw, nh), "Resize"); }}>
          <span className="shot-lab">{t("Size")}</span>
          <input className="shot-in tabular" inputMode="numeric" aria-label={t("Width")} value={w} onChange={(e) => { setW(e.target.value); if (lock && +e.target.value > 0) setH(String(Math.round((+e.target.value * doc.h) / doc.w))); }} />
          <button type="button" className="shot-lock" aria-pressed={lock} aria-label={t("Keep the shape")} title={t("Keep the shape")} onClick={() => setLock(!lock)}>×</button>
          <input className="shot-in tabular" inputMode="numeric" aria-label={t("Height")} value={h} onChange={(e) => { setH(e.target.value); if (lock && +e.target.value > 0) setW(String(Math.round((+e.target.value * doc.w) / doc.h))); }} />
          <button type="submit" className="shot-pill" disabled={+w === doc.w && +h === doc.h}>{t("Apply")}</button>
        </form>
        {doc.crop && <Act icon={null} label={t("Remove crop")} on={() => ed.commit({ ...doc, crop: null }, "Crop")} />}
        {doc.protect && (
          <>
            <p className="shot-tip">{t("Part of the picture is protected: no change can touch it.")}</p>
            <Act icon={<ShieldOff size={16} />} label={t("Clear protection")} on={() => ed.clearProtect()} />
          </>
        )}
        <label className="shot-act shot-file"><ImagePlus size={16} /><span>{t("Add a picture")}</span><input type="file" accept="image/*" className="sr-only" onChange={(e) => { const x = e.target.files?.[0]; if (x) void ed.addPicture(x); e.target.value = ""; }} /></label>
      </section>
      <section className="shot-sec">
        <label className="shot-row shot-check shot-h"><input type="checkbox" checked={f.on} onChange={(e) => fr({ on: e.target.checked })} /><span>{t("Beautify")}</span></label>
        {f.on && (
          <>
            <div className="shot-row" role="group" aria-label={t("Background")}>
              <span className="shot-lab">{t("Background")}</span>
              <div className="shot-sw">{FRAMES.map((k) => <button key={k} type="button" className="shot-swatch" aria-label={k} aria-pressed={f.bg === k} style={{ background: `linear-gradient(135deg, ${FRAME_CSS[k]})` }} onClick={() => fr({ bg: k })} />)}</div>
            </div>
            <Slider label={t("Padding")} value={f.pad} min={0} max={240} set={(v) => fr({ pad: v })} />
            <Slider label={t("Rounding")} value={f.radius} min={0} max={48} set={(v) => fr({ radius: v })} />
            <Slider label={t("Shadow")} value={f.shadow} min={0} max={100} set={(v) => fr({ shadow: v })} unit="%" />
          </>
        )}
      </section>
      <section className="shot-sec">
        <h3 className="shot-h">{t("Text in the picture")}</h3>
        <label className="shot-row"><span className="shot-lab">{t("Language")}</span>
          <select className="shot-in" value={ed.reading.lang} onChange={(e) => void ed.readText(e.target.value)} aria-label={t("Language of the text")}>
            {LANGS.map(([k, n]) => <option key={k} value={k}>{t(n)}</option>)}
          </select>
        </label>
        <Translate ed={ed} />
      </section>
    </>
  );
}

// The picture's text in another language, each line in its own look and place.
const TAG: Record<string, string> = { eng: "en", hin: "hi", spa: "es", fra: "fr", deu: "de", por: "pt", ita: "it", rus: "ru", jpn: "ja", chi_sim: "zh", kor: "ko", ara: "ar" };
function Translate({ ed }: { ed: Ed }) {
  const { t } = ed;
  const [to, setTo] = useState(ed.reading.lang === "hin" ? "eng" : "hin");
  const [busy, setBusy] = useState(false), [say, setSay] = useState(""), [ask, setAsk] = useState(false);
  const go = async (server: boolean) => {
    setBusy(true); setSay(""); setAsk(false);
    const r = await ed.translate(TAG[to], server).catch(() => "unable" as const);
    setBusy(false);
    if (r === "none") setSay(t("No text was read in this picture."));
    else if (r === "unable") setSay(t("This browser can't translate on this device. Chrome on a computer can."));
    else if (r === "server") setAsk(true);
  };
  return (
    <>
      <label className="shot-row"><span className="shot-lab">{t("Translate into")}</span>
        <select className="shot-in" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t("Translate into")}>
          {LANGS.map(([k, n]) => <option key={k} value={k}>{t(n)}</option>)}
        </select>
      </label>
      <Act icon={<Languages size={16} />} label={busy ? t("Translating…") : t("Translate the text")} on={() => { if (!busy) void go(false); }} />
      {ask && <Act icon={null} label={t("Translate on AllKit's server")} on={() => void go(true)} />}
      {say && <p className="shot-tip" role="status">{say}</p>}
    </>
  );
}
