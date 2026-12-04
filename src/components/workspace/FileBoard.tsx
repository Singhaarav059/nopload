"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDownAZ, ArrowDownZA, FileSpreadsheet, RotateCw, FileText, GripVertical, Presentation, X, Globe } from "lucide-react";
import { PdfThumb } from "../PdfThumb";
import { useI18n } from "../I18n";
import { fileExt, humanSize } from "@/lib/pdf/common";
import { pageCount } from "@/lib/pdf/thumbs";

// `turn`: a quarter-turn count in degrees the whole file gets (Merge).
export type Item = { id: string; file: File; turn?: number };

function Preview({ file }: { file: File }) {
  const ext = fileExt(file.name);
  const isImage = file.type.startsWith("image/");
  const url = useMemo(() => (isImage ? URL.createObjectURL(file) : null), [file, isImage]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  if (ext === "pdf") return <PdfThumb file={file} page={0} width={132} />;
  if (isImage && url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className="max-h-[170px] w-[132px] object-contain" />;
  }
  const Icon = /xls|csv|ods/.test(ext) ? FileSpreadsheet : /ppt|odp/.test(ext) ? Presentation : /htm/.test(ext) ? Globe : FileText;
  return (
    <div className="grid h-[170px] w-[132px] place-items-center rounded bg-surface-2 text-muted">
      <div className="flex flex-col items-center gap-1">
        <Icon size={34} strokeWidth={1.6} />
        <span className="text-[12px] font-semibold uppercase">{ext}</span>
      </div>
    </div>
  );
}

function Pages({ file }: { file: File }) {
  const { t } = useI18n();
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (fileExt(file.name) !== "pdf") return;
    pageCount(file).then(setN).catch(() => setN(null));
  }, [file]);
  return n ? <>{t("ws.pages", { n })} · </> : null;
}

function Card({ item, onRemove, onTurn, sortable }: { item: Item; onRemove: () => void; onTurn?: () => void; sortable: boolean }) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: !sortable });
  // The card drags from anywhere; for the keyboard it's the handle that is the
  // sortable button, so no control sits inside another.
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 10 : undefined }}
      className={`[animation:card-in_700ms_var(--ease-spring)_backwards] group relative flex w-[164px] flex-col items-center rounded-2xl border bg-surface p-4 shadow-card transition-[border-color,box-shadow,translate] duration-300 ease-(--ease-out) hover:-translate-y-0.5 hover:shadow-lift ${isDragging ? "border-brand shadow-lift" : "border-line"} ${sortable ? "cursor-grab touch-none active:cursor-grabbing" : ""}`}
      {...(sortable ? listeners : {})}
    >
      {sortable && (
        <button ref={setActivatorNodeRef} {...attributes} aria-label={t("ws.moveItem", { name: item.file.name })}
          className="absolute start-2 top-2 z-10 grid h-7 w-7 place-items-center rounded-md border border-line bg-surface text-muted hover:text-ink pointer-coarse:h-10 pointer-coarse:w-10">
          <GripVertical size={15} />
        </button>
      )}
      <button
        aria-label={`${t("ws.remove")} ${item.file.name}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onRemove}
        className="absolute end-2 top-2 z-10 grid h-7 w-7 place-items-center rounded-md border border-line bg-surface text-muted opacity-100 transition-opacity hover:text-danger pointer-coarse:h-10 pointer-coarse:w-10 [@media(hover:hover)_and_(min-width:640px)]:opacity-0 [@media(hover:hover)_and_(min-width:640px)]:group-hover:opacity-100 [@media(hover:hover)_and_(min-width:640px)]:focus:opacity-100"
      >
        <X size={15} />
      </button>
      {onTurn && (
        <button
          aria-label={`${t("ws.rotateRight")} ${item.file.name}`}
          title={t("ws.rotateRight")}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onTurn}
          className="absolute end-2 top-11 z-10 grid h-7 w-7 place-items-center rounded-md border border-line bg-surface text-muted opacity-100 transition-opacity hover:text-ink pointer-coarse:top-14 pointer-coarse:h-10 pointer-coarse:w-10 [@media(hover:hover)_and_(min-width:640px)]:opacity-0 [@media(hover:hover)_and_(min-width:640px)]:group-hover:opacity-100 [@media(hover:hover)_and_(min-width:640px)]:focus:opacity-100"
        >
          <RotateCw size={15} />
        </button>
      )}
      <div className="grid h-[178px] place-items-center">
        <div className="transition-transform duration-300 ease-(--ease-out)" style={item.turn ? { transform: `rotate(${item.turn}deg) scale(${item.turn % 180 ? 0.78 : 1})` } : undefined}><Preview file={item.file} /></div>
      </div>
      <p className="mt-3 w-full truncate text-center text-[14px] font-medium" title={item.file.name}>{item.file.name}</p>
      <p className="tabular text-[12px] text-muted">
        <Pages file={item.file} />
        {humanSize(item.file.size)}
      </p>
    </li>
  );
}

export function FileBoard({
  items, onChange, sortable, turnable = false, children,
}: { items: Item[]; onChange: (items: Item[]) => void; sortable: boolean; turnable?: boolean; children?: React.ReactNode }) {
  const { t } = useI18n();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = useMemo(() => items.map((i) => i.id), [items]);
  // When files are added or removed, focus goes to the board's (hidden) heading,
  // which says how many there are, rather than falling back to the page.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [items.length]);
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    onChange(arrayMove(items, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))));
  };
  return (
    <div className="dropzone rounded-[24px] border border-line bg-surface/50 p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 ref={heading} tabIndex={-1} data-files-heading className="me-auto text-[15px] font-medium tracking-[-0.01em]">{t("ws.filesHeading", { n: items.length })}</h2>
        {children}
        {sortable && items.length > 1 && (() => {
          // Already A–Z: the same button turns it round.
          const byName = (a: Item, b: Item) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true });
          const az = items.every((x, i) => !i || byName(items[i - 1], x) <= 0);
          return (
            <button className="btn btn-quiet btn-sm" onClick={() => onChange([...items].sort((a, b) => (az ? -1 : 1) * byName(a, b)))}>
              {az ? <ArrowDownZA size={16} /> : <ArrowDownAZ size={16} />} {t(az ? "ws.sortZa" : "ws.sortAz")}
            </button>
          );
        })()}
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={rectSortingStrategy}>
          <ul className="flex flex-wrap justify-center gap-4 sm:justify-start">
            {items.map((item) => (
              <Card key={item.id} item={item} sortable={sortable} onRemove={() => onChange(items.filter((i) => i.id !== item.id))}
                onTurn={turnable ? () => onChange(items.map((i) => (i.id === item.id ? { ...i, turn: ((i.turn ?? 0) + 90) % 360 } : i))) : undefined} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </div>
  );
}
