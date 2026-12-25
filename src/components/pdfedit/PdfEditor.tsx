"use client";
// Edit PDF: the PDF's own content made editable in place. Text is retyped in the file's own
// fonts (letters a subset lacks are made from its outlines or borrowed and fitted), paragraphs
// reflow in their box, pictures and shapes move, resize, recolour and go; text, pictures,
// drawings, shapes, white-out, links and signatures can be added; pages turn, move, go and
// come. The page always shows the edited file itself; edits are kept on this device as they're
// made and offered back if the tab closes.

import "./pdfedit.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { StudioShell } from "@/components/editor/StudioShell";
import type { PDFDocumentProxy } from "pdfjs-dist";
import {
  MousePointer2, Type, ImagePlus, Pencil, Highlighter, Square, Circle, Minus, ArrowUpRight, Eraser, Link2, Signature as SignatureIcon,
  SlidersHorizontal, Stamp as StampIcon, Check as TickIcon, StickyNote, Undo2, Redo2, ZoomIn, ZoomOut, RotateCw, Trash2, FilePlus2, PanelLeft, AlignLeft, AlignCenter, AlignRight, AlignJustify, Bold, X, Download, Loader2, Wand2, Italic, MoreHorizontal, ChevronsLeft, Search,
} from "lucide-react";

const SIMPLE_TOOLS = new Set<Tool>(["edit", "text", "image", "whiteout", "sign"]);
// The served faces a paragraph can be set in instead of its own font (session.ts plainFor).
const FACES: [string, string][] = [["arimo", "pe2.faceSans"], ["tinos", "pe2.faceSerif"], ["carlito", "pe2.faceCalibri"], ["caladea", "pe2.faceCambria"], ["cousine", "pe2.faceMono"]];
const plainBits = (f: string) => { const [, fam, b, i] = f.split(":"); return { fam, bold: b === "b", italic: i === "i" }; };
const isBold = (st?: TextStyle) => !!st && (st.font.startsWith("plain:") ? plainBits(st.font).bold : !!st.bold);
const isItalic = (st?: TextStyle) => !!st && st.font.startsWith("plain:") && plainBits(st.font).italic;
const plainId = (fam: string, st?: TextStyle, over: { bold?: boolean; italic?: boolean } = {}) =>
  `plain:${fam}:${(over.bold ?? isBold(st)) ? "b" : "r"}:${(over.italic ?? isItalic(st)) ? "i" : "n"}`;
// The served face nearest a font, by its name (as the worker's familyFor guesses).
const nearFace = (name: string) => (/calibri|carlito|segoe|candara/i.test(name) ? "carlito" : /cambria|caladea/i.test(name) ? "caladea" : /mono|courier|consol|menlo|cousine/i.test(name) ? "cousine" : /times|roman|serif|georgia|garamond|minion|stix|cmr|book|tinos|palatino|baskerville/i.test(name) && !/sans/i.test(name) ? "tinos" : "arimo");
// Bold or italic: in a served face, its own bold or italic cut; in the text's own font, bold is
// drawn thicker (as before), and italic, which it can't make, moves it to the nearest served face.
function withFace(st: TextStyle | undefined, over: { bold?: boolean; italic?: boolean }, name: string): Partial<TextStyle> {
  if (!st) return {};
  if (st.font.startsWith("plain:")) return { font: plainId(plainBits(st.font).fam, st, over), bold: false };
  if (over.italic) return { font: plainId(nearFace(name), st, over), bold: false };
  return { bold: over.bold };
}
import { useI18n } from "../I18n";
import { useEdFit } from "../kit/custom/ed/fit";
import { EditClient } from "@/lib/pdf/edit/client";
import type { Color, FontMetrics, Mat, Op, PathCmd, PageModel, Para, ParaLayout, Pt, RichChar, TextStyle, Align, NewImage } from "@/lib/pdf/edit/types";
import { glyphKeys, paraChars, type Measure, type Placement } from "@/lib/pdf/edit/reflow";
import { textOfKey } from "@/lib/pdf/edit/shape";
import type { Output, Progress } from "@/lib/pdf/common";
import { setEditorSource } from "@/lib/session";
import { PageView, ellipsePath, rectPath, type Drawn, type Pick, type Tool } from "./PageView";
import { Find } from "./Find";
import { uniqueEditableMatch } from "@/lib/pdf/edit/find-editable";
import { TextBox, indexAt, laidOut, typeAhead, type Editing } from "./TextBox";
import { sizeOf, toScreen, type View } from "./geometry";
import { fileKey, forget, keep, kept, tidy, type Kept } from "./autosave";
import { SignaturePad, type SignatureImage } from "../workspace/SignaturePad";
import { ImageEdit } from "./ImageEdit";

type PageInfo = { id: number; w: number; h: number; rotate: number };
type Props = {
  file: File; actionLabel: string;
  onRun: (job: (p: Progress) => Promise<Output[]>) => void;
  onCancel: () => void; onError: (e: unknown) => void;
  // edits carried over a change of language (lib/session): taken up at once
  resume?: { items: unknown[] } | null;
};

const SWATCHES: Color[] = [
  { space: "g", c: [0] }, { space: "rg", c: [0.122, 0.169, 0.302] }, { space: "rg", c: [0.85, 0.16, 0.16] }, { space: "rg", c: [0.13, 0.36, 0.85] },
  { space: "rg", c: [0.97, 0.58, 0.11] }, { space: "rg", c: [0.45, 0.2, 0.75] }, { space: "g", c: [0.45] }, { space: "g", c: [1] },
];
const SWATCH_NAMES = ["black", "navy", "red", "blue", "orange", "purple", "grey", "white"];
export const cssOf = (c: Color | null | undefined): string => {
  if (!c) return "transparent";
  const v = c.c;
  const to = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 255);
  if (c.space === "rg" || v.length === 3) return `rgb(${to(v[0])} ${to(v[1])} ${to(v[2])})`;
  if (c.space === "k" || v.length === 4) return `rgb(${to((1 - v[0]) * (1 - v[3]))} ${to((1 - v[1]) * (1 - v[3]))} ${to((1 - v[2]) * (1 - v[3]))})`;
  return `rgb(${to(v[0])} ${to(v[0])} ${to(v[0])})`;
};
const sameColor = (a: Color | null | undefined, b: Color | null | undefined) => cssOf(a) === cssOf(b);
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

