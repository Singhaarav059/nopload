"use client";

// The selected layer's settings in the image editor: everything about a text (font, size,
// weight, slant, lines, colour, outline, shadow, spacing, alignment, curve), a shape's fill,
// line and corners, a brush stroke, a blur, a picture, a sticker, a colour change.
import {
  AlignCenter, AlignLeft, AlignRight, Bold, BringToFront, ChevronDown, ChevronUp, Copy, FlipHorizontal2, Italic, Replace, RotateCcw, SendToBack, Strikethrough, Trash2, Type, Underline,
} from "lucide-react";
import { CARD_FONTS, MORE_FONTS } from "@/lib/kit/lib/editfonts";
import { isLine, isShape, turns, type Align, type Blend, type ImageL, type Layer, type TextL } from "@/lib/kit/lib/layers";
import { useKitT } from "../../words";
import { Choice, Colours, Group, Num, Segs, Toggle, FileAct } from "./Fields";
import { NAMES } from "./tools";

export const BLENDS: [Blend, string][] = [
  ["source-over", "Normal"], ["multiply", "Multiply"], ["screen", "Screen"], ["overlay", "Overlay"], ["darken", "Darken"], ["lighten", "Lighten"],
  ["color-dodge", "Colour dodge"], ["color-burn", "Colour burn"], ["hard-light", "Hard light"], ["soft-light", "Soft light"], ["difference", "Difference"],
  ["exclusion", "Exclusion"], ["hue", "Hue"], ["saturation", "Saturation"], ["color", "Colour"], ["luminosity", "Luminosity"],
];

export type PropsApi = {
  unit: number;
  patch: (p: Partial<Layer>, key?: string) => void;
  setFont: (key: string) => void;
  startEdit?: () => void;
  remove?: () => void;
  duplicate?: () => void;
  reorder?: (to: "up" | "down" | "top" | "bottom") => void;
  restore?: () => void;
  replacePic?: (f: File, feather: boolean) => void;
  flipPic?: () => void;
};

