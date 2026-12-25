"use client";

import { useMemo, useRef, useState } from "react";
import { haptic } from "@/lib/device";
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDownUp, ArrowUpDown, Check, Copy, FilePlus2, Layers, ListOrdered, RectangleHorizontal, RectangleVertical, RotateCcw, RotateCw, Shuffle, Trash2, Undo2 } from "lucide-react";
import { PdfThumb } from "../PdfThumb";
import { SheetPreview } from "./SheetPreview";
import { useI18n } from "../I18n";
import { parseRanges } from "@/lib/pdf/common";
import { byOrientation, interleave, rangeKeys, reverse, sortByOriginal } from "@/lib/pageplan";
import { numberRuns, orderPlan, printedNumbers } from "@/lib/pdf/pageorder";
import type { ToolId } from "@/lib/tools";

export type PageItem = { key: string; file: number; page: number; rotate: number; blank?: boolean };

const FILE_TINTS = ["#cf4a24", "#3d6b8f", "#5a8a5c", "#b08a2e", "#7a5c8f", "#3f8a86", "#8f5a4a"];

function PageCard({
  item, files, index, mode, turn, selected, onToggle, onRotate, onDelete, onDuplicate, onBlank, multiFile, printed,
}: {
  item: PageItem; files: File[]; index: number; mode: ToolId; turn: number; selected: boolean; multiFile: boolean;
  // The page number this page prints, once "Put in printed order" has read it; `dup`: another page prints it too.
  printed?: { n: number | null; dup: boolean };
  onToggle: (shift: boolean) => void; onRotate: (d: number) => void; onDelete: () => void; onDuplicate: () => void; onBlank: () => void;
}) {
  const { t } = useI18n();
  const sortable = mode === "organize";
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.key, disabled: !sortable });
  const selectable = mode === "extract" || mode === "remove";
  const marked = selectable && selected;
  const tint = FILE_TINTS[item.file % FILE_TINTS.length];
  const rotate = (item.rotate + turn) % 360;
  // A draggable card drags from anywhere, and its thumbnail is the sortable
  // button for the keyboard, so the rotate and delete buttons aren't inside one.
  const drag = sortable ? listeners : {};
  // Rotate and Remove pages: a page swiped sideways turns that way, or is
  // thrown out (swiped again, it comes back). It follows the finger meanwhile.
  const swipes = mode === "rotate" || mode === "remove";
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const swiped = useRef(false);
  const [dx, setDx] = useState(0);
  const onSwipeDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!swipes || !e.isPrimary || e.button !== 0) return;
    swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    swiped.current = false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onSwipeMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    const x = e.clientX - s.x, y = e.clientY - s.y;
    if (Math.abs(x) > 8 && Math.abs(x) > Math.abs(y)) {
      setDx(x);
    }
  };
  const onSwipeUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId) return;
    swipe.current = null;
    const x = e.clientX - s.x, y = e.clientY - s.y;
    setDx(0);
    swiped.current = Math.hypot(x, y) > 8;
    if (Math.abs(x) < 48 || Math.abs(x) < Math.abs(y) * 1.5) return;
    haptic();
    if (mode === "rotate") onRotate(x > 0 ? 90 : -90);
    else onToggle(false);
  };
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 10 : undefined }}
      className={`group relative flex flex-col items-center rounded-xl p-2 ${sortable ? "cursor-grab touch-manipulation active:cursor-grabbing" : ""} ${swipes ? "touch-pan-y" : ""}`}
      {...drag}
    >
      <button
        type="button"
        ref={sortable ? setActivatorNodeRef : undefined}
        {...(sortable ? attributes : {})}
        onPointerDown={swipes ? onSwipeDown : undefined}
        onPointerMove={swipes ? onSwipeMove : undefined}
        onPointerUp={swipes ? onSwipeUp : undefined}
        onPointerCancel={swipes ? () => { swipe.current = null; setDx(0); } : undefined}
        // A native image drag cancels pointer events before a swipe can finish.
        onDragStart={swipes ? (event) => event.preventDefault() : undefined}
        onClick={selectable ? (e) => { const ignore = swiped.current && e.detail > 0; swiped.current = false; if (!ignore) onToggle(e.shiftKey); } : undefined}
        data-swiping={dx ? "" : undefined}
        style={dx ? { translate: `${dx}px 0`, rotate: `${mode === "rotate" ? dx / 6 : dx / 30}deg`, opacity: mode === "remove" ? Math.max(0.35, 1 - Math.abs(dx) / 260) : 1 } : undefined}
        tabIndex={selectable || sortable ? 0 : -1}
        aria-pressed={selectable ? selected : undefined}
        aria-label={t("ws.page", { n: index + 1 })}
        className={`page-swipe relative grid h-[180px] w-[136px] place-items-center rounded-lg ${selectable ? "cursor-pointer" : "cursor-[inherit]"} ${marked ? (mode === "remove" ? "shadow-[0_0_0_3px_var(--danger)]" : "shadow-[0_0_0_3px_var(--accent)]") : "hover:shadow-[0_0_0_2px_var(--line-strong)]"} ${isDragging ? "shadow-card" : ""}`}
      >
        {item.blank ? (
          <div className="h-[170px] w-[120px] bg-white shadow-[0_0_0_1px_var(--line)]" style={{ transform: `rotate(${rotate}deg)` }} />
        ) : (
          <PdfThumb file={files[item.file]} page={item.page} width={120} rotate={rotate} />
        )}
        {marked && mode === "remove" && <span className="absolute inset-0 rounded-lg bg-[color-mix(in_oklab,var(--danger)_18%,transparent)]" />}
        {marked && (
          <span className={`absolute end-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full text-white ${mode === "remove" ? "bg-danger" : "bg-accent"}`}>
            {mode === "remove" ? <Trash2 size={13} /> : <Check size={14} strokeWidth={3} />}
          </span>
        )}
      </button>
      <p className="tabular mt-1.5 flex items-center gap-1.5 text-[12px] text-muted">
        {multiFile && <span className="h-2 w-2 rounded-full" style={{ background: tint }} />}
        {index + 1}
        {printed?.n != null && (
          <span title={t("ws.printedChip", { n: printed.n })} className={`rounded-full border px-1.5 text-[12px] leading-[16px] ${printed.dup ? "border-danger text-danger" : "border-line"}`}>{printed.n}</span>
        )}
      </p>
      {(mode === "rotate" || mode === "organize") && (
        // Organize wraps its five actions inside the card even on desktop. An
        // invisible toolbar must not intercept clicks on its neighbouring card.
        <div
          className={`absolute left-1/2 flex -translate-x-1/2 justify-center gap-0.5 border border-line bg-surface p-1 shadow-card transition-opacity
            sm:pointer-events-none sm:opacity-0 sm:group-hover:pointer-events-auto sm:group-hover:opacity-100 sm:focus-within:pointer-events-auto sm:focus-within:opacity-100
            max-sm:static max-sm:mt-1.5 max-sm:grid max-sm:w-full max-sm:translate-x-0 max-sm:justify-items-center max-sm:rounded-xl max-sm:p-0.5 max-sm:shadow-none
            ${mode === "organize" ? "top-[103px] w-[126px] flex-wrap rounded-xl max-sm:grid-cols-3" : "top-[134px] rounded-full max-sm:grid-cols-2"}`}
          // The toolbar is separate from the thumbnail's drag and swipe gestures.
          onPointerDown={sortable ? (e) => e.stopPropagation() : undefined}
        >
          <button className="icon-btn h-8 w-8" aria-label={t("ws.rotateLeft")} title={t("ws.rotateLeft")} onClick={() => onRotate(-90)}><RotateCcw size={15} /></button>
          <button className="icon-btn h-8 w-8" aria-label={t("ws.rotateRight")} title={t("ws.rotateRight")} onClick={() => onRotate(90)}><RotateCw size={15} /></button>
          {mode === "organize" && (
            <>
              <button className="icon-btn h-8 w-8" aria-label={t("ws.duplicate")} title={t("ws.duplicate")} onClick={onDuplicate}><Copy size={15} /></button>
              <button className="icon-btn h-8 w-8" aria-label={t("ws.insertBlank")} title={t("ws.insertBlank")} onClick={onBlank}><FilePlus2 size={15} /></button>
              <button className="icon-btn h-8 w-8 hover:text-danger" aria-label={t("ws.delete")} title={t("ws.delete")} onClick={onDelete}><Trash2 size={15} /></button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

// `turn` is added to every page on top of its own rotation (Rotate's "Rotate all by").
// `original` is the board as the files first listed it, which Reset goes back to.
export function PageBoard({
  mode, files, pages, setPages, selected, setSelected, toolbar, turn = 0, original, rangeReady,
}: {
  rangeReady: boolean; mode: ToolId; files: File[]; pages: PageItem[]; setPages: React.Dispatch<React.SetStateAction<PageItem[]>>; turn?: number;
  selected: Set<string>; setSelected: React.Dispatch<React.SetStateAction<Set<string>>>; toolbar?: React.ReactNode; original?: PageItem[];
}) {
  const { t } = useI18n();
  const [range, setRange] = useState("");
  // "Put in printed order": the numbers read, and what it found, in words.
  const [printed, setPrinted] = useState<Map<string, { n: number | null; dup: boolean }>>(new Map());
  const [printedNote, setPrintedNote] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [sheetsOpen, setSheetsOpen] = useState(false);
  // The page last clicked without Shift: a Shift-click selects from there.
  const anchor = useRef<string | undefined>(undefined);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = useMemo(() => pages.map((p) => p.key), [pages]);
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = String(e.active.id), to = String(e.over.id);
    setPages((list) => arrayMove(list, list.findIndex((p) => p.key === from), list.findIndex((p) => p.key === to)));
  };
  const selectable = mode === "extract" || mode === "remove";
  const update = (key: string, fn: (p: PageItem) => PageItem) => setPages((list) => list.map((p) => (p.key === key ? fn(p) : p)));
  const insertAfter = (key: string, item: PageItem) =>
    setPages((list) => {
      const i = list.findIndex((p) => p.key === key);
      return [...list.slice(0, i + 1), item, ...list.slice(i + 1)];
    });
  const applyRange = (value: string) => {
    setRange(value);
    const picked = new Set(parseRanges(value, pages.length).flat().map((i) => pages[i].key));
    setSelected(picked);
  };
  const toggle = (key: string, shift: boolean) => {
    const span = shift ? rangeKeys(ids, anchor.current, key) : [];
    if (span.length > 1) {
      setSelected((cur) => new Set([...cur, ...span]));
      return;
    }
    anchor.current = key;
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const turnBy = (d: number, keys?: Set<string>) =>
    setPages((list) => list.map((p) => (!keys || keys.has(p.key) ? { ...p, rotate: (p.rotate + d + 360) % 360 } : p)));
  const turnShaped = async (want: "portrait" | "landscape") => {
    const { pageSizes } = await import("@/lib/pdf/thumbs");
    const sizes = await Promise.all(files.map((f) => pageSizes(f).catch(() => [])));
    turnBy(90, new Set(byOrientation(pages, sizes, want)));
  };
  const putInOrder = async () => {
    if (reading) return;
    setReading(true);
    setPrintedNote([]);
    const snapshot = pages;
    try {
      const { readPrinted } = await import("@/lib/pdf/printed");
      const real = snapshot.map((p, i) => (p.blank ? -1 : i)).filter((i) => i >= 0);
      const read = await readPrinted(files, real.map((i) => ({ file: snapshot[i].file, page: snapshot[i].page })), (n, total) => setPrintedNote([t("ws.printedReading", { n, total })]));
      const readings = snapshot.map(() => ({ lines: [] as { text: string; top: number; bottom: number }[], turn: 0 }));
      real.forEach((i, k) => { readings[i] = { lines: read[k].lines, turn: read[k].turn ?? 0 }; });
      const { numbers } = printedNumbers(readings);
      if (numbers.every((v) => v === null)) {
        setPrintedNote([t("ws.printedNone")]);
        return;
      }
      const plan = orderPlan(numbers);
      const turns = new Map(snapshot.map((p, i) => [p.key, readings[i].turn] as const).filter(([, d]) => d));
      const order = plan.order.map((i) => snapshot[i].key);
      const dupes = new Set(plan.duplicates.flatMap((d) => d.pages));
      setPages((cur) => {
        const byKey = new Map(cur.map((p) => [p.key, p]));
        const placed = new Set(order);
        return [...order.filter((k) => byKey.has(k)).map((k) => byKey.get(k)!), ...cur.filter((p) => !placed.has(p.key))]
          .map((p) => (turns.has(p.key) ? { ...p, rotate: (p.rotate + turns.get(p.key)!) % 360 } : p));
      });
      setPrinted(new Map(snapshot.map((p, i) => [p.key, { n: numbers[i], dup: dupes.has(i) }] as const)));
      setPrintedNote([
        plan.changed ? t("ws.printedDone") : t("ws.printedInOrder"),
        ...(plan.missing.length ? [t("ws.printedMissing", { list: numberRuns(plan.missing) })] : []),
        ...(plan.duplicates.length ? [t("ws.printedDupes", { list: numberRuns(plan.duplicates.map((d) => d.n)) })] : []),
        ...(turns.size ? [t("ws.printedTurned", { n: turns.size })] : []),
        ...(plan.unread.length ? [t("ws.printedUnread", { n: plan.unread.length })] : []),
      ]);
    } catch {
      setPrintedNote([t("ws.printedNone")]);
    } finally {
      setReading(false);
    }
  };
  const hint = mode === "remove" ? `${t("ws.pickPagesRemove")} ${t("ws.swipeRemove")}` : mode === "rotate" ? `${t("ws.pickPagesRotate")} ${t("ws.swipeRotate")}` : mode === "organize" ? t("ws.dragToReorder") : t("ws.pickPages");

  return (
    <div className="relative">
      <div className="mb-3 flex items-center gap-2 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:pb-1 max-sm:[&>*]:shrink-0 max-sm:[&_.btn]:min-h-11 max-sm:[&_.btn]:whitespace-nowrap sm:flex-wrap">
        {toolbar}
        {selectable && (
          <>
            <input
              className="field h-9 w-40 text-[14px]"
              placeholder="1-3, 7"
              disabled={!rangeReady}
              aria-label={t("opt.pageRange")}
              value={range}
              onChange={(e) => applyRange(e.target.value)}
            />
            <button className="btn btn-quiet btn-sm" onClick={() => { setSelected(new Set(ids)); setRange(""); }}>{t("ws.selectAll")}</button>
            <button className="btn btn-quiet btn-sm" data-select="odd" onClick={() => { setSelected(new Set(ids.filter((_, i) => i % 2 === 0))); setRange(""); }}>{t("ws.selectOdd")}</button>
            <button className="btn btn-quiet btn-sm" data-select="even" onClick={() => { setSelected(new Set(ids.filter((_, i) => i % 2 === 1))); setRange(""); }}>{t("ws.selectEven")}</button>
            <button className="btn btn-quiet btn-sm" onClick={() => { setSelected((cur) => new Set(ids.filter((k) => !cur.has(k)))); setRange(""); }}>{t("ws.invert")}</button>
            <button className="btn btn-quiet btn-sm" onClick={() => { setSelected(new Set()); setRange(""); }}>{t("ws.selectNone")}</button>
            <span className="tabular text-[14px] text-muted">{t("ws.selected", { n: selected.size })}</span>
          </>
        )}
        {(mode === "rotate" || mode === "organize") && (
          <>
            <button className="btn btn-quiet btn-sm" onClick={() => turnBy(270)}>
              <RotateCcw size={16} /> {t("ws.rotateLeft")}
            </button>
            <button className="btn btn-quiet btn-sm" onClick={() => turnBy(90)}>
              <RotateCw size={16} /> {t("ws.rotateRight")}
            </button>
          </>
        )}
        {mode === "rotate" && (
          <>
            <button className="btn btn-quiet btn-sm" onClick={() => void turnShaped("portrait")}>
              <RectangleVertical size={16} /> {t("ws.rotatePortrait")}
            </button>
            <button className="btn btn-quiet btn-sm" onClick={() => void turnShaped("landscape")}>
              <RectangleHorizontal size={16} /> {t("ws.rotateLandscape")}
            </button>
            <button className="btn btn-quiet btn-sm" data-turn="odd" onClick={() => turnBy(90, new Set(pages.filter((_, i) => i % 2 === 0).map((p) => p.key)))}>
              <RotateCw size={16} /> {t("ws.rotateOdd")}
            </button>
            <button className="btn btn-quiet btn-sm" data-turn="even" onClick={() => turnBy(90, new Set(pages.filter((_, i) => i % 2 === 1).map((p) => p.key)))}>
              <RotateCw size={16} /> {t("ws.rotateEven")}
            </button>
          </>
        )}
        {mode === "organize" && (
          <>
            {files.length > 1 && (
              <button className="btn btn-quiet btn-sm" onClick={() => setPages(interleave)}>
                <Shuffle size={16} /> {t("ws.interleave")}
              </button>
            )}
            <button className="btn btn-quiet btn-sm" onClick={() => setPages(reverse)}>
              <ArrowDownUp size={16} /> {t("ws.reverse")}
            </button>
            <button className="btn btn-quiet btn-sm" onClick={() => setPages(sortByOriginal)}>
              <ArrowUpDown size={16} /> {t("ws.sortPages")}
            </button>
            <button className="btn btn-quiet btn-sm" data-printed-order disabled={reading} aria-busy={reading} onClick={() => void putInOrder()}>
              <ListOrdered size={16} /> {t("ws.printedOrder")}
            </button>
            <button className="btn btn-quiet btn-sm" data-sheet-toggle aria-pressed={sheetsOpen} onClick={() => setSheetsOpen((v) => !v)}>
              <Layers size={16} /> {t("ws.sheetPreview")}
            </button>
          </>
        )}
        {(mode === "rotate" || mode === "organize") && original && (
          <button className="btn btn-quiet btn-sm" onClick={() => { setPages(original); setPrinted(new Map()); setPrintedNote([]); }}>
            <Undo2 size={16} /> {t("ws.resetPages")}
          </button>
        )}
      </div>
      <p className="mb-2 text-[14px] text-muted">{hint}{selectable && ` ${t("ws.shiftRange")}`}</p>
      {printedNote.length > 0 && <p role="status" data-printed-note className="mb-2 text-[13px]">{printedNote.join(" ")}</p>}
      {mode === "organize" && sheetsOpen && <SheetPreview count={pages.length} onClose={() => setSheetsOpen(false)} />}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={rectSortingStrategy}>
          <ul data-page-board className="grid max-h-[calc(100svh-300px)] min-h-[240px] grid-cols-[repeat(auto-fill,minmax(152px,1fr))] content-start gap-1 overflow-y-auto overscroll-contain pe-1 min-[860px]:max-h-[calc(100svh-210px)] max-sm:grid-cols-[repeat(auto-fill,minmax(136px,1fr))]">
            {pages.map((p, i) => (
              <PageCard
                key={p.key}
                item={p}
                index={i}
                files={files}
                mode={mode}
                turn={turn}
                multiFile={files.length > 1}
                printed={printed.get(p.key)}
                selected={selected.has(p.key)}
                onToggle={(shift) => toggle(p.key, shift)}
                onRotate={(d) => update(p.key, (x) => ({ ...x, rotate: (x.rotate + d + 360) % 360 }))}
                onDelete={() => setPages((list) => list.filter((x) => x.key !== p.key))}
                onDuplicate={() => insertAfter(p.key, { ...p, key: crypto.randomUUID() })}
                onBlank={() => insertAfter(p.key, { key: crypto.randomUUID(), file: p.file, page: p.page, rotate: 0, blank: true })}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </div>
  );
}