export default function PdfEditor({ file, actionLabel, onRun, onCancel, onError, resume }: Props) {
  const { t, locale } = useI18n();
  const shell = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const phone = useEdFit(shell);
  const client = useMemo(() => new EditClient(), []);
  const [pages, setPages] = useState<PageInfo[]>([]);
  const [order, setOrder] = useState<number[]>([]);
  const [turns, setTurns] = useState<Record<number, number>>({});
  const [blanks, setBlanks] = useState<number[]>([]);
  const [doc, setDoc] = useState<{ pdf: PDFDocumentProxy; version: number } | null>(null);
  const [changedAt, setChangedAt] = useState<Record<number, number>>({});
  const [allChangedAt, setAllChangedAt] = useState(0);
  const [models, setModels] = useState<Record<number, { model: PageModel; metrics: FontMetrics[] }>>({});
  const [standins, setStandins] = useState<Record<string, Record<string, number>>>({});
  const [ops, setOps] = useState<Op[]>([]);
  const [redoOps, setRedoOps] = useState<Op[]>([]);
  const [tool, setTool] = useState<Tool>("edit");
  const [pick, setPick] = useState<Pick | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [preview, setPreview] = useState<{ page: number; doc: PDFDocumentProxy; seq: number; top: number; bottom: number } | null>(null);
  const [zoom, setZoom] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [restore, setRestore] = useState<Kept | null>(null);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const findButton = useRef<HTMLButtonElement>(null);
  const closeFind = () => { setFindOpen(false); findButton.current?.focus(); };
  const goToFoundPage = useCallback((pos: number) => {
    const scroll = scroller.current;
    const page = scroll?.querySelectorAll<HTMLElement>(".pe2-page")[pos];
    if (scroll && page) scroll.scrollTop += page.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
  }, []);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [ink, setInk] = useState<{ color: Color; width: number; fill: Color | null }>({ color: SWATCHES[2], width: 2, fill: null });
  const [linkDraft, setLinkDraft] = useState<{ page: number; rect: [number, number, number, number] } | null>(null);
  const [noteDraft, setNoteDraft] = useState<{ page: number; at: Pt } | null>(null);
  // a loop drawn with the pen: an area to highlight, white out or erase
  const [areaDraft, setAreaDraft] = useState<{ page: number; rect: [number, number, number, number]; d: PathCmd[] } | null>(null);
  const [stampWord, setStampWord] = useState("APPROVED");
  const [signing, setSigning] = useState(false);
  const [decrypted, setDecrypted] = useState(false);
  const [scan, setScan] = useState<Record<number, { key: string; box: [number, number, number, number]; text: string; size: number; ink: string; paper: string; family: string }[]>>({});
  const [scanEdit, setScanEdit] = useState<{ page: number; key: string; text: string } | null>(null);
  const [reading, setReading] = useState<number | null>(null);
  const keyRef = useRef("");
  const visible = useRef(new Set<number>());
  const version = useRef(0);
  const imageInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  // A picture of the page open in the image editor (ImageEdit).
  const [editingImage, setEditingImage] = useState<{ page: number; id: string; mode?: "text" | "pictures" } | null>(null);
  const closeImage = useCallback(() => setEditingImage(null), []);
  const failImage = useCallback(() => { setEditingImage(null); setNotes((n) => [...new Set([...n, t("pe2.imageCant")])]); }, [t]);
  const [current, setCurrent] = useState<Uint8Array | null>(null);
  const origCount = useRef(0);

  // ---- open ----
  const showBytes = useCallback(async (bytes: Uint8Array, changed: number[] | "all") => {
    setCurrent(bytes);
    const { openPdf } = await import("@/lib/pdf/common");
    const pdf = await openPdf(bytes);
    const v = ++version.current;
    setDoc((old) => { if (old) setTimeout(() => void import("@/lib/pdf/common").then((c) => c.closePdf(old.pdf)).catch(() => {}), 4000); return { pdf, version: v }; });
    if (changed === "all") setAllChangedAt(v);
    else setChangedAt((c) => {
      const n = { ...c };
      for (const id of changed) n[id] = v;
      return n;
    });
    return v;
  }, []);

  useEffect(() => {
    let gone = false;
    (async () => {
      const raw = new Uint8Array(await file.arrayBuffer());
      const key = await fileKey(raw);
      if (gone) return;
      keyRef.current = key;
      void tidy();
      let info = await client.open(raw.slice());
      if (gone) return;
      let resumedOps = resume?.items as Op[] | undefined;
      let bytes = info.bytes ?? raw;
      // Replay the tab's carried edits before mounting PageView. Otherwise the
      // first visible pages can cache models and canvases from the original.
      if (resumedOps?.length) {
        try {
          bytes = (await client.replay(resumedOps)).bytes;
        } catch {
          if (gone) return;
          // Replay can have applied part of the draft. Reset the worker to
          // the original and leave the exact tab draft available for retry.
          const draft = { key, name: file.name, ops: resumedOps, at: Date.now() };
          info = await client.open(raw.slice());
          if (gone) return;
          resumedOps = undefined;
          bytes = info.bytes ?? raw;
          setRestore(draft);
          setRestoreFailed(true);
        }
      }
      if (gone) return;
      origCount.current = info.pages.length;
      await showBytes(bytes, "all");
      if (gone) return;
      const last = resumedOps?.findLast((op): op is Extract<Op, { k: "pages" }> => op.k === "pages");
      const maxId = last ? Math.max(...last.order, info.pages.length - 1) : info.pages.length - 1;
      setPages([...info.pages, ...Array.from({ length: maxId + 1 - info.pages.length }, (_, i) => ({ ...info.pages[0], id: info.pages.length + i, rotate: 0 }))]);
      setOrder(last?.order ?? info.order);
      setTurns(last?.rotate ?? {});
      setBlanks(last?.blank ?? []);
      setDecrypted(info.decrypted);
      if (resumedOps?.length) setOps(resumedOps);
      if (!resume?.items.length) {
        const k = await kept(key);
        if (k && k.ops.length && !gone) setRestore(k);
      }
    })().catch((e) => !gone && onError(e));
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(closeTimer.current);
    return () => { closeTimer.current = setTimeout(() => client.close(), 0); };
  }, [client]);
  // while open, the page knows (the header turns solid; on phones the editor owns the screen)
  useEffect(() => {
    const el = document.documentElement;
    el.dataset.pe2 = phone ? "phone" : "desk";
    return () => { delete el.dataset.pe2; };
  }, [phone]);

  // unsaved edits: the site asks before leaving; kept on this device as they're made
  useEffect(() => {
    setEditorSource(() => (ops.length || editing?.changed ? { items: ops, marks: [], page: 0 } : null));
    return () => setEditorSource(null);
  }, [ops, editing]);
  useEffect(() => {
    if (!keyRef.current || restore) return;
    if (ops.length) void keep({ key: keyRef.current, name: file.name, ops, at: Date.now() });
    else void forget(keyRef.current);
  }, [ops, file.name, restore]);

  // ---- page models (what's on each page), for the pages in view ----
  const loadModel = useCallback(async (id: number) => {
    const r = await client.model(id);
    setModels((m) => ({ ...m, [id]: r }));
  }, [client]);
  const onVisible = useCallback((id: number, on: boolean) => {
    if (on) { visible.current.add(id); setModels((m) => { if (!m[id]) void loadModel(id).catch(() => {}); return m; }); }
    else visible.current.delete(id);
  }, [loadModel]);
  const refresh = useCallback((changed: number[]) => {
    setModels((m) => {
      const n = { ...m };
      for (const id of changed) delete n[id];
      return n;
    });
    for (const id of changed) if (visible.current.has(id)) void loadModel(id).catch(() => {});
  }, [loadModel]);

  // ---- zoom: fit the width first ----
  const widest = useMemo(() => Math.max(1, ...pages.map((p) => (p.rotate % 180 ? p.h : p.w))), [pages]);
  useEffect(() => {
    if (zoom || !pages.length || !scroller.current) return;
    const w = scroller.current.clientWidth - (phone ? 16 : 48);
    setZoom(Math.max(0.25, Math.min(phone ? 2 : 1.5, w / widest)));
  }, [pages, zoom, widest, phone]);
  const stepZoom = (dir: 1 | -1) => setZoom((z) => (dir > 0 ? ZOOMS.find((v) => v > z + 1e-3) ?? 4 : [...ZOOMS].reverse().find((v) => v < z - 1e-3) ?? 0.25));
  const viewOf = useCallback((id: number): View | null => {
    const m = models[id]?.model;
    const p = pages[id];
    if (!p) return null;
    const rot = (((p.rotate + (turns[id] ?? 0)) % 360) + 360) % 360;
    return { box: m?.box ?? [0, 0, p.w, p.h], rotate: rot, scale: zoom || 1 };
  }, [models, pages, turns, zoom]);

  // ---- measuring text, exactly as the writer will ----
  const metricsById = useMemo(() => {
    const out = new Map<string, FontMetrics>();
    for (const m of Object.values(models)) for (const f of m.metrics) out.set(f.id, f);
    return out;
  }, [models]);
  // characters the page asked widths for (filled in by the worker), outside React's state
  const wanted = useMemo(() => ({ chars: new Map<string, Set<string>>(), places: new Map<string, { font: string; keys: string[]; rtl: boolean }>() }), []);
  const [places, setPlaces] = useState<Record<string, Placement | null>>({});
  const measure: Measure = useMemo(() => {
    const widthOf = (u: string, st: TextStyle) => {
      const f = metricsById.get(st.font);
      const own = f?.widths[u] ?? f?.ligs?.[u];
      if (own !== undefined) return { w: own, standin: false, twApplies: u === " " && !!f?.twSpace };
      const s = standins[st.font]?.[u];
      if (s !== undefined) return { w: s, standin: true, twApplies: false };
      if (u === "\n") return null;
      const want = wanted.chars.get(st.font) ?? new Set<string>();
      want.add(u);
      wanted.chars.set(st.font, want);
      return { w: f?.spaceW ? Math.max(0.45, f.spaceW * 1.8) : 0.5, standin: true, twApplies: false };
    };
    return Object.assign(widthOf, {
      // ligatures the font has (as the worker decides: drawn on the page, or by its GSUB)
      lig: (key: string, st: TextStyle) => { const f = metricsById.get(st.font); return !st.font.startsWith("plain:") && (f?.widths[key] !== undefined || f?.ligs?.[key] !== undefined); },
      // the font's own positioning comes from the worker, once per run of text (until then, none)
      place: (keys: string[], st: TextStyle, rtl: boolean) => {
        if (!metricsById.get(st.font)?.gpos || st.font.startsWith("plain:")) return null;
        const key = `${st.font}\u0001${rtl ? 1 : 0}\u0001${keys.join("\u0002")}`;
        if (key in places) return places[key];
        wanted.places.set(key, { font: st.font, keys, rtl });
        return null;
      },
    });
  }, [metricsById, standins, wanted, places]);
  // widths of letters the font lacks come from the worker (borrowed, fitted)
  useEffect(() => {
    const t0 = setTimeout(() => {
      for (const [font, set] of wanted.chars) {
        const chars = [...set].filter((c) => standins[font]?.[c] === undefined);
        wanted.chars.delete(font);
        if (!chars.length) continue;
        void client.standin(font, chars).then((w) => {
          // characters nothing can draw still need a width: they're left out when written
          const all = Object.fromEntries(chars.map((c) => [c, w[c] ?? 0]));
          setStandins((s) => ({ ...s, [font]: { ...s[font], ...all } }));
        });
      }
      for (const [key, q] of wanted.places) {
        wanted.places.delete(key);
        if (key in places) continue;
        void client.place(q.font, q.keys, q.rtl).then((p) => setPlaces((s) => ({ ...s, [key]: p }))).catch(() => setPlaces((s) => ({ ...s, [key]: null })));
      }
    }, 0);
    return () => clearTimeout(t0);
  });

  // ---- edits ----
  const invalidateScan = useCallback((op: Op, history = false) => {
    if (op.k !== "editImage" && op.k !== "replaceImage" && !(history && op.k === "scanLine")) return;
    setScanEdit((edit) => edit?.page === op.page ? null : edit);
    setScan((previous) => {
      if (!previous[op.page]) return previous;
      const next = { ...previous };
      delete next[op.page];
      return next;
    });
  }, []);

  const commitOp = useCallback(async (op: Op, reportFailure = true) => {
    setBusy(true);
    try {
      const r = await client.apply(op);
      invalidateScan(op);
      setOps((o) => [...o, op]);
      setRedoOps([]);
      if (r.notes.length) setNotes((n) => [...new Set([...n, ...r.notes])]);
      await showBytes(r.bytes, op.k === "pages" ? "all" : r.changed);
      refresh(op.k === "pages" ? Object.keys(models).map(Number) : r.changed);
    } catch (e) {
      if (!reportFailure) throw e;
      onError(e);
    } finally {
      setBusy(false);
    }
  }, [client, showBytes, refresh, onError, models, invalidateScan]);

  const undo = useCallback(async () => {
    if (!ops.length || busy) return;
    setBusy(true);
    try {
      const r = await client.undo();
      const op = ops[ops.length - 1];
      invalidateScan(op, true);
      setOps((o) => o.slice(0, -1));
      setRedoOps((o) => [...o, op]);
      if (op.k === "pages") { const prev = [...ops].slice(0, -1).reverse().find((x) => x.k === "pages"); applyStructure(prev as Extract<Op, { k: "pages" }> | undefined); }
      await showBytes(r.bytes, op.k === "pages" ? "all" : r.changed);
      refresh(op.k === "pages" ? Object.keys(models).map(Number) : r.changed);
      setPick(null);
    } finally {
      setBusy(false);
    }
  }, [ops, busy, client, showBytes, refresh, models, invalidateScan]);
  const redo = useCallback(async () => {
    if (!redoOps.length || busy) return;
    setBusy(true);
    try {
      const r = await client.redo();
      const op = redoOps[redoOps.length - 1];
      invalidateScan(op, true);
      setRedoOps((o) => o.slice(0, -1));
      setOps((o) => [...o, op]);
      if (op.k === "pages") applyStructure(op);
      await showBytes(r.bytes, op.k === "pages" ? "all" : r.changed);
      refresh(op.k === "pages" ? Object.keys(models).map(Number) : r.changed);
    } finally {
      setBusy(false);
    }
  }, [redoOps, busy, client, showBytes, refresh, models, invalidateScan]);

  const applyStructure = (op?: Extract<Op, { k: "pages" }>) => {
    setOrder(op ? op.order : Array.from({ length: origCount.current }, (_, i) => i));
    setTurns(op ? op.rotate : {});
  };

  const doRestore = async (k: Kept) => {
    if (busy) return;
    setBusy(true);
    try {
      let r: Awaited<ReturnType<EditClient["replay"]>>;
      try {
        r = await client.replay(k.ops);
      } catch {
        // The worker may have partially applied the draft. Restore the edits
        // represented by the currently displayed document before allowing edits.
        setRestore(k);
        setRestoreFailed(true);
        await client.replay(ops);
        return;
      }
      setRestore(null);
      setRestoreFailed(false);
      setOps(k.ops);
      const last = [...k.ops].reverse().find((x) => x.k === "pages") as Extract<Op, { k: "pages" }> | undefined;
      if (last) {
        const maxId = Math.max(...last.order, pages.length - 1);
        if (maxId >= pages.length) setPages((p) => [...p, ...Array.from({ length: maxId + 1 - p.length }, (_, i) => ({ ...p[0], id: p.length + i, rotate: 0 }))]);
        setOrder(last.order); setTurns(last.rotate); setBlanks(last.blank);
      }
      await showBytes(r.bytes, "all");
      refresh([...new Set([...Object.keys(models).map(Number), ...visible.current])]);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  };

  // ---- text editing ----
  const styleOf = useCallback((p: Para | null): TextStyle => p?.styles[p.lines[0]?.styles[0] ?? 0] ?? { font: "plain:arimo:r:n", size: 12, color: { space: "g", c: [0] }, mode: 0, tc: 0, tw: 0, tz: 1, rise: 0 }, []);
  const startEditing = useCallback((page: number, para: Para, at: Pt | null, range?: { from: number; to: number }) => {
    const chars: RichChar[] = paraChars(para);
    const left: Pt = [para.lines[0].origin[0] + para.dir[0] * para.left, para.lines[0].origin[1] + para.dir[1] * para.left];
    const e: Editing = {
      page, para, at: left, dir: para.dir, up: para.up, k: para.k, chars, styles: para.styles,
      layout: { align: para.align, width: para.width, lineGap: para.lineGap, indent: para.indent, rest: para.rest },
      caret: chars.length, anchor: chars.length, changed: false, undo: [], redo: [],
    };
    if (at) { const i = indexAt(e, laidOut(e, measure), at); e.caret = e.anchor = i; }
    if (range) { e.anchor = range.from; e.caret = range.to; }
    typeAhead.on = true;
    typeAhead.buf = "";
    setEditing(e);
    setPick({ page, kind: "para", id: para.id });
  }, [measure]);

  const opOf = (e: Editing): Op => e.para
    ? { k: "text", page: e.page, para: e.para.id, chars: e.chars, styles: e.styles, layout: e.layout }
    : { k: "addText", page: e.page, at: e.at, chars: e.chars, styles: e.styles, layout: e.layout };

  const finishEditing = useCallback(async (keepIt = true, push = false) => {
    const e = editing;
    if (!e) return;
    setEditing(null);
    setPick(null);
    if (keepIt && e.changed && (e.para || e.chars.length)) {
      let op = e.chars.length || !e.para ? opOf(e) : ({ k: "delete", page: e.page, ids: [e.para.id] } as Op);
      // what's below in the column moves down by the paragraph's new lines
      if (push && op.k === "text" && e.para) {
        const extra = (laidOut(e, measure).length - e.para.lines.length) * e.layout.lineGap;
        const xs = e.para.quad.map((q) => q[0]), ys = e.para.quad.map((q) => q[1]);
        if (extra > 0) op = { ...op, push: { x0: Math.min(...xs), x1: Math.max(...xs) + 0.01, below: Math.min(...ys) - 0.5, dy: extra } };
      }
      await commitOp(op);
    }
    setPreview(null);
  }, [editing, commitOp, measure]);

  // the live layer: the paragraph's band drawn from the file as it would be (latest wins)
  const previewing = useRef<{ busy: boolean; again: Editing | null }>({ busy: false, again: null });
  const seq = useRef(0);
  const runPreview = useCallback(async (e: Editing) => {
    const st = previewing.current;
    if (st.busy) { st.again = e; return; }
    st.busy = true;
    try {
      const bytes = await client.preview(opOf(e));
      const { openPdf } = await import("@/lib/pdf/common");
      const pdf = await openPdf(bytes);
      const v = viewOf(e.page);
      if (!v) return;
      const lines = laidOut(e, measure);
      const em = (e.styles[0]?.size ?? 12) * e.k;
      const ys: number[] = [];
      for (const l of lines) for (const off of [-em * 0.4, em * 1.1]) {
        const p0: Pt = [e.at[0] - e.up[0] * (l.y - off), e.at[1] - e.up[1] * (l.y - off)];
        ys.push(toScreen(v, p0)[1], toScreen(v, [p0[0] + e.dir[0] * e.layout.width, p0[1] + e.dir[1] * e.layout.width])[1]);
      }
      if (e.para) for (const q of e.para.quad) ys.push(toScreen(v, q)[1]);
      const pad = em * v.scale * 0.6;
      setPreview((old) => {
        if (old) setTimeout(() => void import("@/lib/pdf/common").then((c) => c.closePdf(old.doc)).catch(() => {}), 3000);
        return { page: e.page, doc: pdf, seq: ++seq.current, top: Math.min(...ys) - pad, bottom: Math.max(...ys) + pad };
      });
    } catch { /* the next keystroke tries again */ } finally {
      st.busy = false;
      const next = st.again;
      st.again = null;
      if (next) void runPreview(next);
    }
  }, [client, measure, viewOf]);
  const lastPreviewed = useRef<string>("");
  useEffect(() => {
    if (!editing || !editing.changed) return;
    const key = JSON.stringify([editing.chars, editing.styles, editing.layout]);
    if (key === lastPreviewed.current) return;
    lastPreviewed.current = key;
    void runPreview(editing);
  }, [editing, runPreview]);

  // style changes while typing: to the chosen letters, or the whole paragraph
  const restyle = (patch: Partial<TextStyle>) => {
    if (!editing) return;
    const e = editing;
    let a = Math.min(e.caret, e.anchor), b = Math.max(e.caret, e.anchor);
    if (a === b) { a = 0; b = e.chars.length; }
    const styles = [...e.styles];
    const map = new Map<number, number>();
    const chars = e.chars.map((c, i) => {
      if (i < a || i >= b) return c;
      let s = map.get(c.s);
      if (s === undefined) {
        const next = { ...styles[c.s], ...patch };
        const k = JSON.stringify(next);
        s = styles.findIndex((x) => JSON.stringify(x) === k);
        if (s < 0) { s = styles.length; styles.push(next); }
        map.set(c.s, s);
      }
      return { ...c, s };
    });
    setEditing({ ...e, chars, styles, changed: true, undo: [...e.undo, { chars: e.chars, styles: e.styles, caret: e.caret }], redo: [] });
  };
  const relayout = (patch: Partial<ParaLayout>) => editing && setEditing({ ...editing, layout: { ...editing.layout, ...patch }, changed: true });

  // ---- picking ----
  const onPick = useCallback((p: Pick | null, at: Pt) => {
    if (editing) {
      if (p && p.kind === "para" && editing.para?.id === p.id) return;
      void finishEditing(true);
    }
    if (!p) { setPick(null); return; }
    if (p.kind === "para") {
      const para = models[p.page]?.model.paras.find((x) => x.id === p.id);
      if (para) startEditing(p.page, para, at);
      return;
    }
    setPick(p);
    if (phone) setSheetOpen(true);
  }, [editing, finishEditing, models, startEditing, phone]);

  const onDraw = useCallback((page: number, d: Drawn) => {
    if (tool === "text" && d.kind === "point") {
      const near = nearestPara(models[page]?.model, d.at);
      // new text takes the nearest paragraph's font, size and colour (sizes in page units)
      const style = near ? { ...styleOf(near), size: styleOf(near).size * near.k, tz: 1, tc: 0, tw: 0, rise: 0 } : styleOf(null);
      const size = style.size;
      const v = viewOf(page)!;
      const box = v.box;
      const e: Editing = {
        page, para: null, at: [d.at[0], d.at[1] - size * 0.8], dir: [1, 0], up: [0, 1], k: 1, chars: [], styles: [style],
        layout: { align: "left", width: Math.max(80, box[2] - 36 - d.at[0]), lineGap: size * 1.25, indent: 0, rest: 0 }, caret: 0, anchor: 0, changed: false, undo: [], redo: [],
      };
      typeAhead.on = true;
      typeAhead.buf = "";
      setEditing(e);
      setTool("edit");
      return;
    }
    if (d.kind === "point") {
      const [x, y] = d.at;
      if (tool === "stamp") void commitOp({ k: "stamp", page, at: d.at, word: stampWord, color: STAMP_COLOURS[stampWord] ?? { space: "rg", c: [0.85, 0.16, 0.16] } });
      else if (tool === "tick") void commitOp({ k: "addPath", page, d: [["m", x - 6, y + 1], ["l", x - 2, y - 4], ["l", x + 7, y + 7]], fill: null, stroke: { space: "rg", c: [0.1, 0.55, 0.3] }, lineWidth: 2 });
      else if (tool === "cross") void commitOp({ k: "addPath", page, d: [["m", x - 5, y - 5], ["l", x + 5, y + 5], ["m", x - 5, y + 5], ["l", x + 5, y - 5]], fill: null, stroke: { space: "rg", c: [0.85, 0.16, 0.16] }, lineWidth: 2 });
      else if (tool === "note") setNoteDraft({ page, at: d.at });
      return;
    }
    const v = viewOf(page);
    if (tool === "erase" && d.kind === "rect") { void commitOp({ k: "erase", page, rect: d.rect }); return; }
    if (tool === "link" && d.kind === "rect") { setLinkDraft({ page, rect: d.rect }); return; }
    if (tool === "whiteout" && d.kind === "rect") {
      const color = sampleColour(page, d.rect, v);
      void commitOp({ k: "addPath", page, d: rectPath(d.rect), fill: color, stroke: null, lineWidth: 0 });
      return;
    }
    if (d.kind === "rect") {
      const path = tool === "ellipse" ? ellipsePath(d.rect) : rectPath(d.rect);
      void commitOp({ k: "addPath", page, d: path, fill: ink.fill, stroke: ink.color, lineWidth: ink.width });
      return;
    }
    // pen gestures: a scribble over text crosses it out (erases it); a loop picks an area
    if (tool === "draw" && d.kind === "path" && d.pts && d.pts.length > 8) {
      const g = gesture(d.pts);
      const over = models[page]?.model.paras.some((q) => q.quad.some(([qx]) => qx >= g.rect[0] - 4 && qx <= g.rect[2] + 4) && Math.max(...q.quad.map((p) => p[1])) >= g.rect[1] && Math.min(...q.quad.map((p) => p[1])) <= g.rect[3]);
      // (the letters it crosses: their middles lie within half a line of the scribble)
      if (g.kind === "scribble" && over) { void commitOp({ k: "erase", page, rect: [g.rect[0], g.rect[1] - 5, g.rect[2], g.rect[3] + 5] }); return; }
      if (g.kind === "loop") { setAreaDraft({ page, rect: g.rect, d: d.d }); return; }
    }
    const hl = tool === "highlight";
    void commitOp({ k: "addPath", page, d: d.d, fill: null, stroke: hl ? { space: "rg", c: [1, 0.85, 0.1] } : ink.color, lineWidth: hl ? 12 : ink.width, opacity: hl ? 0.4 : undefined });
  }, [tool, models, viewOf, commitOp, ink, styleOf, stampWord]);

  const onTransform = useCallback((page: number, id: string, m: Mat) => { void commitOp({ k: "move", page, id, m }); }, [commitOp]);

  // ---- pictures ----
  const imageFrom = async (f: Blob): Promise<NewImage> => {
    const bmp = await createImageBitmap(f);
    const w = bmp.width, h = bmp.height;
    if (f.type === "image/jpeg" || f.type === "image/png") { bmp.close(); return { kind: f.type === "image/jpeg" ? "jpeg" : "png", bytes: new Uint8Array(await f.arrayBuffer()), w, h }; }
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(bmp, 0, 0);
    bmp.close();
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), "image/png"));
    return { kind: "png", bytes: new Uint8Array(await blob.arrayBuffer()), w, h };
  };
  const currentPage = () => {
    const sc = scroller.current;
    if (!sc) return order[0] ?? 0;
    const mid = sc.getBoundingClientRect().top + sc.clientHeight / 3;
    let best = order[0] ?? 0;
    for (const el of sc.querySelectorAll<HTMLElement>("[data-page]")) if (el.getBoundingClientRect().top <= mid) best = +el.dataset.page!;
    return best;
  };
  const placeImage = async (img: NewImage, page = currentPage(), widthFrac = 0.4) => {
    const v = viewOf(page);
    if (!v) return;
    const [x0, y0, x1, y1] = v.box;
    const w = (x1 - x0) * widthFrac, h = (w * img.h) / img.w;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    await commitOp({ k: "addImage", page, image: img, quad: [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]] });
    setTool("edit");
  };

  // ---- pages ----
  const pagesOp = (nextOrder: number[], nextTurns: Record<number, number>, nextBlanks: number[]) => {
    setOrder(nextOrder); setTurns(nextTurns); setBlanks(nextBlanks);
    void commitOp({ k: "pages", order: nextOrder, rotate: nextTurns, blank: nextBlanks });
  };
  const turnPage = (id: number) => pagesOp(order, { ...turns, [id]: ((turns[id] ?? 0) + 90) % 360 }, blanks);
  const dropPage = (id: number) => { if (order.length > 1) pagesOp(order.filter((x) => x !== id), turns, blanks); };
  const addBlank = (after: number) => {
    const id = pages.length;
    const ref = pages[after] ?? pages[0];
    setPages((p) => [...p, { id, w: ref.w, h: ref.h, rotate: 0 }]);
    const i = order.indexOf(after);
    pagesOp([...order.slice(0, i + 1), id, ...order.slice(i + 1)], turns, [...blanks, id]);
  };
  const movePage = (id: number, to: number) => {
    const without = order.filter((x) => x !== id);
    pagesOp([...without.slice(0, to), id, ...without.slice(to)], turns, blanks);
  };

  // ---- scans ----
  const readScan = async (page: number) => {
    setReading(page);
    try {
      const { scanLines } = await import("@/lib/pdf/scanedit");
      const bytes = current!;
      const f = new File([bytes.slice()], file.name, { type: "application/pdf" });
      const pos = order.indexOf(page);
      const { lines } = await scanLines(f, pos, "eng");
      const v = viewOf(page)!;
      const [x0, y0, x1, y1] = v.box;
      const W = x1 - x0, H = y1 - y0;
      setScan((s) => ({ ...s, [page]: lines.map((l) => ({ key: l.key, text: l.text, size: l.size, ink: l.ink, paper: l.paper, family: l.family, box: [x0 + l.box.x * W, y1 - (l.box.y + l.box.h) * H, x0 + (l.box.x + l.box.w) * W, y1 - l.box.y * H] as [number, number, number, number] })) }));
      void y0;
    } catch (e) {
      onError(e);
    } finally {
      setReading(null);
    }
  };
  const retypeScan = async (page: number, key: string, text: string) => {
    const line = scan[page]?.find((l) => l.key === key);
    if (!line || !doc) return;
    setScanEdit(null);
    setBusy(true);
    try {
      const { scanPatch } = await import("./scanpatch");
      const patch = await scanPatch(doc.pdf, order.indexOf(page) + 1, line, text);
      await commitOp({ k: "scanLine", page, box: line.box, patch, text, size: line.size }, false);
      setScan((s) => s[page] ? { ...s, [page]: s[page].map((l) => (l.key === key ? { ...l, text } : l)) } : s);
    } catch (e) {
      setBusy(false);
      onError(e);
    }
  };

  // ---- saving ----
  const save = async () => {
    await finishEditing(true);
    onRun(async (progress) => {
      progress(0, 1);
      const bytes = await client.save();
      progress(1, 1);
      if (keyRef.current) void forget(keyRef.current);
      return [{ name: file.name.replace(/\.pdf$/i, "") + ".pdf", blob: new Blob([bytes.slice()], { type: "application/pdf" }) }];
    });
  };

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      // A picture open in the image editor: its keys are its own (its undo isn't the PDF's).
      if (editingImage) return;
      const target = ev.target instanceof HTMLElement ? ev.target : null;
      const inFind = !!target?.closest(".pe2-find");
      const inInput = !!target?.closest("input, textarea, select, [contenteditable]");
      const mod = ev.metaKey || ev.ctrlKey;
      const k = ev.key.toLowerCase();
      if (doc && mod && k === "f" && !ev.shiftKey && !ev.altKey && (inFind || !inInput)) {
        ev.preventDefault();
        if (findOpen) {
          const field = shell.current?.querySelector<HTMLInputElement>('.pe2-find input[type="search"]');
          field?.focus();
          field?.select();
        } else setFindOpen(true);
        return;
      }
      // Search controls and query undo must never change the document.
      if (inFind || inInput) return;
      if (mod && k === "z" && !ev.shiftKey) { ev.preventDefault(); void undo(); }
      else if (mod && (k === "y" || (k === "z" && ev.shiftKey))) { ev.preventDefault(); void redo(); }
      else if (mod && k === "s") { ev.preventDefault(); void save(); }
      else if ((k === "delete" || k === "backspace") && pick && pick.kind !== "para") { ev.preventDefault(); const p = pick; setPick(null); void commitOp({ k: "delete", page: p.page, ids: [p.id] }); }
      else if (k === "escape") { if (editing) void finishEditing(true); setPick(null); setTool("edit"); }
      else if (pick && pick.kind !== "para" && k.startsWith("arrow")) {
        ev.preventDefault();
        const step = ev.shiftKey ? 10 : 1;
        const d: Pt = k === "arrowleft" ? [-step, 0] : k === "arrowright" ? [step, 0] : k === "arrowup" ? [0, step] : [0, -step];
        void commitOp({ k: "move", page: pick.page, id: pick.id, m: [1, 0, 0, 1, d[0], d[1]] });
      } else if (!mod && !ev.altKey) {
        const map: Record<string, Tool> = { v: "edit", t: "text", d: "draw", h: "highlight", r: "rect", o: "ellipse", l: "line", a: "arrow", w: "whiteout", e: "erase", k: "link", s: "stamp", n: "note" };
        if (map[k]) setTool(map[k]);
        else if (k === "+" || k === "=") stepZoom(1);
        else if (k === "-") stepZoom(-1);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  // keys typed right behind a click that opens a text box are kept for it (capture phase: before
  // the one-letter tool shortcuts above can take them)
  useEffect(() => {
    const keep = (ev: KeyboardEvent) => {
      if (!typeAhead.on || (ev.target as HTMLElement).matches?.("[data-pe-input]") || document.querySelector(".shot")) return;
      if (ev.key.length === 1 && !ev.metaKey && !ev.ctrlKey && !ev.altKey) { typeAhead.buf += ev.key; ev.preventDefault(); ev.stopImmediatePropagation(); }
      else if (ev.key === "Backspace" && typeAhead.buf) { typeAhead.buf = typeAhead.buf.slice(0, -1); ev.preventDefault(); ev.stopImmediatePropagation(); }
    };
    addEventListener("keydown", keep, true);
    return () => removeEventListener("keydown", keep, true);
  }, []);

  // ---- pinch to zoom (phones) ----
  const pinch = useRef<{ d: number; z: number; scale: number } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const touchStart = (ev: React.TouchEvent) => {
    if (ev.touches.length !== 2) return;
    const [a, b] = [ev.touches[0], ev.touches[1]];
    pinch.current = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: zoom, scale: 1 };
  };
  const touchMove = (ev: React.TouchEvent) => {
    const p = pinch.current;
    if (!p || ev.touches.length !== 2) return;
    const [a, b] = [ev.touches[0], ev.touches[1]];
    p.scale = Math.max(0.4, Math.min(4, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / p.d));
    if (stage.current) { stage.current.style.transform = `scale(${p.scale})`; stage.current.style.transformOrigin = "50% 0"; }
  };
  const touchEnd = () => {
    const p = pinch.current;
    if (!p) return;
    pinch.current = null;
    if (stage.current) stage.current.style.transform = "";
    setZoom(Math.max(0.25, Math.min(4, p.z * p.scale)));
  };

  // ---- what's chosen ----
  const pickModel = pick ? models[pick.page]?.model : undefined;
  const pickedImage = pick?.kind === "image" ? pickModel?.images.find((x) => x.id === pick.id) : undefined;
  const pickedPath = pick?.kind === "path" ? pickModel?.paths.find((x) => x.id === pick.id) : undefined;
  const editFont = editing ? metricsById.get(editing.styles[editing.chars[Math.max(0, editing.caret - 1)]?.s ?? 0]?.font ?? "") : undefined;
  const editStyle = editing ? editing.styles[editing.chars[Math.max(0, Math.min(editing.caret, editing.anchor) - (editing.caret === editing.anchor ? 1 : 0))]?.s ?? 0] ?? editing.styles[0] : undefined;
  const nameOf = (id: string | undefined) => (id && !id.startsWith("plain:") ? metricsById.get(id)?.name ?? "" : "");
  const fontLabel = (id: string | undefined) => {
    if (!id) return "";
    if (id.startsWith("plain:")) return { arimo: "Arimo", tinos: "Tinos", cousine: "Cousine", carlito: "Carlito", caladea: "Caladea" }[id.split(":")[1]] ?? id;
    return metricsById.get(id)?.name ?? "";
  };
  // (by glyph key: an Arabic letter's joining form is what's borrowed; it's named by its letter)
  const keysHere = editing ? glyphKeys(editing.chars, editing.para?.rtl) : [];
  const borrowedHere = [...new Set(keysHere.filter((c) => standins[editing!.styles[c.s]?.font]?.[c.g] !== undefined && metricsById.get(editing!.styles[c.s]?.font)?.widths[c.g] === undefined).map((c) => textOfKey(c.g)))];
  const cantDraw = [...new Set(keysHere.filter((c) => standins[editing!.styles[c.s]?.font]?.[c.g] === 0 && c.g.trim()).map((c) => textOfKey(c.g)))];

  const labels = useMemo(() => ({ text: t("pe2.objText"), image: t("pe2.objImage"), shape: t("pe2.objShape"), page: t("pe2.page"), scan: t("pe2.scanLine"), read: t("pe2.readScan"), editImage: t("pe2.editImage"), editScanText: t("pe2.editScanText") }), [t]);

  // The toolbar: what editing needs (choose and edit, add text, add a picture, white-out, sign),
  // the rest under More tools (and any while it's the one in use).
  const [allTools, setAllTools] = useState(() => { try { return !!localStorage.getItem("pe2.allTools"); } catch { return false; } });
  const tools: { id: Tool; icon: typeof Type; label: string; key?: string }[] = [
    { id: "edit", icon: MousePointer2, label: t("pe2.toolEdit"), key: "V" },
    { id: "text", icon: Type, label: t("pe2.toolText"), key: "T" },
    { id: "image", icon: ImagePlus, label: t("pe2.toolImage") },
    { id: "draw", icon: Pencil, label: t("pe2.toolDraw"), key: "D" },
    { id: "highlight", icon: Highlighter, label: t("pe2.toolHighlight"), key: "H" },
    { id: "rect", icon: Square, label: t("pe2.toolRect"), key: "R" },
    { id: "ellipse", icon: Circle, label: t("pe2.toolEllipse"), key: "O" },
    { id: "line", icon: Minus, label: t("pe2.toolLine"), key: "L" },
    { id: "arrow", icon: ArrowUpRight, label: t("pe2.toolArrow"), key: "A" },
    { id: "whiteout", icon: Square, label: t("pe2.toolWhiteout"), key: "W" },
    { id: "erase", icon: Eraser, label: t("pe2.toolErase"), key: "E" },
    { id: "link", icon: Link2, label: t("pe2.toolLink"), key: "K" },
    { id: "stamp", icon: StampIcon, label: t("pe2.toolStamp"), key: "S" },
    { id: "tick", icon: TickIcon, label: t("pe2.toolTick") },
    { id: "cross", icon: X, label: t("pe2.toolCross") },
    { id: "note", icon: StickyNote, label: t("pe2.toolNote"), key: "N" },
    { id: "sign", icon: SignatureIcon, label: t("pe2.toolSign") },
  ];
  const chooseTool = (id: Tool) => {
    void finishEditing(true);
    setPick(null);
    if (id === "image") { imageInput.current?.click(); return; }
    if (id === "sign") { setSigning(true); return; }
    setTool(id);
  };

  const inspector = (
    <div className="pe2-insp-body">
      {editing ? (
        <section aria-label={t("pe2.textHeading")}>
          <h3 className="pe2-h">{t("pe2.textHeading")}</h3>
          <p className="pe2-font" data-font>{fontLabel(editStyle?.font)}{editFont ? "" : ""}</p>
          {/* Its own font by default; any of the served faces (the same on every device) instead. */}
          <label className="pe2-field pe2-wide">
            <span>{t("pe2.font")}</span>
            <select value={editStyle?.font ?? ""} onChange={(ev) => { const v = ev.target.value; restyle(v.startsWith("plain:") ? { font: v, bold: false } : { font: v }); }}>
              {[...new Set(editing.styles.map((x) => x.font).filter((f) => !f.startsWith("plain:")))].map((id) => <option key={id} value={id}>{t("pe2.fontOriginal", { name: fontLabel(id) || "?" })}</option>)}
              {FACES.map(([fam, key]) => <option key={fam} value={plainId(fam, editStyle)}>{`${t(key)} (${fontLabel(`plain:${fam}`)})`}</option>)}
            </select>
          </label>
          <div className="pe2-row">
            <label className="pe2-field">
              <span>{t("pe2.size")}</span>
              <input type="number" min={2} max={400} step={0.5} value={Math.round((editStyle?.size ?? 12) * 10) / 10}
                onChange={(ev) => { const v = parseFloat(ev.target.value); if (v > 0) restyle({ size: v }); }} />
            </label>
            <button type="button" className="pe2-btn" aria-pressed={isBold(editStyle)} aria-label={t("pe2.bold")} title={t("pe2.bold")} onClick={() => restyle(withFace(editStyle, { bold: !isBold(editStyle) }, nameOf(editStyle?.font)))}><Bold size={16} /></button>
            <button type="button" className="pe2-btn" aria-pressed={isItalic(editStyle)} aria-label={t("pe2.italic")} title={t("pe2.italic")} onClick={() => restyle(withFace(editStyle, { italic: !isItalic(editStyle) }, nameOf(editStyle?.font)))}><Italic size={16} /></button>
          </div>
          <div className="pe2-swatches" role="group" aria-label={t("pe2.colour")}>
            {SWATCHES.map((c, i) => (
              <button key={i} type="button" className="pe2-swatch" style={{ background: cssOf(c) }} aria-pressed={sameColor(editStyle?.color, c)}
                aria-label={`${t("pe2.colour")}: ${t(`color.${SWATCH_NAMES[i]}`)}`} onClick={() => restyle({ color: c })} />
            ))}
          </div>
          <div className="pe2-seg" role="group" aria-label={t("pe2.align")}>
            {([["left", AlignLeft], ["center", AlignCenter], ["right", AlignRight], ["justify", AlignJustify]] as [Align, typeof AlignLeft][]).map(([a, Icon]) => (
              <button key={a} type="button" aria-pressed={editing.layout.align === a} aria-label={t(`pe2.align_${a}`)} title={t(`pe2.align_${a}`)} onClick={() => relayout({ align: a })}><Icon size={16} /></button>
            ))}
          </div>
          <label className="pe2-field pe2-wide">
            <span>{t("pe2.lineSpacing")}</span>
            <input type="range" min={0.8} max={2.5} step={0.05} value={editing.layout.lineGap / ((editStyle?.size ?? 12) * editing.k)}
              onChange={(ev) => relayout({ lineGap: parseFloat(ev.target.value) * (editStyle?.size ?? 12) * editing.k })} />
          </label>
          <label className="pe2-field pe2-wide">
            <span>{t("pe2.boxWidth")}</span>
            <input type="range" min={20} max={Math.max(40, (viewOf(editing.page)?.box[2] ?? 600) - (viewOf(editing.page)?.box[0] ?? 0))} step={1} value={editing.layout.width}
              onChange={(ev) => relayout({ width: parseFloat(ev.target.value) })} />
          </label>
          {/* Late font and line-layout notes must not move a pressed action
              in the scrollable phone inspector. */}
          <div className="pe2-row">
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => void finishEditing(false)}>{t("pe2.discard")}</button>
            {editing.para && <button type="button" className="btn btn-quiet btn-sm" onClick={() => { const e = editing; setEditing(null); setPreview(null); void commitOp({ k: "delete", page: e.page, ids: [e.para!.id] }); }}><Trash2 size={15} /> {t("pe2.delete")}</button>}
            <button type="button" className="btn btn-sm" onClick={() => void finishEditing(true)}>{t("pe2.done")}</button>
          </div>
          {borrowedHere.length > 0 && <p className="pe2-note" data-borrowed>{t("pe2.borrowed", { chars: borrowedHere.join(" "), font: fontLabel(editStyle?.font) })}</p>}
          {cantDraw.length > 0 && <p className="pe2-note pe2-warn" role="status">{t("pe2.cantDraw", { chars: cantDraw.join(" ") })}</p>}
          {editing.para && laidOut(editing, measure).length > editing.para.lines.length && (
            <div className="pe2-grew" role="status" data-grew>
              <p className="pe2-note">{t("pe2.grew")}</p>
              <button type="button" className="btn btn-sm" data-push onClick={() => void finishEditing(true, true)}>{t("pe2.pushBelow")}</button>
            </div>
          )}
        </section>
      ) : pickedImage ? (
        <section aria-label={t("pe2.objImage")}>
          <h3 className="pe2-h">{t("pe2.objImage")} <span className="pe2-dim">{pickedImage.w}×{pickedImage.h}</span></h3>
          <div className="pe2-row">
            {!pickedImage.inline && pickedImage.kind === "image" && <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEditingImage({ page: pick!.page, id: pick!.id })}><Wand2 size={15} /> {t("pe2.editImage")}</button>}
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => replaceInput.current?.click()}>{t("pe2.replace")}</button>
            <button type="button" className="btn btn-quiet btn-sm" aria-label={t("pe2.rotate")} onClick={() => {
              const q = pickedImage.quad, cx = (q[0][0] + q[2][0]) / 2, cy = (q[0][1] + q[2][1]) / 2;
              void commitOp({ k: "move", page: pick!.page, id: pick!.id, m: [0, -1, 1, 0, cx - cy, cy + cx] });
            }}><RotateCw size={15} /> {t("pe2.rotate")}</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => { const p = pick!; setPick(null); void commitOp({ k: "delete", page: p.page, ids: [p.id] }); }}><Trash2 size={15} /> {t("pe2.delete")}</button>
          </div>
          <p className="pe2-note">{t("pe2.moveHint")}</p>
        </section>
      ) : pickedPath ? (
        <section aria-label={t("pe2.objShape")}>
          <h3 className="pe2-h">{t("pe2.objShape")}</h3>
          <p className="pe2-label">{t("pe2.fill")}</p>
          <div className="pe2-swatches" role="group" aria-label={t("pe2.fill")}>
            {SWATCHES.map((c, i) => <button key={i} type="button" className="pe2-swatch" style={{ background: cssOf(c) }} aria-pressed={sameColor(pickedPath.fill, c)} aria-label={`${t("pe2.fill")}: ${t(`color.${SWATCH_NAMES[i]}`)}`} onClick={() => void commitOp({ k: "restyle", page: pick!.page, id: pick!.id, fill: c })} />)}
            <button type="button" className="pe2-swatch pe2-none" aria-pressed={!pickedPath.fill} aria-label={`${t("pe2.fill")}: ${t("pe2.none")}`} onClick={() => void commitOp({ k: "restyle", page: pick!.page, id: pick!.id, fill: null })} />
          </div>
          <p className="pe2-label">{t("pe2.stroke")}</p>
          <div className="pe2-swatches" role="group" aria-label={t("pe2.stroke")}>
            {SWATCHES.map((c, i) => <button key={i} type="button" className="pe2-swatch" style={{ background: cssOf(c) }} aria-pressed={sameColor(pickedPath.stroke, c)} aria-label={`${t("pe2.stroke")}: ${t(`color.${SWATCH_NAMES[i]}`)}`} onClick={() => void commitOp({ k: "restyle", page: pick!.page, id: pick!.id, stroke: c, lineWidth: pickedPath.lineWidth || 1 })} />)}
            <button type="button" className="pe2-swatch pe2-none" aria-pressed={!pickedPath.stroke} aria-label={`${t("pe2.stroke")}: ${t("pe2.none")}`} onClick={() => void commitOp({ k: "restyle", page: pick!.page, id: pick!.id, stroke: null })} />
          </div>
          <label className="pe2-field pe2-wide"><span>{t("pe2.lineWidth")}</span>
            <input type="range" min={0.25} max={20} step={0.25} defaultValue={pickedPath.lineWidth || 1} onChange={(ev) => void commitOp({ k: "restyle", page: pick!.page, id: pick!.id, lineWidth: parseFloat(ev.target.value) })} /></label>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => { const p = pick!; setPick(null); void commitOp({ k: "delete", page: p.page, ids: [p.id] }); }}><Trash2 size={15} /> {t("pe2.delete")}</button>
        </section>
      ) : noteDraft ? (
        <section aria-label={t("pe2.toolNote")}>
          <h3 className="pe2-h">{t("pe2.toolNote")}</h3>
          <form onSubmit={(ev) => { ev.preventDefault(); const text = String(new FormData(ev.currentTarget).get("note") ?? "").trim(); if (!text) return; const d = noteDraft; setNoteDraft(null); setTool("edit"); void commitOp({ k: "note", page: d.page, at: d.at, text }); }}>
            <label className="pe2-field pe2-wide"><span>{t("pe2.noteText")}</span><textarea name="note" rows={3} className="pe2-textarea" autoFocus /></label>
            <div className="pe2-row"><button type="button" className="btn btn-quiet btn-sm" onClick={() => setNoteDraft(null)}>{t("pe2.discard")}</button><button className="btn btn-sm">{t("pe2.addNote")}</button></div>
          </form>
        </section>
      ) : areaDraft ? (
        <section aria-label={t("pe2.area")}>
          <h3 className="pe2-h">{t("pe2.area")}</h3>
          <p className="pe2-note">{t("pe2.areaHint")}</p>
          <div className="pe2-row">
            <button type="button" className="btn btn-sm" onClick={() => { const a = areaDraft; setAreaDraft(null); void commitOp({ k: "addPath", page: a.page, d: rectPath(a.rect), fill: { space: "rg", c: [1, 0.85, 0.1] }, stroke: null, lineWidth: 0, opacity: 0.35 }); }}>{t("pe2.toolHighlight")}</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => { const a = areaDraft; setAreaDraft(null); void commitOp({ k: "addPath", page: a.page, d: rectPath(a.rect), fill: sampleColour(a.page, a.rect, viewOf(a.page)), stroke: null, lineWidth: 0 }); }}>{t("pe2.toolWhiteout")}</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => { const a = areaDraft; setAreaDraft(null); void commitOp({ k: "erase", page: a.page, rect: a.rect }); }}>{t("pe2.toolErase")}</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => { const a = areaDraft; setAreaDraft(null); void commitOp({ k: "addPath", page: a.page, d: a.d, fill: null, stroke: ink.color, lineWidth: ink.width }); }}>{t("pe2.keepDrawing")}</button>
          </div>
        </section>
      ) : tool === "stamp" ? (
        <section aria-label={t("pe2.toolStamp")}>
          <h3 className="pe2-h">{t("pe2.toolStamp")}</h3>
          <div className="pe2-stamps" role="group" aria-label={t("pe2.toolStamp")}>
            {Object.keys(STAMP_COLOURS).map((w) => (
              <button key={w} type="button" className="pe2-stamp" aria-pressed={stampWord === w} style={{ color: cssOf(STAMP_COLOURS[w]) }} onClick={() => setStampWord(w)}>{t(`pe2.stamp_${w}`)}</button>
            ))}
          </div>
          <p className="pe2-note">{t("pe2.stampHint")}</p>
        </section>
      ) : linkDraft ? (
        <section aria-label={t("pe2.toolLink")}>
          <h3 className="pe2-h">{t("pe2.toolLink")}</h3>
          <form onSubmit={(ev) => { ev.preventDefault(); const uri = String(new FormData(ev.currentTarget).get("uri") ?? "").trim(); if (!uri) return; const d = linkDraft; setLinkDraft(null); setTool("edit"); void commitOp({ k: "addLink", page: d.page, rect: d.rect, uri: /^[a-z]+:/i.test(uri) ? uri : `https://${uri}` }); }}>
            <label className="pe2-field pe2-wide"><span>{t("pe2.linkTo")}</span><input name="uri" type="text" inputMode="url" autoComplete="url" placeholder="https://" autoFocus /></label>
            <div className="pe2-row"><button type="button" className="btn btn-quiet btn-sm" onClick={() => setLinkDraft(null)}>{t("pe2.discard")}</button><button className="btn btn-sm">{t("pe2.addLink")}</button></div>
          </form>
        </section>
      ) : tool !== "edit" && tool !== "text" ? (
        <section aria-label={t("pe2.pen")}>
          <h3 className="pe2-h">{tools.find((x) => x.id === tool)?.label}</h3>
          {tool === "erase" ? <p className="pe2-note">{t("pe2.eraseHint")}</p> : tool === "note" ? <p className="pe2-note">{t("pe2.noteHint")}</p> : tool === "tick" || tool === "cross" ? <p className="pe2-note">{t("pe2.markHint")}</p> : tool === "whiteout" ? <p className="pe2-note">{t("pe2.whiteoutHint")}</p> : tool === "link" ? <p className="pe2-note">{t("pe2.linkHint")}</p> : tool === "highlight" ? <p className="pe2-note">{t("pe2.highlightHint")}</p> : (
            <>
              <div className="pe2-swatches" role="group" aria-label={t("pe2.colour")}>
                {SWATCHES.map((c, i) => <button key={i} type="button" className="pe2-swatch" style={{ background: cssOf(c) }} aria-pressed={sameColor(ink.color, c)} aria-label={`${t("pe2.colour")}: ${t(`color.${SWATCH_NAMES[i]}`)}`} onClick={() => setInk({ ...ink, color: c })} />)}
              </div>
              <label className="pe2-field pe2-wide"><span>{t("pe2.lineWidth")}</span><input type="range" min={0.5} max={16} step={0.5} value={ink.width} onChange={(ev) => setInk({ ...ink, width: parseFloat(ev.target.value) })} /></label>
              {(tool === "rect" || tool === "ellipse") && <label className="pe2-check"><input type="checkbox" checked={!!ink.fill} onChange={(ev) => setInk({ ...ink, fill: ev.target.checked ? ink.color : null })} /> {t("pe2.filled")}</label>}
            </>
          )}
        </section>
      ) : (
        <section aria-label={t("pe2.howTo")}>
          <h3 className="pe2-h">{t("pe2.howTo")}</h3>
          <p className="pe2-note">{t("pe2.howToText")}</p>
          {decrypted && <p className="pe2-note">{t("pe2.decrypted")}</p>}
          <FontList models={models} t={t} />
        </section>
      )}
      {notes.length > 0 && !editing && <NotesList notes={notes} t={t} />}
    </div>
  );

  const pageCount = order.length;
  const ui = (
    <StudioShell mode="pdf" ref={shell} className="ed pe2" data-phone={phone || undefined} data-busy={busy || undefined}
      header={<>
      <div className="pe2-bar" role="toolbar" aria-label={t("pe2.tools")}>
        {phone && <button type="button" className="pe2-btn" aria-label={t("pe2.pages")} aria-pressed={railOpen} onClick={() => setRailOpen((o) => !o)}><PanelLeft size={18} /></button>}
        <div className="pe2-tools">
          {tools.filter((x) => allTools || SIMPLE_TOOLS.has(x.id) || x.id === tool).map(({ id, icon: Icon, label, key }) => (
            <button key={id} type="button" className="pe2-tool" aria-pressed={tool === id && !(id === "edit" && false)} aria-label={label} title={key ? `${label} (${key})` : label} data-tool={id} onClick={() => chooseTool(id)}>
              <Icon size={18} aria-hidden /><span className="pe2-tool-name">{label}</span>
            </button>
          ))}
          <button type="button" className="pe2-tool pe2-more" aria-expanded={allTools} title={allTools ? t("pe2.fewerTools") : t("pe2.moreTools")} onClick={() => setAllTools((v) => { try { localStorage.setItem("pe2.allTools", v ? "" : "1"); } catch { /* this visit only */ } return !v; })}>
            {allTools ? <ChevronsLeft size={18} aria-hidden /> : <MoreHorizontal size={18} aria-hidden />}<span className="pe2-tool-name">{allTools ? t("pe2.fewerTools") : t("pe2.moreTools")}</span>
          </button>
        </div>
        <div className="pe2-sep" />
        <button ref={findButton} type="button" className="pe2-btn" aria-label={t("viewer.searchPlaceholder")} title={t("viewer.searchPlaceholder")} aria-expanded={findOpen} disabled={!doc} onClick={() => findOpen ? closeFind() : setFindOpen(true)}><Search size={18} aria-hidden /></button>
        <button type="button" className="pe2-btn" aria-label={t("pe2.undo")} title={`${t("pe2.undo")} (Ctrl+Z)`} disabled={!ops.length || busy} onClick={() => void undo()}><Undo2 size={18} /></button>
        <button type="button" className="pe2-btn" aria-label={t("pe2.redo")} title={`${t("pe2.redo")} (Ctrl+Shift+Z)`} disabled={!redoOps.length || busy} onClick={() => void redo()}><Redo2 size={18} /></button>
        {!phone && <>
          <div className="pe2-sep" />
          <button type="button" className="pe2-btn" aria-label={t("pe2.zoomOut")} onClick={() => stepZoom(-1)}><ZoomOut size={18} /></button>
          <output className="pe2-zoom" aria-label={t("pe2.zoom")}>{Math.round(zoom * 100)}%</output>
          <button type="button" className="pe2-btn" aria-label={t("pe2.zoomIn")} onClick={() => stepZoom(1)}><ZoomIn size={18} /></button>
        </>}
        <div className="pe2-grow" />
        {busy && <Loader2 size={16} className="pe2-spin" aria-label={t("pe2.working")} />}
        {phone
          ? <button type="button" className="pe2-btn pe2-cancel" aria-label={t("pe2.close")} title={t("pe2.close")} onClick={onCancel}><X size={18} aria-hidden /></button>
          : <button type="button" className="btn btn-quiet btn-sm pe2-cancel" onClick={onCancel}><X size={15} aria-hidden /> <span>{t("pe2.close")}</span></button>}
        <button type="button" className="btn btn-sm pe2-save" data-save onClick={() => void save()}><Download size={15} aria-hidden /> {actionLabel}</button>
        {phone && <button type="button" className="pe2-btn pe2-options" aria-pressed={sheetOpen || !!editing || !!pick} onClick={() => setSheetOpen((o) => !o)}><SlidersHorizontal size={18} aria-hidden /><span>{t("pe2.options")}</span></button>}
      </div>
      {findOpen && doc && <Find doc={doc.pdf} go={goToFoundPage} close={closeFind} editAction={(position, query, matchCase, wholeWords) => {
        const page = order[position], model = models[page]?.model;
        if (busy || editing || !model) return null;
        const match = uniqueEditableMatch(model.paras, paraChars, query, matchCase, wholeWords);
        if (!match) return null;
        return () => {
          setFindOpen(false);
          startEditing(page, match.para, null, match);
          requestAnimationFrame(() => scroller.current?.querySelector(".pe2-caret")?.scrollIntoView({ block: "nearest", inline: "nearest" }));
        };
      }} />}
      </>}
      pages={
        <nav className="pe2-rail" aria-label={t("pe2.pages")} inert={phone && !railOpen} data-open={railOpen || undefined}>
          <ol>
            {order.map((id, i) => (
              <li key={id} draggable onDragStart={(ev) => ev.dataTransfer.setData("text/x-page", String(id))}
                onDragOver={(ev) => ev.preventDefault()} onDrop={(ev) => { ev.preventDefault(); const from = +ev.dataTransfer.getData("text/x-page"); if (from !== id) movePage(from, i); }}>
                <button type="button" className="pe2-thumb" aria-label={`${t("pe2.page")} ${i + 1}`} onClick={() => { document.querySelector(`[data-page="${id}"]`)?.scrollIntoView({ block: "start" }); setRailOpen(false); }}>
                  <Thumb doc={doc?.pdf ?? null} pos={i + 1} version={Math.max(allChangedAt, changedAt[id] ?? 0)} ratio={(() => { const p = pages[id]; const r = ((p?.rotate ?? 0) + (turns[id] ?? 0)) % 180; return p ? (r ? p.w / p.h : p.h / p.w) : 1.3; })()} />
                  <span className="pe2-num">{i + 1}</span>
                </button>
                <span className="pe2-thumb-acts">
                  <button type="button" aria-label={`${t("pe2.rotatePage")} ${i + 1}`} title={t("pe2.rotatePage")} onClick={() => turnPage(id)}><RotateCw size={14} /></button>
                  <button type="button" aria-label={`${t("pe2.addPage")} ${i + 1}`} title={t("pe2.addPage")} onClick={() => addBlank(id)}><FilePlus2 size={14} /></button>
                  <button type="button" aria-label={`${t("pe2.deletePage")} ${i + 1}`} title={t("pe2.deletePage")} disabled={pageCount < 2} onClick={() => dropPage(id)}><Trash2 size={14} /></button>
                </span>
              </li>
            ))}
          </ol>
        </nav>}
      viewport={
        <div ref={scroller} className="pe2-scroll" onTouchStart={touchStart} onTouchMove={touchMove} onTouchEnd={touchEnd}
          onPointerDown={(ev) => { if (ev.target === ev.currentTarget || (ev.target as HTMLElement).classList.contains("pe2-stage")) onPick(null, [0, 0]); }}>
          <div ref={stage} className="pe2-stage">
            {/* eslint-disable-next-line react-hooks/refs -- the pages get event handlers, which read refs only when called */}
            {zoom > 0 && order.map((id, i) => {
              const v = viewOf(id);
              if (!v) return null;
              const e = editing?.page === id ? editing : null;
              return (
                <PageView key={id} id={id} pos={i + 1} view={v} doc={doc?.pdf ?? null} version={doc?.version ?? 0} changedAt={Math.max(allChangedAt, changedAt[id] ?? 0)}
                  model={models[id]?.model} tool={tool} pick={pick} editingPara={e?.para?.id ?? null}
                  preview={preview && preview.page === id ? preview : null} labels={labels}
                  onPick={onPick} onDraw={onDraw} onTransform={onTransform} onVisible={onVisible}
                  onReadScan={reading === null ? readScan : undefined}
                  onEditScanImage={busy || reading !== null ? undefined : (page, id, mode) => setEditingImage({ page, id, mode })}
                  scanLines={scan[id]} onScanLine={(page, key) => setScanEdit({ page, key, text: scan[page]?.find((l) => l.key === key)?.text ?? "" })}>
                  {e && <TextBox e={e} view={v} measure={measure} onChange={setEditing} onDone={(k) => void finishEditing(k)} onOutside={(at) => {
                    const hit = models[id]?.model.paras.find((q) => q.id !== e.para?.id && insideQuad(q.quad, at));
                    // after a change the page is read again, and the paragraph under the press found in it
                    void finishEditing(true).then(async () => { if (!hit) return; if (!e.changed) { startEditing(id, hit, at); return; } const r = await client.model(id); setModels((m) => ({ ...m, [id]: r })); const again = r.model.paras.find((q) => insideQuad(q.quad, at)); if (again) startEditing(id, again, at); });
                  }} label={t("pe2.typeHere")} />}
                  {scanEdit?.page === id && (() => {
                    const l = scan[id]?.find((x) => x.key === scanEdit.key);
                    if (!l) return null;
                    const a = toScreen(v, [l.box[0], l.box[3]]), b = toScreen(v, [l.box[2], l.box[1]]);
                    return (
                      <form className="pe2-scanform" style={{ left: Math.min(a[0], b[0]), top: Math.max(a[1], b[1]) + 4, minWidth: Math.abs(b[0] - a[0]) }}
                        onPointerDown={(ev) => ev.stopPropagation()}
                        onSubmit={(ev) => { ev.preventDefault(); void retypeScan(id, scanEdit.key, scanEdit.text); }}>
                        <input aria-label={t("pe2.scanLine")} value={scanEdit.text} autoFocus onChange={(ev) => setScanEdit({ ...scanEdit, text: ev.target.value })} onKeyDown={(ev) => ev.key === "Escape" && setScanEdit(null)} />
                        <button className="btn btn-sm">{t("pe2.done")}</button>
                      </form>
                    );
                  })()}
                  {reading === id && <span className="pe2-reading" role="status"><Loader2 size={14} className="pe2-spin" /> {t("pe2.reading")}</span>}
                </PageView>
              );
            })}
          </div>
        </div>}
      inspector={
        <aside className="pe2-insp" data-open={sheetOpen || !!editing || !!pick || !!linkDraft || !!noteDraft || !!areaDraft || undefined} aria-label={t("pe2.inspector")}>
          {phone && (editing || pick || linkDraft || sheetOpen) && <button type="button" className="pe2-sheet-close" aria-label={t("pe2.closePanel")} onClick={() => { setSheetOpen(false); setPick(null); void finishEditing(true); }}><X size={16} /></button>}
          {inspector}
        </aside>}
      overlays={<>
      {restore && (
        <div className="pe2-banner" role="status">
          <span>{restoreFailed && <strong>{t("res.error")}. </strong>}{t("pe2.restoreAsk", { n: restore.ops.length })}</span>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void doRestore(restore)}>{t("pe2.restore")}</button>
          <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => { void forget(restore.key); setRestore(null); setRestoreFailed(false); }}>{t("pe2.startFresh")}</button>
        </div>
      )}
      <input ref={imageInput} type="file" accept="image/*" hidden onChange={async (ev) => { const f = ev.target.files?.[0]; ev.target.value = ""; if (f) await placeImage(await imageFrom(f)); }} />
      {editingImage && <ImageEdit client={client} page={editingImage.page} id={editingImage.id} name={`${t("pe2.objImage")} · ${t("pe2.page")} ${editingImage.page + 1}`} locale={locale} scanMode={editingImage.mode}
        done={async (image) => {
          await commitOp({ k: "editImage", page: editingImage.page, id: editingImage.id, image }, false);
        }}
        close={closeImage} fail={failImage} />}
      <input ref={replaceInput} type="file" accept="image/*" hidden onChange={async (ev) => { const f = ev.target.files?.[0]; ev.target.value = ""; if (f && pick) await commitOp({ k: "replaceImage", page: pick.page, id: pick.id, image: await imageFrom(f) }); }} />
      {signing && <SignaturePad kind="signature" onClose={() => setSigning(false)} onDone={async (s: SignatureImage) => {
        setSigning(false);
        const blob = await (await fetch(s.url)).blob();
        await placeImage(await imageFrom(blob), currentPage(), 0.3);
      }} />}
      </>}
    />
  );
  // phones: the editor owns the screen (over the site's header and tab bar), drawn at the body so no
  // transformed ancestor can pin it
  return phone && typeof document !== "undefined" ? createPortal(ui, document.body) : ui;
}