export function FontSelect({ value, set }: { value: string; set: (key: string) => void }) {
  const t = useKitT();
  return (
    <label className="grid gap-1 text-[12.5px] font-medium text-muted">{t("Font")}
      <select className="field ied-mini h-9 text-[13.5px]" value={value} onChange={(e) => set(e.target.value)}>
        <optgroup label={t("Same on every device")}>{CARD_FONTS.map(([v, n]) => <option key={v} value={v}>{v === "system" ? t("System sans") : n}</option>)}</optgroup>
        <optgroup label={t("This site's fonts")}>{MORE_FONTS.filter((f) => f[0].startsWith("site")).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</optgroup>
        <optgroup label={t("On this device, if it has them")}>{MORE_FONTS.filter((f) => f[0].startsWith("sys")).map(([v, n]) => <option key={v} value={v}>{v === "sys-consolas" ? t("Consolas or Menlo") : v === "sys-ui" ? t("System UI") : n}</option>)}</optgroup>
      </select>
    </label>
  );
}

function TextProps({ l, api }: { l: TextL; api: PropsApi }) {
  const t = useKitT();
  const set = api.patch;
  const tog = (on: boolean, icon: React.ReactNode, label: string, p: Partial<TextL>) => <button key={label} type="button" className={`ied-seg ${on ? "ied-on" : ""}`} aria-pressed={on} aria-label={label} title={label} onClick={() => set(p)}>{icon}</button>;
  return (
    <>
      <label className="grid gap-1 text-[12.5px] font-medium text-muted">{t("Words")}<textarea className="field min-h-14 text-[14px]" value={l.text} onChange={(e) => set({ text: e.target.value }, `${l.id}:text`)} /></label>
      {api.startEdit && <button type="button" className="ied-act" onClick={api.startEdit}><Type size={15} />{t("Type on the picture")}</button>}
      {l.look && (() => {
        const o = l.look, same = o.font === l.font && o.size === l.size && o.weight === l.weight && o.italic === l.italic && o.color === l.color && o.ls === l.ls;
        return same
          ? <p className="ied-help">{t("Matches the original look. Change anything below to use your own style.")}</p>
          : <button type="button" className="ied-act" onClick={() => set({ ...o })}>{t("Back to the original look")}</button>;
      })()}
      <FontSelect value={l.font} set={api.setFont} />
      <div className="grid grid-cols-2 gap-2">
        <Num label={t("Size")} value={Math.round(l.size * 10) / 10} min={4} max={Math.max(200, api.unit * 100)} step={0.5} set={(v) => set({ size: v }, `${l.id}:size`)} />
        <Choice label={t("Weight")} value={String(Math.round(l.weight / 100) * 100)} set={(v) => set({ weight: +v }, `${l.id}:weight`)} options={[["100", t("Thin")], ["300", t("Light")], ["400", t("Regular")], ["500", t("Medium")], ["600", t("Semibold")], ["700", t("Bold")], ["800", t("Extra bold")], ["900", t("Black")]]} />
      </div>
      <div className="ied-segs flex flex-wrap gap-1" role="group" aria-label={t("Style")}>
        {tog(l.weight >= 600, <Bold size={15} />, t("Bold"), { weight: l.weight >= 600 ? 400 : 700 })}{tog(l.italic, <Italic size={15} />, t("Italic"), { italic: !l.italic })}
        {tog(l.under, <Underline size={15} />, t("Underline"), { under: !l.under })}{tog(l.strike, <Strikethrough size={15} />, t("Strikethrough"), { strike: !l.strike })}
        <span className="mx-0.5 w-px self-stretch bg-line" />
        {(["left", "center", "right"] as Align[]).map((a) => tog(l.align === a, a === "left" ? <AlignLeft size={15} /> : a === "center" ? <AlignCenter size={15} /> : <AlignRight size={15} />, a === "left" ? t("Align left") : a === "center" ? t("Align centre") : t("Align right"), { align: a }))}
      </div>
      <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label={t("Colour")} />
      <Colours value={l.bg} set={(v) => set({ bg: v }, `${l.id}:bg`)} label={t("Highlight")} none />
      <div className="grid grid-cols-2 gap-2">
        <Num label={t("Letter spacing")} value={Math.round(l.ls * 10) / 10} min={-20} max={Math.max(40, api.unit * 20)} step={0.1} set={(v) => set({ ls: v }, `${l.id}:ls`)} />
        <Num label={t("Line spacing")} value={Math.round(l.lh * 100)} min={70} max={300} unit="%" set={(v) => set({ lh: v / 100 }, `${l.id}:lh`)} />
      </div>
      <Colours value={l.outline} set={(v) => set({ outline: v, ow: v && !l.ow ? Math.max(1, Math.round(l.size / 12)) : l.ow }, `${l.id}:outline`)} label={t("Outline")} none />
      {l.outline && <Num label={t("Outline width")} value={l.ow} min={0} max={Math.max(20, l.size / 3)} step={0.5} set={(v) => set({ ow: v }, `${l.id}:ow`)} />}
      <Toggle label={t("Shadow")} on={l.shadow} set={(v) => set({ shadow: v })} />
      {l.shadow && (
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1 text-[12.5px] font-medium text-muted">{t("Shadow colour")}<input type="color" className="ied-colour" aria-label={t("Shadow colour")} value={/^#[0-9a-f]{6}$/i.test(l.sc ?? "") ? l.sc : "#000000"} onChange={(e) => set({ sc: e.target.value }, `${l.id}:sc`)} /></label>
          <Num label={t("Shadow blur")} value={Math.round(l.sb ?? l.size * 0.15)} min={0} max={Math.max(40, l.size)} set={(v) => set({ sb: v }, `${l.id}:sb`)} />
          <Num label={t("Shadow across")} value={Math.round(l.sx ?? 0)} min={-50} max={50} set={(v) => set({ sx: v }, `${l.id}:sx`)} />
          <Num label={t("Shadow down")} value={Math.round(l.sy ?? l.size * 0.06)} min={-50} max={50} set={(v) => set({ sy: v }, `${l.id}:sy`)} />
        </div>
      )}
      <Num label={t("Curve")} value={l.curve ?? 0} min={-100} max={100} set={(v) => set({ curve: v }, `${l.id}:curve`)} />
      <Choice label={t("Width")} value={l.fit} set={(v) => set({ fit: v as TextL["fit"] })} options={[["auto", t("Grows with the words")], ["box", t("Wraps in the box")]]} />
      {l.cover && (
        <Group title={t("Behind the old words")}>
          <Choice label={t("Fill with")} value={l.cover.fill === "auto" ? "auto" : "colour"} set={(v) => set({ cover: { ...l.cover!, fill: v === "auto" ? "auto" : "#ffffff" } })} options={[["auto", t("What's around them")], ["colour", t("One colour")]]} />
          {l.cover.fill !== "auto" && <Colours value={l.cover.fill} set={(v) => set({ cover: { ...l.cover!, fill: v } }, `${l.id}:cover`)} label={t("Fill colour")} />}
          {api.restore && <button type="button" className="ied-act" onClick={api.restore}><RotateCcw size={15} />{t("Put the original text back")}</button>}
        </Group>
      )}
    </>
  );
}

export function LayerProps({ l, api }: { l: Layer; api: PropsApi }) {
  const t = useKitT();
  const set = api.patch;
  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2"><span className="text-[13px] font-semibold">{l.kind === "text" && l.cover ? t("Text from the picture") : l.kind === "image" && l.hole ? t("Part of the picture") : t(NAMES[l.kind])}</span>{l.locked && <span className="text-[12px] text-muted">{t("Locked")}</span>}</div>
      {l.kind === "text" && <TextProps l={l} api={api} />}
      {isShape(l) && (
        <>
          {l.kind === "bubble" || l.label !== undefined ? <label className="grid gap-1 text-[12.5px] font-medium text-muted">{t("Words")}<textarea className="field min-h-14 text-[14px]" value={l.label ?? ""} onChange={(e) => set({ label: e.target.value }, `${l.id}:label`)} /></label> : null}
          {l.label ? <div className="grid grid-cols-2 gap-2"><Num label={t("Text size")} value={Math.round(l.lsz ?? Math.max(10, Math.min(l.w, l.h) * 0.18))} min={6} max={Math.max(120, api.unit * 60)} set={(v) => set({ lsz: v }, `${l.id}:lsz`)} /><label className="grid gap-1 text-[12.5px] font-medium text-muted">{t("Text colour")}<input type="color" className="ied-colour" aria-label={t("Text colour")} value={l.lc ?? "#111111"} onChange={(e) => set({ lc: e.target.value }, `${l.id}:lc`)} /></label></div> : null}
          <Colours value={l.fill} set={(v) => set({ fill: v }, `${l.id}:fill`)} label={t("Fill")} none />
          <Colours value={l.stroke} set={(v) => set({ stroke: v }, `${l.id}:stroke`)} label={t("Line colour")} none />
          <Num label={t("Line width")} value={l.sw} min={0} max={Math.max(40, api.unit * 20)} set={(v) => set({ sw: v }, `${l.id}:sw`)} />
          {(l.kind === "rect" || l.kind === "bubble") && <Num label={t("Rounded corners")} value={l.radius} min={0} max={Math.max(100, api.unit * 50)} set={(v) => set({ radius: v }, `${l.id}:radius`)} />}
          {(l.kind === "polygon" || l.kind === "star") && (
            <>
              <Segs label={t("Shape")} value={l.kind} set={(v) => set({ kind: v } as Partial<Layer>)} options={[["polygon", t("Polygon"), t("Polygon")], ["star", t("Star"), t("Star")]]} />
              <Num label={l.kind === "star" ? t("Points") : t("Sides")} value={l.sides ?? (l.kind === "star" ? 5 : 6)} min={3} max={24} set={(v) => set({ sides: v }, `${l.id}:sides`)} />
            </>
          )}
          {l.kind === "bubble" && <Num label={t("Tail position")} value={Math.round((l.tail ?? 0.25) * 100)} min={5} max={95} unit="%" set={(v) => set({ tail: v / 100 }, `${l.id}:tail`)} />}
          <Toggle label={t("Dashed")} on={l.dash} set={(v) => set({ dash: v })} />
          <Toggle label={t("Shadow")} on={l.shadow} set={(v) => set({ shadow: v })} />
          {l.label === undefined && l.kind !== "bubble" && <button type="button" className="ied-act" onClick={() => set({ label: t("Text") })}><Type size={15} />{t("Add words inside")}</button>}
        </>
      )}
      {isLine(l) && (
        <>
          <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label={t("Colour")} />
          <Num label={t("Width")} value={l.sw} min={1} max={Math.max(40, api.unit * 20)} set={(v) => set({ sw: v }, `${l.id}:sw`)} />
          <Choice label={t("Heads")} value={l.kind === "line" ? "none" : l.head} set={(v) => set({ kind: v === "none" ? "line" : "arrow", head: v as "end" | "both" | "none" } as Partial<Layer>)} options={[["end", t("One end")], ["both", t("Both ends")], ["none", t("None (a line)")]]} />
          <Toggle label={t("Dashed")} on={l.dash} set={(v) => set({ dash: v })} />
          <Toggle label={t("Shadow")} on={l.shadow} set={(v) => set({ shadow: v })} />
        </>
      )}
      {l.kind === "pen" && (
        <>
          {l.brush !== "eraser" && <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label={t("Colour")} />}
          <Num label={t("Width")} value={Math.round(l.sw)} min={1} max={Math.max(120, api.unit * 60)} set={(v) => set({ sw: v }, `${l.id}:sw`)} />
          <Choice label={t("Brush")} value={l.brush} set={(v) => set({ brush: v as typeof l.brush })} options={[["pen", t("Pen")], ["marker", t("Marker")], ["highlighter", t("Highlighter")], ["eraser", t("Eraser")]]} />
        </>
      )}
      {l.kind === "blur" && (
        <>
          <Choice label={t("Hide with")} value={l.mode} set={(v) => set({ mode: v as typeof l.mode })} options={[["pixel", t("Pixels")], ["blur", t("Blur")], ["solid", t("Solid box (redact)")], ["spot", t("Spotlight (dim the rest)")]]} />
          {l.mode === "solid" ? <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label={t("Colour")} /> : <Num label={l.mode === "spot" ? t("Dim") : t("Strength")} value={Math.round(l.amt)} min={2} max={l.mode === "spot" ? 90 : Math.max(60, api.unit * 30)} set={(v) => set({ amt: v }, `${l.id}:amt`)} />}
          {l.mode === "blur" && <p className="text-[12.5px] text-muted">{t("For names and numbers, Pixels or Solid box can't be undone by anyone; a light blur sometimes can.")}</p>}
        </>
      )}
      {l.kind === "image" && (
        <>
          {api.replacePic && <FileAct icon={<Replace size={15} />} label={t("Replace with another picture")} accept="image/*,.heic,.heif" pick={(f) => api.replacePic!(f, true)} />}
          {api.flipPic && <button type="button" className="ied-act" onClick={api.flipPic}><FlipHorizontal2 size={15} />{t("Mirror")}</button>}
          {l.hole && (
            <Group title={t("Where it was")}>
              <Choice label={t("Fill with")} value={l.hole.fill === "auto" ? "auto" : l.hole.fill === "clear" ? "clear" : "colour"} set={(v) => set({ hole: { ...l.hole!, fill: v === "auto" ? "auto" : v === "clear" ? "clear" : "#ffffff" } })} options={[["auto", t("What's around it")], ["colour", t("One colour")], ["clear", t("Nothing (see-through)")]]} />
              {l.hole.fill !== "auto" && l.hole.fill !== "clear" && <Colours value={l.hole.fill} set={(v) => set({ hole: { ...l.hole!, fill: v } }, `${l.id}:hole`)} label={t("Fill colour")} />}
              <button type="button" className="ied-act" onClick={() => set({ hole: undefined })} title={t("The original stays where it was, so this becomes a copy")}>{t("Keep the original too")}</button>
              {api.restore && <button type="button" className="ied-act" onClick={api.restore}><RotateCcw size={15} />{t("Put it back")}</button>}
            </Group>
          )}
        </>
      )}
      {l.kind === "icon" && !l.emoji && (
        <>
          <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label={t("Colour")} />
          <Colours value={l.fill} set={(v) => set({ fill: v }, `${l.id}:fill`)} label={t("Fill")} none />
          <Num label={t("Line width")} value={l.sw} min={0.5} max={4} step={0.25} set={(v) => set({ sw: v }, `${l.id}:sw`)} />
        </>
      )}
      {l.kind === "recolor" && (
        <>
          <p className="text-[12.5px] text-muted">{t("Changes one colour to another. With the colour picker (I), click the picture to choose another colour to change.")}</p>
          <label className="flex items-center justify-between gap-2 text-[12.5px] font-medium text-muted">{t("Colour to change")}
            <input type="color" aria-label={t("Colour to change")} value={l.from} onChange={(e) => set({ from: e.target.value }, `${l.id}:from`)} className="ied-colour" />
          </label>
          <Colours value={l.to} set={(v) => set({ to: v }, `${l.id}:to`)} label={t("New colour")} />
          <Num label={t("Tolerance")} value={l.tol} min={0} max={100} set={(v) => set({ tol: v }, `${l.id}:tol`)} />
        </>
      )}
      {l.kind === "erase" && (
        <>
          <Choice label={t("Fill with")} value={l.fill === "auto" ? "auto" : l.fill === "clear" ? "clear" : "colour"} set={(v) => set({ fill: v === "auto" ? "auto" : v === "clear" ? "clear" : "#ffffff" })} options={[["auto", t("What's around it")], ["colour", t("One colour")], ["clear", t("Nothing (see-through)")]]} />
          {l.fill !== "auto" && l.fill !== "clear" && <Colours value={l.fill} set={(v) => set({ fill: v }, `${l.id}:fill`)} label={t("Colour")} />}
        </>
      )}
      {l.kind === "step" && (
        <>
          <Num label={t("Number")} value={l.n} min={0} max={999} set={(v) => set({ n: v }, `${l.id}:n`)} />
          <Colours value={l.color} set={(v) => set({ color: v }, `${l.id}:color`)} label={t("Colour")} />
          <Num label={t("Size")} value={Math.round(l.w)} min={8} max={Math.max(200, api.unit * 80)} set={(v) => set({ x: l.x + (l.w - v) / 2, y: l.y + (l.h - v) / 2, w: v, h: v }, `${l.id}:size`)} />
        </>
      )}
      {l.kind === "clone" && <Num label={t("Width")} value={Math.round(l.sw)} min={1} max={Math.max(200, api.unit * 60)} set={(v) => set({ sw: v }, `${l.id}:sw`)} />}
      <Group title={t("Layer")}>
        <Place l={l} set={set} />
        {l.kind !== "erase" && l.kind !== "recolor" && l.kind !== "clone" && <Num label={t("Opacity")} value={l.op} min={0} max={100} unit="%" set={(v) => set({ op: v }, `${l.id}:op`)} />}
        {l.kind !== "erase" && l.kind !== "recolor" && l.kind !== "blur" && l.kind !== "clone" && <Choice label={t("Blend")} value={l.blend ?? "source-over"} set={(v) => set({ blend: v as Blend })} options={BLENDS.map(([v, n]) => [v, t(n)])} />}
        {turns(l) && <Num label={t("Turn")} value={Math.round(l.rot)} min={0} max={359} unit="°" set={(v) => set({ rot: v }, `${l.id}:rot`)} />}
        {api.reorder && (
          <div className="flex flex-wrap gap-1">
            <button type="button" className="ied-seg" aria-label={t("Bring to front")} title={t("Bring to front")} onClick={() => api.reorder!("top")}><BringToFront size={15} /></button>
            <button type="button" className="ied-seg" aria-label={t("Bring forward")} title={t("Bring forward")} onClick={() => api.reorder!("up")}><ChevronUp size={15} /></button>
            <button type="button" className="ied-seg" aria-label={t("Send backward")} title={t("Send backward")} onClick={() => api.reorder!("down")}><ChevronDown size={15} /></button>
            <button type="button" className="ied-seg" aria-label={t("Send to back")} title={t("Send to back")} onClick={() => api.reorder!("bottom")}><SendToBack size={15} /></button>
            {api.duplicate && <button type="button" className="ied-seg" aria-label={t("Duplicate")} title={t("Duplicate (Ctrl+D)")} onClick={api.duplicate}><Copy size={15} /></button>}
            {api.remove && <button type="button" className="ied-seg" aria-label={t("Delete")} title={t("Delete")} onClick={api.remove}><Trash2 size={15} /></button>}
          </div>
        )}
      </Group>
    </div>
  );
}

