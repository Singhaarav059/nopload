"use client";

// The Slides editor: a presentation like PowerPoint, on this device. Slides from layouts
// and themes; text boxes, shapes, pictures and tables that move, resize and turn with
// snapping guides; speaker notes; presenting full screen. Opens PowerPoint (.pptx) and
// saves PowerPoint, PDF and a web page that presents itself (lib/kit/lib/slides.ts); the
// deck is kept in this browser.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlignCenter, AlignLeft, AlignRight, Bold, Copy, Download, FilePlus2, FileUp, ImagePlus, Italic, List, Play, Plus, Redo2,
  Table, Trash2, Type, Underline, Undo2, ChevronUp, ChevronDown, X,
} from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { clearHandoff, peekHandoff } from "../handoff";
import { N_, useKitT, type KitT } from "../words";
import { fontBase, fontFaces } from "@/lib/office/faces";
import { useEdFit } from "./ed/fit";
import { Pop, Saved } from "./ed/Pop";
import { clean } from "@/lib/kit/lib/docs";
import {
  blankHtml, FONTS, fontStack, hasMark, LAYOUTS, newSlide, setMark, shapePath, SHAPES, stripStyle, TEMPLATES, themeOf, THEMES, tidy, toggleList, uid,
  type Deck, type El, type Layout, type Shape, type Slide, type Theme,
  safeDeck, safeEl,
} from "@/lib/kit/lib/slides";

const KEY = "allkit:slides";
const SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 72, 96];
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
// The names lib/kit/lib/slides.ts gives layouts, shapes, themes and templates, as shown here (by id).
const LAYOUT_NAMES: Record<string, string> = { title: N_("Title"), content: N_("Title and text"), two: N_("Two columns"), section: N_("Section"), blank: N_("Blank") };
const SHAPE_NAMES: Record<string, string> = { rect: N_("Rectangle"), round: N_("Rounded rectangle"), ellipse: N_("Oval"), triangle: N_("Triangle"), arrow: N_("Arrow"), star: N_("Star"), line: N_("Line") };
const THEME_NAMES: Record<string, string> = { clean: N_("Clean"), midnight: N_("Midnight"), paper: N_("Paper"), forest: N_("Forest"), sun: N_("Sunshine"), mono: N_("Typewriter") };
const TEMPLATE_NAMES: Record<string, string> = { blank: N_("Blank"), pitch: N_("Pitch"), lesson: N_("Lesson") };
const named = (t: KitT, names: Record<string, string>, id: string, en: string) => (names[id] ? t(names[id]) : en);
type Handle = (typeof HANDLES)[number] | "rot";
type Drag =
  | { kind: "move"; x0: number; y0: number; from: Deck; moved: boolean; last?: Deck; id: string; wasSel: boolean }
  | { kind: "size"; h: Handle; x0: number; y0: number; from: Deck; e: El; last?: Deck }
  | { kind: "box"; x0: number; y0: number; x1: number; y1: number; add: boolean };

const blankDeck = (): Deck => TEMPLATES[0][2]();
function load(): { deck: Deck; name: string } | null {
  // Checked as a file would be: what this browser kept is shown as markup.
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"), deck = safeDeck(v?.deck, clean); return deck ? { deck, name: typeof v.name === "string" ? v.name : "Presentation" } : null; } catch { return null; }
}
class History {
  stack: Deck[] = []; i = -1;
  reset(d: Deck) { this.stack = [d]; this.i = 0; }
  push(d: Deck) { this.stack.length = this.i + 1; this.stack.push(d); if (this.stack.length > 80) this.stack.shift(); this.i = this.stack.length - 1; }
  step(by: -1 | 1): Deck | null { const j = this.i + by; if (j < 0 || j >= this.stack.length) return null; this.i = j; return this.stack[j]; }
}

function Tb({ on, label, hint, run, children }: { on: boolean; label: string; hint?: string; run: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} title={hint ? `${label} (${hint})` : label} onMouseDown={(e) => e.preventDefault()} onClick={run}
      className={`icon-btn h-8 w-8 shrink-0 ${on ? "bg-[var(--accent-soft)] text-[var(--accent)]" : ""}`}>{children}</button>
  );
}

type TableOp = "row+" | "col+" | "row-" | "col-";
function TableTools({ run }: { run: (op: TableOp) => void }) {
  const t = useKitT();
  return (["row+", "col+", "row-", "col-"] as const).map((op) => (
    <button key={op} type="button" className="btn h-8 shrink-0 px-2 text-[12px]" onMouseDown={(e) => e.preventDefault()} onClick={() => run(op)}>
      {op === "row+" ? t("+ Row") : op === "col+" ? t("+ Column") : op === "row-" ? t("− Row") : t("− Column")}
    </button>
  ));
}

// One shape, text box or picture. In the editor (`live`) empty placeholders show a prompt,
// and the box being typed in is editable.
function ElView({ e, th, live, editing, edRef }: { e: El; th: Theme; live?: boolean; editing?: boolean; edRef?: React.Ref<HTMLDivElement> }) {
  const t = useKitT();
  const pos: React.CSSProperties = { left: e.x, top: e.y, width: e.w, height: e.h, transform: e.rot ? `rotate(${e.rot}deg)` : undefined };
  // eslint-disable-next-line @next/next/no-img-element
  if (e.kind === "image") return <img className="sl-el" data-id={e.id} src={e.src} alt="" draggable={false} style={pos} />;
  const geo = e.shape && (e.fill || e.line || e.shape === "line");
  const blank = blankHtml(e.html) && !e.html?.includes("<table");
  return (
    <div className="sl-el" data-id={e.id} style={pos}>
      {geo && (
        <svg className="sl-geo" width={e.w} height={e.h} viewBox={`0 0 ${e.w} ${e.h}`} preserveAspectRatio="none" aria-hidden="true">
          <path d={shapePath(e.shape!, e.w, e.h)} fill={e.shape === "line" ? "none" : e.fill ?? "none"} stroke={e.line ?? (e.shape === "line" ? th.fg : "none")} strokeWidth={e.lineW ?? 2} vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      {(!blank || (live && (e.ph || editing))) && (
        <div className="sl-tb" style={{
          justifyContent: e.valign === "middle" ? "center" : e.valign === "bottom" ? "flex-end" : "flex-start",
          fontFamily: fontStack(e.font ?? (e.ph === "title" ? th.head : th.body)), fontSize: `${e.size ?? 18}pt`, color: e.color ?? (e.ph === "title" ? th.title : th.fg), textAlign: e.align ?? "left",
        }}>
          <div className="sl-tx" ref={editing ? edRef : undefined} contentEditable={editing || undefined} suppressContentEditableWarning spellCheck={editing || undefined}
            data-blank={live && blank && !editing ? "" : undefined} data-prompt={e.ph === "title" ? t("Click to add a title") : t("Click to add text")}
            dangerouslySetInnerHTML={{ __html: e.html ?? "" }} />
        </div>
      )}
    </div>
  );
}

function SlideView({ deck, slide, live, editing, edRef }: { deck: Deck; slide: Slide; live?: boolean; editing?: string | null; edRef?: React.Ref<HTMLDivElement> }) {
  const th = themeOf(deck.theme);
  return (
    <div className="sl-slide" style={{ width: deck.w, height: deck.h, background: slide.bg ?? th.bg }}>
      {slide.els.map((e) => <ElView key={e.id} e={e} th={th} live={live} editing={editing === e.id} edRef={edRef} />)}
    </div>
  );
}

// A picture from the device, made no bigger than a slide needs.
async function pictureOf(f: File): Promise<{ src: string; w: number; h: number }> {
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  if (k === 1 && f.size < 600_000 && /png|jpe?g|gif|webp/.test(f.type)) {
    const src = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(f); });
    return { src, w, h };
  }
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  c.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  return { src: c.toDataURL(/png|gif|webp/.test(f.type) ? "image/png" : "image/jpeg", 0.88), w, h };
}

