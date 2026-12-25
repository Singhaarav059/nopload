"use client";

// The Screenshot Editor's workspace: one screen over the page. A top bar, the tools on a rail,
// the picture in the middle and the options for what's chosen docked at the side (on a phone:
// the tools along the bottom and the options in a sheet).
//
// Nothing moves when something is chosen: the picture is a canvas redrawn only where the
// document changed; what's chosen, hovered or being typed is drawn on an overlay. Everything in
// the picture (lines of text, buttons, chips, cards, avatars, icons) is found on opening, off the
// page, so it can be clicked, dragged, recoloured or retyped straight away.

import { usePanels } from "@/components/panels";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { StudioShell } from "@/components/editor/StudioShell";
import { PictureDocument } from "./document-engine";
import { clampR, extractRegion, pictureAt, sub, trim } from "./pixel-edit";
import { ChevronsUp, ClipboardCopy, Download, FileDown, Maximize, MoreHorizontal, Minus, Plus, Redo2, SlidersHorizontal, Undo2, X } from "lucide-react";
import { LineReview } from "./LineReview";
import type { Elem } from "@/lib/kit/lib/shot-vision";
import type { ArcInk, Picked } from "@/lib/kit/lib/textpick";
import { useKitT } from "../../words";
import { asset, fromPixels, keep, pixelsOf } from "./assets";
import { add, find, newId, put, remove, shift, type Doc, type ImageO, type Obj, type Pt, type Rect, type TextO } from "./doc";
import { frameOf, grow, inRect, textHit } from "./geom";
import { draws, output } from "./render";
import { displaySerifs, quickFit, type Fit } from "./retype";
import { fitAnywhere, fitWhere } from "./fitwork";
import { DEVANAGARI, ensureDeva, matchFaces } from "@/lib/kit/lib/fonts";
import { Stage, viewOf, type Lifted, type Sel, type Style } from "./Stage";
import { anchored, clearLayouts, edges, layout, lineX, unbend } from "./text";
import { bendPt, unbendPt } from "@/lib/kit/lib/arc";
import { HINTS, SIMPLE_TOOLS, STEPS, TOOLS, toolByKey, type Tool } from "./tools";
import { Vision } from "./vision";
import { engine, legibleFrom, opsz } from "./engine";
import { Panel } from "./Panel";
import { boxOf, combine, floodMask, polyMask, rectMask, strokeMask, type Mask, type MaskOp } from "./masks";
import { ExportPop } from "./ExportPop";
import { busy as saving, save } from "./store";

export type Reading = { state: "finding" | "reading" | "done" | "failed"; lang: string };
const hex = (c: number[]) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
// Matches a line's look from its letters' coverage (retype.ts): the full search or a first guess.
type Fitter = (cover: Float32Array, w: number, h: number, words: string, o: { top: number; base: number; ink?: string }) => Promise<Fit>;