// the paper's colour around a box, for white-out
function sampleColour(page: number, r: [number, number, number, number], v: View | null): Color {
  const canvas = document.querySelector<HTMLCanvasElement>(`[data-page="${page}"] .pe2-canvas`);
  if (!canvas || !v) return { space: "g", c: [1] };
  const k = canvas.width / sizeOf(v).w;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { space: "g", c: [1] };
  const pts = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]], [(r[0] + r[2]) / 2, r[1]], [(r[0] + r[2]) / 2, r[3]]] as Pt[];
  const px = pts.map((q) => { const s = toScreen(v, q); const d = ctx.getImageData(Math.max(0, Math.round(s[0] * k) - 1), Math.max(0, Math.round(s[1] * k) - 1), 1, 1).data; return [d[0], d[1], d[2]]; });
  px.sort((a, b) => b[0] + b[1] + b[2] - (a[0] + a[1] + a[2]));
  const [rr, gg, bb] = px[Math.floor(px.length / 3)];
  return rr === gg && gg === bb ? { space: "g", c: [rr / 255] } : { space: "rg", c: [rr / 255, gg / 255, bb / 255] };
}

// The stamps on offer, each in its usual colour.
const STAMP_COLOURS: Record<string, Color> = {
  APPROVED: { space: "rg", c: [0.1, 0.55, 0.3] }, PAID: { space: "rg", c: [0.1, 0.55, 0.3] }, RECEIVED: { space: "rg", c: [0.13, 0.36, 0.85] },
  DRAFT: { space: "rg", c: [0.13, 0.36, 0.85] }, FINAL: { space: "rg", c: [0.45, 0.2, 0.75] }, COPY: { space: "rg", c: [0.85, 0.4, 0.1] },
  CONFIDENTIAL: { space: "rg", c: [0.82, 0.16, 0.3] }, VOID: { space: "rg", c: [0.82, 0.16, 0.3] },
};