export default function SlidesEditor({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const [deck, setDeckRaw] = useState<Deck>(blankDeck);
  const [cur, setCur] = useState(0);
  const [sel, setSel] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState(() => t("Presentation"));
  const [panel, setPanel] = useState<"" | "new">("");
  const [save, setSave] = useState("pptx");
  const [kept, setKept] = useState<"" | "yes" | "full">("");
  const [out, setOut] = useState<Out | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [wrapSz, setWrapSz] = useState({ w: 720, h: 405 });
  const [guides, setGuides] = useState<{ x?: number; y?: number; box?: { x: number; y: number; w: number; h: number } }>({});
  const [present, setPresent] = useState<number | null>(null);
  const [black, setBlack] = useState(false);
  const [screen, setScreen] = useState({ w: 1280, h: 720 });
  const [hist] = useState(() => new History());
  const root = useRef<HTMLDivElement>(null), phone = useEdFit(root);
  const wrap = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), ed = useRef<HTMLDivElement>(null), show = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const drag = useRef<Drag | null>(null);
  const pic = useRef<HTMLInputElement>(null);
  const opening = useRef(0);

  const th = themeOf(deck.theme);
  const slide = deck.slides[Math.min(cur, deck.slides.length - 1)];
  const k = Math.max(0.05, Math.min(wrapSz.w / deck.w, wrapSz.h / deck.h));
  const chosen = slide.els.filter((e) => sel.includes(e.id));
  const one = chosen.length === 1 ? chosen[0] : null;
  const boxes = chosen.filter((e) => e.kind === "box");

  // ---------- changing the deck ----------
  const persist = (d: Deck, nm: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify({ deck: d, name: nm })); setKept("yes"); } catch { setKept("full"); } }, 500);
  };
  const commit = (next: Deck) => { setDeckRaw(next); hist.push(next); persist(next, name); setOut(null); };
  const withSlide = (f: (s: Slide) => Slide, d: Deck = deck) => commit({ ...d, slides: d.slides.map((s, i) => (i === cur ? f(s) : s)) });
  const updEls = (f: (e: El) => El, ids = sel, d: Deck = deck) => withSlide((s) => ({ ...s, els: s.els.map((e) => (ids.includes(e.id) ? f(e) : e)) }), d);
  // Notes typed since the last step become a step of their own first (undo threw them away).
  const keepNotes = () => { if (hist.stack[hist.i] !== deck) hist.push(deck); };
  const undo = (by: -1 | 1) => { keepNotes(); finishEdit(); const d = hist.step(by); if (d) { setDeckRaw(d); persist(d, name); setSel([]); setCur((c) => Math.min(c, d.slides.length - 1)); } };
  const start = (d: Deck, nm: string) => { setDeckRaw(d); hist.reset(d); setName(nm); setCur(0); setSel([]); setEditing(null); persist(d, nm); setOut(null); setErr(""); };

  // The text being typed, read from the page (it's only put into the deck when typing ends).
  const liveDeck = (): Deck => {
    if (!editing || !ed.current) return deck;
    const html = tidy(ed.current.cloneNode(true) as HTMLElement);
    return { ...deck, slides: deck.slides.map((s, i) => (i === cur ? { ...s, els: s.els.map((e) => (e.id === editing ? { ...e, html } : e)) } : s)) };
  };
  function finishEdit() {
    if (!editing) return deck;
    let d = liveDeck();
    setEditing(null);
    // A text box left empty goes, as in PowerPoint.
    const left = d.slides[cur].els.find((e) => e.id === editing);
    if (left && left.kind === "box" && !left.ph && !left.shape && blankHtml(left.html) && !left.html?.includes("<table")) {
      d = { ...d, slides: d.slides.map((s, i) => (i === cur ? { ...s, els: s.els.filter((e) => e.id !== editing) } : s)) };
      setSel([]);
    }
    const before = slide.els.find((e) => e.id === editing)?.html ?? "", after = d.slides[cur].els.find((e) => e.id === editing)?.html ?? "";
    if (before !== after) commit(d);
    return d;
  }
  const beginEdit = (id: string) => { setSel([id]); setEditing(id); };

  // ---------- slides ----------
  const addSlide = (kind: Layout) => { const d = finishEdit(); const s = newSlide(kind, d); commit({ ...d, slides: [...d.slides.slice(0, cur + 1), s, ...d.slides.slice(cur + 1)] }); setCur(cur + 1); setSel([]); };
  const dupSlide = () => { const d = finishEdit(); const s = { ...d.slides[cur], id: uid(), els: d.slides[cur].els.map((e) => ({ ...e, id: uid() })) }; commit({ ...d, slides: [...d.slides.slice(0, cur + 1), s, ...d.slides.slice(cur + 1)] }); setCur(cur + 1); setSel([]); };
  const delSlide = () => { const d = finishEdit(); if (d.slides.length < 2) { commit({ ...d, slides: [newSlide("blank", d)] }); return; } commit({ ...d, slides: d.slides.filter((_, i) => i !== cur) }); setCur(Math.max(0, cur - 1)); setSel([]); };
  const moveSlide = (from: number, to: number) => { if (to < 0 || to >= deck.slides.length || from === to) return; const d = finishEdit(); const s = [...d.slides]; const [m] = s.splice(from, 1); s.splice(to, 0, m); commit({ ...d, slides: s }); setCur(to); };
  const goSlide = (i: number) => { finishEdit(); setCur(Math.max(0, Math.min(deck.slides.length - 1, i))); setSel([]); };

  // ---------- adding things ----------
  const add = (e: Omit<El, "id">, edit = false) => {
    const d = finishEdit(), id = uid();
    commit({ ...d, slides: d.slides.map((s, i) => (i === cur ? { ...s, els: [...s.els, { ...e, id }] } : s)) });
    if (edit) beginEdit(id); else setSel([id]);
  };
  const addText = () => add({ kind: "box", x: deck.w / 2 - 200, y: deck.h / 2 - 30, w: 400, h: 60, html: "", size: 24 }, true);
  const addShape = (s: Shape) => add(s === "line" ? { kind: "box", shape: s, x: deck.w / 2 - 160, y: deck.h / 2 - 10, w: 320, h: 20, line: th.fg, lineW: 3 } : { kind: "box", shape: s, x: deck.w / 2 - 120, y: deck.h / 2 - 80, w: 240, h: 160, fill: th.accent, color: th.bg, align: "center", valign: "middle", size: 20 });
  const addTable = (rows = 3, cols = 3) => {
    const cell = (r: number, c: number) => (r === 0 ? t("Heading {n}", { n: c + 1 }) : "");
    const html = `<table><tbody>${Array.from({ length: rows }, (_, r) => `<tr>${Array.from({ length: cols }, (_, c) => `<td>${cell(r, c) || "<br>"}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    add({ kind: "box", x: deck.w / 2 - 320, y: deck.h / 2 - 80, w: 640, h: 160, html, size: 16 });
  };
  const addPictures = async (files: File[]) => {
    setErr("");
    let d = finishEdit();
    const ids: string[] = [];
    for (const f of files) {
      try {
        const p = await pictureOf(f), s = Math.min(1, (deck.w * 0.6) / p.w, (deck.h * 0.7) / p.h), w = Math.round(p.w * s), h = Math.round(p.h * s), id = uid();
        const off = ids.length * 24;
        d = { ...d, slides: d.slides.map((sl, i) => (i === cur ? { ...sl, els: [...sl.els, { id, kind: "image" as const, src: p.src, x: Math.round((deck.w - w) / 2) + off, y: Math.round((deck.h - h) / 2) + off, w, h }] } : sl)) };
        ids.push(id);
      } catch { setErr(t("Couldn't read the picture {name}.", { name: f.name })); }
    }
    if (ids.length) { commit(d); setSel(ids); }
  };

  // ---------- changing what's chosen ----------
  const remove = () => { if (!sel.length) return; withSlide((s) => ({ ...s, els: s.els.filter((e) => !sel.includes(e.id)) })); setSel([]); setEditing(null); };
  const duplicate = () => {
    if (!chosen.length) return;
    const copies = chosen.map((e) => ({ ...e, id: uid(), x: e.x + 16, y: e.y + 16 }));
    withSlide((s) => ({ ...s, els: [...s.els, ...copies] })); setSel(copies.map((e) => e.id));
  };
  const nudge = (dx: number, dy: number) => updEls((e) => ({ ...e, x: e.x + dx, y: e.y + dy }));
  const order = (how: string) => withSlide((s) => {
    const inn = s.els.filter((e) => sel.includes(e.id)), rest = s.els.filter((e) => !sel.includes(e.id));
    if (how === "front") return { ...s, els: [...rest, ...inn] };
    if (how === "back") return { ...s, els: [...inn, ...rest] };
    const els = [...s.els];
    const idx = els.map((e, i) => (sel.includes(e.id) ? i : -1)).filter((i) => i >= 0);
    if (how === "forward") for (const i of idx.reverse()) { if (i < els.length - 1 && !sel.includes(els[i + 1].id)) [els[i], els[i + 1]] = [els[i + 1], els[i]]; }
    else for (const i of idx) { if (i > 0 && !sel.includes(els[i - 1].id)) [els[i], els[i - 1]] = [els[i - 1], els[i]]; }
    return { ...s, els };
  });
  const alignTo = (how: string) => {
    if (!chosen.length) return;
    const many = chosen.length > 1;
    const x1 = many ? Math.min(...chosen.map((e) => e.x)) : 0, y1 = many ? Math.min(...chosen.map((e) => e.y)) : 0;
    const x2 = many ? Math.max(...chosen.map((e) => e.x + e.w)) : deck.w, y2 = many ? Math.max(...chosen.map((e) => e.y + e.h)) : deck.h;
    updEls((e) => ({
      ...e,
      ...(how === "left" ? { x: x1 } : how === "center" ? { x: Math.round((x1 + x2 - e.w) / 2) } : how === "right" ? { x: x2 - e.w } : {}),
      ...(how === "top" ? { y: y1 } : how === "middle" ? { y: Math.round((y1 + y2 - e.h) / 2) } : how === "bottom" ? { y: y2 - e.h } : {}),
    }));
  };
  // Formatting a whole box, or the words chosen while typing.
  const exec = (cmd: string, val?: string) => { document.execCommand("styleWithCSS", false, "true"); document.execCommand(cmd, false, val); };
  const mark = (m: "b" | "i" | "u") => {
    if (editing) { exec(m === "b" ? "bold" : m === "i" ? "italic" : "underline"); return; }
    if (!boxes.length) return;
    const on = !boxes.every((e) => hasMark(e.html ?? "", m));
    updEls((e) => (e.kind === "box" && e.html ? { ...e, html: setMark(e.html, m, on) } : e), boxes.map((e) => e.id));
  };
  const boxStyle = (patch: Partial<El>, strip?: "font-size" | "color" | "text-align" | "font-family") => {
    const ids = boxes.map((e) => e.id);
    if (!ids.length) return;
    if (editing) { const d = finishEdit(); updEls((e) => ({ ...e, ...patch }), ids, d); return; }
    updEls((e) => ({ ...e, ...patch, ...(strip && e.html ? { html: stripStyle(e.html, strip) } : {}) }), ids);
  };
  const color = (c: string) => { if (editing) exec("foreColor", c); else boxStyle({ color: c }, "color"); };
  const bullets = () => {
    if (editing && ed.current) { ed.current.innerHTML = toggleList(tidy(ed.current.cloneNode(true) as HTMLElement)); placeEnd(ed.current); return; }
    updEls((e) => (e.kind === "box" ? { ...e, html: toggleList(e.html ?? "") } : e), boxes.map((e) => e.id));
  };
  const tableOp = (op: TableOp) => {
    const s = getSelection(), td = (s?.anchorNode instanceof Element ? s.anchorNode : s?.anchorNode?.parentElement)?.closest("td,th") as HTMLTableCellElement | null;
    const tr = td?.parentElement as HTMLTableRowElement | null, table = tr?.closest("table");
    if (!td || !tr || !table || !ed.current?.contains(table)) return;
    const ci = td.cellIndex;
    if (op === "row+") { const r = tr.cloneNode(true) as HTMLTableRowElement; for (const c of Array.from(r.cells)) c.innerHTML = "<br>"; tr.after(r); }
    if (op === "row-" && table.rows.length > 1) tr.remove();
    if (op === "col+") for (const r of Array.from(table.rows)) { const c = r.cells[ci]; const n = c.cloneNode(false) as HTMLElement; n.innerHTML = "<br>"; c.after(n); }
    if (op === "col-" && tr.cells.length > 1) for (const r of Array.from(table.rows)) r.cells[ci]?.remove();
  };
  // Whether the caret is in a table, for the row and column buttons.
  const [inTbl, setInTbl] = useState(false);
  useEffect(() => {
    if (!editing) return;
    const on = () => { const n = getSelection()?.anchorNode; setInTbl(!!(n && ed.current?.contains(n) && (n instanceof Element ? n : n.parentElement)?.closest("td,th"))); };
    document.addEventListener("selectionchange", on);
    return () => { document.removeEventListener("selectionchange", on); setInTbl(false); };
  }, [editing]);

  // ---------- editing text ----------
  function placeEnd(el: HTMLElement) {
    const r = document.createRange();
    const last = el.querySelector("li:last-child, p:last-child, td") ?? el;
    r.selectNodeContents(last); r.collapse(false);
    const s = getSelection(); s?.removeAllRanges(); s?.addRange(r);
  }
  useEffect(() => {
    const el = ed.current;
    if (!editing || !el) return;
    const e = slide.els.find((x) => x.id === editing);
    if (e?.list && blankHtml(el.innerHTML)) el.innerHTML = "<ul><li><br></li></ul>";
    el.focus({ preventScroll: true });
    placeEnd(el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  // ---------- pointer ----------
  const pt = (e: { clientX: number; clientY: number }) => { const r = stage.current!.getBoundingClientRect(); return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k }; };
  const onDown = (ev: React.PointerEvent) => {
    if (ev.button !== 0) return;
    const target = ev.target as HTMLElement;
    if (editing && ed.current?.contains(target)) return; // the caret
    const p = pt(ev);
    const h = target.closest<HTMLElement>("[data-handle]")?.dataset.handle as Handle | undefined;
    stage.current?.focus({ preventScroll: true });
    if (h && one) { finishEdit(); drag.current = { kind: "size", h, x0: p.x, y0: p.y, from: deck, e: one }; stage.current?.setPointerCapture(ev.pointerId); return; }
    const id = target.closest<HTMLElement>("[data-id]")?.dataset.id;
    const d = finishEdit();
    if (id) {
      const wasSel = sel.includes(id);
      if (ev.shiftKey || ev.metaKey || ev.ctrlKey) { setSel(wasSel ? sel.filter((x) => x !== id) : [...sel, id]); return; }
      if (!wasSel) setSel([id]);
      drag.current = { kind: "move", x0: p.x, y0: p.y, from: d, moved: false, id, wasSel: wasSel && sel.length === 1 };
    } else {
      if (!ev.shiftKey) setSel([]);
      drag.current = { kind: "box", x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: ev.shiftKey };
    }
    stage.current?.setPointerCapture(ev.pointerId);
  };
  const onMove = (ev: React.PointerEvent) => {
    const dr = drag.current;
    if (!dr) return;
    const p = pt(ev);
    if (dr.kind === "box") { dr.x1 = p.x; dr.y1 = p.y; setGuides({ box: { x: Math.min(dr.x0, p.x), y: Math.min(dr.y0, p.y), w: Math.abs(p.x - dr.x0), h: Math.abs(p.y - dr.y0) } }); return; }
    const s0 = dr.from.slides[cur];
    if (dr.kind === "move") {
      let dx = p.x - dr.x0, dy = p.y - dr.y0;
      if (!dr.moved && Math.hypot(dx * k, dy * k) < 4) return;
      dr.moved = true;
      const ids = sel.includes(dr.id) ? sel : [dr.id];
      const mv = s0.els.filter((e) => ids.includes(e.id));
      // Snap the moving group's edges and centre to the slide's and other things'.
      const g = { x: Math.min(...mv.map((e) => e.x)), y: Math.min(...mv.map((e) => e.y)), x2: Math.max(...mv.map((e) => e.x + e.w)), y2: Math.max(...mv.map((e) => e.y + e.h)) };
      const others = s0.els.filter((e) => !ids.includes(e.id));
      const tx = [0, deck.w / 2, deck.w, ...others.flatMap((e) => [e.x, e.x + e.w / 2, e.x + e.w])], ty = [0, deck.h / 2, deck.h, ...others.flatMap((e) => [e.y, e.y + e.h / 2, e.y + e.h])];
      const snap = (a: number[], ts: number[]) => { let best: [number, number] | null = null; for (const v of a) for (const tt of ts) { const d = tt - v; if (Math.abs(d) < 6 / k && (!best || Math.abs(d) < Math.abs(best[0]))) best = [d, tt]; } return best; };
      const gs: { x?: number; y?: number } = {};
      if (!ev.altKey) {
        const sx = snap([g.x + dx, (g.x + g.x2) / 2 + dx, g.x2 + dx], tx); if (sx) { dx += sx[0]; gs.x = sx[1]; }
        const sy = snap([g.y + dy, (g.y + g.y2) / 2 + dy, g.y2 + dy], ty); if (sy) { dy += sy[0]; gs.y = sy[1]; }
      }
      setGuides(gs);
      const next = { ...dr.from, slides: dr.from.slides.map((s, i) => (i === cur ? { ...s, els: s.els.map((e) => (ids.includes(e.id) ? { ...e, x: Math.round(e.x + dx), y: Math.round(e.y + dy) } : e)) } : s)) };
      dr.last = next; setDeckRaw(next);
      return;
    }
    // Resizing or turning.
    const o = dr.e;
    let { x, y, w, h } = o, rot = o.rot ?? 0;
    if (dr.h === "rot") {
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      rot = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90;
      if (ev.shiftKey) rot = Math.round(rot / 15) * 15; else for (const q of [0, 90, 180, 270, 360, -90]) if (Math.abs(rot - q) < 4) rot = q;
      rot = ((Math.round(rot) % 360) + 360) % 360;
    } else {
      const dx = p.x - dr.x0, dy = p.y - dr.y0, hd = dr.h;
      if (hd.includes("e")) w = o.w + dx;
      if (hd.includes("w")) { w = o.w - dx; x = o.x + dx; }
      if (hd.includes("s")) h = o.h + dy;
      if (hd.startsWith("n")) { h = o.h - dy; y = o.y + dy; }
      const corner = hd.length === 2;
      if (corner && (o.kind === "image") !== ev.shiftKey) {
        const r = o.w / o.h;
        if (w / h > r) w = h * r; else h = w / r;
        if (hd.includes("w")) x = o.x + o.w - w;
        if (hd.startsWith("n")) y = o.y + o.h - h;
      }
      const min = o.shape === "line" ? 4 : 12;
      if (w < min) { if (hd.includes("w")) x -= min - w; w = min; }
      if (h < min) { if (hd.startsWith("n")) y -= min - h; h = min; }
    }
    const ne = { ...o, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), ...(rot ? { rot } : { rot: undefined }) };
    const next = { ...dr.from, slides: dr.from.slides.map((s, i) => (i === cur ? { ...s, els: s.els.map((e) => (e.id === o.id ? ne : e)) } : s)) };
    dr.last = next; setDeckRaw(next);
  };
  const onUp = () => {
    const dr = drag.current;
    drag.current = null;
    setGuides({});
    if (!dr) return;
    if (dr.kind === "box") {
      const x1 = Math.min(dr.x0, dr.x1), y1 = Math.min(dr.y0, dr.y1), x2 = Math.max(dr.x0, dr.x1), y2 = Math.max(dr.y0, dr.y1);
      if (x2 - x1 < 3 && y2 - y1 < 3) return;
      const hit = slide.els.filter((e) => e.x < x2 && e.x + e.w > x1 && e.y < y2 && e.y + e.h > y1).map((e) => e.id);
      setSel(dr.add ? [...new Set([...sel, ...hit])] : hit);
      return;
    }
    if (dr.last) { hist.push(dr.last); persist(dr.last, name); setOut(null); return; }
    // A click on the box that was already chosen starts typing in it.
    if (dr.kind === "move" && !dr.moved && dr.wasSel) { const e = slide.els.find((x) => x.id === dr.id); if (e?.kind === "box") beginEdit(dr.id); }
  };

  // ---------- keys ----------
  const onKey = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (editing) {
      if (e.key === "Escape") { e.preventDefault(); finishEdit(); stage.current?.focus(); return; }
      if (mod && (key === "b" || key === "i" || key === "u")) { e.preventDefault(); mark(key as "b" | "i" | "u"); return; }
      if (e.key === "Tab" && ed.current?.querySelector("li")) { e.preventDefault(); exec(e.shiftKey ? "outdent" : "indent"); }
      return;
    }
    if (e.key === "F5") { e.preventDefault(); presentAt(e.shiftKey ? cur : 0); return; }
    if (mod && key === "z") { e.preventDefault(); undo(e.shiftKey ? 1 : -1); return; }
    if (mod && key === "y") { e.preventDefault(); undo(1); return; }
    if (mod && key === "d") { e.preventDefault(); duplicate(); return; }
    if (mod && key === "a") { e.preventDefault(); setSel(slide.els.map((x) => x.id)); return; }
    if (mod && key === "m") { e.preventDefault(); addSlide("content"); return; }
    if (mod && (key === "b" || key === "i" || key === "u")) { e.preventDefault(); mark(key as "b" | "i" | "u"); return; }
    if (e.key === "Delete" || e.key === "Backspace") { if (sel.length) { e.preventDefault(); remove(); } return; }
    if (e.key === "Escape") { setSel([]); return; }
    if ((e.key === "Enter" || e.key === "F2") && one?.kind === "box") { e.preventDefault(); beginEdit(one.id); return; }
    if (e.key === "PageDown") { e.preventDefault(); goSlide(cur + 1); return; }
    if (e.key === "PageUp") { e.preventDefault(); goSlide(cur - 1); return; }
    // Tab steps through the slide's shapes; past the last one (or before the first, with Shift)
    // it goes on to the rest of the page, as Tab should (it went round and round).
    if (e.key === "Tab" && slide.els.length) {
      const i = slide.els.findIndex((x) => x.id === sel[0]), j = i < 0 ? (e.shiftKey ? slide.els.length - 1 : 0) : i + (e.shiftKey ? -1 : 1);
      if (j < 0 || j >= slide.els.length) { setSel([]); return; }
      e.preventDefault(); setSel([slide.els[j].id]); return;
    }
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key]) {
      e.preventDefault();
      if (!sel.length) { goSlide(cur + (arrows[e.key][0] || arrows[e.key][1])); return; }
      const n = e.shiftKey ? 10 : 1; nudge(arrows[e.key][0] * n, arrows[e.key][1] * n);
    }
  };
  // Copy, cut and paste of shapes (between tabs too), and pasted pictures or text.
  const onCopy = (e: React.ClipboardEvent, cut: boolean) => {
    if (editing || !chosen.length) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", `allkit-slides:${JSON.stringify(chosen)}`);
    if (cut) remove();
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (editing) { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); return; }
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (files.length) { e.preventDefault(); void addPictures(files); return; }
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;
    e.preventDefault();
    if (text.startsWith("allkit-slides:")) {
      try {
        // Any page can put this on the clipboard: each element is checked before it's shown.
        const els = (JSON.parse(text.slice(14)) as unknown[]).map((x) => safeEl(x, clean)).filter((x): x is El => !!x).map((x) => ({ ...x, id: uid(), x: x.x + 16, y: x.y + 16 }));
        withSlide((s) => ({ ...s, els: [...s.els, ...els] })); setSel(els.map((x) => x.id));
      } catch { /* not ours after all */ }
      return;
    }
    const html = text.split(/\r?\n/).map((l) => `<p>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;") || "<br>"}</p>`).join("");
    add({ kind: "box", x: 80, y: 80, w: deck.w - 160, h: Math.min(deck.h - 160, 40 + 32 * text.split("\n").length), html, size: 20 });
  };
  const onDrop = (e: React.DragEvent) => {
    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return;
    e.preventDefault();
    const deckFile = files.find((f) => /\.pptx$/i.test(f.name));
    if (deckFile) { void openFile(deckFile); return; }
    void addPictures(files.filter((f) => f.type.startsWith("image/")));
  };

  // ---------- files ----------
  async function openFile(f?: File | null) {
    if (!f) return;
    setErr(""); setOut(null);
    if (f.type.startsWith("image/")) { await addPictures([f]); return; }
    if (!/\.pptx$/i.test(f.name)) { setErr(t("Open a PowerPoint file (.pptx). For .ppt or .odp, save it as .pptx first.")); return; }
    // Only the file opened last is shown, however long each takes to read.
    const ticket = ++opening.current;
    try {
      const { fromPptx } = await import("@/lib/kit/lib/slides");
      const d = safeDeck(await fromPptx(new Uint8Array(await f.arrayBuffer())), clean);
      if (!d) throw new Error(t("No slides found in that presentation."));
      if (ticket === opening.current) start(d, f.name.replace(/\.[^.]+$/, ""));
    }
    catch (e) {
      // The reader's own message (lib/kit/lib/slides.ts) in the page's language.
      const m = (e as Error).message;
      if (ticket === opening.current) setErr(m === "No slides found in this presentation." ? t("No slides found in this presentation.") : m || t("Couldn't open that presentation."));
    }
  }
  async function saveAs() {
    const d = finishEdit();
    setBusy(true); setErr(""); setOut(null);
    try {
      const io = await import("@/lib/kit/lib/slides"), file = name.trim() || t("Presentation");
      if (save === "pptx") setOut({ files: [{ name: `${file}.pptx`, blob: await io.toPptx(d, file), detail: t("{n|one:# slide|other:# slides}", { n: d.slides.length }) }] });
      else if (save === "pdf") {
        const { inFrame, paint } = await import("@/lib/office/topdf");
        const pdf = await inFrame(io.deckHtml(d, { title: file }), d.w, async (doc) => paint([...doc.querySelectorAll<HTMLElement>(".slide")].map((root) => {
          const r = root.getBoundingClientRect();
          return { root, box: { x: r.left, y: r.top, w: r.width, h: r.height }, size: { w: r.width * 0.75, h: r.height * 0.75 } };
        }), file));
        setOut({ pdf: new Blob([pdf as BlobPart], { type: "application/pdf" }), name: `${file}.pdf` });
      } else setOut({ html: io.deckHtml(d, { title: file, player: true }), name: `${file}.html` });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  // The last deck, or a dropped file.
  useEffect(() => {
    const f = peekHandoff()?.files[0];
    clearHandoff();
    const saved = load();
    void Promise.resolve().then(() => {
      if (saved) { setDeckRaw(saved.deck); hist.reset(saved.deck); setName(saved.name || t("Presentation")); } else hist.reset(deck);
      if (f) void openFile(f);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The slide fills the width it has.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWrapSz({ w: el.clientWidth || 720, h: el.clientHeight || 405 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Typing is kept even if the tab is closed mid-sentence.
  useEffect(() => {
    const keep = () => { if (editing) { try { localStorage.setItem(KEY, JSON.stringify({ deck: liveDeck(), name })); } catch { /* full */ } } };
    addEventListener("pagehide", keep);
    return () => removeEventListener("pagehide", keep);
  });

  // ---------- presenting ----------
  // Full screen is asked for in the click itself: Safari refuses it a moment later (from the
  // effect, after the show is drawn), and older Safari knows only the webkit names.
  type FsDoc = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
  type FsEl = HTMLElement & { webkitRequestFullscreen?: () => void };
  const fsNow = () => document.fullscreenElement ?? (document as FsDoc).webkitFullscreenElement ?? null;
  const backTo = useRef<HTMLElement | null>(null);
  const presentAt = (i: number) => {
    finishEdit(); setBlack(false); setPresent(i);
    backTo.current = document.activeElement as HTMLElement | null;
    const root = document.documentElement as FsEl;
    try { if (root.requestFullscreen) root.requestFullscreen().catch(() => {}); else root.webkitRequestFullscreen?.(); } catch { /* not allowed: the show fills the window */ }
  };
  useEffect(() => {
    if (present === null) return;
    const el = show.current;
    el?.focus();
    const fit = () => setScreen({ w: innerWidth, h: innerHeight });
    fit();
    addEventListener("resize", fit);
    let wasFull = !!fsNow();
    const onFs = () => { if (fsNow()) wasFull = true; else if (wasFull) setPresent(null); };
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
    const back = backTo.current, slideEl = stage.current;
    return () => {
      removeEventListener("resize", fit); document.removeEventListener("fullscreenchange", onFs); document.removeEventListener("webkitfullscreenchange", onFs);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); else if ((document as FsDoc).webkitFullscreenElement) (document as FsDoc).webkitExitFullscreen?.();
      // Back to where the show was started from (the Present button, or the slide).
      if (back?.isConnected) back.focus({ preventScroll: true }); else slideEl?.focus({ preventScroll: true });
    };
  }, [present === null]); // eslint-disable-line react-hooks/exhaustive-deps
  const step = (by: number) => setPresent((p) => (p === null ? p : Math.max(0, Math.min(deck.slides.length - 1, p + by))));
  const onShowKey = (e: React.KeyboardEvent) => {
    if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n"].includes(e.key)) { e.preventDefault(); setBlack(false); step(1); }
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p"].includes(e.key)) { e.preventDefault(); setBlack(false); step(-1); }
    else if (e.key === "Home") setPresent(0);
    else if (e.key === "End") setPresent(deck.slides.length - 1);
    else if (e.key === "b" || e.key === "." || e.key === "w") setBlack((v) => !v);
    else if (e.key === "Escape") setPresent(null);
  };
  const swipe = useRef<number | null>(null);

  // ---------- what's drawn ----------
  const thumbs = useMemo(() => deck.slides.map((s) => <SlideView key={s.id} deck={deck} slide={s} />), [deck]);
  const fontNow = one?.font ?? (one?.ph === "title" ? th.head : th.body);
  const sizeNow = one?.size ?? 18;
  const sep = (key: string) => <span key={key} className="mx-1 h-5 w-px shrink-0 bg-[var(--line)]" aria-hidden="true" />;
  const marksOn = (m: "b" | "i" | "u") => !editing && boxes.length > 0 && boxes.every((e) => hasMark(e.html ?? "", m));
  const kShow = Math.min(screen.w / deck.w, screen.h / deck.h);

  return (
    <div ref={root} className="ed slides" data-phone={phone || undefined}>
      <style>{fontFaces(fontBase())}</style>
      <div className="ed-head">
        <input aria-label={t("Presentation name")} className="field ed-name h-9 font-semibold" value={name} onChange={(e) => { setName(e.target.value); persist(deck, e.target.value); }} />
        <span className="ed-kept ed-hide-phone" aria-live="polite">{kept === "yes" ? t("Kept in this browser") : kept === "full" ? t("Too big to keep here: save it to your device") : ""}</span>
        <span className="ed-grow" />
        <button type="button" className="btn h-9 px-3" aria-label={t("New")} aria-pressed={panel === "new"} onClick={() => setPanel(panel === "new" ? "" : "new")}><FilePlus2 size={16} /><span className="ed-hide-phone">{t("New")}</span></button>
        <label className="btn h-9 cursor-pointer px-3" title={t("Open")}><FileUp size={16} /><span className="ed-hide-phone">{t("Open")}</span><input type="file" className="sr-only" accept=".pptx,image/*" aria-label={t("Open a presentation")} onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
        <button type="button" className="btn h-9 px-3" onClick={() => presentAt(cur)} aria-label={t("Present")} title={t("Present from this slide (F5: from the start)")}><Play size={16} /><span className="ed-hide-phone">{t("Present")}</span></button>
        <select aria-label={t("Save as")} title={t("Save as")} className="field h-9 w-28 px-2 py-0 text-[13px] md:w-44" value={save} onChange={(e) => setSave(e.target.value)}><option value="pptx">PowerPoint (.pptx)</option><option value="pdf">PDF</option><option value="html">{t("Web page that presents")}</option></select>
        <button type="button" className="btn btn-primary h-9 px-3" aria-label={t("Save")} onClick={saveAs} disabled={busy}><Download size={16} /><span className="ed-hide-phone">{busy ? t("Saving…") : t("Save")}</span></button>
      </div>
      <div className="ed-bar" data-wrap role="toolbar" aria-label={t("Slide tools")}>
        <Tb on={false} label={t("Undo")} run={() => undo(-1)} hint="Ctrl+Z"><Undo2 size={15} /></Tb><Tb on={false} label={t("Redo")} run={() => undo(1)} hint="Ctrl+Y"><Redo2 size={15} /></Tb>{sep("s0")}
        <select aria-label={t("New slide")} title={t("New slide (Ctrl+M)")} className="field h-8 w-32 shrink-0 px-2 py-0 text-[13px]" value="" onChange={(e) => { if (e.target.value) addSlide(e.target.value as Layout); }}>
          <option value="">{t("+ New slide")}</option>{LAYOUTS.map(([key, l]) => <option key={key} value={key}>{named(t, LAYOUT_NAMES, key, l)}</option>)}
        </select>
        <Tb on={false} label={t("Text box")} run={addText}><Type size={15} /></Tb>
        <select aria-label={t("Shape")} title={t("Shape")} className="field h-8 w-28 shrink-0 px-2 py-0 text-[13px]" value="" onChange={(e) => { if (e.target.value) addShape(e.target.value as Shape); }}>
          <option value="">{t("Shape")}</option>{SHAPES.map(([key, l]) => <option key={key} value={key}>{named(t, SHAPE_NAMES, key, l)}</option>)}
        </select>
        <Tb on={false} label={t("Picture")} run={() => pic.current?.click()}><ImagePlus size={15} /></Tb>
        <input ref={pic} type="file" accept="image/*" multiple className="sr-only" aria-label={t("Add pictures")} tabIndex={-1} onChange={(e) => { void addPictures(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        <Tb on={false} label={t("Table")} run={() => addTable()}><Table size={15} /></Tb>{sep("s1")}
        <select aria-label={t("Font")} title={t("Font")} className="field h-8 w-32 shrink-0 px-2 py-0 text-[13px]" value={fontNow} disabled={!boxes.length} onChange={(e) => boxStyle({ font: e.target.value }, "font-family")}>{FONTS.map((f) => <option key={f} value={f}>{f}</option>)}</select>
        <select aria-label={t("Text size")} title={t("Text size")} className="field h-8 w-16 shrink-0 px-2 py-0 text-[13px]" value={sizeNow} disabled={!boxes.length} onChange={(e) => boxStyle({ size: +e.target.value }, "font-size")}>{[...new Set([...SIZES, sizeNow])].sort((a, b) => a - b).map((s) => <option key={s} value={s}>{s}</option>)}</select>
        <Tb on={marksOn("b")} label={t("Bold")} run={() => mark("b")} hint="Ctrl+B"><Bold size={15} /></Tb><Tb on={marksOn("i")} label={t("Italic")} run={() => mark("i")} hint="Ctrl+I"><Italic size={15} /></Tb><Tb on={marksOn("u")} label={t("Underline")} run={() => mark("u")} hint="Ctrl+U"><Underline size={15} /></Tb>
        <label className="icon-btn relative h-8 w-8 shrink-0 cursor-pointer" title={t("Text colour")} onMouseDown={(e) => { if (editing) e.preventDefault(); }}>
          <span className="text-[13px] font-bold" style={{ borderBottom: `3px solid ${one?.color ?? th.fg}` }}>A</span>
          <input type="color" aria-label={t("Text colour")} className="sr-only" value={one?.color ?? (one?.ph === "title" ? th.title : th.fg)} onChange={(e) => color(e.target.value)} />
        </label>
        <Tb on={one?.align === "left" || (!!one && !one.align)} label={t("Align left")} run={() => boxStyle({ align: "left" }, "text-align")}><AlignLeft size={15} /></Tb>
        <Tb on={one?.align === "center"} label={t("Centre")} run={() => boxStyle({ align: "center" }, "text-align")}><AlignCenter size={15} /></Tb>
        <Tb on={one?.align === "right"} label={t("Align right")} run={() => boxStyle({ align: "right" }, "text-align")}><AlignRight size={15} /></Tb>
        <select aria-label={t("Text position")} title={t("Text position in the box")} className="field h-8 w-24 shrink-0 px-2 py-0 text-[13px]" value={one?.valign ?? "top"} disabled={!boxes.length} onChange={(e) => boxStyle({ valign: e.target.value as El["valign"] })}><option value="top">{t("Top")}</option><option value="middle">{t("Middle")}</option><option value="bottom">{t("Bottom")}</option></select>
        <Tb on={!!one?.html?.includes("<li")} label={t("Bullets")} run={bullets}><List size={15} /></Tb>
        {sep("s2")}
        <label className="icon-btn relative h-8 w-8 shrink-0 cursor-pointer" title={t("Fill colour")}>
          <span className="h-4 w-4 rounded-[4px] border border-line" style={{ background: one?.fill ?? "transparent" }} />
          <input type="color" aria-label={t("Fill colour")} className="sr-only" value={one?.fill ?? th.accent} onChange={(e) => { finishEdit(); updEls((x) => (x.kind === "box" ? { ...x, fill: e.target.value, shape: x.shape ?? "rect" } : x)); }} />
        </label>
        <label className="icon-btn relative h-8 w-8 shrink-0 cursor-pointer" title={t("Outline colour")}>
          <span className="h-4 w-4 rounded-[4px]" style={{ border: `3px solid ${one?.line ?? "var(--line)"}` }} />
          <input type="color" aria-label={t("Outline colour")} className="sr-only" value={one?.line ?? th.fg} onChange={(e) => { finishEdit(); updEls((x) => (x.kind === "box" ? { ...x, line: e.target.value, shape: x.shape ?? "rect" } : x)); }} />
        </label>
        <select aria-label={t("Fill and outline")} title={t("Fill and outline")} className="field h-8 w-28 shrink-0 px-2 py-0 text-[13px]" value="" disabled={!boxes.length} onChange={(e) => {
          const v = e.target.value; finishEdit();
          updEls((x) => (v === "nofill" ? { ...x, fill: undefined } : v === "noline" ? { ...x, line: undefined } : v === "thin" ? { ...x, lineW: 1 } : v === "thick" ? { ...x, lineW: 4 } : { ...x, lineW: 2 }));
        }}><option value="">{t("Fill & line")}</option><option value="nofill">{t("No fill")}</option><option value="noline">{t("No outline")}</option><option value="thin">{t("Thin line")}</option><option value="mid">{t("Medium line")}</option><option value="thick">{t("Thick line")}</option></select>
        {sep("s3")}
        <select aria-label={t("Arrange")} title={t("Arrange")} className="field h-8 w-28 shrink-0 px-2 py-0 text-[13px]" value="" disabled={!sel.length} onChange={(e) => { const v = e.target.value; if (["front", "forward", "backward", "back"].includes(v)) order(v); else if (v) alignTo(v); }}>
          <option value="">{t("Arrange")}</option><option value="front">{t("Bring to front")}</option><option value="forward">{t("Bring forward")}</option><option value="backward">{t("Send backward")}</option><option value="back">{t("Send to back")}</option>
          <option value="left">{t("Align left")}</option><option value="center">{t("Align centre")}</option><option value="right">{t("Align right")}</option><option value="top">{t("Align top")}</option><option value="middle">{t("Align middle")}</option><option value="bottom">{t("Align bottom")}</option>
        </select>
        <Tb on={false} label={t("Duplicate")} run={duplicate} hint="Ctrl+D"><Copy size={15} /></Tb><Tb on={false} label={t("Delete")} run={remove} hint="Delete"><Trash2 size={15} /></Tb>{sep("s4")}
        <select aria-label={t("Theme")} title={t("Theme")} className="field h-8 w-28 shrink-0 px-2 py-0 text-[13px]" value={deck.theme} onChange={(e) => { const d = finishEdit(); commit({ ...d, theme: e.target.value }); }}>{THEMES.map((x) => <option key={x.id} value={x.id}>{named(t, THEME_NAMES, x.id, x.name)}</option>)}</select>
        <label className="icon-btn relative h-8 w-8 shrink-0 cursor-pointer" title={t("Slide background")}>
          <span className="h-4 w-4 rounded-full border border-line" style={{ background: slide.bg ?? th.bg }} />
          <input type="color" aria-label={t("Slide background")} className="sr-only" value={slide.bg ?? th.bg} onChange={(e) => { const d = finishEdit(); withSlide((s) => ({ ...s, bg: e.target.value }), d); }} />
        </label>
        <select aria-label={t("Slide size")} title={t("Slide size")} className="field h-8 w-20 shrink-0 px-2 py-0 text-[13px]" value={deck.h / deck.w < 0.6 ? "16:9" : "4:3"} onChange={(e) => {
          const d = finishEdit(), h = e.target.value === "16:9" ? 540 : 720, r = h / d.h;
          commit({ ...d, h, slides: d.slides.map((s) => ({ ...s, els: s.els.map((x) => ({ ...x, y: Math.round(x.y * r), h: x.kind === "image" ? x.h : Math.round(x.h * r) })) })) });
        }}><option value="16:9">16:9</option><option value="4:3">4:3</option></select>
      </div>

      <div className="ed-main">
        <div className="ed-scroll order-2 flex min-w-0 flex-none gap-2 pb-1 max-md:overflow-y-hidden md:order-1 md:w-[156px] md:flex-col md:overflow-x-hidden">
          {/* The list holds only the slides; its box is "contents" so they stay
              items of the scrolling row, and the slide buttons sit beside it. */}
          <div role="list" aria-label={t("Slides")} className="contents">
          {deck.slides.map((s, i) => (
            <div key={s.id} role="listitem" className="flex shrink-0 items-start gap-1.5">
              <span className="tabular w-4 pt-1 text-right text-[11px] text-muted">{i + 1}</span>
              <button type="button" aria-label={t("Slide {n}", { n: i + 1 })} aria-current={i === cur ? "true" : undefined} draggable
                onDragStart={(e) => e.dataTransfer.setData("text/x-slide", String(i))} onDragOver={(e) => { if (e.dataTransfer.types.includes("text/x-slide")) e.preventDefault(); }}
                onDrop={(e) => { const from = Number(e.dataTransfer.getData("text/x-slide")); if (!Number.isNaN(from)) { e.preventDefault(); moveSlide(from, i); } }}
                onClick={() => goSlide(i)}
                className={`sl-thumb relative overflow-hidden rounded-[6px] border-2 ${i === cur ? "border-[var(--accent)]" : "border-line"}`} style={{ width: 128, height: (128 * deck.h) / deck.w }}>
                <div style={{ transform: `scale(${128 / deck.w})`, transformOrigin: "0 0" }}>{thumbs[i]}</div>
              </button>
            </div>
          ))}
          </div>
          <div className="flex shrink-0 items-center gap-1 lg:pl-5">
            <button type="button" className="icon-btn h-8 w-8" aria-label={t("Add slide")} title={t("Add slide")} onClick={() => addSlide(deck.slides.length ? "content" : "title")}><Plus size={15} /></button>
            <button type="button" className="icon-btn h-8 w-8" aria-label={t("Duplicate slide")} title={t("Duplicate slide")} onClick={dupSlide}><Copy size={14} /></button>
            <button type="button" className="icon-btn h-8 w-8" aria-label={t("Move slide up")} title={t("Move slide up")} disabled={cur === 0} onClick={() => moveSlide(cur, cur - 1)}><ChevronUp size={15} /></button>
            <button type="button" className="icon-btn h-8 w-8" aria-label={t("Move slide down")} title={t("Move slide down")} disabled={cur >= deck.slides.length - 1} onClick={() => moveSlide(cur, cur + 1)}><ChevronDown size={15} /></button>
            <button type="button" className="icon-btn h-8 w-8" aria-label={t("Delete slide")} title={t("Delete slide")} onClick={delSlide}><Trash2 size={14} /></button>
          </div>
        </div>

        <div className="ed-work order-1 flex flex-col gap-2 md:order-2">
          <div ref={wrap} className="relative grid min-h-0 flex-1 place-items-center overflow-hidden">
            <div ref={stage} tabIndex={0} role="application" aria-label={t("Slide {n} of {total}", { n: cur + 1, total: deck.slides.length })} aria-roledescription={t("slide editor")}
              className="sl-stage relative overflow-hidden rounded-[8px] shadow-[0_0_0_1px_var(--line)] outline-none" style={{ width: deck.w * k, height: deck.h * k }}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}
              onCopy={(e) => onCopy(e, false)} onCut={(e) => onCopy(e, true)} onPaste={onPaste} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}
              onBlur={(e) => { if (editing && ed.current && !ed.current.contains(e.relatedTarget as Node) && !stage.current?.contains(e.relatedTarget as Node)) finishEdit(); }}>
              <div style={{ transform: `scale(${k})`, transformOrigin: "0 0", width: deck.w, height: deck.h }}>
                <SlideView deck={deck} slide={slide} live editing={editing} edRef={ed} />
              </div>
              {chosen.map((e) => (
                <div key={e.id} className="sl-sel" style={{ left: e.x * k, top: e.y * k, width: e.w * k, height: e.h * k, transform: e.rot ? `rotate(${e.rot}deg)` : undefined }}>
                  {one && !editing && <>
                    {HANDLES.map((h) => <span key={h} data-handle={h} className={`sl-h sl-h-${h}`} />)}
                    <span data-handle="rot" className="sl-h sl-h-rot" title={t("Turn (Shift: 15° steps)")} />
                  </>}
                </div>
              ))}
              {guides.x !== undefined && <div className="sl-guide" style={{ left: guides.x * k, top: 0, width: 1, height: "100%" }} />}
              {guides.y !== undefined && <div className="sl-guide" style={{ top: guides.y * k, left: 0, height: 1, width: "100%" }} />}
              {guides.box && <div className="sl-marquee" style={{ left: guides.box.x * k, top: guides.box.y * k, width: guides.box.w * k, height: guides.box.h * k }} />}
            </div>
          </div>
          <textarea aria-label={t("Speaker notes")} placeholder={t("Speaker notes")} rows={2} className="field h-14 flex-none resize-none text-[14px]" value={slide.notes ?? ""}
            onChange={(e) => { const v = e.target.value; setDeckRaw((d) => { const n = { ...d, slides: d.slides.map((s, i) => (i === cur ? { ...s, notes: v } : s)) }; persist(n, name); return n; }); }}
            onBlur={keepNotes} />
          {editing && inTbl && <div className="absolute left-2 top-2 z-20 flex items-center gap-1 rounded-[12px] border border-line bg-[var(--surface)] p-1 shadow-[var(--shadow-lift)]"><TableTools run={tableOp} /></div>}
          {panel === "new" && (
            <Pop title={t("Start from")} onClose={() => setPanel("")}>
              <div className="grid gap-2">
                {TEMPLATES.map(([key, n, make]) => <button key={key} type="button" className="btn h-9 justify-start" onClick={() => { start(make(), key === "blank" ? t("Presentation") : named(t, TEMPLATE_NAMES, key, n)); setPanel(""); }}>{named(t, TEMPLATE_NAMES, key, n)}</button>)}
              </div>
            </Pop>
          )}
          <Saved out={out} err={err} busy={busy} tool={tool} onClose={() => { setOut(null); setErr(""); }} />
        </div>
      </div>

      {present !== null && (
        <div ref={show} tabIndex={-1} role="dialog" aria-label={t("Presenting slide {n} of {total}", { n: present + 1, total: deck.slides.length })} className="sl-show fixed inset-0 z-[200] bg-black outline-none" onKeyDown={onShowKey}
          onClick={(e) => { setBlack(false); step(e.clientX < innerWidth / 3 ? -1 : 1); }}
          onTouchStart={(e) => { swipe.current = e.touches[0].clientX; }} onTouchEnd={(e) => { if (swipe.current === null) return; const dx = e.changedTouches[0].clientX - swipe.current; swipe.current = null; if (Math.abs(dx) > 40) { e.preventDefault(); step(dx < 0 ? 1 : -1); } }}>
          {!black && (
            <div key={present} className="sl-fade absolute" style={{ left: (screen.w - deck.w * kShow) / 2, top: (screen.h - deck.h * kShow) / 2, transform: `scale(${kShow})`, transformOrigin: "0 0" }}>
              <SlideView deck={deck} slide={deck.slides[present]} />
            </div>
          )}
          <span className="tabular absolute bottom-2 right-14 text-[12px] text-white/50">{present + 1} / {deck.slides.length}</span>
          <button type="button" aria-label={t("Stop presenting")} className="absolute right-2 top-2 grid h-10 w-10 place-items-center rounded-full text-white/60 hover:text-white" onClick={(e) => { e.stopPropagation(); setPresent(null); }}><X size={20} /></button>
        </div>
      )}
    </div>
  );
}
