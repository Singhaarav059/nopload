"use client";

// The Screenshot & Image Editor's workspace: one screen with the picture in the middle, the
// tools docked on the left, the settings, adjustments, canvas and layers docked on the right
// and a status line (on a phone: tools along the bottom, settings in a sheet over the picture).
//
// Nothing moves when something is chosen: the picture is drawn only when the document changes,
// a choice is shown with frames over it. Text found in the picture stays the picture's own
// pixels until it is changed; then its letters are filled from around them (inpainted, in a
// worker) and the new words are drawn in the matched font, size, weight, colour, spacing and
// baseline, right where the old ones were. Typing happens in place: the canvas draws the words
// and a caret is drawn over them, so what you see while typing is what is saved.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ClipboardCopy, Download, FileUp, Layers, Maximize, Minus, Plus, Redo2, ScanText, SlidersHorizontal, Undo2, X,
} from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { canvas, ctx, decode, draw, resample, type Cv } from "@/lib/kit/lib/img";
import {
  boxOfPts, colourAt, cutOut, firstBase, fit, fitInto, hit, isLine, local, newId, render,
  type Box, type IconNode, type ImageL, type Layer, type Pts, type TextL, type ShapeL,
} from "@/lib/kit/lib/layers";
import { onFill } from "@/lib/kit/lib/fills";
import { adjust, toneFor } from "@/lib/kit/lib/filters";
import { newDoc, withCut, type Doc } from "@/lib/kit/lib/editdoc";
import { combine, inArea, maskOfArea, wand, type Area } from "@/lib/kit/lib/areas";
import { alongFound, matchLine, readLines, textFromMatch, type Found } from "@/lib/kit/lib/textmatch";
import { familyOf } from "@/lib/kit/lib/editfonts";
import { useKitT } from "../../words";
import { clearHandoff, peekHandoff } from "../../handoff";
import { Caret, CropFrame, FoundFrame, Selection, indexAt, wordAt } from "./Overlays";
import { GROUPS, HINT, ICONS, TOOLS, nodeOf, shortName, toolKey, type Tool } from "./tools";
import { Side, type Ed, type Settings, type Tab } from "./Panels";
import { ExportDialog, copyPicture } from "./ExportDialog";
import { subjectMask, type BgModel } from "./bg";

// The longest side the picture is drawn at on screen; saving always uses the full picture.
const PREVIEW = 2400;
const CLIP_MARK = "AllKit editor layer";

type Drag =
  | { kind: "move"; id: string; x: number; y: number; from: Doc; moved: boolean; undo?: Doc; again?: boolean }
  | { kind: "size"; id: string; h: string; from: Doc; o: Layer }
  | { kind: "turn"; id: string; from: Doc }
  | { kind: "end"; id: string; end: 1 | 2; from: Doc }
  | { kind: "make"; id: string; x: number; y: number; from: Doc }
  | { kind: "pen"; id: string; pts: [number, number][]; from: Doc }
  | { kind: "heal"; pts: [number, number][] }
  | { kind: "crop"; mode: string; x: number; y: number; o: Box }
  | { kind: "area"; x: number; y: number; pts: Pts | null; op: "new" | "add" | "cut"; prev: Area | null }
  | { kind: "lift"; x: number; y: number; from: Doc; copy: boolean }
  | { kind: "found"; id: string; x: number; y: number }
  | { kind: "tsel"; anchor: number }
  | { kind: "pan"; x: number; y: number; px: number; py: number };
type Typing = { id: string; found?: boolean } | null;
type Step = { doc: Doc; label: string };