// A pen stroke read as a gesture: a loop (ends near its start, encloses an area), a scribble
// (back and forth along a line, many reversals), or plain ink.
function gesture(pts: Pt[]): { kind: "loop" | "scribble" | "ink"; rect: [number, number, number, number] } {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const rect: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const w = rect[2] - rect[0], h = rect[3] - rect[1];
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const gap = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
  let turns = 0, dir = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    if (Math.abs(dx) < 0.5) continue;
    const s = Math.sign(dx);
    if (dir && s !== dir) turns++;
    dir = s;
  }
  if (turns >= 4 && len > w * 2.5 && h < Math.max(24, w * 0.6)) return { kind: "scribble", rect };
  if (gap < Math.max(18, len * 0.12) && w > 24 && h > 14 && len > (w + h) * 1.5) return { kind: "loop", rect };
  return { kind: "ink", rect };
}

function insideQuad(q: Pt[], at: Pt) {
  const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
  return at[0] >= Math.min(...xs) && at[0] <= Math.max(...xs) && at[1] >= Math.min(...ys) && at[1] <= Math.max(...ys);
}

function nearestPara(m: PageModel | undefined, at: Pt): Para | null {
  let best: Para | null = null, d = Infinity;
  for (const p of m?.paras ?? []) {
    const q = p.quad;
    const cx = Math.max(q[0][0], Math.min(at[0], q[1][0])), cy = Math.max(q[0][1], Math.min(at[1], q[3][1]));
    const dd = Math.hypot(cx - at[0], cy - at[1]);
    if (dd < d) { d = dd; best = p; }
  }
  return d < 200 ? best : null;
}