// Where the layer is and how big, in the picture's pixels (a text's size is its font size, above).
function Place({ l, set }: { l: Layer; set: PropsApi["patch"] }) {
  const t = useKitT();
  const sized = l.kind !== "text" && !isLine(l);
  const f = (label: string, v: number, p: (n: number) => Partial<Layer>, k: string, min = -99999) => (
    <label key={k} className="ied-xy"><span>{label}</span>
      <input type="number" className="field ied-mini h-7 px-1.5 text-[13px] tabular" value={Math.round(v)} min={min}
        onChange={(e) => { const n = +e.target.value; if (e.target.value.trim() !== "" && Number.isFinite(n) && n >= min) set(p(n), `${l.id}:${k}`); }} />
    </label>
  );
  return (
    <div className={`grid gap-1.5 ${sized ? "grid-cols-4" : "grid-cols-2"}`}>
      {f("X", l.x, (n) => ({ x: n }), "x")}{f("Y", l.y, (n) => ({ y: n }), "y")}
      {sized && f(t("W"), l.w, (n) => (l.kind === "step" ? { w: n, h: n } : { w: n }), "w", 1)}
      {sized && f(t("H"), l.h, (n) => (l.kind === "step" ? { w: n, h: n } : { h: n }), "h", 1)}
    </div>
  );
}

export type { ImageL };