function Workspace({ kit, file, first, onClose, onOpen }: { kit: KitTool; file: File; first: Cv; onClose: () => void; onOpen: (f: File) => void }) {
  const t = useKitT();
  const [doc, setDoc] = useState<Doc>(() => newDoc(first));
  const docRef = useRef<Doc>(doc);
  const past = useRef<Step[]>([]), future = useRef<Step[]>([]), lastKey = useRef<{ key: string; t: number } | null>(null);
  const [hist, setHist] = useState<{ undo: string[]; redo: string[] }>({ undo: [], redo: [] });
  const [sel, setSel] = useState<string | null>(null);
  const [selFound, setSelFound] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [tab, setTab] = useState<Tab>("edit");
  const [sheet, setSheet] = useState(false);
  const [typing, setTyping] = useState<Typing>(null);
  const [caret, setCaret] = useState({ s: 0, e: 0 });
  const [draft, setDraft] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [virt, setVirt] = useState<Record<string, TextL>>({});
  const virtRef = useRef<Record<string, TextL>>({});
  const matchJobs = useRef(new Map<string, Promise<void>>());
  // Changes to found lines made before their look was matched; applied when it is (one per line).
  const pendingFound = useRef(new Map<string, { text?: string; patch?: Partial<TextL> }>());
  const [ocr, setOcr] = useState<{ busy: boolean; msg: string; lang: string }>({ busy: false, msg: "", lang: "eng" });
  const ocrStop = useRef<AbortController | null>(null);
  const [area, setArea] = useState<Area | null>(null);
  const [areaDraft, setAreaDraft] = useState<Area | null>(null);
  const [cropBox, setCropBox] = useState<Box | null>(null);
  const [cropRatio, setCropRatio] = useState(0);
  const [stroke, setStroke] = useState<{ pts: [number, number][]; sw: number } | null>(null);
  const [cloneSrc, setCloneSrc] = useState<[number, number] | null>(null);
  const [settingSrc, setSettingSrc] = useState(false);
  const [pick, setPick] = useState({ from: "", to: "#2563eb", tol: 30, all: false });
  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [pane, setPane] = useState({ w: 0, h: 0, phone: false });
  const [fontTick, setFontTick] = useState(0);
  const [fillTick, setFillTick] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [bg, setBg] = useState<{ busy: boolean; msg: string; bar?: { pct: number; done: number; total: number; eta: number | null; download: boolean } }>({ busy: false, msg: "" });
  const bgStop = useRef<AbortController | null>(null);
  const [set, setSettings] = useState<Settings>({
    ink: "#e11d48", width: 0, brush: 0, marker: 0, heal: 0, eraser: 0, clone: 0, blurMode: "pixel", shape: "star", sides: 5, fill: "", wandTol: 32, contiguous: true,
    sticker: { key: "star" }, penBrush: "pen", label: "",
  });
  const view = useRef<HTMLCanvasElement>(null), paneRef = useRef<HTMLDivElement>(null), typingRef = useRef<HTMLTextAreaElement>(null);
  const drag = useRef<Drag | null>(null);
  const clip = useRef<Layer | null>(null);
  const pointers = useRef(new Map<number, [number, number]>());
  const pinch = useRef<{ d0: number; z0: number; pt: [number, number] } | null>(null);
  const space = useRef(false), overPane = useRef(false);

  const W = doc.base.width, H = doc.base.height;
  const unit = Math.max(1, Math.round(Math.max(W, H) / 400));
  const lineW = set.width || Math.max(2, unit * 2);
  const k = Math.min(1, PREVIEW / Math.max(W, H));
  const layer = doc.layers.find((l) => l.id === sel) ?? null;
  const foundSel = found?.find((f) => f.id === selFound) ?? null;

  // ---------- the picture as shown ----------
  const small = useMemo(() => (k < 1 ? resample(doc.base, Math.max(1, Math.round(doc.base.width * k)), Math.max(1, Math.round(doc.base.height * k))) : doc.base), [doc.base, k]);
  const shown = useMemo(() => withCut(adjust(small, doc.adj, k), doc.cut), [small, doc.adj, doc.cut, k]);
  const tone = useMemo(() => toneFor(doc.adj, doc.base.width, doc.base.height), [doc.adj, doc.base]);

  // ---------- history ----------
  const show = (n: Doc) => { docRef.current = n; setDoc(n); };
  const syncHist = () => setHist({ undo: past.current.map((s) => s.label), redo: future.current.map((s) => s.label) });
  const record = (prev: Doc, label: string) => { past.current = [...past.current.slice(-79), { doc: prev, label }]; future.current = []; syncHist(); };
  // `key`: changes with the same key close together (a slider being dragged, typing) are one step.
  const commit = useCallback((n: Doc, key?: string, label?: string) => {
    const prev = docRef.current;
    const now = performance.now();
    if (!(key && lastKey.current?.key === key && now - lastKey.current.t < 900)) {
      past.current = [...past.current.slice(-79), { doc: prev, label: label ?? "" }]; future.current = [];
      setHist({ undo: past.current.map((s) => s.label), redo: [] });
    }
    lastKey.current = key ? { key, t: now } : null;
    docRef.current = n; setDoc(n);
  }, []);
  const undo = () => { const p = past.current.pop(); if (!p) return; future.current.push({ doc: docRef.current, label: p.label }); show(p.doc); lastKey.current = null; syncHist(); setTyping(null); };
  const redo = () => { const n = future.current.pop(); if (!n) return; past.current.push({ doc: docRef.current, label: n.label }); show(n.doc); lastKey.current = null; syncHist(); };
  // Back (or forward) to the state after step `i` of the history (−1: as opened).
  const goTo = (i: number) => { while (past.current.length > i + 1) undo(); while (past.current.length < i + 1 && future.current.length) redo(); };

  const setLayers = (f: (ls: Layer[]) => Layer[], key?: string, label?: string) => commit({ ...docRef.current, layers: f(docRef.current.layers) }, key, label);
  // A text's words or look changed: measured again, its baseline kept where it was.
  const refit = (o: TextL, n: TextL): TextL => {
    const f = fit(n);
    if (o.size !== n.size || o.family !== n.family || o.weight !== n.weight || o.italic !== n.italic || o.lh !== n.lh) return { ...f, y: o.y + firstBase(o) - firstBase(f) };
    return f;
  };
  const patch = (id: string, p: Partial<Layer>, key?: string) =>
    setLayers((ls) => ls.map((l) => (l.id === id ? (l.kind === "text" ? refit(l, { ...l, ...p } as TextL) : ({ ...l, ...p } as Layer)) : l)), key ?? `${id}:${Object.keys(p).join()}`, t("Change"));
  useEffect(() => {
    const f = () => setFontTick((n) => n + 1);
    document.fonts?.addEventListener?.("loadingdone", f);
    return () => document.fonts?.removeEventListener?.("loadingdone", f);
  }, []);
  useEffect(() => onFill(() => setFillTick((n) => n + 1)), []);
  // While the editor is open the page under it doesn't scroll.
  useEffect(() => {
    const el = document.documentElement, was = el.style.overflow;
    el.style.overflow = "hidden";
    return () => { el.style.overflow = was; };
  }, []);

  const setFont = async (id: string, key: string) => {
    const l = docRef.current.layers.find((x) => x.id === id);
    if (l?.kind !== "text") return;
    const family = await familyOf(key, l.text, l.weight);
    const now = docRef.current.layers.find((x) => x.id === id);
    if (now?.kind === "text") commit({ ...docRef.current, layers: docRef.current.layers.map((x) => (x.id === id ? refit(now, { ...now, font: key, family }) : x)) }, undefined, t("Font"));
  };

  // ---------- painting ----------
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const id = requestAnimationFrame(() => {
      const c = render(doc.base, doc.layers, k, { shown, tone });
      if (v.width !== c.width || v.height !== c.height) { v.width = c.width; v.height = c.height; }
      const g = v.getContext("2d")!;
      g.clearRect(0, 0, v.width, v.height);
      g.drawImage(c, 0, 0);
    });
    return () => cancelAnimationFrame(id);
  }, [doc, shown, tone, k, fontTick, fillTick]);

  // ---------- view: fit, zoom, pan ----------
  useEffect(() => {
    const p = paneRef.current;
    if (!p) return;
    const ro = new ResizeObserver(() => setPane({ w: p.clientWidth, h: p.clientHeight, phone: window.innerWidth < 768 }));
    ro.observe(p);
    return () => ro.disconnect();
  }, []);
  const gut = pane.phone ? 8 : 28;
  const fitS = pane.w ? Math.max(0.01, Math.min((pane.w - gut * 2) / W, (pane.h - gut * 2) / H, 2)) : 0;
  const s = zoom === "fit" ? fitS : zoom;
  const left = (pane.w - W * s) / 2 + (zoom === "fit" ? 0 : pan.x), top = (pane.h - H * s) / 2 + (zoom === "fit" ? 0 : pan.y);
  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = paneRef.current!.getBoundingClientRect();
    return [(e.clientX - r.left - left) / s, (e.clientY - r.top - top) / s];
  };
  const zoomAt = (ns: number, cx: number, cy: number, pt?: [number, number]) => {
    const p = paneRef.current;
    if (!p || !s) return;
    const n = Math.min(16, Math.max(0.02, ns)), r = p.getBoundingClientRect();
    const [px, py] = pt ?? at({ clientX: cx, clientY: cy });
    const nl = cx - r.left - px * n, nt = cy - r.top - py * n;
    setPan({ x: nl - (pane.w - W * n) / 2, y: nt - (pane.h - H * n) / 2 });
    setZoom(n);
  };
  const zoomBy = (f: number) => { const r = paneRef.current?.getBoundingClientRect(); if (r) zoomAt(s * f, r.left + r.width / 2, r.top + r.height / 2); };
  useEffect(() => {
    const p = paneRef.current;
    if (!p) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(s * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.006), e.clientX, e.clientY);
      else { if (zoom === "fit") setZoom(s); setPan((q) => ({ x: (zoom === "fit" ? 0 : q.x) - e.deltaX, y: (zoom === "fit" ? 0 : q.y) - e.deltaY })); }
    };
    p.addEventListener("wheel", onWheel, { passive: false });
    return () => p.removeEventListener("wheel", onWheel);
  });
  const tol = 10 / Math.max(s, 0.01);

  // ---------- typing in place ----------
  // The letters to have chosen when typing starts (a click's caret, a double click's word, all of
  // it from Enter). Applied once, when the box takes the keys; after that only the person moves it:
  // a line's look being matched, the picture being redrawn or a style changed never resets it.
  const wantSel = useRef<{ s: number; e: number } | null>(null);
  useLayoutEffect(() => {
    if (!typing) return;
    const el = typingRef.current;
    if (!el) return;
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    const w = wantSel.current;
    if (w) { wantSel.current = null; el.setSelectionRange(w.s, w.e); setCaret({ s: w.s, e: w.e }); }
  }, [typing]);
  const putCaret = (s: number, e = s) => {
    const el = typingRef.current;
    if (el) { if (document.activeElement !== el) el.focus({ preventScroll: true }); el.setSelectionRange(Math.min(s, e), Math.max(s, e), e < s ? "backward" : "forward"); }
    setCaret({ s: Math.min(s, e), e: Math.max(s, e) });
  };
  const startEdit = (id: string, range?: [number, number]) => {
    const l = docRef.current.layers.find((x) => x.id === id);
    if (l?.kind !== "text" || l.locked) return;
    const [s, e] = range ?? [0, l.text.length];
    wantSel.current = { s, e };
    setSel(id); setSelFound(null); setTyping({ id }); setCaret({ s, e });
  };
  const stopEdit = () => {
    const ty = typing;
    wantSel.current = null;
    setTyping(null);
    if (!ty || ty.found) return;
    const d = docRef.current, l = d.layers.find((x) => x.id === ty.id);
    // Empty new text goes; emptied original text stays as an erased place.
    if (l?.kind === "text" && !l.text.trim() && !l.cover) { show({ ...d, layers: d.layers.filter((x) => x.id !== ty.id) }); setSel(null); }
  };
  const lastClick = useRef<{ t: number; x: number; y: number; n: number } | null>(null);
  // The words being typed in under a point of the picture, and the offset there (`loose`: anywhere, for a drag).
  const typingHit = (x: number, y: number, loose = false): { text: string; i: number } | null => {
    if (!typing) return null;
    if (typing.found) {
      const f = found?.find((b) => b.id === typing.id);
      if (!f || (!loose && !(x >= f.x - tol && x <= f.x + f.w + tol && y >= f.y - tol && y <= f.y + f.h + tol))) return null;
      return { text: draft, i: foundIndex(f, x, y, draft) };
    }
    const l = docRef.current.layers.find((q) => q.id === typing.id);
    if (l?.kind !== "text") return null;
    const [lx, ly] = local(l, x, y);
    if (!loose && (lx < l.x - tol || lx > l.x + l.w + tol || ly < l.y - tol || ly > l.y + l.h + tol)) return null;
    return { text: l.text, i: indexAt(l, x, y) };
  };
  const readCaret = () => { const el = typingRef.current; if (el) setCaret({ s: el.selectionStart ?? 0, e: el.selectionEnd ?? 0 }); };

  // ---------- text found in the picture ----------
  // The layer each changed line became. Its look can be matched between two letters, and the next
  // one arrive before the screen has caught up, still meant for the line: it goes to that layer
  // (a second layer for the same line took the letters typed after it).
  const became = useRef(new Map<string, string>());
  const materialize = (fid: string, p?: Partial<TextL>, text?: string): TextL | null => {
    const done = docRef.current.layers.find((l) => l.id === became.current.get(fid));
    if (done?.kind === "text") {
      patch(done.id, { ...p, ...(text === undefined ? {} : { text }) }, `${done.id}:text`);
      return docRef.current.layers.find((l) => l.id === done.id) as TextL;
    }
    const v = virtRef.current[fid];
    if (!v) {
      const was = pendingFound.current.get(fid);
      pendingFound.current.set(fid, { text: text ?? was?.text, patch: { ...was?.patch, ...p } });
      return null;
    }
    const d = docRef.current;
    const nt = refit(v, { ...v, ...p, text: text ?? v.text, id: newId() } as TextL);
    became.current.set(fid, nt.id);
    commit({ ...d, layers: [...d.layers, nt] }, undefined, t("Change text in the picture"));
    setFound((list) => list?.filter((x) => x.id !== fid) ?? null);
    setSelFound((x) => (x === fid ? null : x));
    setSel(nt.id);
    setTyping((ty) => (ty?.found && ty.id === fid ? { id: nt.id } : ty));
    return nt;
  };
  // Called from a promise, so it goes through a ref that always holds the latest `materialize`.
  const materializeRef = useRef(materialize);
  useEffect(() => { materializeRef.current = materialize; });
  const materializeLater = (fid: string) => {
    const p = pendingFound.current.get(fid);
    if (p) { pendingFound.current.delete(fid); materializeRef.current(fid, p.patch, p.text); }
  };
  // Lines are matched one at a time, between frames, so the editor never stalls while the
  // look of every found line is worked out; the line just chosen goes to the front.
  const matchQueue = useRef<Found[]>([]);
  const matchBusy = useRef(false);
  const pump = () => {
    if (matchBusy.current) return;
    const f = matchQueue.current.shift();
    if (!f) return;
    matchBusy.current = true;
    const base = docRef.current.base;
    const job = matchLine(base, f).then((m) => {
      if (docRef.current.base !== base) return;
      const v = textFromMatch(m, f.text, firstBase, fit);
      virtRef.current = { ...virtRef.current, [f.id]: v };
      setVirt(virtRef.current);
      materializeLater(f.id);
    }).catch((e) => { matchJobs.current.delete(f.id); setErr((e as Error).message); })
      .finally(() => { matchBusy.current = false; setTimeout(pump, 0); });
    matchJobs.current.set(f.id, job);
  };
  const ensureMatch = (f: Found, first = false) => {
    if (matchJobs.current.has(f.id)) return;
    const q = matchQueue.current.filter((x) => x.id !== f.id);
    matchQueue.current = first ? [f, ...q] : [...q, f];
    pump();
  };
  // Where in a found line a point falls: measured in its matched look when there is one.
  const foundIndex = (f: Found, x: number, y: number, text: string) => {
    const v = virtRef.current[f.id];
    if (v) return indexAt({ ...v, text }, x, y);
    return Math.max(0, Math.min(text.length, Math.round((alongFound(f, x, y) ?? 1) * text.length)));
  };
  const chooseFound = (f: Found, type = true, range?: [number, number]) => {
    setSel(null); setSelFound(f.id); setArea(null);
    ensureMatch(f, true);
    if (type) {
      const [s, e] = range ?? [0, f.text.length];
      wantSel.current = { s, e };
      setDraft(f.text); setTyping({ id: f.id, found: true }); setCaret({ s, e });
    }
  };

  async function readText(auto = false) {
    ocrStop.current?.abort();
    const ac = new AbortController();
    ocrStop.current = ac;
    const base = docRef.current.base;
    setOcr((o) => ({ ...o, busy: true, msg: auto ? t("Finding the text in the picture…") : t("Reading the text in the picture… The first time also fetches the reader.") }));
    try {
      const list = await readLines(base, ocr.lang, ac.signal);
      if (ac.signal.aborted || ocrStop.current !== ac || docRef.current.base !== base) { setOcr((o) => ({ ...o, busy: false, msg: "" })); return; }
      // A line read again keeps its id, so a line being chosen or typed in stays chosen: a second reading never starts you over.
      setFound((prev) => (prev ? list.map((n) => prev.find((o) => o.text === n.text && Math.abs(o.x - n.x) < 4 && Math.abs(o.y - n.y) < 4) ?? n) : list));
      if (!auto) setTool("select");
      // Matched ahead, so the first key typed lands at once.
      for (const f of list) ensureMatch(f);
      setOcr((o) => ({ ...o, busy: false, msg: list.length ? t("Found {n|one:# line|other:# lines} of text. Click any of them to change it.", { n: list.length }) : auto ? "" : t("No text found. Try another language, or a sharper picture.") }));
    } catch (e) {
      setOcr((o) => ({ ...o, busy: false, msg: ac.signal.aborted ? t("Stopped.") : auto ? "" : t("Couldn't read the text: {error}", { error: (e as Error).message }) }));
    }
  }

  // The text in a picture is found by itself a moment after it opens, so it is outlined and one click away.
  useEffect(() => {
    const id = setTimeout(() => { void readText(true); }, 600);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.base]);
  // What a click would pick is outlined while the pointer is over it.
  const [hov, setHov] = useState<{ k: "f" | "l"; id: string } | null>(null);
  const hover = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current || (tool !== "select" && tool !== "text") || e.pointerType === "touch") { if (hov) setHov(null); return; }
    const [x, y] = at(e);
    const l = hit(docRef.current.layers, x, y, tol);
    const f = l ? null : found?.find((b) => alongFound(b, x, y) !== null);
    const n = l && !l.locked ? { k: "l" as const, id: l.id } : f ? { k: "f" as const, id: f.id } : null;
    if (n?.id !== hov?.id || n?.k !== hov?.k) setHov(n);
  };

  // ---------- adding things ----------
  const add = (l: Layer, label: string, keepTool = false) => { const d = docRef.current; commit({ ...d, layers: [...d.layers, l] }, undefined, label); setSel(l.id); setSelFound(null); if (!keepTool) setTool("select"); };
  const addPicture = async (f?: File | null) => {
    if (!f) return;
    try {
      const bmp = await decode(f), src = draw(bmp);
      bmp.close?.();
      const d = docRef.current, kk = Math.min(1, (d.base.width * 0.5) / src.width, (d.base.height * 0.5) / src.height), w = src.width * kk, h = src.height * kk;
      add({ kind: "image", id: newId(), src, x: (d.base.width - w) / 2, y: (d.base.height - h) / 2, w, h, rot: 0, op: 100 }, t("Add picture"));
    } catch (e) { setErr((e as Error).message || t("Couldn't open that picture.")); }
  };
  const pieceOf = (a: Area, hole: boolean): ImageL => {
    const b = { x: Math.round(a.box.x), y: Math.round(a.box.y), w: Math.max(1, Math.round(a.box.w)), h: Math.max(1, Math.round(a.box.h)) };
    return { kind: "image", id: newId(), src: cutOut(docRef.current.base, b, a.pts, a.mask), ...b, rot: 0, op: 100, photo: true, hole: hole ? { ...b, fill: "auto", pts: a.pts, mask: a.mask } : undefined };
  };
  const remove = (id: string) => { setLayers((ls) => ls.filter((l) => l.id !== id), undefined, t("Delete")); setSel(null); };
  const duplicate = (l: Layer) => { const n = { ...l, id: newId(), x: l.x + 16 * unit, y: l.y + 16 * unit, ...(l.kind === "image" ? { hole: undefined } : {}) } as Layer; setLayers((ls) => [...ls, n], undefined, t("Duplicate")); setSel(n.id); };
  const reorder = (id: string, to: "up" | "down" | "top" | "bottom") => setLayers((ls) => {
    const i = ls.findIndex((l) => l.id === id), l = ls[i], rest = ls.filter((x) => x.id !== id);
    const j = to === "top" ? rest.length : to === "bottom" ? 0 : Math.max(0, Math.min(rest.length, i + (to === "up" ? 1 : -1)));
    return [...rest.slice(0, j), l, ...rest.slice(j)];
  }, undefined, t("Layer order"));
  const moveTo = (id: string, index: number) => setLayers((ls) => {
    const l = ls.find((x) => x.id === id);
    if (!l) return ls;
    const rest = ls.filter((x) => x.id !== id);
    return [...rest.slice(0, index), l, ...rest.slice(index)];
  }, undefined, t("Layer order"));

  // ---------- a part of the picture ----------
  const liftArea = (copy: boolean) => { if (!area) return; const l = pieceOf(area, !copy); if (copy) { l.x += 16 * unit; l.y += 16 * unit; } add(l, copy ? t("Duplicate part") : t("Lift part")); setArea(null); };
  const eraseArea = (fill = "auto") => { if (!area) return; add({ kind: "erase", id: newId(), ...area.box, rot: 0, op: 100, fill, pts: area.pts, mask: area.mask }, fill === "clear" ? t("Make see-through") : t("Remove part")); setArea(null); };
  const replaceArea = async (f: File, mode: "cover" | "contain") => {
    const a = area;
    if (!a) return;
    try {
      const bmp = await decode(f), src = draw(bmp);
      bmp.close?.();
      const b = { x: Math.round(a.box.x), y: Math.round(a.box.y), w: Math.max(1, Math.round(a.box.w)), h: Math.max(1, Math.round(a.box.h)) };
      const feather = Math.max(1, Math.round(Math.min(b.w, b.h) * 0.03));
      add({ kind: "image", id: newId(), src: fitInto(src, b, a.pts, { mode, feather, mask: a.mask }), ...b, rot: 0, op: 100, hole: { ...b, fill: "auto", pts: a.pts, mask: a.mask } }, t("Replace part"));
      setArea(null);
    } catch (e) { setErr((e as Error).message || t("Couldn't open that picture.")); }
  };
  const blurArea = (mode: "pixel" | "blur" | "solid" | "spot") => { if (area) { add({ kind: "blur", id: newId(), ...area.box, rot: 0, op: 100, mode, amt: mode === "spot" ? 55 : Math.max(8, unit * 10), color: "#111111" }, t("Blur")); setArea(null); } };
  const applyRecolor = () => {
    if (!pick.from) return;
    const part = area && !pick.all ? area : null;
    add({ kind: "recolor", id: newId(), ...(part ? part.box : { x: 0, y: 0, w: W, h: H }), rot: 0, op: 100, from: pick.from, to: pick.to, tol: pick.tol, pts: part?.pts, mask: part?.mask }, t("Recolour"), true);
  };
  const replacePic = async (l: ImageL, f: File, feather: boolean) => {
    try {
      const bmp = await decode(f), src = draw(bmp);
      bmp.close?.();
      const fe = feather && l.hole ? Math.max(1, Math.round(Math.min(l.src.width, l.src.height) * 0.03)) : 0;
      patch(l.id, { src: fitInto(src, { x: 0, y: 0, w: l.src.width, h: l.src.height }, l.hole?.pts, { feather: fe, mask: l.hole?.mask }), photo: false } as Partial<Layer>);
    } catch (e) { setErr((e as Error).message || t("Couldn't open that picture.")); }
  };

  // A change to the whole picture: reading still going stops (its lines would land where the text was).
  const whole = (f: (d: Doc) => Doc, label: string) => {
    ocrStop.current?.abort();
    commit(f(docRef.current), undefined, label);
    setFound(null); setSelFound(null); setCropBox(null); setArea(null); setTyping(null);
    matchJobs.current.clear(); matchQueue.current = []; pendingFound.current.clear(); became.current.clear(); virtRef.current = {}; setVirt({});
  };

  const chooseTool = (id: Tool) => {
    if (typing) stopEdit();
    setTool(id);
    setStroke(null); setNote(""); setErr("");
    if (id === "crop") { setCropBox({ x: 0, y: 0, w: W, h: H }); setSel(null); setSelFound(null); } else setCropBox(null);
    if (["area", "lasso", "wand"].includes(id) || (id === "pick" && layer?.kind !== "recolor")) { setSel(null); setSelFound(null); }
    if (!["area", "lasso", "wand", "pick", "hand"].includes(id)) setArea(null);
    if (pane.phone && id !== "select" && id !== "hand") setTab("edit");
  };

  // ---------- pointer ----------
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = docRef.current, target = e.target as HTMLElement;
    if (e.button > 1 || target.closest("textarea, .ied-sheet-ui")) return;
    pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (pointers.current.size >= 2) {
      // A second finger: what the first began is undone, and the two pinch and move the view.
      const g = drag.current;
      if (g && "from" in g) show(("undo" in g && g.undo) || g.from);
      drag.current = null; setStroke(null);
      if (pointers.current.size === 2) {
        const [[ax, ay], [bx, by]] = [...pointers.current.values()], cx = (ax + bx) / 2, cy = (ay + by) / 2;
        pinch.current = { d0: Math.max(10, Math.hypot(bx - ax, by - ay)), z0: s, pt: at({ clientX: cx, clientY: cy }) };
      }
      return;
    }
    const [x, y] = at(e);
    // Clicks counted by hand (pointer events don't): a second is a word, a third the line.
    const lc = lastClick.current, now = performance.now();
    const clicks = lc && now - lc.t < 450 && Math.hypot(e.clientX - lc.x, e.clientY - lc.y) < 6 ? lc.n + 1 : 1;
    lastClick.current = { t: now, x: e.clientX, y: e.clientY, n: clicks };
    if (typing && e.button === 0 && !target.dataset.h) {
      // A click in the words being typed moves the caret there, as in a word processor: a drag
      // chooses letters, Shift extends, a double click takes the word and a triple the line.
      const h = typingHit(x, y);
      if (h) {
        if (clicks >= 3) putCaret(0, h.text.length);
        else if (clicks === 2) { const [a, b] = wordAt(h.text, h.i); putCaret(a, b); }
        else if (e.shiftKey) putCaret(caret.s, h.i);
        else { putCaret(h.i); drag.current = { kind: "tsel", anchor: h.i }; }
        return;
      }
      stopEdit();
    }
    if (tool === "hand" || space.current || e.button === 1) { drag.current = { kind: "pan", x: e.clientX, y: e.clientY, px: zoom === "fit" ? 0 : pan.x, py: zoom === "fit" ? 0 : pan.y }; if (zoom === "fit") setZoom(s); return; }
    if (tool === "crop") {
      const h = target.dataset.crop, b = cropBox ?? { x: 0, y: 0, w: W, h: H };
      const inside = x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
      drag.current = { kind: "crop", mode: h ?? (inside ? "move" : "new"), x, y, o: b };
      return;
    }
    if (tool === "pick") {
      const v = view.current!, c = colourAt(v, (x * v.width) / W, (y * v.height) / H);
      if (layer?.kind === "recolor") patch(layer.id, { from: c }, `${layer.id}:from`);
      else setPick((p) => ({ ...p, from: c }));
      setTab("edit");
      return;
    }
    if (tool === "wand") {
      const a = wand(d.base, x, y, set.wandTol, set.contiguous);
      if (!a) return;
      setSel(null); setSelFound(null);
      setArea((prev) => (prev && (e.shiftKey || e.altKey) ? combine(prev, a, e.altKey ? "cut" : "add") : a));
      return;
    }
    if (tool === "area" || tool === "lasso") {
      const op = e.shiftKey ? "add" : e.altKey && area && !inArea(area, x, y) ? "cut" : "new";
      if (op === "new" && area && inArea(area, x, y)) { drag.current = { kind: "lift", x, y, from: d, copy: e.altKey }; return; }
      const cx = Math.max(0, Math.min(W, x)), cy = Math.max(0, Math.min(H, y));
      drag.current = { kind: "area", x: cx, y: cy, pts: tool === "lasso" ? [[cx, cy]] : null, op, prev: area };
      if (op === "new") setArea(null);
      setSel(null); setSelFound(null);
      return;
    }
    const handle = target.dataset.h;
    if (handle && sel) {
      const o = d.layers.find((l) => l.id === sel)!;
      drag.current = handle === "rot" ? { kind: "turn", id: sel, from: d } : handle === "p1" || handle === "p2" ? { kind: "end", id: sel, end: handle === "p1" ? 1 : 2, from: d } : { kind: "size", id: sel, h: handle, from: d, o };
      return;
    }
    if (tool === "select" || tool === "text") {
      const l = hit(d.layers, x, y, tol);
      if (l && !l.locked) {
        if (tool === "text" && l.kind === "text") { const i = indexAt(l, x, y); startEdit(l.id, [i, i]); return; }
        drag.current = { kind: "move", id: l.id, x, y, from: d, moved: false, again: sel === l.id && l.kind === "text" && !e.shiftKey }; setSel(l.id); setSelFound(null);
        return;
      }
      const f = found?.find((b) => alongFound(b, x, y) !== null);
      if (f) { const i = foundIndex(f, x, y, f.text); chooseFound(f, true, [i, i]); drag.current = { kind: "found", id: f.id, x, y }; return; }
      if (tool === "select") { setSel(null); setSelFound(null); return; }
      const size = Math.max(14, Math.round(Math.max(W, H) / 28));
      const nt = fit({ kind: "text", id: newId(), text: "", font: "arimo", family: '"Kit Arimo", sans-serif', size, weight: 700, italic: false, under: false, strike: false, color: set.ink, bg: "", align: "left", lh: 1.2, ls: 0, outline: "", ow: 0, shadow: false, fit: "auto", rot: 0, op: 100, x, y: y - size * 0.6, w: 0, h: 0 });
      commit({ ...d, layers: [...d.layers, nt] }, undefined, t("Add text")); setTool("select"); startEdit(nt.id); setCaret({ s: 0, e: 0 });
      return;
    }
    if (tool === "clone" && (e.altKey || settingSrc)) { setCloneSrc([x, y]); setSettingSrc(false); setNote(t("Source set. Now paint where to copy to.")); return; }
    if (tool === "heal") { drag.current = { kind: "heal", pts: [[x, y]] }; setStroke({ pts: [[x, y]], sw: set.heal || unit * 16 }); return; }
    const id = newId(), common = { id, x, y, w: 0, h: 0, rot: 0, op: 100 };
    let l: Layer;
    if (tool === "step") {
      const n = Math.max(0, ...d.layers.map((q) => (q.kind === "step" ? q.n : 0))) + 1, r = Math.max(14, unit * 14);
      add({ ...common, kind: "step", n, color: set.ink, x: x - r, y: y - r, w: r * 2, h: r * 2 }, t("Step"), true);
      return;
    }
    if (tool === "sticker") {
      const sz = Math.max(32, unit * 48), st = set.sticker;
      const node: IconNode | undefined = st.emoji ? undefined : nodeOf((ICONS.find((i) => i[0] === st.key) ?? ICONS[0])[1]);
      add({ ...common, kind: "icon", node, emoji: st.emoji, color: set.ink, sw: 2, fill: "", x: x - sz / 2, y: y - sz / 2, w: sz, h: sz }, t("Sticker"), true);
      return;
    }
    if (tool === "clone") {
      if (!cloneSrc) { setNote(t("First Alt-click, or press Set source, where to copy from.")); return; }
      l = { ...common, kind: "clone", pts: [[0, 0]], sw: set.clone || unit * 14, dx: cloneSrc[0] - x, dy: cloneSrc[1] - y };
      drag.current = { kind: "pen", id, pts: [[x, y]], from: d };
    } else if (tool === "pen" || tool === "marker" || tool === "eraser") {
      const brush = tool === "marker" ? "highlighter" : tool === "eraser" ? "eraser" : set.penBrush;
      const sw = tool === "marker" ? set.marker || lineW * 6 : tool === "eraser" ? set.eraser || unit * 16 : set.brush || (set.penBrush === "marker" ? lineW * 3 : lineW);
      l = { ...common, kind: "pen", pts: [[0, 0]], color: tool === "marker" && set.ink === "#e11d48" ? "#facc15" : set.ink, sw, brush };
      drag.current = { kind: "pen", id, pts: [[x, y]], from: d };
    } else {
      if (tool === "rect" || tool === "ellipse") l = { ...common, kind: tool, stroke: set.ink, fill: set.fill, sw: lineW, radius: tool === "rect" ? unit * 4 : 0, dash: false, shadow: false };
      else if (tool === "shape") l = { ...common, kind: set.shape, stroke: set.ink, fill: set.fill, sw: lineW, radius: 0, dash: false, shadow: false, sides: set.sides };
      else if (tool === "callout") l = { ...common, kind: "bubble", stroke: set.ink, fill: "#ffffff", sw: Math.max(2, lineW * 0.75), radius: unit * 10, dash: false, shadow: true, tail: 0.25, label: set.label || t("Look here"), lc: "#111111" } as ShapeL;
      else if (tool === "arrow" || tool === "line") l = { ...common, kind: tool, color: set.ink, sw: lineW, head: tool === "arrow" ? "end" : "none", dash: false, shadow: false };
      else if (tool === "blur") l = { ...common, kind: "blur", mode: set.blurMode, amt: set.blurMode === "spot" ? 55 : Math.max(8, unit * 10), color: "#111111" };
      else return;
      drag.current = { kind: "make", id, x, y, from: d };
    }
    show({ ...d, layers: [...d.layers, l] }); setSel(id); setSelFound(null);
  };

  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, [e.clientX, e.clientY]);
    const pz = pinch.current;
    if (pz) {
      const ps = [...pointers.current.values()];
      if (ps.length < 2) return;
      const [[ax, ay], [bx, by]] = ps;
      zoomAt((pz.z0 * Math.hypot(bx - ax, by - ay)) / pz.d0, (ax + bx) / 2, (ay + by) / 2, pz.pt);
      return;
    }
    const g = drag.current, d = docRef.current;
    if (!g) return;
    if (g.kind === "pan") { setPan({ x: g.px + e.clientX - g.x, y: g.py + e.clientY - g.y }); return; }
    const [x, y] = at(e);
    if (g.kind === "tsel") { const h = typingHit(x, y, true); if (h) putCaret(g.anchor, h.i); return; }
    const put = (id: string, f: (l: Layer) => Layer) => show({ ...d, layers: d.layers.map((l) => (l.id === id ? f(l) : l)) });
    if (g.kind === "crop") {
      const o = g.o, r = cropRatio;
      let b: Box;
      if (g.mode === "move") b = { ...o, x: Math.max(0, Math.min(W - o.w, o.x + x - g.x)), y: Math.max(0, Math.min(H - o.h, o.y + y - g.y)) };
      else {
        let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
        const cx = Math.max(0, Math.min(W, x)), cy = Math.max(0, Math.min(H, y));
        if (g.mode === "new") { x0 = Math.min(g.x, cx); x1 = Math.max(g.x, cx); y0 = Math.min(g.y, cy); y1 = Math.max(g.y, cy); }
        else { if (g.mode.includes("w")) x0 = Math.min(cx, x1 - 4); if (g.mode.includes("e")) x1 = Math.max(cx, x0 + 4); if (g.mode.includes("n")) y0 = Math.min(cy, y1 - 4); if (g.mode.includes("s")) y1 = Math.max(cy, y0 + 4); }
        if (r) {
          // Kept to the chosen shape: the height follows the width (or the width the height on a top or bottom handle).
          let w = x1 - x0, h = y1 - y0;
          if (g.mode === "n" || g.mode === "s") w = h * r; else h = w / r;
          if (y0 + h > H) { h = H - y0; w = h * r; }
          if (x0 + w > W) { w = W - x0; h = w / r; }
          if (g.mode.includes("n")) y0 = y1 - h; else y1 = y0 + h;
          if (g.mode.includes("w")) x0 = x1 - w; else x1 = x0 + w;
        }
        b = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      }
      setCropBox(b);
      return;
    }
    if (g.kind === "found") {
      if (Math.hypot(x - g.x, y - g.y) < tol) return;
      // Dragging a line of text found in the picture: it becomes a text layer and moves.
      const nt = virtRef.current[g.id] ? materialize(g.id) : null;
      if (!nt) return;
      setTyping(null);
      drag.current = { kind: "move", id: nt.id, x: g.x, y: g.y, from: docRef.current, moved: true };
      return;
    }
    if (g.kind === "area") {
      const cx = Math.max(0, Math.min(W, x)), cy = Math.max(0, Math.min(H, y));
      if (g.pts) {
        const last = g.pts[g.pts.length - 1];
        if (Math.hypot(cx - last[0], cy - last[1]) < tol / 3) return;
        g.pts.push([cx, cy]);
        if (g.pts.length > 2) setAreaDraft(boxOfPts(g.pts));
      } else setAreaDraft({ box: { x: Math.min(g.x, cx), y: Math.min(g.y, cy), w: Math.abs(cx - g.x), h: Math.abs(cy - g.y) } });
    } else if (g.kind === "lift") {
      if (!area || Math.hypot(x - g.x, y - g.y) < tol) return;
      const l = pieceOf(area, !g.copy), withL = { ...g.from, layers: [...g.from.layers, l] };
      drag.current = { kind: "move", id: l.id, x: g.x, y: g.y, from: withL, moved: true, undo: g.from };
      setArea(null); setSel(l.id);
      show({ ...withL, layers: withL.layers.map((q) => (q.id === l.id ? { ...l, x: l.x + x - g.x, y: l.y + y - g.y } : q)) });
    } else if (g.kind === "move") {
      g.moved = true;
      const o = g.from.layers.find((l) => l.id === g.id)!;
      put(g.id, () => ({ ...o, x: o.x + x - g.x, y: o.y + y - g.y }) as Layer);
    } else if (g.kind === "make") {
      put(g.id, (l) => {
        let w = x - g.x, h = y - g.y;
        if (e.shiftKey && !isLine(l)) { const q = Math.max(Math.abs(w), Math.abs(h)); w = q * Math.sign(w || 1); h = q * Math.sign(h || 1); }
        if (e.shiftKey && isLine(l)) { const a = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(w, h); w = len * Math.cos(a); h = len * Math.sin(a); }
        if (isLine(l)) return { ...l, w, h };
        return { ...l, x: Math.min(g.x, g.x + w), y: Math.min(g.y, g.y + h), w: Math.abs(w), h: Math.abs(h) };
      });
    } else if (g.kind === "pen") {
      g.pts.push([x, y]);
      const xs = g.pts.map((p) => p[0]), ys = g.pts.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(1, Math.max(...xs) - x0), h = Math.max(1, Math.max(...ys) - y0);
      put(g.id, (l) => ({ ...l, x: x0, y: y0, w, h, pts: g.pts.map(([px, py]) => [(px - x0) / w, (py - y0) / h]) }) as Layer);
    } else if (g.kind === "heal") {
      g.pts.push([x, y]);
      setStroke((st) => (st ? { ...st, pts: [...g.pts] } : st));
    } else if (g.kind === "end") {
      put(g.id, (l) => (g.end === 1 ? { ...l, x, y, w: l.x + l.w - x, h: l.y + l.h - y } : { ...l, w: x - l.x, h: y - l.y }));
    } else if (g.kind === "turn") {
      put(g.id, (l) => {
        let a = (Math.atan2(y - (l.y + l.h / 2), x - (l.x + l.w / 2)) * 180) / Math.PI + 90;
        a = e.shiftKey ? Math.round(a / 15) * 15 : Math.abs(a - Math.round(a / 90) * 90) < 3 ? Math.round(a / 90) * 90 : a;
        return { ...l, rot: Math.round(((a % 360) + 360) % 360) };
      });
    } else if (g.kind === "size") {
      const o = g.o, [lx, ly] = local(o, x, y), hd = g.h;
      let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
      if (hd.includes("w")) x0 = Math.min(lx, x1 - 2);
      if (hd.includes("e")) x1 = Math.max(lx, x0 + 2);
      if (hd.includes("n")) y0 = Math.min(ly, y1 - 2);
      if (hd.includes("s")) y1 = Math.max(ly, y0 + 2);
      const keep = o.kind === "image" || o.kind === "step" || o.kind === "icon" || (o.kind === "text" && hd.length === 2) ? !e.shiftKey : e.shiftKey && hd.length === 2;
      if (keep && hd.length === 2) {
        const q = Math.max((x1 - x0) / o.w, (y1 - y0) / o.h), nw = o.w * q, nh = o.h * q;
        if (hd.includes("w")) x0 = x1 - nw; else x1 = x0 + nw;
        if (hd.includes("n")) y0 = y1 - nh; else y1 = y0 + nh;
      }
      const ocx = o.x + o.w / 2, ocy = o.y + o.h / 2, ncx = (x0 + x1) / 2, ncy = (y0 + y1) / 2, a = (o.rot * Math.PI) / 180;
      const cx = ocx + (ncx - ocx) * Math.cos(a) - (ncy - ocy) * Math.sin(a), cy = ocy + (ncx - ocx) * Math.sin(a) + (ncy - ocy) * Math.cos(a);
      const w = x1 - x0, h = y1 - y0;
      put(g.id, () => {
        if (o.kind === "text") {
          const nt = hd.length === 2 ? fit({ ...o, size: Math.max(4, o.size * (w / o.w)), ow: o.ow * (w / o.w) }) : fit({ ...o, fit: "box", w });
          return { ...nt, x: cx - nt.w / 2, y: cy - nt.h / 2 };
        }
        return { ...o, x: cx - w / 2, y: cy - h / 2, w, h } as Layer;
      });
    }
  };

  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) { if (pointers.current.size < 2) pinch.current = null; return; }
    const g = drag.current, d = docRef.current;
    drag.current = null;
    if (!g || g.kind === "crop" || g.kind === "pan" || g.kind === "lift" || g.kind === "found" || g.kind === "tsel") return;
    if (g.kind === "area") {
      const nd = areaDraft;
      setAreaDraft(null);
      if (!nd || nd.box.w < 3 || nd.box.h < 3) return;
      setArea(g.op !== "new" && g.prev ? combine(g.prev, nd, g.op) : nd);
      setTab("edit");
      return;
    }
    if (g.kind === "heal") {
      const sw = stroke?.sw ?? unit * 16;
      setStroke(null);
      const xs = g.pts.map((p) => p[0]), ys = g.pts.map((p) => p[1]);
      const x0 = Math.floor(Math.min(...xs) - sw / 2 - 1), y0 = Math.floor(Math.min(...ys) - sw / 2 - 1);
      const w = Math.ceil(Math.max(...xs) + sw / 2 + 1) - x0, h = Math.ceil(Math.max(...ys) + sw / 2 + 1) - y0;
      const m = canvas(w, h), mg = ctx(m);
      mg.strokeStyle = "#fff"; mg.fillStyle = "#fff"; mg.lineWidth = sw; mg.lineCap = mg.lineJoin = "round";
      mg.beginPath(); g.pts.forEach(([px, py], i) => (i ? mg.lineTo(px - x0, py - y0) : mg.moveTo(px - x0, py - y0)));
      if (g.pts.length === 1) mg.lineTo(g.pts[0][0] - x0 + 0.1, g.pts[0][1] - y0);
      mg.stroke();
      add({ kind: "erase", id: newId(), x: x0, y: y0, w, h, rot: 0, op: 100, fill: "auto", mask: m }, t("Remove"), true);
      setSel(null);
      return;
    }
    // A click on the text that is already chosen is the way into it: type at once.
    if (g.kind === "move" && !g.moved) {
      const l = d.layers.find((q) => q.id === g.id);
      if (g.again && l?.kind === "text") { const i = indexAt(l, g.x, g.y); startEdit(g.id, [i, i]); }
      return;
    }
    if (g.kind === "move" && g.undo) { record(g.undo, t("Move part")); lastKey.current = null; return; }
    const l = d.layers.find((x) => x.id === ("id" in g ? g.id : ""));
    if (g.kind === "make" && l && Math.hypot(l.w, l.h) < 4 / Math.max(s, 0.01)) {
      // Too small to be meant: a click with a shape tool makes a standard-sized one.
      const q = unit * 60;
      const sized = isLine(l) ? { ...l, w: q * 1.5, h: -q } : { ...l, x: l.x - q, y: l.y - q * 0.6, w: q * 2, h: q * 1.2 };
      show({ ...d, layers: d.layers.map((x) => (x.id === l.id ? sized : x)) });
    }
    record(g.from, g.kind === "move" ? t("Move") : g.kind === "size" ? t("Resize") : g.kind === "turn" ? t("Turn") : g.kind === "pen" ? t("Draw") : t("Add"));
    lastKey.current = null;
    if (g.kind === "make") setTool("select");
  };

  // ---------- keys ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable]") || el.closest("[role=dialog]")) return;
      const mod = e.metaKey || e.ctrlKey, key = e.key.toLowerCase();
      if (mod && key === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && key === "y") { e.preventDefault(); redo(); return; }
      if (mod && (key === "0")) { e.preventDefault(); setZoom("fit"); return; }
      if (mod && (key === "1")) { e.preventDefault(); const r = paneRef.current?.getBoundingClientRect(); if (r) zoomAt(1, r.left + r.width / 2, r.top + r.height / 2); return; }
      if (mod && (key === "=" || key === "+")) { e.preventDefault(); zoomBy(1.25); return; }
      if (mod && key === "-") { e.preventDefault(); zoomBy(0.8); return; }
      if (mod && key === "s") { e.preventDefault(); setExporting(true); return; }
      const l = docRef.current.layers.find((x) => x.id === sel);
      if (mod && key === "d" && (l || area)) { e.preventDefault(); if (l) duplicate(l); else liftArea(true); return; }
      if (mod && key === "c" && (l || area)) { clip.current = area ? pieceOf(area, false) : l!; return; }
      if (key === " " && overPane.current) { e.preventDefault(); space.current = true; return; }
      if (mod || e.altKey) return;
      if (key === "delete" || key === "backspace") {
        if (l && !l.locked) { e.preventDefault(); remove(l.id); }
        else if (!l && area) { e.preventDefault(); eraseArea(); }
        else if (foundSel) { e.preventDefault(); materialize(foundSel.id, undefined, ""); }
        return;
      }
      if (key === "enter") {
        if (tool === "crop" && cropBox) { e.preventDefault(); applyCrop(); return; }
        if (l?.kind === "text") { e.preventDefault(); startEdit(l.id); return; }
        if (foundSel) { e.preventDefault(); chooseFound(foundSel); return; }
      }
      if (key === "escape") { setSel(null); setSelFound(null); setArea(null); if (tool === "crop") { setCropBox(null); setTool("select"); } else if (tool !== "select") setTool("select"); return; }
      if (l && key.startsWith("arrow") && !l.locked) {
        e.preventDefault();
        const st = (e.shiftKey ? 10 : 1) * unit, dx = key === "arrowleft" ? -st : key === "arrowright" ? st : 0, dy = key === "arrowup" ? -st : key === "arrowdown" ? st : 0;
        patch(l.id, { x: l.x + dx, y: l.y + dy }, `${l.id}:nudge`);
        return;
      }
      const tl = toolKey(key);
      if (tl) chooseTool(tl);
    };
    const onKeyUp = (e: KeyboardEvent) => { if (e.key === " ") space.current = false; };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onKeyUp); };
  });

  // Pasting: a picture goes on top; a copied layer or part comes back. Copying puts a mark on the
  // clipboard, so a picture copied earlier elsewhere doesn't come back instead.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest("input, textarea, [contenteditable]")) return;
      const c = clip.current, d = docRef.current, marked = e.clipboardData?.getData("text/plain") === CLIP_MARK;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f && !(marked && c)) { e.preventDefault(); void addPicture(f); return; }
      if (c && (marked || !e.clipboardData?.getData("text/plain"))) {
        e.preventDefault();
        const n = { ...c, id: newId(), x: c.x + 20 * unit, y: c.y + 20 * unit, ...(c.kind === "image" ? { hole: undefined } : {}) } as Layer;
        clip.current = n; commit({ ...d, layers: [...d.layers, n] }, undefined, t("Paste")); setSel(n.id); setTool("select"); setArea(null);
      }
    };
    const onCopy = (cut: boolean) => (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest("input, textarea, [contenteditable]") || window.getSelection()?.toString()) return;
      const l = docRef.current.layers.find((x) => x.id === sel);
      const c = area ? pieceOf(area, false) : l ?? null;
      if (!c) return;
      e.preventDefault();
      e.clipboardData?.setData("text/plain", CLIP_MARK);
      clip.current = c;
      if (cut) { if (area) eraseArea(); else if (l && !l.locked) remove(l.id); }
    };
    const copy = onCopy(false), cut = onCopy(true);
    document.addEventListener("paste", onPaste);
    document.addEventListener("copy", copy);
    document.addEventListener("cut", cut);
    return () => { document.removeEventListener("paste", onPaste); document.removeEventListener("copy", copy); document.removeEventListener("cut", cut); };
  });

  // ---------- crop ----------
  const applyCrop = () => {
    const b = cropBox;
    if (!b || b.w < 2 || b.h < 2) return;
    import("@/lib/kit/lib/editdoc").then(({ cropDoc }) => { whole((d) => cropDoc(d, b), t("Crop")); setTool("select"); });
  };
  const setRatio = (r: number) => {
    setCropRatio(r);
    if (!r) return;
    // The largest box of that shape, in the middle.
    let w = W, h = W / r;
    if (h > H) { h = H; w = H * r; }
    setCropBox({ x: (W - w) / 2, y: (H - h) / 2, w, h });
  };

  // ---------- the background ----------
  const removeBg = async (model: BgModel) => {
    bgStop.current?.abort();
    const ac = new AbortController();
    bgStop.current = ac;
    const base = docRef.current.base;
    const pc = (p: { done: number; total: number }) => Math.round((100 * p.done) / Math.max(1, p.total));
    setBg({ busy: true, msg: t("Finding the subject…") });
    const t0 = performance.now();
    try {
      const mask = await subjectMask(base, model, (p) => {
        const dl = p.phase === "download", secs = (performance.now() - t0) / 1000;
        // Time left from the speed so far, once there is enough of it to go by.
        const eta = dl && p.done > 0 && secs > 2 ? (secs * (p.total - p.done)) / p.done : null;
        setBg({ busy: true, msg: dl ? t("Downloading the model… {n}%", { n: pc(p) }) : t("Finding the subject… {n}%", { n: pc(p) }), bar: { pct: pc(p), done: p.done, total: p.total, eta, download: dl } });
      }, ac.signal);
      if (ac.signal.aborted || docRef.current.base !== base) { setBg({ busy: false, msg: "" }); return; }
      commit({ ...docRef.current, cut: { mask, mode: "clear", color: "#ffffff", blur: 16 } }, undefined, t("Remove background"));
      setBg({ busy: false, msg: t("Background removed. Choose what goes behind the subject.") });
    } catch (e) {
      setBg({ busy: false, msg: ac.signal.aborted ? t("Stopped.") : t("Couldn't remove the background: {error}", { error: (e as Error).message }) });
    }
  };
  const copyNow = async () => {
    setErr(""); setNote(t("Copying…"));
    const r = await copyPicture(docRef.current);
    setNote(r ? "" : t("Copied. Paste it anywhere."));
    if (r) setErr(t("Couldn't copy: {error}. Save it instead.", { error: r }));
  };

  // ---------- the editor's state and actions, for the panels ----------
  const typed = typing && !typing.found ? doc.layers.find((l) => l.id === typing.id) : null;
  const typedText = typed?.kind === "text" ? typed : null;
  const ed: Ed = {
    t, kit, file, doc, W, H, unit, lineW, tool, layer, area, found, foundSel, virt: foundSel ? virt[foundSel.id] ?? null : null, ocr, pick, set, cropBox, cropRatio, hist, cloneSrc, settingSrc, phone: pane.phone,
    setSettings, setOcr, setPick, setArea, setTool: chooseTool, setRatio, setSettingSrc, setNote, setErr,
    commit, patch, setFont, startEdit, remove, duplicate, reorder, moveTo, select: (id) => { setSel(id); setSelFound(null); setTool("select"); setArea(null); },
    materialize: (p) => { if (foundSel) materialize(foundSel.id, p); }, readText: () => readText(), stopOcr: () => ocrStop.current?.abort(), hideFound: () => { setFound(null); setSelFound(null); setOcr((o) => ({ ...o, msg: "" })); },
    liftArea, eraseArea, replaceArea, blurArea, applyRecolor, cropToArea: () => { if (area) { const b = area.box; import("@/lib/kit/lib/editdoc").then(({ cropDoc }) => whole((d) => cropDoc(d, b), t("Crop"))); } },
    replacePic, addPicture, whole, applyCrop, goTo, undo, redo,
    restore: (l) => { remove(l.id); setNote(l.kind === "text" ? t("The original text is back.") : t("That part of the picture is back where it was.")); },
    areaMask: () => (area ? maskOfArea(area) : null),
    bg, removeBg: (m) => { void removeBg(m); }, stopBg: () => bgStop.current?.abort(),
    selectSubject: () => { const c = docRef.current.cut; if (c) { setSel(null); setSelFound(null); setTool("area"); setArea({ box: { x: 0, y: 0, w: W, h: H }, mask: c.mask }); setTab("edit"); } },
  };

  const cursor = tool === "hand" ? "grab" : tool === "select" ? (hov ? "pointer" : "default") : tool === "text" ? "text" : "crosshair";
  const hint = typing ? t("Type to change the words. Esc or a click elsewhere finishes.") : err || note || ocr.msg || bg.msg || t(HINT[tool]);
  const panelOpen = !pane.phone || sheet;

  // Over the whole page (the page's own boxes would otherwise hold it in), as one screen.
  return createPortal(
    <div className="ied" data-ied data-sheet={sheet ? "open" : "closed"} role="application" aria-label={t("Image editor")}>
      <header className="ied-top">
        <button type="button" className="ied-ib" onClick={onClose} aria-label={t("Close the editor")} title={t("Close the editor")}><X size={18} /></button>
        <div className="ied-title min-w-0">
          <span className="truncate font-semibold">{file.name}</span>
          <span className="ied-dim tabular">{W} × {H}</span>
        </div>
        <span className="ied-sep ied-desk" />
        <button type="button" className="ied-ib" aria-label={t("Undo")} title={t("Undo (Ctrl+Z)")} disabled={!hist.undo.length} onClick={undo}><Undo2 size={17} /></button>
        <button type="button" className="ied-ib" aria-label={t("Redo")} title={t("Redo (Ctrl+Shift+Z or Ctrl+Y)")} disabled={!hist.redo.length} onClick={redo}><Redo2 size={17} /></button>
        <span className="ied-sep ied-desk" />
        <button type="button" className="ied-pill ied-desk" onClick={() => void readText()} disabled={ocr.busy} title={t("Find the text already in the picture, to change it")}><ScanText size={16} />{ocr.busy ? t("Reading…") : t("Edit text in picture")}</button>
        <button type="button" className="ied-ib ied-phone" onClick={() => void readText()} disabled={ocr.busy} aria-label={t("Edit text in picture")} title={t("Edit text in picture")}><ScanText size={17} /></button>
        <div className="ied-zoom ied-desk">
          <button type="button" className="ied-ib" aria-label={t("Zoom out")} title={t("Zoom out (Ctrl + scroll, or pinch)")} onClick={() => zoomBy(0.8)}><Minus size={16} /></button>
          <button type="button" className="ied-zv tabular" onClick={() => (zoom === "fit" ? zoomBy(1 / s) : setZoom("fit"))} title={t("Fit or actual size")}>{Math.round(s * 100)}%</button>
          <button type="button" className="ied-ib" aria-label={t("Zoom in")} title={t("Zoom in (Ctrl + scroll, or pinch)")} onClick={() => zoomBy(1.25)}><Plus size={16} /></button>
          <button type="button" className="ied-ib" aria-label={t("Fit to screen")} title={t("Fit to screen (Ctrl+0)")} onClick={() => setZoom("fit")}><Maximize size={15} /></button>
        </div>
        <span className="flex-1" />
        <label className="ied-ib cursor-pointer ied-desk" title={t("Open another picture")} aria-label={t("Open another picture")}><FileUp size={17} /><input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onOpen(f); e.target.value = ""; }} /></label>
        <button type="button" className="ied-pill ied-desk" onClick={() => { void copyNow(); }} title={t("Copy the picture, to paste it anywhere")} data-copy><ClipboardCopy size={16} />{t("Copy")}</button>
        <button type="button" className="ied-pill ied-primary" onClick={() => setExporting(true)}><Download size={16} /><span>{t("Export")}</span></button>
      </header>

      <nav className="ied-tools" role="toolbar" aria-label={t("Tools")} aria-orientation={pane.phone ? "horizontal" : "vertical"}>
        {pane.phone && (
          <button type="button" className={`ied-tool ied-sheet-btn ${sheet ? "ied-on" : ""}`} aria-pressed={sheet} aria-label={t("Settings and layers")} title={t("Settings and layers")} onClick={() => setSheet((v) => !v)}><SlidersHorizontal size={18} /></button>
        )}
        {GROUPS.map(([heading, ids]) => (
          <div key={heading} className="ied-group" role="group" aria-label={t(heading)}>
            <p className="ied-group-h">{t(heading)}</p>
            {ids.map((id) => {
              const [, Icon, label, key] = TOOLS.find((x) => x[0] === id)!;
              return (
                <button key={id} type="button" aria-pressed={tool === id} title={`${t(label)} (${key})`} aria-label={t(label)} onClick={() => chooseTool(id)} className={`ied-tool ${tool === id ? "ied-on" : ""}`}>
                  <Icon size={18} />
                  <span className="ied-tool-name">{shortName(t(label))}</span>
                  <kbd className="ied-tool-key">{key}</kbd>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div ref={paneRef} className="ied-pane" style={{ cursor }}
        onPointerDown={down} onPointerMove={(e) => { move(e); hover(e); }} onPointerUp={up} onPointerCancel={up}
        onPointerEnter={() => { overPane.current = true; }} onPointerLeave={() => { overPane.current = false; setHov(null); }}
        onMouseDown={(e) => { if (!(e.target as HTMLElement).closest("textarea, .ied-sheet-ui")) e.preventDefault(); }}
        onDoubleClick={(e) => {
          // Typing already: the second click chose the word (down).
          if (typing) return;
          const [x, y] = at(e); const l = hit(docRef.current.layers, x, y, tol);
          if (l?.kind === "text" && !l.locked) startEdit(l.id, wordAt(l.text, indexAt(l, x, y)));
        }}>
        <div className="ied-stage" style={{ left, top, width: W * s, height: H * s, visibility: s ? "visible" : "hidden" }}>
          <canvas ref={view} className="ied-canvas" style={{ imageRendering: s / k > 2 ? "pixelated" : undefined }} aria-label={t("Picture being edited")} />
          {found?.map((f) => <span key={f.id} className={`ie-found ${f.id === selFound ? "ied-hide" : ""} ${hov?.k === "f" && hov.id === f.id ? "ie-found-hot" : ""}`} title={t("Change “{text}”", { text: f.text })} style={{ left: f.x * s, top: f.y * s, width: f.w * s, height: f.h * s, rotate: f.angle ? `${f.angle}deg` : undefined }} />)}
          {(area || areaDraft) && (
            <svg className="ie-area" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
              {[area, areaDraft].map((a, n) => a && (a.mask
                ? <rect key={n} x={a.box.x} y={a.box.y} width={a.box.w} height={a.box.h} className="ied-maskbox" />
                : [0, 1].map((i) => a.pts
                  ? <polygon key={`${n}${i}`} points={a.pts.map(([u, v]) => `${a.box.x + u * a.box.w},${a.box.y + v * a.box.h}`).join(" ")} />
                  : <rect key={`${n}${i}`} x={a.box.x} y={a.box.y} width={a.box.w} height={a.box.h} />)))}
            </svg>
          )}
          {area?.mask && <MaskTint area={area} s={s} />}
          {stroke && stroke.pts.length > 0 && (
            <svg className="ie-area" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
              <polyline className="ied-heal" points={stroke.pts.map((p) => p.join(",")).join(" ")} style={{ strokeWidth: stroke.sw }} />
            </svg>
          )}
          {cloneSrc && tool === "clone" && <span className="ied-src" style={{ left: cloneSrc[0] * s, top: cloneSrc[1] * s }} aria-hidden />}
          {hov?.k === "l" && hov.id !== sel && (() => { const l = doc.layers.find((x) => x.id === hov.id); return l ? <span className="ie-hover" style={{ left: l.x * s, top: l.y * s, width: Math.abs(l.w) * s, height: Math.abs(l.h) * s, transform: l.rot ? `rotate(${l.rot}deg)` : undefined }} /> : null; })()}
          {layer && !typing && !layer.hidden && <Selection l={layer} z={s} />}
          {foundSel && <FoundFrame b={foundSel} z={s} all={!!typing?.found && !virt[foundSel.id] && caret.s !== caret.e} />}
          {typedText && <Caret l={typedText} z={s} start={caret.s} end={caret.e} />}
          {typing?.found && foundSel && virt[foundSel.id] && <Caret l={{ ...virt[foundSel.id], text: draft }} z={s} start={caret.s} end={caret.e} />}
          {cropBox && tool === "crop" && <CropFrame b={cropBox} z={s} />}
          {typing && (
            <textarea key="typing" ref={typingRef} aria-label={t("Text")} spellCheck={false} className="ie-type ied-type"
              value={typing.found ? draft : typedText?.text ?? ""}
              onChange={(e) => {
                const v = e.target.value;
                if (typing.found) { setDraft(v); materialize(typing.id, undefined, v); }
                else if (typedText) patch(typedText.id, { text: v }, `${typedText.id}:text`);
                setCaret({ s: e.target.selectionStart ?? 0, e: e.target.selectionEnd ?? 0 });
              }}
              onSelect={readCaret} onKeyUp={readCaret}
              // Choosing a style, a font or a colour at the side keeps the words being typed in, and
              // the letters chosen in them: only a click elsewhere on the picture, or Esc, finishes.
              onBlur={(e) => { if (!(e.relatedTarget as HTMLElement | null)?.closest(".ied-side, .ied-top, .ied-sheet-ui")) stopEdit(); }}
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); stopEdit(); } }}
              // Clicks go to the picture, which places the caret where the drawn letters are.
              style={(() => { const b = typing.found ? foundSel : typedText; return { pointerEvents: "none" as const, ...(b ? { left: b.x * s, top: b.y * s, width: Math.max(b.w * s, 40), height: Math.max(b.h * s, 20), transform: typing.found ? (foundSel?.angle ? `rotate(${foundSel.angle}deg)` : undefined) : typedText?.rot ? `rotate(${typedText.rot}deg)` : undefined } : { left: 0, top: 0 }) }; })()} />
          )}
        </div>
        {pane.phone && <PhoneStatus text={hint} />}
      </div>

      <aside className="ied-side" aria-label={t("Settings")} hidden={!panelOpen}
        // While typing, the side's buttons don't take the keys away: the chosen letters stay chosen.
        onMouseDown={(e) => { if (typing && (e.target as HTMLElement).closest("button")) e.preventDefault(); }}>
        <Side ed={ed} tab={tab} setTab={setTab} close={pane.phone ? () => setSheet(false) : undefined} />
      </aside>

      <footer className="ied-status" aria-live="polite">
        <span className="min-w-0 flex-1 truncate">{hint}</span>
        {ocr.busy && <button type="button" className="ied-link" onClick={() => ocrStop.current?.abort()}>{t("Stop")}</button>}
        {!!found?.length && !ocr.busy && <button type="button" className="ied-link" onClick={ed.hideFound}>{t("Hide boxes")}</button>}
        {area && <span className="tabular">{Math.round(area.box.w)} × {Math.round(area.box.h)} px</span>}
        {layer && <span className="tabular">{Math.round(layer.x)}, {Math.round(layer.y)} · {Math.round(Math.abs(layer.w))} × {Math.round(Math.abs(layer.h))}</span>}
        <span className="tabular">{doc.layers.length} {t("layers")}</span>
        <button type="button" className="ied-link" aria-label={t("Layers")} title={t("Layers")} onClick={() => { setTab("layers"); if (pane.phone) setSheet(true); }}><Layers size={13} /></button>
      </footer>

      {exporting && <ExportDialog ed={ed} close={() => setExporting(false)} />}
    </div>
  , document.body);
}

// A picked area's mask, tinted over the picture (the magic wand's and the subject's).
function MaskTint({ area, s }: { area: Area; s: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current, m = area.mask;
    if (!c || !m) return;
    c.width = m.width; c.height = m.height;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(m, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.fillStyle = "rgb(255 90 31 / .35)";
    g.fillRect(0, 0, c.width, c.height);
  }, [area]);
  return <canvas ref={ref} className="ied-tint" style={{ left: area.box.x * s, top: area.box.y * s, width: area.box.w * s, height: area.box.h * s }} aria-hidden />;
}

function PhoneStatus({ text }: { text: string }) {
  return <p className="ied-phone-hint" aria-live="polite">{text}</p>;
}

// The tool's page: a place to drop, paste or choose a picture; the editor opens over the page
// with it. A picture handed over from another page ("Drop anything") opens at once.
export default function ImageEditor({ tool: kit }: { tool: KitTool }) {
  const t = useKitT();
  const [open, setOpen] = useState<{ file: File; first: Cv; n: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = useCallback(async (f?: File | null) => {
    if (!f) return;
    setErr(""); setBusy(true);
    try {
      const bmp = await decode(f), c = draw(bmp);
      bmp.close?.();
      setOpen((o) => ({ file: f, first: c, n: (o?.n ?? 0) + 1 }));
      void familyOf("arimo", "Aa", 400);
    } catch (e) { setErr((e as Error).message || t("Couldn't open that picture.")); } finally { setBusy(false); }
  }, [t]);
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; });
  useEffect(() => {
    const f = peekHandoff()?.files.find((x) => /^image\//.test(x.type) || /\.(heic|heif|tiff?|avif)$/i.test(x.name));
    clearHandoff();
    if (f) void Promise.resolve().then(() => loadRef.current(f));
  }, []);
  // Pasting a picture on the page opens it (inside the editor, a paste adds it as a layer).
  useEffect(() => {
    if (open) return;
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f) { e.preventDefault(); void loadRef.current(f); }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [open]);

  return (
    <div className="grid gap-4">
      <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void load(e.dataTransfer.files[0]); }} className="dropzone ied-drop grid cursor-pointer place-items-center gap-3 rounded-[24px] border-2 border-dashed border-line bg-surface p-10 text-center">
        <FileUp size={28} className="text-muted" aria-hidden />
        <span className="btn btn-primary">{busy ? t("Opening…") : t("Choose a picture")}</span>
        <span className="max-w-[46ch] text-[14px] text-muted">{t("A screenshot, photo or any picture. Drop it here or paste it (Ctrl+V or ⌘V), then change anything in it. It never leaves your device.")}</span>
        <input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {err && <p role="alert" className="text-[14px] text-[var(--danger)]">{err}</p>}
      {open && <Workspace key={open.n} kit={kit} file={open.file} first={open.first} onClose={() => setOpen(null)} onOpen={(f) => { void load(f); }} />}
    </div>
  );
}

export type { Settings };