function Thumb({ doc, pos, version, ratio }: { doc: PDFDocumentProxy | null; pos: number; version: number; ratio: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!seen || !doc) return;
    let gone = false;
    void (async () => {
      const page = await doc.getPage(pos);
      const vp0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: (96 * Math.min(2, devicePixelRatio || 1)) / vp0.width });
      const c = document.createElement("canvas");
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      await page.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp, background: "#fff" }).promise;
      if (gone || !ref.current) return;
      const old = ref.current.firstChild as HTMLCanvasElement | null;
      ref.current.replaceChildren(c);
      if (old) old.width = old.height = 0;
    })().catch(() => {});
    return () => { gone = true; };
  }, [seen, doc, pos, version]);
  return <span ref={ref} className="pe2-thumb-img" style={{ aspectRatio: `1 / ${ratio}` }} />;
}

function FontList({ models, t }: { models: Record<number, { model: PageModel }>; t: (k: string, v?: Record<string, string | number>) => string }) {
  const fonts = new Map<string, PageModel["fonts"][number]>();
  for (const m of Object.values(models)) for (const f of m.model.fonts) fonts.set(f.id, f);
  if (!fonts.size) return null;
  return (
    <details className="pe2-fonts">
      <summary>{t("pe2.fontsOnPages", { n: fonts.size })}</summary>
      <ul>
        {[...fonts.values()].map((f) => (
          <li key={f.id}><span>{f.name}</span> <span className="pe2-dim">{f.kind}{f.subset ? ` · ${t("pe2.subset")}` : ""}{!f.embedded ? ` · ${t("pe2.notEmbedded")}` : ""}</span></li>
        ))}
      </ul>
    </details>
  );
}

function NotesList({ notes, t }: { notes: string[]; t: (k: string, v?: Record<string, string | number>) => string }) {
  const rows = notes.map((n) => {
    const [kind, font, chars] = n.split(":");
    const name = font.replace(/^[A-Z]{6}\+/, "");
    return kind === "made" ? t("pe2.noteMade", { chars: [...chars].join(" "), font: name }) : kind === "borrowed" ? t("pe2.noteBorrowed", { chars: [...chars].join(" "), font: name }) : t("pe2.noteStandin", { chars: [...chars].join(" "), font: name });
  });
  return <ul className="pe2-notes" aria-label={t("pe2.fontNotes")}>{[...new Set(rows)].map((r) => <li key={r}>{r}</li>)}</ul>;
}