// `putBack`: opened from another tool (the PDF editor's picture): the main button hands the finished
// picture back instead of exporting, and nothing is kept on the device as the editor's last picture.
export function Editor({ name, start, onClose, onOpen, putBack, scanMode }: { name: string; start: Doc; onClose: () => void; onOpen: (f: File) => void; putBack?: (d: Doc) => Promise<void>; scanMode?: "text" | "pictures" }) {
  const t = useKitT();
  const [doc, setDoc] = useState<Doc>(start);
  const pm = usePanels();
  const docRef = useRef(new PictureDocument(start));
  const shown = useRef<Doc | null>(null);
  const [hist, setHist] = useState({ undo: "", redo: "" });
  const [sel, setSelS] = useState<Sel>(null);
  const selRef = useRef<Sel>(null);
  const initialTool = scanMode === "text" ? "text" : scanMode === "pictures" ? "area" : "select";
  const [tool, setToolS] = useState<Tool>(initialTool);
  const toolRef = useRef<Tool>(initialTool);
  const [scanFocus, setScanFocus] = useState(scanMode);
  const scanFocusRef = useRef(scanMode);
  const [elems, setElems] = useState<Elem[]>([]);
  const elemsRef = useRef<Elem[]>([]);
  // Allocate once per line across page, script recovery and manual OCR jobs.
  const nextLineId = useRef(1);
  const reads = useRef(new Map<number, string>());
  const readDone = useRef<Promise<void> | null>(null);
  const pageRead = useRef<AbortController | null>(null);
  // The page's key handler, and the key events the text box passed on to it.
  const onKeyRef = useRef<((e: KeyboardEvent) => void) | null>(null), forwarded = useRef(new WeakSet<Event>());
  // Whether the reading of the picture's text has finished (then only lines read can be retyped).
  const readOver = useRef(false), readLang = useRef("eng"), readConf = useRef(new Map<number, number>());
  const [reading, setReading] = useState<Reading>({ state: "finding", lang: "eng" });
  const [editing, setEditing] = useState<string | null>(null);
  // The document with the text being typed (shown, not yet in history).
  const [work, setWork] = useState<Doc | null>(null);
  const placing = useRef(0);
  const edit = useRef<{ id: string; before: Doc; work: Doc; retype: boolean } | null>(null);
  const caretRef = useRef({ s: 0, e: 0 });
  const [style, setStyleS] = useState<Style>({ color: "#e5484d", sw: 4, fill: "", blur: "pixel", emoji: "👍", marker: "#f5c518", textColor: "#1f2b4d", size: 28, brush: 18, tol: 24, wandAll: false });
  const styleRef = useRef(style);
  const [recolor, setRecolor] = useState({ to: "#2563eb", tol: 24, all: false });
  const recolorRef = useRef(recolor);
  const [original,showOriginal]=useState(false);
  const [zoom, setZoom] = useState(1);
  const [cropBox, setCropBoxS] = useState<Rect | null>(null);
  const cropRef = useRef<Rect | null>(null);
  const [sheet, setSheet] = useState(false);
  const sheetToggle = useRef<HTMLButtonElement>(null);
  const [exporting, setExporting] = useState(false), [putting, setPutting] = useState(false);
  const [note, setNote] = useState("");
  const [phone, setPhone] = useState(false);
  const pane = useRef<HTMLDivElement>(null), board = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), svg = useRef<SVGSVGElement>(null), ta = useRef<HTMLTextAreaElement>(null);
  const stage = useRef<Stage | null>(null);
  const vision = useRef<Vision | null>(null);
  const lifts = useRef(new Map<string, Promise<Lifted | null>>());
  const fits = useRef(new Map<number, TextO>());
  const clip = useRef<Obj | null>(null);
  const saveTimer = useRef(0);
  const [, force] = useState(0);

  useEffect(() => { styleRef.current = style; }, [style]);
  useEffect(() => { recolorRef.current = recolor; }, [recolor]);

  // ---------------------------------------------------------------- drawing
  const show = useCallback((d: Doc) => {
    const c = cv.current;
    if (!c) return;
    docRef.current.draw(c, d, shown.current);
    shown.current = d;
    if (stage.current) stage.current.shown = d;
    stage.current?.redraw();
  }, []);
  const preview = useCallback((d: Doc) => show(d), [show]);
  const syncHist = () => setHist(docRef.current.labels);
  const persist = () => {
    if (putBack) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { saveTimer.current = 0; void save(docRef.current.doc, name).catch(() => {}); }, 800);
  };
  const commit = useCallback((d: Doc, label: string) => {
    if (!docRef.current.commit(d, label)) { show(d); return; }
    lifts.current.clear();
    setDoc(d);
    show(d);
    syncHist();
    persist();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);
  const select = useCallback((s: Sel) => {
    selRef.current = s;
    setSelS(s);
    if (s) setSheet((o) => o);
    stage.current?.redraw();
  }, []);
  // ---------------------------------------------------------------- text
  const editText = useCallback((id: string, at?: Pt, word?: boolean) => {
    const d = shown.current ?? docRef.current.doc, o = find(d, id);
    if (o?.kind !== "text") return;
    if (!edit.current) { edit.current = { id, before: docRef.current.doc, work: d, retype: o.orig !== undefined }; setWork(d); }
    setEditing(id);
    const box = ta.current!;
    // Typed while the line was being matched (the box had focus from the click): kept.
    const typed = box.dataset.wait ? box.value.replace(/\n/g, "") : "", all = !!box.dataset.all;
    delete box.dataset.wait; delete box.dataset.all;
    box.dataset.editing = "1";
    box.value = o.text;
    let k = o.text.length;
    if (at && o.arc) at = unbend(o, at[0], at[1]);
    if (at) {
      // The caret where the click was.
      const L = layout(o), i = Math.max(0, Math.min(L.lines.length - 1, Math.round((at[1] - o.y) / L.step)));
      const ed = edges(o, i), x = at[0] - o.x - lineX(o, L, i);
      let c = 0;
      while (c < ed.length - 1 && (ed[c] + ed[c + 1]) / 2 < x) c++;
      k = L.lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0) + c;
    }
    let s = at ? k : 0, e = k;
    if (typed || all) {
      const a = all ? 0 : k, b = all ? o.text.length : k;
      box.value = o.text.slice(0, a) + typed + o.text.slice(b);
      k = a + typed.length; s = k; e = k;
      box.dispatchEvent(new Event("input", { bubbles: true }));
    } else if (word) {
      // The word round the caret.
      const v = o.text, isW = (ch: string) => /[\p{L}\p{N}_'’-]/u.test(ch);
      s = k; e = k;
      while (s > 0 && isW(v[s - 1])) s--;
      while (e < v.length && isW(v[e])) e++;
    }
    // At once (a double click's word is there the moment the click ends), and again on the next
    // frame, after the box has moved over the text.
    const place = () => { box.focus({ preventScroll: true }); box.setSelectionRange(s, e); caretRef.current = { s, e }; stage.current?.redraw(); };
    // (Only while already typing: a first click's own focus change would take it away again.)
    if (document.activeElement === box) place();
    // A later call (a double click's word after its first click's caret) wins.
    const turn = ++placing.current;
    const session = edit.current;
    requestAnimationFrame(() => { if (turn === placing.current && session === edit.current) place(); });
  }, []);
  const endEdit = useCallback(() => {
    const E = edit.current;
    if (!E) return;
    edit.current = null;
    if (ta.current) delete ta.current.dataset.editing;
    setWork(null);
    setEditing(null);
    const o = find(E.work, E.id) as TextO | null;
    let final = E.work;
    if (!o || (!o.orig && !o.text.trim())) { final = remove(E.work, E.id); if (selRef.current?.k === "obj" && selRef.current.id === E.id) select(null); }
    else if (o.orig !== undefined && o.text === o.orig && !find(E.before, E.id)) { final = E.before; select(null); }
    if (final === E.before) show(E.before); else commit(final, E.retype ? "Retype" : "Text");
    ta.current?.blur();
    stage.current?.redraw();
  }, [commit, show, select]);
  const closeEditor = () => {
    if (!putBack) {
      if (edit.current) endEdit();
      // Leaving immediately after a crop or edit should make that exact state
      // the recent picture, even if the normal debounce has not fired yet.
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = 0;
        void save(docRef.current.doc, name).catch(() => {});
      }
    }
    onClose();
  };
  const setTool = useCallback((tl: Tool) => {
    if (edit.current) endEdit();
    stage.current?.cancelPoly();
    const was = toolRef.current;
    toolRef.current = tl;
    setToolS(tl);
    scanFocusRef.current = undefined;
    setScanFocus(undefined);
    clickGen.current++;
    if (tl === "crop") { const d = docRef.current.doc, c = d.crop ?? { x: 0, y: 0, w: d.w, h: d.h }; cropRef.current = c; setCropBoxS(c); select(null); }
    if (was === "crop" || tl === "crop") stage.current?.fit();
    stage.current?.redraw();
  }, [endEdit, select]);

  const undo = useCallback(() => {
    if (edit.current) endEdit();
    const previous = docRef.current.undo();
    if (!previous) return;
    lifts.current.clear();
    setDoc(previous); show(previous); syncHist(); persist();
    if (selRef.current?.k === "obj" && !find(previous, selRef.current.id)) select(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, select]);
  const redo = useCallback(() => {
    const next = docRef.current.redo();
    if (!next) return;
    lifts.current.clear();
    setDoc(next); show(next); syncHist(); persist();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  // ---------------------------------------------------------------- the picture's parts
  const lift = useCallback((s: Sel): Promise<Lifted | null> => {
    if (!s || s.k === "obj") return Promise.resolve(null);
    const key = JSON.stringify(s);
    const hit = lifts.current.get(key);
    if (hit) return hit;
    const d = docRef.current.doc;
    let R: Rect, pts: Pt[] | null = null;
    if (s.k === "el") { const el = elemsRef.current.find((q) => q.id === s.id); if (!el) return Promise.resolve(null); R = grow(el, 2); }
    else { R = s.r; pts = s.pts; }
    const m = s.k === "area" ? s.m : undefined;
    const worker = vision.current;
    if (!worker) return Promise.resolve(null);
    const p = extractRegion(worker, d, R, pts, m).catch(() => null);
    lifts.current.set(key, p);
    return p;
  }, []);
  // A part moved off: it, and the parts inside it, aren't there to pick any more.
  const lifted = useCallback((s: Sel) => {
    if (s?.k !== "el") return;
    const gone = new Set([s.id]);
    for (let grew = true; grew;) { grew = false; for (const e of elemsRef.current) if (!gone.has(e.id) && gone.has(e.parent)) { gone.add(e.id); grew = true; } }
    elemsRef.current = elemsRef.current.filter((e) => !gone.has(e.id));
    setElems(elemsRef.current);
  }, []);

  // Deleting, copying or duplicating a part of the picture.
  const partDo = useCallback(async (what: "delete" | "copy" | "dup" | "cut") => {
    const s = selRef.current, d = docRef.current.doc;
    const L = await lift(s);
    if (!L || d !== docRef.current.doc || s !== selRef.current) return;
    const img: ImageO = { kind: "image", id: newId(), x: L.x, y: L.y, w: L.w, h: L.h, asset: L.cut, rot: 0, flip: false, op: 100, from: "lift" };
    const fill: Obj = { kind: "patch", id: newId(), x: L.fx, y: L.fy, w: L.fw, h: L.fh, asset: L.fill, why: "fill" };
    if (what === "copy" || what === "cut") clip.current = img;
    if (what === "delete" || what === "cut") { commit(add(d, fill), what === "cut" ? "Cut" : "Delete"); lifted(s); select(null); }
    if (what === "dup") { const c = { ...img, x: img.x + 16, y: img.y + 16 }; commit(add(d, c), "Duplicate"); select({ k: "obj", id: c.id }); }
  }, [lift, commit, lifted, select]);

  // Replacing a part of the picture (a logo, a photo, an icon) or a picture added before with a
  // picture file: the old one taken out (the background rebuilt behind it, as Delete does) and
  // the new one fitted into the same box, centred, keeping its own shape. One step to undo.
  const replaceWith = useCallback(async (f: File, coverArea = false) => {
    const s = selRef.current, d0 = docRef.current.doc;
    let c: OffscreenCanvas;
    try { const bm = await createImageBitmap(f); c = new OffscreenCanvas(bm.width, bm.height); c.getContext("2d")!.drawImage(bm, 0, 0); bm.close(); } catch { setNote(t("Couldn't open that picture.")); return; }
    if (s !== selRef.current) return;
    if (coverArea && s?.k === "area" && !s.pts && !s.m) {
      const current = docRef.current.doc;
      const { x, y, w, h } = clampR(s.r, current);
      const crop = new OffscreenCanvas(w, h);
      const k = Math.max(w / c.width, h / c.height);
      crop.getContext("2d")!.drawImage(c, (w - c.width * k) / 2, (h - c.height * k) / 2, c.width * k, c.height * k);
      const obj: ImageO = { kind: "image", id: newId(), x, y, w, h, asset: keep(crop), rot: 0, flip: false, op: 100, from: "file" };
      commit(add(current, obj), "Replace");
      select({ k: "obj", id: obj.id });
      return;
    }
    if (d0 !== docRef.current.doc) return;
    let d = d0, box: Rect | null = null, under: Obj | null = null;
    if (s?.k === "obj") { const o = find(d0, s.id); if (o?.kind === "image") { box = { x: o.x, y: o.y, w: o.w, h: o.h }; d = { ...d0, objects: d0.objects.filter((q) => q.id !== o.id) }; } }
    else {
      const L = await lift(s);
      if (!L || d0 !== docRef.current.doc || s !== selRef.current) return;
      box = { x: L.x, y: L.y, w: L.w, h: L.h };
      under = { kind: "patch", id: newId(), x: L.fx, y: L.fy, w: L.fw, h: L.fh, asset: L.fill, why: "fill" };
      lifted(s);
    }
    if (!box) return;
    const k = Math.min(box.w / c.width, box.h / c.height), w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k));
    const o: ImageO = { kind: "image", id: newId(), x: Math.round(box.x + (box.w - w) / 2), y: Math.round(box.y + (box.h - h) / 2), w, h, asset: keep(c), rot: 0, flip: false, op: 100, from: "file" };
    commit(add(under ? add(d, under) : d, o), "Replace");
    select({ k: "obj", id: o.id });
  }, [lift, lifted, commit, select, t]);

  const onType = () => {
    const E = edit.current, box = ta.current;
    if (!E || !box) return;
    const o = find(E.work, E.id) as TextO;
    if (o.text !== box.value) {
      E.work = put(E.work, anchored({ ...o, text: box.value }, true)); show(E.work); setWork(E.work);
      // Hindi typed in: its letters from the served Devanagari face, drawn again once it's here.
      if (DEVANAGARI.test(box.value)) void ensureDeva(box.value).then(() => {
        clearLayouts();
        const E2 = edit.current, cur = E2 && (find(E2.work, o.id) as TextO | null);
        if (E2 && cur) { E2.work = put(E2.work, anchored(cur, true)); show(E2.work); setWork(E2.work); }
        stage.current?.redraw();
      });
    }
    caretRef.current = { s: box.selectionStart, e: box.selectionEnd };
    stage.current?.redraw();
  };
  // A change to an object from the options: while typing in it, to the text being typed.
  const change = useCallback((o: Obj, label = "Change") => {
    const E = edit.current;
    if (o.kind === "text") {
      // A size chosen in the options is the one it keeps while it fits.
      const was = find(E && E.id === o.id ? E.work : docRef.current.doc, o.id);
      if (o.anc && was?.kind === "text" && was.size !== o.size) o = { ...o, anc: { ...o.anc, s: o.size } };
      o = anchored(o);
    }
    if (E && E.id === o.id) {
      E.work = put(E.work, o); show(E.work); setWork(E.work);
      // Typing carries on where it was, with the same letters chosen.
      const box = ta.current, { s, e } = caretRef.current;
      const back = () => { box?.focus({ preventScroll: true }); box?.setSelectionRange(s, e); stage.current?.redraw(); };
      back();
      return;
    }
    commit(put(docRef.current.doc, o), label);
  }, [commit, show]);

  // A turned line: cut out upright (the picture turned back about the line's middle), matched
  // like any other, then set at its angle. The background under it is turned back into place.
  const turnedLine = async (el: Elem, words: string, fitter: Fitter): Promise<TextO> => {
    const d = docRef.current.doc, up = el.up!, ang = el.angle!, a = (ang * Math.PI) / 180;
    const pad = Math.max(4, Math.round(up.h * 0.5)), w = Math.ceil(up.w + 2 * pad), h = Math.ceil(up.h + 2 * pad);
    const cx = up.x + up.w / 2, cy = up.y + up.h / 2;
    const R = clampR(grow(el, pad + 2), d), src = new OffscreenCanvas(R.w, R.h);
    src.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(pictureAt(d, R)), R.w, R.h), 0, 0);
    const c = new OffscreenCanvas(w, h), g = c.getContext("2d", { willReadFrequently: true })!;
    g.translate(w / 2, h / 2); g.rotate(-a); g.translate(-cx, -cy); g.drawImage(src, R.x, R.y);
    const px = g.getImageData(0, 0, w, h).data, ox0 = cx - w / 2, oy0 = cy - h / 2;
    const parts = (el.parts ?? []).map(([p, q, r, s]) => [Math.round(p - ox0), Math.round(q - oy0), Math.round(r - ox0), Math.round(s - oy0)] as [number, number, number, number]);
    const L = await vision.current!.run<{ bg: Uint8ClampedArray; cover: Float32Array; ink: [number, number, number]; hole: Uint8Array }>({ op: "line", px, w, h, parts });
    const fit = await fitter(L.cover, w, h, words, { top: (el.top ?? up.y) - oy0, base: (el.base ?? up.y + up.h) - oy0, ink: hex(L.ink) });
    const under = new Uint8ClampedArray(L.bg);
    for (let i = 0; i < w * h; i++) under[i * 4 + 3] = L.hole[i] ? 255 : 0;
    // The upright background patch, turned back into the picture's frame.
    const flat = fromPixels(under, w, h), U = clampR(grow(el, pad + 2), d), back = new OffscreenCanvas(U.w, U.h), bg = back.getContext("2d")!;
    bg.translate(cx - U.x, cy - U.y); bg.rotate(a); bg.drawImage(flat, -w / 2, -h / 2);
    const t0: TextO = {
      kind: "text", id: newId(), x: ox0 + fit.ox, y: oy0 + fit.oy, w: 0, rot: ((ang % 360) + 360) % 360, text: words, font: fit.font, family: fit.family,
      size: fit.size, weight: fit.weight, italic: fit.italic, under_line: false, color: hex(L.ink), align: "left", ls: fit.ls, lh: 1.2,
      bg: "", pad: 0, radius: 0, gamma: fit.gamma, legible: fit.legible, dpr: fit.dpr, orig: words, under: { x: U.x, y: U.y, w: U.w, h: U.h, asset: keep(back) },
    };
    // The text turns about its own box's middle; moved so that's the same as turning about the line's.
    const f = frameOf({ ...t0, rot: 0 })!, fx = f.x + f.w / 2 - cx, fy = f.y + f.h / 2 - cy;
    const dx = Math.cos(a) * fx - Math.sin(a) * fy - fx, dy = Math.sin(a) * fx + Math.cos(a) * fy - fy;
    return { ...t0, x: t0.x + dx, y: t0.y + dy };
  };

  // A line on a circle, retyped: its band unrolled into a strip (arc.ts) and matched there like
  // any line, then set back on its circle; the background rebuilt in the strip is wrapped back.
  const arcLine = async (el: Elem, words: string, fitter: Fitter): Promise<TextO> => {
    const d = docRef.current.doc, up = el.up!, C = el.arc!;
    const pad = Math.max(4, Math.round(up.h * 0.5));
    const u0 = Math.floor(up.x - pad), v0 = Math.floor(up.y - pad), w = Math.ceil(up.w + 2 * pad), h = Math.ceil(up.h + 2 * pad);
    const R = clampR(grow(el, pad + 4), d), src = pictureAt(d, R);
    // Bilinear look-up of 4 channels in a w × h RGBA buffer.
    const sample = (b: Uint8ClampedArray, bw: number, bh: number, x: number, y: number, out: Uint8ClampedArray, o: number) => {
      const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y;
      for (let ch = 0; ch < 4; ch++) {
        let v = 0, wt = 0;
        for (const [dx, dy, k] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]] as const) {
          const xx = Math.max(0, Math.min(bw - 1, X + dx)), yy = Math.max(0, Math.min(bh - 1, Y + dy));
          v += b[(yy * bw + xx) * 4 + ch] * k; wt += k;
        }
        out[o + ch] = v / (wt || 1);
      }
    };
    const px = new Uint8ClampedArray(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const [X, Y] = bendPt(C, u0 + i + 0.5, v0 + j + 0.5);
      sample(src, R.w, R.h, X - R.x - 0.5, Y - R.y - 0.5, px, (j * w + i) * 4);
    }
    const parts = (el.parts ?? []).map(([p, q, r, t]) => [Math.round(p - u0), Math.round(q - v0), Math.round(r - u0), Math.round(t - v0)] as [number, number, number, number]);
    const ink = arcInk.current.get(el);
    const coverage = ink ? new Float32Array(w * h) : undefined;
    if (ink && coverage) {
      const { image, scale } = ink;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const x = Math.floor((u0 + i + 0.5 - ink.x) * scale);
        const y = Math.floor((v0 + j + 0.5 - ink.y) * scale);
        if (x >= 0 && x < image.w && y >= 0 && y < image.h) coverage[j * w + i] = 1 - image.data[y * image.w + x] / 255;
      }
    }
    // Display lettering can leave a shadow outside the detected ink. Clear
    // the full glyph boxes on shallow arcs, and preserve artwork on tight seals.
    const shallowDisplay = Math.abs(C.R) > up.h * 5 && (el.base ?? 0) - (el.top ?? 0) >= 64;
    const guide = !shallowDisplay && coverage ? Uint8Array.from(coverage, (v) => v > 0.24 ? 1 : 0) : undefined;
    const L = await vision.current!.run<{ bg: Uint8ClampedArray; cover: Float32Array; ink: [number, number, number]; hole: Uint8Array }>({ op: "line", px, w, h, parts, guide });
    const o = { top: (el.top ?? up.y) - v0, base: (el.base ?? up.y + up.h) - v0, ink: hex(L.ink) };
    const serif = coverage && /^[A-Z ]+$/.test(words) && displaySerifs(coverage, w, h, o.base - o.top);
    const fit = serif
      ? { ...quickFit(coverage, w, h, { ...o, font: "sys-georgia", family: 'Georgia, "Times New Roman", serif' }), weight: 700 }
      : await fitter(coverage ?? L.cover, w, h, words, o);
    // The background rebuilt in the strip, wrapped back onto the picture (its alpha: the hole).
    const under = new Uint8ClampedArray(L.bg);
    for (let i = 0; i < w * h; i++) under[i * 4 + 3] = L.hole[i] ? 255 : 0;
    const back = new Uint8ClampedArray(R.w * R.h * 4);
    for (let j = 0; j < R.h; j++) for (let i = 0; i < R.w; i++) {
      const [u, v] = unbendPt(C, R.x + i + 0.5, R.y + j + 0.5), x = u - u0 - 0.5, y = v - v0 - 0.5;
      if (x < -1 || y < -1 || x > w || y > h) continue;
      sample(under, w, h, x, y, back, (j * R.w + i) * 4);
    }
    const t0: TextO = {
      kind: "text", id: newId(), x: 0, y: 0, w: 0, rot: 0, text: words, font: fit.font, family: fit.family,
      size: fit.size, weight: fit.weight, italic: fit.italic, under_line: false, color: hex(L.ink), align: "left", ls: fit.ls, lh: 1.2,
      bg: "", pad: 0, radius: 0, gamma: fit.gamma, legible: fit.legible, dpr: fit.dpr, orig: words, under: { x: R.x, y: R.y, w: R.w, h: R.h, asset: keep(fromPixels(back, R.w, R.h)) },
    };
    // Where the fit put the baseline's middle in the strip, and so on the circle.
    // (Nothing typed yet: the new words are centred where the old ones were.)
    const tw = layout(t0).width, ms = up.x + up.w / 2;
    const vb = el.base ?? up.y + up.h, [ax, ay] = bendPt(C, ms, vb);
    const widthOnBaseline = up.w * Math.abs((C.R - vb) / C.R);
    return {
      ...t0, x: ax - tw / 2, y: ay, arc: { R: C.R - vb, a: (C.a ?? 0) + ms / C.R },
      anc: { k: "c", w: tw, s: fit.size, max: widthOnBaseline },
    };
  };

  // Retyping a line of the picture: its look matched, then typed in place.
  const retype = useCallback(async (el: Elem, at: Pt) => {
    // Already being matched (the second click of a double click, a tap while it works): that one
    // goes on; already open for typing: the caret moves.
    if (retyping.current === el.id) { retypeAt.current = at; return; }
    const mine = fits.current.get(el.id)?.id;
    if (mine !== undefined && edit.current?.id === mine) { editText(mine, at); return; }
    retyping.current = el.id; retypeAt.current = at;
    try { await retypeRef.current!(el); } finally { if (retyping.current === el.id) retyping.current = null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const retyping = useRef<number | null>(null), retypeAt = useRef<Pt>([0, 0]), retypeRef = useRef<((el: Elem) => Promise<void>) | null>(null);
  // A line of the picture as a text object in its own look (font, size, colour, place, angle or
  // curve), with the background rebuilt under it; once per line.
  // The full match: every candidate font, weight, spacing and drawing mode (retype.ts), after it
  // the served fonts are loaded. The quick one: a first guess from the letters' height and weight.
  const fullFit: Fitter = async (cover, w, h, words, o) => fitAnywhere(vision.current, cover, w, h, words, { ...o, faces: await matchFaces(words) });
  const lastFit = useRef<{ family: string; font: string } | null>(null);
  const quickFitter: Fitter = async (cover, w, h, _words, o) => quickFit(cover, w, h, { top: o.top, base: o.base, family: lastFit.current?.family, font: lastFit.current?.font });
  // Cached full match (translating every line wants it whole).
  const fitOf = async (el: Elem): Promise<TextO | null> => {
    const had = fits.current.get(el.id);
    if (had && !quickIds.current.has(had.id)) return had;
    const words = reads.current.get(el.id);
    if (words === undefined) return null;
    const obj = await makeFit(el, words, fullFit);
    fits.current.set(el.id, had ? { ...obj, id: had.id } : obj);
    return fits.current.get(el.id)!;
  };
  const quickIds = useRef(new Set<string>());
  const makeFit = async (el: Elem, words: string, fitter: Fitter): Promise<TextO> => {
    let obj: TextO;
    // A turned or curved line that couldn't be read: as one that could (its letters taken out
    // along its own path, the new words set on it), with a first guess at the look from the
    // letters alone (there are no words to match yet).
    if (!words && el.up && (el.angle || el.arc)) return el.angle ? turnedLine(el, "", quickFitter) : arcLine(el, "", quickFitter);
    if (!words) {
      // Text that couldn't be read (or a region marked as text): its letters taken out, and an
      // empty box in their place, colour and height for the new words.
      const d = docRef.current.doc, pad = Math.max(4, Math.round(el.h * 0.5)), C = clampR(grow(el, pad), d);
      const parts = (el.parts?.length && !el.angle && !el.arc ? el.parts : [[el.x, el.y, el.x + el.w - 1, el.y + el.h - 1]]).map(([a, b, c, e]) => [a - C.x, b - C.y, c - C.x, e - C.y] as [number, number, number, number]);
      const L = await vision.current!.run<{ bg: Uint8ClampedArray; cover: Float32Array; ink: [number, number, number]; hole: Uint8Array }>({ op: "line", px: pictureAt(d, C), w: C.w, h: C.h, parts });
      const under = new Uint8ClampedArray(L.bg);
      for (let i = 0; i < C.w * C.h; i++) under[i * 4 + 3] = L.hole[i] ? 255 : 0;
      const top = el.top ?? el.y + el.h * 0.15, base = el.base ?? el.y + el.h * 0.85;
      obj = {
        kind: "text", id: newId(), x: el.x, y: base, w: 0, rot: 0, text: "", font: "sys-ui", family: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
        size: Math.max(6, (base - top) / 0.72), weight: 600, italic: false, under_line: false, color: hex(L.ink), align: "left", ls: 0, lh: 1.2,
        bg: "", pad: 0, radius: 0, gamma: 1, legible: false, dpr: 1, orig: "", under: { x: C.x, y: C.y, w: C.w, h: C.h, asset: keep(fromPixels(under, C.w, C.h)) },
      };
      return withAnchor(el, obj);
    }
    if (el.angle && el.up) obj = await turnedLine(el, words, fitter);
    else if (el.arc && el.up) obj = await arcLine(el, words, fitter);
    else {
      const d = docRef.current.doc, pad = Math.max(4, Math.round(el.h * 0.5)), C = clampR(grow(el, pad), d);
      const px = pictureAt(d, C);
      const parts = (el.parts ?? [[el.x, el.y, el.x + el.w - 1, el.y + el.h - 1]]).map(([a, b, c, e]) => [a - C.x, b - C.y, c - C.x, e - C.y] as [number, number, number, number]);
      const ink = arcInk.current.get(el);
      const guide = ink ? new Uint8Array(C.w * C.h) : undefined;
      if (ink && guide) {
        const top = el.top ?? el.y, base = el.base ?? el.y + el.h, rise = base - top;
        const first = Math.max(0, Math.floor(top - rise * 0.22 - C.y));
        const last = Math.min(C.h, Math.ceil(base + rise * 0.1 - C.y));
        for (let y = first; y < last; y++) for (let x = 0; x < C.w; x++) {
          const u = Math.floor((C.x + x + 0.5 - ink.x) * ink.scale);
          const v = Math.floor((C.y + y + 0.5 - ink.y) * ink.scale);
          if (u >= 0 && v >= 0 && u < ink.image.w && v < ink.image.h && ink.image.data[v * ink.image.w + u] < 210) guide[y * C.w + x] = 1;
        }
      }
      const L = await vision.current!.run<{ bg: Uint8ClampedArray; cover: Float32Array; ink: [number, number, number]; hole: Uint8Array }>({ op: "line", px, w: C.w, h: C.h, parts, guide });
      const fit = await fitter(L.cover, C.w, C.h, words, { top: (el.top ?? el.y) - C.y, base: (el.base ?? el.y + el.h) - C.y, ink: hex(L.ink) });
      // A decorative initial can throw off the whole-line font score.
      // For large capitals, check for repeated straight, heavy stems in
      // the original ink before accepting an italic or light substitute.
      const cap = (el.base ?? el.y + el.h) - (el.top ?? el.y);
      if (cap >= 72 && /^[A-Z][A-Z ]{3,}$/.test(words) && (fit.italic || fit.weight < 600)) {
        const y0 = Math.max(0, Math.round((el.top ?? el.y) - C.y + cap * 0.12));
        const y1 = Math.min(C.h, Math.round(y0 + cap * 0.76));
        let stems = 0;
        for (let x = 2; x < C.w - 1; x++) {
          let edge = 0;
          for (let y = y0; y < y1; y++) {
            const i = y * C.w + x;
            if (L.cover[i + 1] > 0.6 && L.cover[i - 2] <= 0.6) edge++;
          }
          if (edge > cap * 0.45) { stems++; x += 3; }
        }
        if (stems >= 3) {
          fit.italic = false;
          if (L.cover.reduce((sum, value) => sum + value, 0) > el.w * cap * 0.4) fit.weight = Math.max(700, fit.weight);
        }
      }
      const under = new Uint8ClampedArray(L.bg);
      for (let i = 0; i < C.w * C.h; i++) under[i * 4 + 3] = L.hole[i] ? 255 : 0;
      obj = {
        kind: "text", id: newId(), x: C.x + fit.ox, y: C.y + fit.oy, w: 0, rot: 0, text: words, font: fit.font, family: fit.family,
        size: fit.size, weight: fit.weight, italic: fit.italic, under_line: false, color: hex(L.ink), align: "left", ls: fit.ls, lh: 1.2,
        bg: "", pad: 0, radius: 0, gamma: fit.gamma, legible: fit.legible, dpr: fit.dpr, orig: words, under: { x: C.x, y: C.y, w: C.w, h: C.h, asset: keep(fromPixels(under, C.w, C.h)) },
      };
    }
    return withAnchor(el, obj);
  };
  // The thin frame round a line, where no box was found (an outlined panel): the nearest strong
  // upright edge each side of it, along its rows (a border runs through them all; the paper
  // between doesn't). Both or neither.
  const walls = (el: Elem): { x: number; w: number } | null => {
    const d = docRef.current.doc, y0 = Math.round(el.y + el.h * 0.2), y1 = Math.round(el.y + el.h * 0.8);
    if (y1 <= y0) return null;
    const R = { x: 0, y: y0, w: d.w, h: y1 - y0 + 1 }, px = pictureAt(d, R), rows = R.h;
    const at = (x: number, y: number) => (y * d.w + x) * 4;
    const edge = (from: number, dir: 1 | -1): number | null => {
      // The paper just past the line's end, row by row.
      const ref = Array.from({ length: rows }, (_, y) => at(Math.max(0, Math.min(d.w - 1, from)), y));
      for (let x = from + dir, n = 0; x >= 0 && x < d.w && n < d.w; x += dir, n++) {
        let hit = 0;
        for (let y = 0; y < rows; y++) { const i = at(x, y), j = ref[y]; if (Math.abs(px[i] - px[j]) + Math.abs(px[i + 1] - px[j + 1]) + Math.abs(px[i + 2] - px[j + 2]) > 90) hit++; }
        if (hit >= rows * 0.8) return x;
      }
      return null;
    };
    const l = edge(Math.round(el.x) - 3, -1), r = edge(Math.round(el.x + el.w) + 3, 1);
    if (l === null || r === null) return null;
    // A frame's two sides are one colour (its border); two unrelated edges seldom are.
    const ym = rows >> 1, a = at(l, ym), c = at(r, ym);
    return Math.abs(px[a] - px[c]) + Math.abs(px[a + 1] - px[c + 1]) + Math.abs(px[a + 2] - px[c + 2]) < 60 ? { x: l, w: r - l } : null;
  };
  // How a level line sits in what holds it (the box or pill it's in, else the picture): centred,
  // or set against the right, its words grow from that point when retyped (TextO.anc).
  const withAnchor = (el: Elem, o: TextO): TextO => {
    if (o.arc || o.rot) return o;
    // A display title can fill the entire space between ornamental borders.
    // Use its ink center even if its substitute font has different advances.
    const pageWidth = docRef.current.doc.w;
    if (el.w > pageWidth * 0.7 && el.h >= 72 && Math.abs(el.x + el.w / 2 - pageWidth / 2) < pageWidth * 0.025) {
      const w = layout(o).width;
      return { ...o, x: el.x + (el.w - w) / 2, anc: { k: "c", w, s: o.size, max: el.w } };
    }
    // (The smallest box found round it: a line found from a click doesn't know its box.)
    const d = docRef.current.doc, cx = el.x + el.w / 2, cy = el.y + el.h / 2;
    const around = elemsRef.current.filter((q) => q.kind === "box" && q.w > el.w && q.x <= el.x && q.x + q.w >= el.x + el.w && q.y <= cy && q.y + q.h >= cy && inRect(q, cx, cy, 0)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
    const box = (el.parent && elemsRef.current.find((q) => q.id === el.parent)) || around || walls(el) || { x: 0, w: d.w };
    const L0 = el.x, L1 = el.x + el.w, slack = Math.max(0.03 * box.w, 0.4 * el.h);
    const mid = Math.abs((L0 + L1) / 2 - (box.x + box.w / 2)), right = Math.abs(L1 - (box.x + box.w)), left = Math.abs(L0 - box.x);
    // (A line filling its holder edge to edge is centred and left-set both: left wins, as text runs.)
    // (Nothing typed yet: the empty line starts at the old one's middle or end.)
    // Room to grow: to the holder's edges less the margin the old line kept from the nearer one.
    const gap = Math.max(0, Math.min(left, Math.abs(box.x + box.w - L1)));
    const set = (k: "c" | "e", f: number): TextO => { const W = layout(o).width; return { ...o, x: o.text ? o.x : L0 + el.w * f - W * f, anc: { k, w: W, s: o.size, max: k === "c" ? box.w - 2 * gap : L1 - box.x - gap } }; };
    // A line starting where a line near it starts (but not centred with it) is in a left-set
    // column, wherever it happens to sit in the picture: a screen's heading over its text.
    const cm = (L0 + L1) / 2, column = elemsRef.current.some((q) => {
      // (A line next to it, above or below, of a like size: not one far down the page.)
      const u = Math.min(el.h, q.h), gap = Math.max(q.y - (el.y + el.h), el.y - (q.y + q.h));
      return q.kind === "text" && q.id !== el.id && gap > -0.5 * u && gap < 1.2 * Math.max(el.h, q.h) && Math.max(el.h, q.h) < 2.5 * u && Math.abs(q.x - L0) < 0.3 * u && Math.abs(q.x + q.w / 2 - cm) > 0.5 * u;
    });
    if (column) return o;
    if (mid < slack && left > slack) return set("c", 0.5);
    if (right < slack && left > 3 * slack) return set("e", 1);
    return o;
  };
  // The full match, after the line has opened with the first guess: its font, size, weight,
  // spacing and place put on the text in place (what was typed and the caret kept), unless the
  // person has set the look themselves meanwhile.
  const refining = useRef(new Set<number>()), settling = useRef(new Set<Promise<void>>());
  // Every full match still running, finished: what export and copy wait for, so they never take
  // a first guess.
  const settled = async () => {
    endEdit();
    while (settling.current.size) await Promise.allSettled([...settling.current]);
  };
  const refineLine = (el: Elem, first: TextO) => {
    const p = refineNow(el, first).finally(() => settling.current.delete(p));
    settling.current.add(p);
    return p;
  };
  const refineNow = async (el: Elem, first: TextO) => {
    const words = reads.current.get(el.id);
    if (!words || refining.current.has(el.id)) return;
    refining.current.add(el.id);
    const base = docRef.current.doc.base, cache = fits.current;
    try {
      const full = await makeFit(el, words, fullFit);
      if (docRef.current.doc.base !== base || cache !== fits.current) return;
      // (And for what's been typed meanwhile: its true width places it.)
      { const now = (edit.current ? (find(edit.current.work, first.id) as TextO | null) : null)?.text ?? ""; if (DEVANAGARI.test(now + words)) { await ensureDeva(now + words); clearLayouts(); } }
      if (cache !== fits.current) return;
      lastFit.current = { family: full.family, font: full.font };
      quickIds.current.delete(first.id);
      fits.current.set(el.id, { ...full, id: first.id });
      // (The size it's set at, not one fitting longer words made it: that's not the person's choice.)
      const look = (o: TextO) => [o.font, o.family, o.anc?.s ?? o.size, o.weight, o.italic, o.ls].join("|");
      const E = edit.current, inWork = E ? (find(E.work, first.id) as TextO | null) : null;
      const cur = inWork ?? (find(docRef.current.doc, first.id) as TextO | null);
      if (!cur || look(cur) !== look(first)) return;
      // (Its anchor from the full match too: what's been typed meanwhile is placed from it.)
      const next: TextO = anchored({ ...cur, x: full.x, y: full.y, size: full.size, font: full.font, family: full.family, weight: full.weight, italic: full.italic, ls: full.ls, gamma: full.gamma, legible: full.legible, dpr: full.dpr, rot: full.rot, arc: full.arc, anc: full.anc }, true);
      if (E && inWork) {
        // A later edit may be cancelled. Keep the prior line's final face in
        // both the committed image and the active edit's rollback snapshot.
        if (E.id !== first.id && find(E.before, first.id)) {
          E.before = put(E.before, next);
          docRef.current.amend(put(docRef.current.doc, next));
          setDoc(docRef.current.doc);
          persist();
        }
        E.work = put(E.work, next); show(E.work); setWork(E.work);
        const box = ta.current, { s: a, e: b } = caretRef.current;
        if (box && document.activeElement === box) box.setSelectionRange(a, b);
        stage.current?.redraw();
      } else {
        // Already typed and closed: the look put on the committed text, as part of that same step.
        docRef.current.amend(put(docRef.current.doc, next));
        setDoc(docRef.current.doc); show(docRef.current.doc); persist();
      }
    } finally { refining.current.delete(el.id); }
  };

  const retypeNow = useCallback(async (el: Elem) => {
    const at = (): Pt => retypeAt.current;
    const d = docRef.current.doc;
    const cache = fits.current;
    const stale = () => cache !== fits.current || retyping.current !== el.id || docRef.current.doc.base !== d.base;
    // This line's own retyped text, if it has one (another line's, bigger, can reach over it).
    const mine = fits.current.get(el.id)?.id;
    const middle = el.arc && el.up
      ? bendPt(el.arc, el.up.x + el.up.w / 2, ((el.top ?? el.up.y) + (el.base ?? el.up.y + el.up.h)) / 2)
      : [el.x + el.w / 2, el.y + el.h / 2] as Pt;
    const have = d.objects.find((o) => o.kind === "text" && o.orig !== undefined &&
      (mine !== undefined ? o.id === mine : o.orig === reads.current.get(el.id) && textHit(o, ...middle, 2)));
    if (have) { select({ k: "obj", id: have.id }); editText(have.id, at()); return; }
    setNote(t("Matching the line's font…"));
    if (!reads.current.has(el.id) && readDone.current) await readDone.current;
    if (stale()) return;
    // Opened at once with a first guess at the look; the full match follows and is put on in place.
    let obj = fits.current.get(el.id) ?? null;
    const words = reads.current.get(el.id);
    // Hindi: its face here before anything is measured, so the line is placed by its true width.
    if (words && DEVANAGARI.test(words)) { await ensureDeva(words); clearLayouts(); }
    if (stale()) return;
    if (!obj && words !== undefined) {
      obj = await makeFit(el, words, words ? quickFitter : fullFit);
      if (stale()) return;
      if (words) quickIds.current.add(obj.id);
      fits.current.set(el.id, obj);
    }
    if (!obj) { ta.current?.blur(); setNote(t("Couldn't read this line. Try the Text tool to type over it.")); return; }
    setNote("");
    if (quickIds.current.has(obj.id)) void refineLine(el, obj);
    if (edit.current) endEdit();
    const work = add(docRef.current.doc, obj);
    edit.current = { id: obj.id, before: docRef.current.doc, work, retype: true };
    setWork(work);
    show(work);
    select({ k: "obj", id: obj.id });
    editText(obj.id, at());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editText, endEdit, select, show, t]);
  useEffect(() => { retypeRef.current = retypeNow; }, [retypeNow]);

  // ---------------------------------------------------------------- a click on words
  // The line under a click, found from the click alone (textpick.ts), read, and opened for typing:
  // it doesn't need the look at the whole picture to have found it. Lines found this way are kept,
  // so a click on one again opens it at once.
  const arcInk = useRef(new WeakMap<Elem, ArcInk>());
  const picks = useRef<Elem[]>([]), pending = useRef<{ x: number; y: number; token: number } | null>(null), clickTok = useRef(0), clickAt = useRef<Pt>([0, 0]), unread = useRef<{ r: Rect; p: Picked } | null>(null), clickGen = useRef(0);
  // On a found line: within its letters' run, between a little over its capitals and a little under
  // its baseline (not its descenders' or accents' reach, which go over the lines next to it).
  const onLine = (e: Elem, x: number, y: number) => {
    let u = x, v = y;
    const U = e.up ?? { x: e.x, y: e.y, w: e.w, h: e.h };
    if (e.arc) [u, v] = unbendPt(e.arc, x, y);
    else if (e.angle) { const a = (-e.angle * Math.PI) / 180, cx = U.x + U.w / 2, cy = U.y + U.h / 2, c = Math.cos(a), s = Math.sin(a); u = cx + (x - cx) * c - (y - cy) * s; v = cy + (x - cx) * s + (y - cy) * c; }
    const top = e.top ?? U.y, base = e.base ?? U.y + U.h, r = Math.max(2, base - top);
    return u >= U.x - 0.2 * r && u <= U.x + U.w + 0.2 * r && v >= top - 0.2 * r && v <= base + 0.15 * r;
  };
  // The center of a curved line's bounding box can land on a different line.
  const lineCenter = (line: Elem): [number, number] => line.arc && line.up
    ? bendPt(line.arc, line.up.x + line.up.w / 2, ((line.top ?? line.up.y) + (line.base ?? line.up.y + line.up.h)) / 2)
    : [line.x + line.w / 2, line.y + line.h / 2];
  const selectableText = (line: Elem, pageHeight: number) => line.kind === "text" &&
    !!reads.current.get(line.id) && (!!line.arc || line.h <= pageHeight * 0.16);
  // How long each step of a click took (pick, read, open), kept for the test harness only.
  const stamp = () => {
    const t0 = performance.now(), out: Record<string, number> = {};
    if (typeof navigator !== "undefined" && navigator.webdriver) (window as unknown as { __clickTimes: unknown }).__clickTimes = out;
    let last = t0;
    return (k: string) => { const n = performance.now(); out[k] = Math.round(n - last); out.total = Math.round(n - t0); last = n; };
  };
  // A logo or badge: a round box (or a small square one) holding one line of words that fills
  // most of it (a school's crest, an app's icon). A click takes it whole, to move, resize or
  // replace; its words are edited on a double click. A pill or button (wide) or a card (several
  // lines, or words small in it) isn't one: its words open on a click.
  const badgeOf = (under: Elem | null): Elem | null => {
    const els = elemsRef.current, d = docRef.current.doc;
    const box = under?.kind === "box" ? under : under?.kind === "text" && under.parent ? els.find((q) => q.id === under.parent) ?? null : null;
    if (!box || box.kind !== "box") return null;
    // (Its letters may not have been found as a line of their own: none, or one, in it.)
    const kids = els.filter((q) => q.kind === "text" && q.parent === box.id);
    if (kids.length > 1 || (kids.length === 1 && kids[0].w < 0.4 * box.w)) return null;
    const asp = box.w / box.h, small = Math.max(box.w, box.h) <= 0.4 * Math.min(d.w, d.h);
    // (About as wide as tall: a pill or chip, round-ended but wide, holds words to click into.)
    return asp > 0.7 && asp < 1.4 && (box.round || small) ? box : null;
  };
  const clickText = useCallback(async (x: number, y: number, under: Elem | null, force = false) => {
    const badge = force ? null : badgeOf(under);
    if (badge) {
      ta.current?.blur();
      pending.current = null; clickTok.current++;
      select({ k: "el", id: badge.id });
      setNote(t("Double-click to edit the words in it."));
      return;
    }
    // A second click on the same spot while the first is still being worked out (a double
    // click): that one goes on, with the caret where this one is. A click elsewhere takes over.
    clickAt.current = [x, y];
    const was = pending.current;
    if (was && Math.hypot(was.x - x, was.y - y) < 6) return;
    const token = ++clickTok.current;
    const known = picks.current.find((e) => onLine(e, x, y));
    if (known) { pending.current = null; void retype(known, [x, y]); return; }
    pending.current = { x, y, token };
    // Stale: a drag started since (moving the part this click chose), or a later click took over.
    const gen = clickGen.current, stale = () => gen !== clickGen.current || token !== clickTok.current;
    const readingNote = t("Reading…");
    const showReading = window.setTimeout(() => { if (!stale()) setNote(readingNote); }, 180);
    try {
      const d = docRef.current.doc;
      const T = stamp();
      const worker = vision.current!;
      const hint = elemsRef.current.filter((line) =>
        (line.kind === "text" || line.suspect) && !line.arc && !line.angle &&
        (line.parts?.length ?? 0) >= 3 && line.w >= 1.5 * line.h && onLine(line, x, y)
      ).sort((a, b) => a.h - b.h)[0];
      if (hint) select({ k: "el", id: hint.id });
      let p: Picked | null = null;
      if (hint && d.w * d.h >= 1_000_000) {
        const r = clampR(grow(hint, Math.max(24, Math.round(hint.h * 0.65))), d);
        const local = await worker.run<Picked | null>({
          op: "pick", px: pictureAt(d, r), w: r.w, h: r.h, x: x - r.x, y: y - r.y,
        });
        if (local && !local.arc && !local.angle && local.w >= hint.w * 0.75 &&
          local.x > 1 && local.x + local.w < r.w - 1) {
          const offset = (box: Rect) => ({ ...box, x: box.x + r.x, y: box.y + r.y });
          p = {
            ...local, x: local.x + r.x, y: local.y + r.y, up: offset(local.up),
            parts: local.parts.map(([a, b, c, d]) => [a + r.x, b + r.y, c + r.x, d + r.y]),
            top: local.top + r.y, base: local.base + r.y,
            letter: { ...local.letter, ...offset(local.letter) },
          };
        }
      }
      if (stale()) return;
      if (!p) p = await worker.run<Picked | null>({
        op: "pick", px: pictureAt(d, { x: 0, y: 0, w: d.w, h: d.h }), w: d.w, h: d.h, x, y,
      });
      T("pick");
      let words = "", sure = 0;
      if (p) {
        const { readLineImage } = await import("@/lib/kit/lib/textread");
        const r = await readLineImage(p.image, readLang.current, !!p.arc).catch(() => null);
        T("read");
        const raw = r?.text.trim() ?? "";
        const t2 = p.arc ? raw.replace(/^[/|\\]+\s*|\s*[/|\\]+$/g, "").trim() : raw;
        const al = (t2.match(/[\p{L}\p{N}]/gu) ?? []).length;
        // Words, not marks: a drawing clicked gives a few unsure shapes.
        if (r && al >= 1 && al / Math.max(1, t2.replace(/\s/g, "").length) >= 0.5 && (al >= 3 || r.conf >= 60)) { words = t2; sure = r.conf; }
        // The look at the whole picture may have read this same line more surely (small print is
        // read there three ways and voted on): its words then.
        let had: [string, number] | null = null;
        for (const e of elemsRef.current) {
          const w = e.kind === "text" ? reads.current.get(e.id) : undefined, c = readConf.current.get(e.id) ?? 0;
          if (!w || (p.arc && DEVANAGARI.test(words)) || !(p.x <= e.x + e.w / 2 && e.x + e.w / 2 <= p.x + p.w && p.y <= e.y + e.h / 2 && e.y + e.h / 2 <= p.y + p.h)) continue;
          if (Math.abs(e.w - p.w) > 0.25 * p.w || (had && had[1] >= c)) continue;
          had = [w, c];
        }
        if (had && (!words || had[1] > (r?.conf ?? 0) + 3)) { words = had[0]; sure = had[1]; }
        // The same letters, one with the punctuation the other dropped (a comma read on the whole
        // picture, lost on the line alone): the fuller one. Matching against the wrong words picks
        // the wrong font.
        else if (had && words) {
          const bare = (x: string) => x.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
          if (bare(had[0]) === bare(words) && had[0].replace(/\s/g, "").length > words.replace(/\s/g, "").length) { words = had[0]; sure = Math.max(sure, had[1]); }
        }
        // Tests (automated browsers only) set window.__shotNoRead to have lines found but not read.
        if (navigator.webdriver && (window as unknown as { __shotNoRead?: boolean }).__shotNoRead) { words = ""; sure = 0; }
      }
      // (Superseded by a later click: that one owns the typing box now, so it's left alone.)
      if (stale()) { if (token === clickTok.current) ta.current?.blur(); return; }
      const unreadCurve = !!p?.arc && !words && (p.letters >= 4 || (p.arc.R < 0 && p.letters >= 3));
      if (p && !words && p.letters >= 3 && !unreadCurve) {
        // Found, but not read: chosen as a region, to type over (Panel: "Type over it").
        ta.current?.blur();
        select({ k: "area", r: { x: p.x, y: p.y, w: p.w, h: p.h }, pts: null });
        unread.current = { r: { x: p.x, y: p.y, w: p.w, h: p.h }, p };
        setNote(t("Couldn't read this text. Choose Type over it to replace it."));
        return;
      }
      // No words there: the part the click chose (Stage, at once) stays chosen.
      if (!p || (!words && !unreadCurve)) { ta.current?.blur(); void under; return; }
      const id = nextLineId.current++;
      const el: Elem = { id, kind: "text", parent: 0, x: p.x, y: p.y, w: p.w, h: p.h, parts: p.parts, top: p.top, base: p.base, dark: p.dark, ...(p.arc ? { arc: p.arc, up: p.up } : p.angle ? { angle: p.angle, up: p.up } : {}) };
      if (p.arcInk) arcInk.current.set(el, p.arcInk);
      reads.current.set(id, words);
      picks.current.push(el);
      // In place of what the look at the whole picture took for this line (or pieces of it).
      elemsRef.current = [...elemsRef.current.filter((e) => !(e.kind === "text" && onLine(el, ...lineCenter(e)))), el];
      setElems(elemsRef.current);
      pending.current = null;
      await retype(el, clickAt.current);
      T("open");
      if (unreadCurve && edit.current) {
        setNote(t("Couldn't read this text. Type new words in its place."));
        return;
      }
      // Read unsurely: never shown as if certain. The words open chosen whole (typing replaces
      // them) under a note to check them.
      if (sure < 80 && edit.current) {
        setNote(t("Read with low confidence. Check the words before you keep them."));
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const box = ta.current;
          if (!box || !edit.current) return;
          box.setSelectionRange(0, box.value.length);
          caretRef.current = { s: 0, e: box.value.length };
          stage.current?.redraw();
        }));
      }
    } finally {
      window.clearTimeout(showReading);
      if (token === clickTok.current) setNote((message) => message === readingNote ? "" : message);
      if (pending.current?.token === token) pending.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [select]);

  // A region typed over: its text taken out and a box opened in its place for new words. The line
  // found there and not read, when it's that one; else the region as drawn.
  const typeOver = useCallback(async () => {
    const s0 = selRef.current;
    if (s0?.k !== "area") return;
    const u = unread.current, same = u && Math.abs(u.r.x - s0.r.x) < 1 && Math.abs(u.r.y - s0.r.y) < 1 && Math.abs(u.r.w - s0.r.w) < 1;
    const id = nextLineId.current++;
    const el: Elem = same && u
      ? { id, kind: "text", parent: 0, x: u.p.x, y: u.p.y, w: u.p.w, h: u.p.h, parts: u.p.parts, top: u.p.top, base: u.p.base, dark: u.p.dark, ...(u.p.arc ? { arc: u.p.arc, up: u.p.up } : u.p.angle ? { angle: u.p.angle, up: u.p.up } : {}) }
      : { id, kind: "text", parent: 0, x: s0.r.x, y: s0.r.y, w: s0.r.w, h: s0.r.h, parts: [[s0.r.x, s0.r.y, s0.r.x + s0.r.w - 1, s0.r.y + s0.r.h - 1]] };
    reads.current.set(id, "");
    picks.current.push(el);
    // (In place of the lines that were there: it's typed over them.)
    elemsRef.current = [...elemsRef.current.filter((e) => !(e.kind === "text" && inRect(el, e.x + e.w / 2, e.y + e.h / 2, 0))), el];
    setElems(elemsRef.current);
    setNote("");
    ta.current?.focus({ preventScroll: true });
    await retype(el, [el.x + 1, el.y + el.h / 2]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const areaJob = useRef<Sel>(null);
  const [readingArea, setReadingArea] = useState(false);
  // Read the strongest text line inside the selection. A curved line may only
  // pass through the upper or lower part of a rectangular selection.
  const readHere = useCallback(async () => {
    const s0 = selRef.current;
    if (s0?.k !== "area" || areaJob.current === s0) return;
    areaJob.current = s0;
    const d = docRef.current.doc, r = s0.r;
    const stale = () => areaJob.current !== s0 || selRef.current !== s0 || docRef.current.doc !== d;
    setNote("");
    setReadingArea(true);
    try {
      let el: Elem | null = null, words = "";
      const C = clampR(r, d);
      // Leave enough background to identify tall letters that nearly fill the selection.
      const search = clampR(grow(C, Math.max(24, C.h * 0.5)), d);
      const inside = (box: Rect) => {
        const w = Math.min(C.x + C.w, box.x + box.w) - Math.max(C.x, box.x);
        const h = Math.min(C.y + C.h, box.y + box.h) - Math.max(C.y, box.y);
        return w >= box.w * 0.9 && h >= box.h * 0.82 && w >= C.w * 0.5;
      };
      const cached = elemsRef.current.filter((line) => selectableText(line, d.h) && inside(line))
        .sort((a, b) => b.w - a.w)[0];
      if (cached && !stale()) {
        setNote("");
        await retype(cached, lineCenter(cached));
        return;
      }
      const { readLineImage } = await import("@/lib/kit/lib/textread");
      if (stale()) return;
      const px = pictureAt(d, search);
      const x = C.x + C.w / 2 - search.x, y = C.y - search.y;
      const candidates = await vision.current!.run<Picked[]>({
        op: "pickBatch", px, w: search.w, h: search.h,
        seeds: (C.h > 120 ? [0.5, 0.24, 0.36, 0.68, 0.8] : [0.5]).map((v) => ({ x, y: y + v * C.h })),
      });
      const ranked = candidates.filter((line) => inside({ ...line, x: line.x + search.x, y: line.y + search.y }))
        .sort((a, b) => b.w - a.w);
      for (const p of ranked.slice(0, 3)) {
        if (stale()) return;
        const got = await readLineImage(p.image, readLang.current, !!p.arc).catch(() => null);
        if (got && /[\p{L}\p{N}]/u.test(got.text)) {
          words = got.text.replace(/^[|/\\]+\s*|\s*[|/\\]+$/g, "").trim();
          const offset = (box: Rect) => ({ ...box, x: box.x + search.x, y: box.y + search.y });
          const path = p.arc ? { arc: { ...p.arc, cx: p.arc.cx + search.x, cy: p.arc.cy + search.y }, up: p.up }
            : p.angle ? { angle: p.angle, up: offset(p.up) } : {};
          const parts = p.arc ? p.parts : p.parts.map(([x0, y0, x1, y1]): [number, number, number, number] => [x0 + search.x, y0 + search.y, x1 + search.x, y1 + search.y]);
          el = { id: 0, kind: "text", parent: 0, ...offset({ x: p.x, y: p.y, w: p.w, h: p.h }),
            parts, top: p.top + (p.arc ? 0 : search.y), base: p.base + (p.arc ? 0 : search.y), dark: p.dark, ...path };
          if (p.arcInk) arcInk.current.set(el, p.arcInk);
          break;
        }
      }
      if (stale()) return;
      if (!el) {
        // The box as one line: its letters' coverage, black on white, for the reader.
        const L = await vision.current!.run<{ cover: Float32Array }>({ op: "line", px: pictureAt(d, C), w: C.w, h: C.h, parts: [[0, 0, C.w - 1, C.h - 1]] });
        const data = new Uint8Array(C.w * C.h);
        for (let i = 0; i < data.length; i++) data[i] = Math.round(255 * (1 - L.cover[i]));
        const got = await readLineImage({ w: C.w, h: C.h, data }, readLang.current).catch(() => null);
        if (got && /[\p{L}\p{N}]/u.test(got.text) && got.conf >= 40) { words = got.text.trim(); el = { id: 0, kind: "text", parent: 0, ...C, parts: [[C.x, C.y, C.x + C.w - 1, C.y + C.h - 1]] }; }
      }
      if (stale()) return;
      if (!el) { setNote(t("No words found there. Choose Type over it to write new ones.")); return; }
      setNote("");
      // Other scans can publish lines while OCR is running.
      el.id = nextLineId.current++;
      reads.current.set(el.id, words);
      picks.current.push(el);
      const e0 = el;
      elemsRef.current = [...elemsRef.current.filter((e) => !(e.kind === "text" && (!e.arc || e0.arc) && onLine(e0, ...lineCenter(e)))), e0];
      setElems(elemsRef.current);
      ta.current?.focus({ preventScroll: true });
      await retype(e0, lineCenter(e0));
    } catch {
      if (!stale()) setNote(t("Couldn't read this area. Try a smaller selection."));
    } finally {
      if (areaJob.current === s0) {
        areaJob.current = null;
        setReadingArea(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  // ---------------------------------------------------------------- choosing any shape
  // What's chosen now, as a mask (a box or outline made into one).
  const maskOfSel = (s0: Sel): Mask | null => {
    if (s0?.k !== "area") return null;
    const d = docRef.current.doc;
    return s0.m ?? (s0.pts ? polyMask(s0.pts, d.w, d.h) : rectMask(s0.r, d.w, d.h));
  };
  const chooseMask = (m: Mask | null) => select(m ? { k: "area", r: boxOf(m), pts: null, m } : null);
  const selectShape = (shape: { r: Rect; pts: Pt[] | null } | { stroke: Pt[] }, op: MaskOp) => {
    const d = docRef.current.doc;
    const next = "stroke" in shape ? strokeMask(shape.stroke, styleRef.current.brush, d.w, d.h) : shape.pts ? polyMask(shape.pts, d.w, d.h) : rectMask(shape.r, d.w, d.h);
    chooseMask(combine(op === "set" ? null : maskOfSel(selRef.current), next, op));
  };
  // One letter: the letter under the point (its ink and soft edge), alone or added to what's chosen.
  const pickLetter = async (x: number, y: number, add: boolean) => {
    const d = docRef.current.doc, gen = clickGen.current;
    const p = await vision.current!.run<Picked | null>({ op: "pick", px: pictureAt(d, { x: 0, y: 0, w: d.w, h: d.h }), w: d.w, h: d.h, x, y });
    if (gen !== clickGen.current || docRef.current.doc !== d) return;
    if (!p) { setNote(t("No letter here.")); return; }
    setNote("");
    chooseMask(combine(add ? maskOfSel(selRef.current) : null, p.letter, add ? "add" : "set"));
  };
  // The wand: the colour under the point and what's like it (the touching area, or everywhere).
  const wandAt = (x: number, y: number, op: MaskOp) => {
    const d = docRef.current.doc, st = styleRef.current;
    const m = floodMask(pictureAt(d, { x: 0, y: 0, w: d.w, h: d.h }), d.w, d.h, x, y, st.tol, !st.wandAll);
    chooseMask(combine(op === "set" ? null : maskOfSel(selRef.current), m, op));
  };
  // Protecting the chosen area: its pixels as they are in the picture itself, kept over every
  // change to the picture from now on.
  const protectSel = useCallback(() => {
    const d = docRef.current.doc, m = maskOfSel(selRef.current);
    if (!m) return;
    const base = asset(d.base), prev = d.protect;
    const x0 = Math.min(m.x, prev?.x ?? m.x), y0 = Math.min(m.y, prev?.y ?? m.y);
    const x1 = Math.max(m.x + m.w, prev ? prev.x + prev.w : 0), y1 = Math.max(m.y + m.h, prev ? prev.y + prev.h : 0);
    const c = new OffscreenCanvas(x1 - x0, y1 - y0), g = c.getContext("2d")!;
    if (prev) g.drawImage(asset(prev.asset), prev.x - x0, prev.y - y0);
    const tile = new OffscreenCanvas(m.w, m.h), tg = tile.getContext("2d")!;
    tg.drawImage(base, -m.x, -m.y);
    const img = tg.getImageData(0, 0, m.w, m.h);
    for (let i = 0; i < m.w * m.h; i++) if (!m.d[i]) img.data[i * 4 + 3] = 0;
    tg.putImageData(img, 0, 0);
    g.drawImage(tile, m.x - x0, m.y - y0);
    commit({ ...d, protect: { x: x0, y: y0, w: x1 - x0, h: y1 - y0, asset: keep(c) } }, "Protect");
  }, [commit]);
  const clearProtect = useCallback(() => { const d = docRef.current.doc; if (d.protect) commit({ ...d, protect: undefined }, "Protect"); }, [commit]);

  // Every line read, translated (on this device; on the server only once the person has agreed)
  // and set in its own look in place of the original: one step to undo.
  const translateAll = useCallback(async (to: string, server: boolean): Promise<"ok" | "none" | "server" | "unable"> => {
    if (readDone.current) await readDone.current;
    const els = elemsRef.current.filter((e) => e.kind === "text" && reads.current.has(e.id));
    if (!els.length) return "none";
    const { translateText, detectLanguage, NeedsServer } = await import("@/lib/ai/translate-text");
    const src = els.map((e) => reads.current.get(e.id)!.replace(/\n/g, " "));
    const joined = src.join("\n"), from = (await detectLanguage(joined)) ?? "en";
    let out: string[];
    try { out = (await translateText(joined, from, to, { server })).text.split("\n"); } catch (e) { return e instanceof NeedsServer ? "server" : "unable"; }
    if (edit.current) endEdit();
    let d = docRef.current.doc;
    for (let i = 0; i < els.length; i++) {
      const tx = out[i]?.trim();
      if (!tx || tx === src[i]) continue;
      const obj = await fitOf(els[i]);
      if (!obj) continue;
      const have = find(d, obj.id) as TextO | null;
      d = have ? put(d, { ...have, text: tx }) : add(d, { ...obj, text: tx });
    }
    if (d !== docRef.current.doc) commit(d, "Translate");
    return "ok";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit, endEdit]);


  // Recolouring: the colour under a point (or a chosen box's surface).
  const recolorAt = useCallback(async (p: Pt, inside?: Elem) => {
    const d = docRef.current.doc, rc = recolorRef.current;
    const C = inside ? clampR(grow(inside, 1), d) : { x: 0, y: 0, w: d.w, h: d.h };
    const px = pictureAt(d, C);
    let sx = Math.floor(p[0]) - C.x, sy = Math.floor(p[1]) - C.y;
    if (inside?.color) {
      // A point of the box's own colour.
      const [r, g, b] = inside.color;
      outer: for (let y = Math.floor(C.h / 2); y < C.h; y++) for (let x = 0; x < C.w; x++) { const i = (y * C.w + x) * 4; if (Math.abs(px[i] - r) + Math.abs(px[i + 1] - g) + Math.abs(px[i + 2] - b) < 4) { sx = x; sy = y; break outer; } }
    }
    if (sx < 0 || sy < 0 || sx >= C.w || sy >= C.h) return;
    const to = [1, 3, 5].map((i) => parseInt(rc.to.slice(i, i + 2), 16)) as [number, number, number];
    const out = await vision.current!.run<Uint8ClampedArray>({ op: "recolor", px, w: C.w, h: C.h, sx, sy, to, tol: rc.tol, all: rc.all });
    const b = trim(out, C.w, C.h);
    if (!b) return;
    commit(add(docRef.current.doc, { kind: "patch", id: newId(), x: C.x + b.x, y: C.y + b.y, w: b.w, h: b.h, asset: keep(fromPixels(sub(out, C.w, b), b.w, b.h)), why: "recolor" }), "Recolour");
  }, [commit]);

  // ---------------------------------------------------------------- start: the stage, the worker, finding parts, reading text
  useLayoutEffect(() => {
    vision.current = new Vision();
    const st = new Stage(pane.current!, board.current!, svg.current!, ta.current!, {
      doc: () => docRef.current.doc, preview, commit, elems: () => elemsRef.current, tool: () => toolRef.current, setTool, sel: () => selRef.current, select,
      style: () => styleRef.current, lift, lifted, retype: (el, at) => void retype(el, at), editText, endEdit,
      selectShape: (shape, op) => selectShape(shape, op), wand: (x, y, op) => wandAt(x, y, op),
      readable: (el) => scanFocusRef.current === "text" && toolRef.current === "text"
        ? selectableText(el, docRef.current.doc.h) : !readOver.current || reads.current.has(el.id),
      // What a found line is: read surely, read unsurely (to check), or found and not read.
      lineState: (el) => (el.suspect ? "unread" : (readConf.current.get(el.id) ?? 100) < 80 ? "unsure" : "read"), clickText: (x, y, under, force) => void clickText(x, y, under, force), pickLetter: (x, y, add) => void pickLetter(x, y, add), dragging: () => { clickGen.current++; }, prime: () => { const b = ta.current; if (!b || edit.current) return; b.value = ""; b.dataset.wait = "1"; delete b.dataset.all; b.focus({ preventScroll: true }); },
      scanText: () => scanFocusRef.current === "text" && toolRef.current === "text",
      scanTextAt: (x, y) => elemsRef.current
        .filter((line) => selectableText(line, docRef.current.doc.h) && onLine(line, x, y))
        .sort((a, b) => ((a.base ?? a.h) - (a.top ?? 0)) - ((b.base ?? b.h) - (b.top ?? 0)))[0] ?? null,
      editing: () => (edit.current ? { id: edit.current.id, ...caretRef.current } : null), recolorAt: (p) => void recolorAt(p),
      crop: () => cropRef.current, setCrop: (r) => { cropRef.current = r; setCropBoxS(r); }, onZoom: (z) => setZoom(z),
    });
    stage.current = st;
    // For the end-to-end tests (automated browsers only): the document, the parts found, the view.
    if (navigator.webdriver) (window as unknown as { __shot: unknown }).__shot = { doc: () => docRef.current.doc, shown: () => shown.current, elems: () => elemsRef.current, reads: () => Object.fromEntries(reads.current), stage: st, hist: () => docRef.current.depth, matching: () => settling.current.size, sel: () => { const q = selRef.current; return q?.k === "area" && q.m ? { k: q.k, r: q.r, area: q.m.d.reduce((n, v) => n + v, 0) } : q; }, saving: () => saving() || !!saveTimer.current, engine: () => ({ ...engine(), fit: fitWhere(), legibleFrom: { system: legibleFrom("system-ui"), arial: legibleFrom("Arial") }, opsz: { system: opsz("system-ui"), arial: opsz("Arial") } }) };
    show(docRef.current.doc);
    st.fit();
    return () => { st.destroy(); vision.current?.stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const readText = useCallback(async (lang: string) => {
    const d = docRef.current.doc, base = asset(d.base);
    pageRead.current?.abort();
    const stop = new AbortController();
    pageRead.current = stop;
    const stale = () => stop.signal.aborted || docRef.current.doc.base !== d.base;
    setReading({ state: "reading", lang });
    readOver.current = false;
    readLang.current = lang;
    const job = (async () => {
      try {
        const { readEachLine, readLineImage, looksDevanagari } = await import("@/lib/kit/lib/textread");
        const px = pixelsOf(base, { x: 0, y: 0, w: base.width, h: base.height });
        const got = await readEachLine(px, base.width, base.height, lang, stop.signal, true);
        if (stale()) return;
        const map = new Map<number, string>(), conf = readConf.current = new Map<number, number>();
        // Turned lines (found only by reading): added as parts of their own.
        const turned = got.filter((r) => r.line.angle);
        if (turned.length) {
          const keepEls = elemsRef.current.filter((e) => !(e.kind === "text" && turned.some((r) => { const l = r.line, cx = e.x + e.w / 2 - (l.x + l.w / 2), cy = e.y + e.h / 2 - (l.y + l.h / 2); return Math.hypot(cx, cy) < Math.max(l.w, l.h) / 2; })));
          const add2: Elem[] = turned.map((r) => {
            const l = r.line, a = (l.angle! * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
            const W2 = l.w * c + l.h * s, H2 = l.w * s + l.h * c, cx = l.x + l.w / 2, cy = l.y + l.h / 2;
            const e: Elem = { id: nextLineId.current++, kind: "text", parent: 0, x: cx - W2 / 2, y: cy - H2 / 2, w: W2, h: H2, parts: l.parts, top: l.top, base: l.base, dark: l.pol === "dark", angle: l.angle, up: { x: l.x, y: l.y, w: l.w, h: l.h } };
            map.set(e.id, r.text); conf.set(e.id, r.conf);
            return e;
          });
          elemsRef.current = [...keepEls, ...add2];
          setElems(elemsRef.current);
        }
        // Lines on circles: parts of their own too, in place of what was taken for level text there.
        const curved = got.filter((r) => r.line.arc);
        const onIt = (r: (typeof got)[number], x: number, y: number) => { const l = r.line, [u, v] = unbendPt(l.arc!, x, y); return u >= l.x - 2 && u <= l.x + l.w + 2 && v >= l.y - l.h * 0.3 && v <= l.y + l.h * 1.3; };
        if (curved.length) {
          // (By its letters: a line read across the curve as if level sits partly off it.)
          const across = (e: Elem, r: (typeof got)[number]) => { const ps = e.parts?.length ? e.parts : [[e.x, e.y, e.x + e.w, e.y + e.h] as [number, number, number, number]]; return ps.filter(([a, b, c, d]) => onIt(r, (a + c) / 2, (b + d) / 2)).length >= ps.length * 0.3; };
          const keepEls = elemsRef.current.filter((e) => !(e.kind === "text" && !e.arc && curved.some((r) => (e.angle ? onIt(r, e.x + e.w / 2, e.y + e.h / 2) : across(e, r)))));
          const add2: Elem[] = curved.map((r) => {
            const l = r.line;
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (let i = 0; i <= 16; i++) for (const v of [l.y, l.y + l.h]) { const [X, Y] = bendPt(l.arc!, l.x + (l.w * i) / 16, v); x0 = Math.min(x0, X); y0 = Math.min(y0, Y); x1 = Math.max(x1, X); y1 = Math.max(y1, Y); }
            const e: Elem = { id: nextLineId.current++, kind: "text", parent: 0, x: x0, y: y0, w: x1 - x0, h: y1 - y0, parts: l.parts, top: l.top, base: l.base, dark: l.pol === "dark", arc: l.arc, up: { x: l.x, y: l.y, w: l.w, h: l.h } };
            map.set(e.id, r.text); conf.set(e.id, r.conf);
            return e;
          });
          elemsRef.current = [...keepEls, ...add2];
          setElems(elemsRef.current);
        }
        // Each line read goes to the one part it is: the level text part its letters lie on most
        // (a heading's box can reach over the words round it, which aren't its own).
        const level = elemsRef.current.filter((e) => e.kind === "text" && !e.angle && !e.arc);
        const byEl = new Map<number, typeof got>();
        const scanOnly: Elem[] = [];
        const cover = (ps: [number, number, number, number][], qs: [number, number, number, number][]) => {
          let n = 0;
          for (const p of ps) for (const q of qs) n += Math.max(0, Math.min(p[2], q[2]) - Math.max(p[0], q[0]) + 1) * Math.max(0, Math.min(p[3], q[3]) - Math.max(p[1], q[1]) + 1);
          return n;
        };
        // Readings of a drawing (magnets read as "® 4 <3 2"): few letters, mostly marks, unsure.
        const words = (r: (typeof got)[number]) => {
          const t = r.text.replace(/\s/g, ""), al = (t.match(/[\p{L}\p{N}]/gu) ?? []).length;
          if (al / Math.max(1, t.length) < 0.6) return false;
          return al >= 4 || r.conf >= 85;
        };
        // (A level reading of part of a curved line, its flat middle, is the curved line's.)
        for (const r of got.filter((r) => !r.line.angle && !r.line.arc && words(r) && !curved.some((c) => onIt(c, r.line.x + r.line.w / 2, r.line.y + r.line.h / 2)))) {
          const l = r.line, cx = l.x + l.w / 2, cy = l.y + l.h / 2;
          let best: Elem | null = null, score = 0;
          for (const el of level) {
            const ix = Math.min(l.x + l.w, el.x + el.w) - Math.max(l.x, el.x), iy = Math.min(l.y + l.h, el.y + el.h) - Math.max(l.y, el.y);
            if (ix <= 0 || iy <= 0) continue;
            const inBox = cx >= el.x - 2 && cx <= el.x + el.w + 2 && cy >= el.y - 2 && cy <= el.y + el.h + 2;
            const loose = ix > 0.6 * Math.min(l.w, el.w) && iy > 0.5 * Math.min(l.h, el.h);
            if (!inBox && !loose) continue;
            // By the letters where both have them; else by the boxes' overlap, over their union.
            const s = (el.parts?.length ? cover(l.parts, el.parts) : 0) + (ix * iy) / (l.w * l.h + el.w * el.h - ix * iy) + ((l.pol === "dark") === !!el.dark ? 0.01 : 0);
            if (s > score) { score = s; best = el; }
          }
          // A scrap inside a heading (a sliver between its letters read as "l") isn't its words.
          const scrap = best && best.top !== undefined && best.base !== undefined && l.h < 0.35 * (best.base - best.top) && l.x >= best.x && l.x + l.w <= best.x + best.w && l.y >= best.y && l.y + l.h <= best.y + best.h;
          if (best && !scrap) { byEl.set(best.id, [...(byEl.get(best.id) ?? []), r]); conf.set(best.id, Math.min(conf.get(best.id) ?? 100, r.conf)); }
          else if (!scrap && r.conf >= 60) {
            const el: Elem = { id: nextLineId.current++, parent: 0, kind: "text", x: l.x, y: l.y, w: l.w, h: l.h, parts: l.parts, top: l.top, base: l.base, dark: l.pol === "dark" };
            scanOnly.push(el);
            map.set(el.id, r.text);
            conf.set(el.id, r.conf);
          }
        }
        if (scanOnly.length) {
          elemsRef.current = [...elemsRef.current, ...scanOnly];
          setElems(elemsRef.current);
        }
        // Read lines of one part joined; two small marks stacked between two of them (too small for
        // the reader alone) are a colon.
        for (const [id, rs] of byEl) {
          const el = level.find((e) => e.id === id)!;
          rs.sort((a, b) => a.line.x - b.line.x);
          let text = rs[0].text;
          for (let i = 1; i < rs.length; i++) {
            const x0 = rs[i - 1].line.x + rs[i - 1].line.w, x1 = rs[i].line.x;
            const mid = (el.parts ?? []).filter((p) => p[0] >= x0 && p[2] < x1);
            const colon = mid.length === 2 && Math.min(mid[0][2], mid[1][2]) >= Math.max(mid[0][0], mid[1][0]) && Math.abs(mid[0][1] - mid[1][1]) > mid[0][3] - mid[0][1];
            text += (colon && !/:$/.test(text) && !/^:/.test(rs[i].text) ? " : " : " ") + rs[i].text;
          }
          map.set(id, text.replace(/\s+/g, " ").trim());
        }
        // Make the first OCR results available while the slower script-specific
        // recovery checks small, unrecognized fragments.
        reads.current = new Map([...map, ...reads.current]);
        setElems([...elemsRef.current]);
        // Devanagari headings the line finder cut into scraps (a headline joins each word's letters,
        // so a piece of one reads as "Al" or "J"): each level part read as little or nothing is
        // looked at from its middle, as a click would; a Devanagari line found there is read in
        // Hindi and takes the scraps' place, so it's there, boxed, from the start.
        if (lang === "eng") {
          const bare = (e: Elem) => (map.get(e.id) ?? "").replace(/[^\p{L}\p{N}]/gu, "").length;
          const scraps = elemsRef.current.filter((e) => e.kind === "text" && !e.angle && !e.arc && bare(e) <= 3).slice(0, 12);
          const taken: Rect[] = [];
          // (The picture's pixels again: the reader may have been handed the first copy.)
          const px2 = scraps.length ? pixelsOf(base, { x: 0, y: 0, w: base.width, h: base.height }) : px;
          for (const e of scraps) {
            if (stale()) return;
            const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
            if (taken.some((r) => inRect(r, cx, cy, 0))) continue;
            const p = await vision.current!.run<Picked | null>({ op: "pick", px: px2, w: base.width, h: base.height, x: cx, y: cy });
            if (!p || p.arc || p.angle || p.letters < 2 || !looksDevanagari(p.image)) continue;
            const r = await readLineImage(p.image, lang).catch(() => null);
            if (stale()) return;
            if (!r || !/[\u0900-\u097F]/.test(r.text) || r.conf < 40) continue;
            const box = { x: p.x, y: p.y, w: p.w, h: p.h };
            taken.push(box);
            const gone = elemsRef.current.filter((q) => q.kind === "text" && !q.angle && !q.arc && inRect(box, q.x + q.w / 2, q.y + q.h / 2, 2));
            for (const q of gone) { map.delete(q.id); conf.delete(q.id); }
            const el: Elem = { id: nextLineId.current++, kind: "text", parent: 0, ...box, parts: p.parts, top: p.top, base: p.base, dark: p.dark };
            map.set(el.id, r.text.trim()); conf.set(el.id, r.conf);
            elemsRef.current = [...elemsRef.current.filter((q) => !gone.includes(q)), el];
          }
          if (taken.length) setElems(elemsRef.current);
        }
        // Lines found from a click meanwhile keep their words.
        for (const e of picks.current) { const w = reads.current.get(e.id); if (w) map.set(e.id, w); }
        reads.current = map;
        // What was taken for a line but reads as nothing (a drawing, a pattern) is a picture part.
        if (elemsRef.current.some((e) => e.kind === "text" && !e.angle && !e.arc && !map.has(e.id))) {
          elemsRef.current = elemsRef.current.map((e) => (e.kind === "text" && !e.angle && !e.arc && !map.has(e.id) ? { ...e, kind: "icon" as const, suspect: true } : e));
          setElems(elemsRef.current);
        }
        readOver.current = true;
        setReading({ state: "done", lang });
        stage.current?.redraw();
      } catch {
        if (!stale()) { readOver.current = true; setReading({ state: "failed", lang }); }
      }
    })();
    readDone.current = job;
    return job;
  }, []);
  const prepared = useRef<{ base: string; lang: string; job: Promise<void>; stop: AbortController } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const prepareText = useCallback(() => {
    const d = docRef.current.doc, lang = readLang.current;
    if (prepared.current?.base === d.base && prepared.current.lang === lang && !prepared.current.stop.signal.aborted) return prepared.current.job;
    prepared.current?.stop.abort();
    setPreparing(true);
    const base = asset(d.base), stop = new AbortController();
    const job = (async () => {
      try {
        const { pageTextSeeds, readLineImage } = await import("@/lib/kit/lib/textread");
        const px = pixelsOf(base, { x: 0, y: 0, w: d.w, h: d.h });
        const seeds = await pageTextSeeds(px, d.w, d.h, lang, stop.signal);
        await readDone.current;
        if (stop.signal.aborted || docRef.current.doc.base !== d.base || readLang.current !== lang) return;
        const lines = elemsRef.current;
        const points: { x: number; y: number; curve?: boolean }[] = [];
        for (const s of seeds.filter((s) => s.w >= 20 && s.h >= 10).slice(0, 70)) {
          if (points.length >= 25) break;
          const x = s.x + s.w / 2, y = s.y + s.h / 2;
          const read = lines.find((line) => reads.current.get(line.id) && onLine(line, x, y));
          if (read && (readConf.current.get(read.id) ?? 0) >= 80 &&
              reads.current.get(read.id)!.toLowerCase().includes(s.text.toLowerCase())) continue;
          points.push({ x, y });
          if (s.h > 100) points.push({ x, y: s.y + s.h * 0.38 });
        }
        // Short fragments and wide, unread components can be one continuous line
        // on a tight seal. Probe the middle and either side of its baseline.
        for (const box of lines.filter((q) => q.kind === "box" && q.w >= 4 * q.h && q.h >= 20 && q.h <= d.h * 0.08).slice(0, 12)) {
          points.push({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
        }
        const fragments = lines.filter((line) => line.w >= 65 && line.h >= 20 &&
          line.w / line.h >= 2.2 && line.w / line.h <= 7 && line.w <= d.w * 0.3 &&
          (line.suspect || (line.kind === "text" && (readConf.current.get(line.id) ?? 0) < 75)));
        for (const line of fragments.slice(0, 16)) {
          for (const v of [0.5, 0.28, 0.76]) points.push({ x: line.x + line.w / 2, y: line.y + line.h * v, curve: true });
        }
        const picksFound = await vision.current!.run<Picked[]>({ op: "pickBatch", px, w: d.w, h: d.h, seeds: points });
        for (const p of picksFound) {
          if (stop.signal.aborted || docRef.current.doc.base !== d.base || readLang.current !== lang) return;
          const got = await readLineImage(p.image, lang, !!p.arc).catch(() => null);
          if (stop.signal.aborted || docRef.current.doc.base !== d.base || readLang.current !== lang) return;
          const words = got?.text.replace(/^[|/\\]+\s*|\s*[|/\\]+$/g, "").trim() ?? "";
          if (!got || got.conf < (p.arc && DEVANAGARI.test(words) ? 40 : 55) || !/[\p{L}\p{N}]{3}/u.test(words)) continue;
          if (!p.arc && p.h > d.h * 0.16) continue;
          const id = nextLineId.current++;
          // Large headings can acquire stray artwork just above their cap line.
          // Keep those components out of the background repair mask.
          const rise = p.base - p.top;
          const parts = !p.arc && !p.angle && p.up.h > 1.35 * rise
            ? p.parts.filter(([, top, , bottom]) => (top + bottom) / 2 >= p.top - rise * 0.15 &&
                (top + bottom) / 2 <= p.base + rise * 0.12)
            : p.parts;
          const el: Elem = { id, kind: "text", parent: 0, x: p.x, y: p.y, w: p.w, h: p.h, parts,
            top: p.top, base: p.base, dark: p.dark, ...(p.arc ? { arc: p.arc, up: p.up } : p.angle ? { angle: p.angle, up: p.up } : {}) };
          const within = (q: Elem) => onLine(el, ...lineCenter(q));
          if (elemsRef.current.some((q) => q.kind === "text" && !!q.arc === !!el.arc && within(q) &&
              (reads.current.get(q.id)?.length ?? 0) >= words.length && (readConf.current.get(q.id) ?? 0) >= got.conf)) continue;
          if (p.arcInk) arcInk.current.set(el, p.arcInk);
          else if (!p.angle && p.up.h > 1.35 * rise && rise >= 45) {
            const scale = Math.max(0.5, Math.min(6, 40 / rise)), pad = Math.round(rise * 0.5);
            arcInk.current.set(el, { x: p.up.x - pad, y: p.up.y - pad, scale, image: p.image });
          }
          reads.current.set(id, words);
          readConf.current.set(id, got.conf);
          elemsRef.current = [...elemsRef.current.filter((q) => !(q.kind === "text" && within(q) && q.w <= el.w * 1.15 && (!q.arc || el.arc))), el];
        }
        setElems(elemsRef.current);
        stage.current?.redraw();
      } catch {
        if (prepared.current?.stop === stop) prepared.current = null;
      } finally {
        if (!prepared.current || prepared.current.stop === stop) setPreparing(false);
      }
    })();
    prepared.current = { base: d.base, lang, job, stop };
    return job;
  }, []);
  const pictureBase = doc.base;
  useEffect(() => {
    let live = true;
    pageRead.current?.abort();
    areaJob.current = null;
    readDone.current = null;
    readOver.current = false;
    reads.current = new Map();
    readConf.current = new Map();
    picks.current = [];
    fits.current = new Map();
    retyping.current = null;
    quickIds.current.clear();
    elemsRef.current = [];
    clickGen.current++;
    // Defer pixel extraction until the mount is confirmed (Strict Mode can
    // tear down the first worker immediately). Register the promise now so
    // text mode always waits for the correct base.
    const detection = Promise.resolve().then(async () => {
      if (!live) return;
      setReadingArea(false);
      setPreparing(!!prepared.current);
      setElems([]);
      setReading({ state: "finding", lang: readLang.current });
      select(null);
      stage.current?.fit();
      const base = asset(pictureBase);
      const px = pixelsOf(base, { x: 0, y: 0, w: base.width, h: base.height });
      const els = await vision.current!.detect(px, base.width, base.height);
      if (!live || docRef.current.doc.base !== pictureBase) return;
      nextLineId.current = Math.max(nextLineId.current, ...els.map((el) => el.id + 1));
      elemsRef.current = els;
      setElems(els);
      stage.current?.redraw();
      await readText(readLang.current);
    }).catch(() => {
      if (live && docRef.current.doc.base === pictureBase) setReading({ state: "failed", lang: readLang.current });
    });
    readDone.current = detection;

    return () => {
      live = false;
      pageRead.current?.abort();
      prepared.current?.stop.abort();
      prepared.current = null;
    };
  }, [pictureBase, readText, select]);

  useEffect(() => {
    if (scanFocus === "text" && tool === "text") void prepareText();
  }, [pictureBase, scanFocus, tool, prepareText]);

  // A new base is detected by the same effect for edits, undo and redo.
  const swapDoc = useCallback((d: Doc, label: string) => commit(d, label), [commit]);
  const applyCrop = useCallback(() => {
    const c = cropRef.current, d = docRef.current.doc;
    const full = !c || (c.x <= 0 && c.y <= 0 && c.w >= d.w && c.h >= d.h);
    commit({ ...d, crop: full ? null : c }, "Crop");
    setTool("select");
  }, [commit, setTool]);

  const addPicture = useCallback(async (f: File) => {
    try {
      const bm = await createImageBitmap(f), d = docRef.current.doc;
      const k = Math.min(1, (d.w * 0.5) / bm.width, (d.h * 0.5) / bm.height);
      const c = new OffscreenCanvas(bm.width, bm.height); c.getContext("2d")!.drawImage(bm, 0, 0); bm.close();
      const w = Math.round(c.width * k), h = Math.round(c.height * k);
      const o: ImageO = { kind: "image", id: newId(), x: Math.round((d.w - w) / 2), y: Math.round((d.h - h) / 2), w, h, asset: keep(c), rot: 0, flip: false, op: 100, from: "file" };
      commit(add(d, o), "Picture"); select({ k: "obj", id: o.id }); setTool("select");
    } catch { setNote(t("Couldn't open that picture.")); }
  }, [commit, select, setTool, t]);

  // ---------------------------------------------------------------- keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A command key the text box passed on (pressed while a click was still being worked out)
      // is the picture's, as if pressed on the page.
      const fwd = forwarded.current.has(e);
      const el = fwd ? document.body : (e.target as HTMLElement);
      const typingHere = el === ta.current;
      if (typingHere) return;
      // Typing straight after a text click, before the box has taken focus (it does so on the
      // next frame): the keys belong to the text, never to tool shortcuts.
      const box = ta.current;
      if (edit.current && box && !e.ctrlKey && !e.metaKey && !e.altKey && !el.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) {
        if (e.key === "Escape" || (e.key === "Enter" && edit.current.retype)) { e.preventDefault(); endEdit(); return; }
        if (e.key.length === 1 || e.key === "Backspace" || e.key === "Enter") {
          e.preventDefault();
          placing.current++; // the click's caret placing (next frame) would undo these keys
          box.focus({ preventScroll: true });
          const a = box.selectionStart, b = box.selectionEnd;
          if (e.key === "Backspace") { if (a !== b) box.setRangeText("", a, b, "end"); else if (a > 0) box.setRangeText("", a - 1, a, "end"); }
          else box.setRangeText(e.key === "Enter" ? "\n" : e.key, a, b, "end");
          box.dispatchEvent(new Event("input", { bubbles: true }));
          return;
        }
      }
      if (el.closest("input, textarea, select, [contenteditable=true]")) return;
      if (el.closest("[role=dialog]")) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && k === "y") { e.preventDefault(); redo(); return; }
      if (mod && (k === "=" || k === "+")) { e.preventDefault(); stage.current?.zoomBy(1.25); return; }
      if (mod && k === "-") { e.preventDefault(); stage.current?.zoomBy(0.8); return; }
      if (mod && k === "0") { e.preventDefault(); stage.current?.fit(); return; }
      if (mod && k === "1") { e.preventDefault(); const r = pane.current!.getBoundingClientRect(); stage.current?.zoomAt(1, r.width / 2, r.height / 2); return; }
      if (mod && k === "e" && !putBack) { e.preventDefault(); void settled().then(() => setExporting(true)); return; }
      const s = selRef.current, d = docRef.current.doc;
      if (mod && k === "d") { e.preventDefault(); if (s?.k === "obj") { const o = find(d, s.id); if (o) { const c = { ...shift(o, 16, 16), id: newId() } as Obj; commit(add(d, c), "Duplicate"); select({ k: "obj", id: c.id }); } } else if (s) void partDo("dup"); return; }
      if (mod && (k === "c" || k === "x")) {
        if (!s) return;
        e.preventDefault();
        if (s.k === "obj") { const o = find(d, s.id); if (o) { clip.current = o; if (k === "x") { commit(remove(d, o.id), "Cut"); select(null); } } }
        else void partDo(k === "x" ? "cut" : "copy");
        return;
      }
      if (mod && k === "v") {
        if (!clip.current) return; // A picture on the clipboard comes through the paste event.
        e.preventDefault();
        const c = { ...shift(clip.current, 16, 16), id: newId() } as Obj;
        clip.current = c;
        commit(add(d, c), "Paste"); select({ k: "obj", id: c.id });
        return;
      }
      if (mod && k === "a") { e.preventDefault(); select({ k: "area", r: { x: 0, y: 0, w: d.w, h: d.h }, pts: null }); return; }
      if (mod) return;
      if (e.key === " ") { e.preventDefault(); stage.current?.setSpace(true); return; }
      if (e.key === "Escape" && stage.current?.cancelPoly()) return;
      if (e.key === "Enter" && toolRef.current === "poly") { e.preventDefault(); stage.current?.closePoly(); return; }
      if (e.key === "Escape") { if (toolRef.current === "crop") { cropRef.current = null; setTool("select"); } else if (s) select(null); else if (toolRef.current !== "select") setTool("select"); return; }
      if (e.key === "Enter") {
        if (toolRef.current === "crop") { e.preventDefault(); applyCrop(); return; }
        if (s?.k === "obj") { const o = find(d, s.id); if (o?.kind === "text") { e.preventDefault(); editText(o.id); } return; }
        if (s?.k === "el") { const elx = elemsRef.current.find((q) => q.id === s.id); if (elx?.kind === "text") { e.preventDefault(); void retype(elx, [elx.x + elx.w, elx.y + elx.h / 2]); } }
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (!s) return;
        e.preventDefault();
        if (s.k === "obj") { commit(remove(d, s.id), "Delete"); select(null); } else void partDo("delete");
        return;
      }
      if (e.key.startsWith("Arrow") && s?.k === "obj") {
        e.preventDefault();
        const n = e.shiftKey ? 10 : 1, o = find(d, s.id);
        if (!o) return;
        const [dx, dy] = e.key === "ArrowLeft" ? [-n, 0] : e.key === "ArrowRight" ? [n, 0] : e.key === "ArrowUp" ? [0, -n] : [0, n];
        commit(put(d, shift(o, dx, dy)), "Nudge");
        return;
      }
      if (e.key === "[" || e.key === "]") {
        if (s?.k !== "obj") return;
        const i = d.objects.findIndex((o) => o.id === s.id), list = [...d.objects], [o] = list.splice(i, 1);
        list.splice(Math.max(0, Math.min(list.length, i + (e.key === "]" ? 1 : -1))), 0, o);
        commit({ ...d, objects: list }, "Order");
        return;
      }
      const tl = toolByKey(e.key);
      if (tl && !e.altKey) { e.preventDefault(); setTool(tl); }
    };
    const onUp = (e: KeyboardEvent) => { if (e.key === " ") stage.current?.setSpace(false); };
    // A picture pasted from the clipboard comes in as a layer.
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, textarea")) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (!f) return;
      e.preventDefault();
      void addPicture(f);
    };
    onKeyRef.current = onKey;
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    document.addEventListener("paste", onPaste);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onUp); document.removeEventListener("paste", onPaste); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [undo, redo, commit, select, setTool, partDo, editText, retype, applyCrop, endEdit, putBack]);


  // On a phone, the open sheet's height is kept free: the picture refits above it, and back.
  const side = useRef<HTMLElement>(null), toolsBox = useRef<HTMLDivElement>(null);
  // The rail: the few tools editing needs (choose, edit text, crop), the rest under More tools
  // (and any of them while it's the one in use, as a key can choose it).
  const [allTools, setAllTools] = useState(() => { try { return !!localStorage.getItem("shot.allTools"); } catch { return false; } });
  const rail = allTools ? TOOLS : TOOLS.filter((x) => SIMPLE_TOOLS.has(x.id) || x.id === tool);
  useEffect(() => { stage.current?.setBelow(phone && sheet ? side.current?.offsetHeight ?? 0 : 0); }, [phone, sheet]);
  // On a phone the tools scroll in a row of whole buttons: as many as fit, sized to fill the row
  // exactly, snapping a button at a time, the row padded so the last screenful is whole too.
  useEffect(() => {
    const box = toolsBox.current;
    if (!box) return;
    if (!phone) { box.style.removeProperty("--sh-tw"); box.style.paddingInlineEnd = ""; return; }
    const size = () => {
      const w = box.clientWidth, n = Math.max(4, Math.floor(w / 46)), tw = w / n, k = box.querySelectorAll(".shot-tool").length;
      box.style.setProperty("--sh-tw", `${tw}px`);
      box.style.paddingInlineEnd = `${((n - (k % n)) % n) * tw}px`;
      box.dataset.more = box.scrollLeft + w < box.scrollWidth - 2 ? "1" : "";
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(box);
    box.addEventListener("scroll", size, { passive: true });
    return () => { ro.disconnect(); box.removeEventListener("scroll", size); };
  }, [phone]);

  // Phone or desk.
  useEffect(() => {
    const m = window.matchMedia("(max-width: 760px)");
    const on = () => setPhone(m.matches);
    on(); m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  // The page under the editor doesn't scroll.
  useEffect(() => { const o = document.documentElement.style.overflow; document.documentElement.style.overflow = "hidden"; return () => { document.documentElement.style.overflow = o; }; }, []);

  const selected = sel?.k === "obj" ? find(work ?? doc, sel.id) : null;
  const selEl = sel?.k === "el" ? elems.find((e) => e.id === sel.id) ?? null : null;
  const v = viewOf(doc, tool);
  const showFrame = doc.frame.on && tool !== "crop";
  const scanLines = scanFocus === "text" ? elems
    .filter((el) => selectableText(el, doc.h))
    .sort((a, b) => a.y - b.y || a.x - b.x) : [];
  const focusScan = (mode: "text" | "pictures", next: Tool) => {
    setTool(next);
    select(null);
    setNote("");
    scanFocusRef.current = mode;
    setScanFocus(mode);
  };
  const ed = {
    t, doc, sel, selected, selEl, tool, style, setStyle: (s: Partial<Style>) => setStyleS((o) => ({ ...o, ...s })), recolor, setRecolor: (r: Partial<typeof recolor>) => setRecolor((o) => ({ ...o, ...r })),
    change, commit, select, partDo, replaceWith, translate: translateAll, typeOver: () => void typeOver(), readHere: () => void readHere(), protect: protectSel, clearProtect, retype: (el: Elem) => void retype(el, [el.x + el.w, el.y + el.h / 2]), recolorEl: (el: Elem) => void recolorAt([el.x + 1, el.y + 1], el),
    reading, readText, swapDoc, cropBox, setCrop: (r: Rect) => { cropRef.current = r; setCropBoxS(r); stage.current?.redraw(); }, applyCrop, setTool, addPicture,
    elems, editing,
  };
  void force;

  return createPortal(
    <StudioShell mode="image" className="shot" data-embedded={putBack ? "" : undefined} data-phone={phone ? "1" : undefined} data-sheet={sheet ? "open" : "closed"} role="application" aria-label={t("Screenshot editor")}
      header={
      <>
      <header className="shot-top">
        <button type="button" className="shot-ib" onClick={closeEditor} aria-label={t("Close the editor")} title={t("Close the editor")}><X size={18} /></button>
        <div className="shot-title"><span className="shot-name">{name}</span><span className="shot-dim tabular" data-dim>{Math.round(v.c.w)} × {Math.round(v.c.h)}</span></div>
        <span className="shot-sep" />
        <button type="button" className="shot-ib" aria-label={t("Undo")} title={hist.undo ? t("Undo: {what} (Ctrl+Z)", { what: t(STEPS.find((x) => x === hist.undo) ?? hist.undo) }) : t("Undo (Ctrl+Z)")} disabled={!hist.undo} onClick={undo}><Undo2 size={17} /></button>
        <button type="button" className="shot-ib" aria-label={t("Redo")} title={hist.redo ? t("Redo: {what} (Ctrl+Shift+Z)", { what: t(STEPS.find((x) => x === hist.redo) ?? hist.redo) }) : t("Redo (Ctrl+Shift+Z)")} disabled={!hist.redo} onClick={redo}><Redo2 size={17} /></button>
        <div className="shot-zoom shot-desk">
          <button type="button" className="shot-ib" aria-label={t("Zoom out")} title={t("Zoom out (Ctrl + scroll, or pinch)")} onClick={() => stage.current?.zoomBy(0.8)}><Minus size={15} /></button>
          <button type="button" className="shot-zv tabular" onClick={() => stage.current?.fit()} title={t("Fit to screen (Ctrl+0)")}>{Math.round(zoom * 100)}%</button>
          <button type="button" className="shot-ib" aria-label={t("Zoom in")} title={t("Zoom in")} onClick={() => stage.current?.zoomBy(1.25)}><Plus size={15} /></button>
          <button type="button" className="shot-ib" aria-label={t("Fit to screen")} title={t("Fit to screen (Ctrl+0)")} onClick={() => stage.current?.fit()}><Maximize size={14} /></button>
        </div>
        <span className="shot-grow" />
        <button type="button" className="shot-pill shot-desk" onClick={() => void copyNow(() => settled().then(() => docRef.current.doc), setNote, t)} title={t("Copy the picture, to paste it anywhere")}><ClipboardCopy size={16} />{t("Copy")}</button>
        {putBack
          ? <button type="button" className="shot-pill shot-primary" disabled={putting} onClick={() => { setPutting(true); void settled().then(() => putBack(docRef.current.doc)).catch(() => setNote(t("Couldn't put the picture back."))).finally(() => setPutting(false)); }}><FileDown size={16} /><span>{t("Put back in the PDF")}</span></button>
          : <button type="button" className="shot-pill shot-primary" onClick={() => void settled().then(() => setExporting(true))}><Download size={16} /><span>{t("Export")}</span></button>}
      </header>
      <div className="shot-scan-tools" role="group" aria-label={putBack ? t("Scan editing") : t("Image content editing")}>
        <button type="button" className="shot-pill" aria-pressed={scanFocus === "text" && tool === "text"} onClick={() => { focusScan("text", "text"); void prepareText(); }}>{t("Edit text")}</button>
        <button type="button" className="shot-pill" aria-pressed={scanFocus === "pictures" && tool === "area"} onClick={() => focusScan("pictures", "area")}>{t("Replace images")}</button>
        <button type="button" className="shot-pill" aria-pressed={scanFocus === "text" && tool === "area"} onClick={() => focusScan("text", "area")}>{t("Select text area")}</button>
        {doc.objects.length>0&&<button type="button" className="shot-pill" aria-pressed={original}
          onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);showOriginal(true)}}
          onLostPointerCapture={()=>showOriginal(false)} onPointerCancel={()=>showOriginal(false)}
          onKeyDown={e=>{if(e.key===" "||e.key==="Enter")showOriginal(true)}} onBlur={()=>showOriginal(false)}
          onKeyUp={()=>showOriginal(false)}>{pm("Hold for original")}</button>}
        {scanFocus === "text" && sel?.k !== "area" && <select className="shot-in" aria-label={t("Recognized text lines")} value="" disabled={!scanLines.length} onChange={(event) => {
          const line = scanLines.find((el) => el.id === Number(event.target.value));
          if (!line) return;
          if (line.arc && line.up) void retype(line, bendPt(line.arc, line.up.x + line.up.w / 2, ((line.top ?? line.up.y) + (line.base ?? line.up.y + line.up.h)) / 2));
          else void retype(line, [line.x + line.w / 2, line.y + line.h / 2]);
        }}>
          <option value="">{preparing || reading.state === "finding" || reading.state === "reading" ? t("Scanning text…") : scanLines.length ? t("Choose a text line") : t("No text lines found")}</option>
          {scanLines.map((el) => <option key={el.id} value={el.id}>{reads.current.get(el.id)}</option>)}
        </select>}
        {scanLines.length>0 && !preparing && reading.state==="done" && <LineReview base={doc.base} lines={scanLines.map(line=>({line,label:reads.current.get(line.id)??"",uncertain:!!line.suspect || (readConf.current.get(line.id)??100)<80}))} open={line=>{stage.current?.focusLine(line);void retype(line,lineCenter(line))}}/>}
        {scanFocus === "text" && sel?.k === "area" && <>
          <button type="button" className="shot-pill" disabled={readingArea} onClick={() => void readHere()}>{t("Read text here")}</button>
          <button type="button" className="shot-pill" onClick={() => void typeOver()}>{t("Type over it")}</button>
        </>}
        {scanFocus === "pictures" && <label className="shot-pill shot-file" aria-disabled={sel?.k !== "area"}>
          {t("Replace selected area")}
          <input type="file" aria-label={t("Replace selected area")} accept="image/*" className="sr-only" disabled={sel?.k !== "area"} onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void replaceWith(file, true);
          }} />
        </label>}
      </div>
      </>}
      tools={
      <nav className="shot-rail" role="toolbar" aria-label={t("Tools")} aria-orientation={phone ? "horizontal" : "vertical"}>
        <div className="shot-tools" ref={toolsBox}>
        {rail.map((tl, i) => (
          <span key={tl.id} className="contents">
            {i > 0 && rail[i - 1].group !== tl.group && <span className="shot-rule" aria-hidden />}
            <button type="button" className="shot-tool" aria-pressed={tool === tl.id} aria-label={t(tl.name)} data-tool={tl.id} title={`${t(tl.name)} (${tl.key === "Space" ? t("Space") : tl.key})`} onClick={() => setTool(tl.id)}>
              <tl.icon size={19} strokeWidth={1.8} />
              <span className="shot-tool-name">{t(tl.name)}</span>
            </button>
          </span>
        ))}
        <button type="button" className="shot-tool shot-more" aria-expanded={allTools} title={allTools ? t("Fewer tools") : t("More tools")} onClick={() => setAllTools((v) => { try { localStorage.setItem("shot.allTools", v ? "" : "1"); } catch { /* kept for this visit only */ } return !v; })}>
          {allTools ? <ChevronsUp size={19} strokeWidth={1.8} /> : <MoreHorizontal size={19} strokeWidth={1.8} />}
          <span className="shot-tool-name">{allTools ? t("Fewer tools") : t("More tools")}</span>
        </button>
        </div>
        <button type="button" className="shot-tool shot-phone shot-opts" ref={sheetToggle} aria-expanded={sheet} aria-label={t("Options")} onClick={() => setSheet((o) => !o)}><SlidersHorizontal size={19} /><span className="shot-tool-name">{t("Options")}</span></button>
      </nav>}
      viewport={
      <main className="shot-pane" ref={pane} data-tool={tool} aria-label={t("Picture")}>
        <div className="shot-board" ref={board} style={{ width: v.W, height: v.H }}>
          <div className="shot-frame" data-on={showFrame ? "1" : undefined} style={showFrame ? { padding: doc.frame.pad, background: `linear-gradient(135deg, ${frameColors(doc.frame.bg)})` } : undefined}>
            <div className="shot-clip" style={{ width: v.c.w, height: v.c.h, borderRadius: showFrame ? doc.frame.radius : 0, boxShadow: showFrame && doc.frame.shadow ? `0 ${doc.frame.pad * 0.12}px ${doc.frame.pad * 0.5}px rgb(0 0 0 / ${(doc.frame.shadow / 100) * 0.6})` : undefined }}>
              {original&&<canvas aria-hidden className="shot-canvas" width={doc.w} height={doc.h}
                ref={c=>{if(c)c.getContext("2d")?.drawImage(asset(doc.base),0,0)}}
                style={{left:-v.c.x,top:-v.c.y}}/>}
              <canvas ref={cv} className="shot-canvas" aria-label={t("Picture being edited")} style={{ visibility:original?"hidden":undefined, left: -v.c.x, top: -v.c.y }} />
            </div>
          </div>
        </div>
        <svg className="shot-over" style={{visibility:original?"hidden":undefined}} ref={svg} aria-hidden />
        <textarea ref={ta} className="shot-type" aria-label={t("Text")} spellCheck={false} autoCapitalize="off" autoComplete="off"
          onInput={onType} onSelect={onType} onKeyUp={onType}
          onKeyDown={(e) => {
            const w = e.currentTarget.dataset;
            // Focused by a click whose words are still being looked for, nothing typed yet: a
            // command key (Delete, Escape, arrows, a shortcut) is for what the click chose, not
            // for typing. The click's search is dropped and the key handled as the page's.
            // (A modifier pressed alone, the Cmd before Cmd+A, is neither.)
            if (w.wait && !e.currentTarget.value && !["Meta", "Control", "Alt", "Shift", "CapsLock"].includes(e.key)) {
              const mod = e.ctrlKey || e.metaKey, kk = e.key.toLowerCase();
              if (["Delete", "Backspace", "Escape", "Enter", "[", "]"].includes(e.key) || e.key.startsWith("Arrow") || (mod && kk !== "a" && kk !== "v")) {
                delete w.wait; delete w.all;
                clickGen.current++;
                e.currentTarget.blur();
                forwarded.current.add(e.nativeEvent);
                onKeyRef.current?.(e.nativeEvent);
                e.stopPropagation();
                return;
              }
            }
            if (w.wait && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") w.all = "1";
            if (w.wait && e.key === "Escape") { delete w.wait; delete w.all; e.currentTarget.blur(); }
            if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey || edit.current?.retype))) { e.preventDefault(); endEdit(); }
            e.stopPropagation();
          }}
          onBlur={(event) => {
            const session = edit.current;
            const destination = event.relatedTarget;
            // Touch keyboards and canvas redraws can briefly drop focus with
            // no destination. Canvas taps already finish the edit explicitly.
            if (!session || !(destination instanceof HTMLElement) || destination === document.body ||
              destination.closest(".shot-side, .shot-pane")) return;
            requestAnimationFrame(() => {
              if (edit.current === session && document.activeElement === destination) endEdit();
            });
          }} />
        {(readingArea || preparing || (scanFocus === "text" && reading.state === "reading")) && (
          <div className="shot-scan-feedback" role="status" data-reading-area={readingArea ? "" : undefined}>
            <span className="shot-scan-sweep" aria-hidden="true" />
            <span>{readingArea ? t("Reading selected area…") : t("Scanning image for text…")}</span>
          </div>
        )}
        {note && <p className="shot-note" role="status">{note}<button type="button" className="shot-ib shot-ib-sm" aria-label={t("Close")} onClick={() => setNote("")}><X size={14} /></button></p>}
      </main>}
      inspector={
      <aside className="shot-side" ref={side} inert={phone && !sheet} aria-label={t("Options")}>
        <button type="button" className="shot-grab shot-phone" aria-label={t("Close options")} onClick={() => { sheetToggle.current?.focus(); setSheet(false); }} />
        <Panel ed={ed} />
      </aside>}
      status={
      <footer className="shot-status" aria-live="polite">
        <span className="shot-hint">{t(HINTS[tool])}</span>
        <span className="shot-read" data-reading={reading.state}>{
          reading.state === "finding" ? t("Finding the parts of the picture…") :
          reading.state === "reading" ? t("Finding text… you can edit already") :
          reading.state === "done" ? t("{n} parts found, {k} lines of text", { n: elems.filter((e) => e.kind !== "text").length, k: elems.filter((e) => e.kind === "text").length }) :
          t("Couldn't read the text")}</span>
      </footer>}
      overlays={exporting && <ExportPop doc={doc} name={name} close={() => setExporting(false)} />}
    />,
    document.body,
  );
  void onOpen; void draws;
}

const RAMP: Record<string, string> = { sapphire: "#1746A2, #7DB2FF", coral: "#A52E36, #FFB29D", arctic: "#104E6F, #A9E4F7", gold: "#A66B2E, #F2D7A4", amethyst: "#4B1E7A, #D6B6F5", steel: "#1E2B3C, #B4C3D6", rose: "#6E2D40, #E7A9BA", copper: "#6A2E14, #E8A067" };
const frameColors = (k: string) => RAMP[k] ?? RAMP.sapphire;

// `d`: the picture once any font matching still running has finished (the clipboard write is
// started inside the click, with the image to come).
async function copyNow(d: () => Promise<Doc>, say: (s: string) => void, t: (s: string) => string) {
  try {
    const png = d().then((doc) => output(doc).convertToBlob({ type: "image/png" }));
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    say(t("Copied. Paste it anywhere."));
  } catch { say(t("Your browser didn't allow copying. Use Export instead.")); }
}
