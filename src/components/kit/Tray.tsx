"use client";

// The files a kit tool works on: drop, choose, paste, a whole folder, or a ZIP
// (opened here, keeping the files the tool takes). Each file shows a
// thumbnail, its size and, after a run, whether it worked; a file that failed
// says why and can be tried again on its own. Drag (or use the keyboard) to
// change the order, or sort them. More can be added while results show.
import { useEffect, useMemo, useRef, useState } from "react";
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AlertTriangle, Check, FileText, FileUp, FolderOpen, GripVertical, Loader2, Music, Film, RotateCcw, X } from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { bytes } from "@/lib/kit/types";
import { archiveInputs, rememberSourcePath, sourceFolder, sourcePath } from "@/lib/kit/source-path";
import { accepts } from "./handoff";
import { PdfThumb } from "../PdfThumb";
import { useKitWords } from "./words";

export type FileState = { state: "waiting" } | { state: "working" } | { state: "done"; outputs: number } | { state: "failed"; error: string };

// A stable id per File object, for drag and drop and React keys.
const ids = new WeakMap<File, string>();
let next = 0;
const idOf = (f: File) => { let id = ids.get(f); if (!id) { id = `f${next++}`; ids.set(f, id); } return id; };

const isZip = (f: File) => /\.zip$/i.test(f.name) || f.type === "application/zip" || f.type === "application/x-zip-compressed";

// Every file in a dropped folder (and its folders), as Files with their paths.
async function walk(entry: FileSystemEntry, out: File[]): Promise<void> {
  if (entry.isFile) {
    const f = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
    out.push(rememberSourcePath(f, entry.fullPath.replace(/^\//, "")));
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // readEntries returns them in batches until it returns none.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
    if (!batch.length) break;
    for (const e of batch) if (!e.name.startsWith(".")) await walk(e, out);
  }
}

// A ZIP's ordinary files: preserve relative folders, omit hidden and unsafe paths.
async function unzip(f: File): Promise<File[]> {
  const { unzipSync } = await import("fflate");
  const all = unzipSync(new Uint8Array(await f.arrayBuffer()));
  const mime: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", avif: "image/avif", bmp: "image/bmp", svg: "image/svg+xml", tif: "image/tiff", tiff: "image/tiff", heic: "image/heic", pdf: "application/pdf", mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", ogg: "audio/ogg", flac: "audio/flac", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", txt: "text/plain", csv: "text/csv", json: "application/json", md: "text/markdown" };
  return archiveInputs(all).map(({ path, bytes }) => {
    const name = path.split("/").at(-1)!;
    return rememberSourcePath(new File([bytes as BlobPart], name, { type: mime[name.split(".").at(-1)!.toLowerCase()] ?? "" }), path);
  });
}

type Sort = "name" | "name-desc" | "size" | "size-desc" | "new" | "old" | "type";
const SORTS: [Sort, string][] = [["name", "Name A–Z"], ["name-desc", "Name Z–A"], ["size", "Smallest first"], ["size-desc", "Largest first"], ["new", "Newest first"], ["old", "Oldest first"], ["type", "Type"]];
const collate = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
function sorted(files: File[], s: Sort) {
  const a = [...files];
  const ext = (f: File) => f.name.split(".").pop()?.toLowerCase() ?? "";
  a.sort((x, y) => s === "name" ? collate.compare(x.name, y.name) : s === "name-desc" ? collate.compare(y.name, x.name) : s === "size" ? x.size - y.size : s === "size-desc" ? y.size - x.size : s === "new" ? y.lastModified - x.lastModified : s === "old" ? x.lastModified - y.lastModified : collate.compare(ext(x), ext(y)) || collate.compare(x.name, y.name));
  return a;
}

function Thumb({ file }: { file: File }) {
  const t = file.type, n = file.name.toLowerCase();
  const image = t.startsWith("image/") && !/hei[cf]|tiff?/.test(t);
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!image || !ref.current) return;
    let made: string | null = null;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); made = URL.createObjectURL(file); setUrl(made); } }, { rootMargin: "300px" });
    io.observe(ref.current);
    return () => { io.disconnect(); if (made) URL.revokeObjectURL(made); };
  }, [file, image]);
  const pdf = t === "application/pdf" || n.endsWith(".pdf");
  return (
    <div ref={ref} className="checker grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-md bg-surface-2 text-muted">
      {image && url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" decoding="async" />
      ) : pdf ? <PdfThumb file={file} page={0} width={64} className="h-full w-full object-contain" />
        : t.startsWith("video/") ? <Film size={20} /> : t.startsWith("audio/") ? <Music size={20} /> : <FileText size={20} />}
    </div>
  );
}

function Row({ file, status, onRemove, onRetry, sortable }: { file: File; status?: FileState; onRemove: () => void; onRetry?: () => void; sortable: boolean }) {
  const w = useKitWords();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: idOf(file), disabled: !sortable });
  const path = sourcePath(file) ?? file.name, folder = sourceFolder(file);
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} data-tray-item={file.name}
      className={`flex min-w-0 items-center gap-2 rounded-lg border border-line bg-bg p-1.5 pe-1 ${isDragging ? "z-10 shadow-lg" : ""}`}>
      {sortable && (
        <button type="button" className="icon-btn h-11 w-7 shrink-0 cursor-grab touch-none text-muted" aria-label={w("ws.move", { x: path })} {...attributes} {...listeners}>
          <GripVertical size={16} />
        </button>
      )}
      <Thumb file={file} />
      <div className="grid min-w-0 flex-1 gap-0.5 text-[13px]">
        <span className="truncate font-medium" title={path}>{file.name}</span>
        {folder && <span className="truncate text-[11px] text-muted" title={folder} data-tray-folder>{folder}</span>}
        <span className="flex items-center gap-1.5 text-muted tabular" data-tray-status={status?.state ?? "ready"}>
          {bytes(file.size)}
          {status?.state === "waiting" && <> · Waiting</>}
          {status?.state === "working" && <><Loader2 size={12} className="animate-spin" /> Working</>}
          {status?.state === "done" && <><Check size={12} className="text-sky-600" /> Done</>}
          {status?.state === "failed" && <><AlertTriangle size={12} className="text-danger" /> <span className="truncate text-danger" title={status.error}>{status.error}</span></>}
        </span>
      </div>
      {status?.state === "failed" && onRetry && (
        <button type="button" className="btn btn-sm h-11 shrink-0" onClick={onRetry} data-tray-retry><RotateCcw size={14} /> Retry</button>
      )}
      <button type="button" aria-label={w("ws.remove", { x: path })} className="icon-btn h-11 w-11 shrink-0" onClick={onRemove}><X size={14} /></button>
    </li>
  );
}

// widen: a converter set to one format (a pair page such as mov-to-mp4) whose "Any" takes the files instead;
// then() sets From to Any, so a WAV dropped there is converted rather than left out.
export function Tray({ tool, files, setFiles, status = {}, onRetry, widen }: { tool: KitTool; files: File[]; setFiles: (f: File[]) => void; status?: Record<string, FileState>; onRetry?: (f: File) => void; widen?: { accept: string; label: string; then: () => void } }) {
  const [over, setOver] = useState(false);
  const [note, setNote] = useState("");
  const [sort, setSort] = useState<Sort | "">("");
  const many = tool.input === "files";
  const takesZip = accepts(tool.accept, new File([], "a.zip", { type: "application/zip" })) && !!tool.accept;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  // Folders are opened, ZIPs too (unless the tool takes ZIPs itself); files the tool can't use are counted, not added.
  async function add(list: File[]) {
    if (!list.length) return;
    let all: File[] = [], zips = 0;
    for (const f of list) {
      if (isZip(f) && !takesZip && many) {
        try { all.push(...(await unzip(f))); zips++; } catch { all.push(f); }
      } else all.push(f);
    }
    let ok = all.filter((f) => accepts(tool.accept, f)), left = all.length - ok.length;
    const parts = [];
    if (zips) parts.push(`Opened ${zips} ZIP${zips > 1 ? "s" : ""}.`);
    if (left && widen && all.every((f) => accepts(widen.accept, f))) {
      widen.then();
      parts.push(`From set to ${widen.label}, to take ${left > 1 ? "these files" : "this file"}.`);
      ok = all; left = 0;
    }
    if (left) parts.push(`${left} file${left > 1 ? "s" : ""} left out: this tool doesn't take ${left > 1 ? "them" : "it"}.`);
    setNote(parts.join(" "));
    if (!ok.length) return;
    all = ok;
    setFiles(many ? [...files, ...all] : all.slice(0, 1));
    setSort("");
  }
  async function dropped(dt: DataTransfer) {
    const entries = Array.from(dt.items ?? []).map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
    if (many && entries.some((e) => e.isDirectory)) {
      const out: File[] = [];
      for (const e of entries) await walk(e, out);
      return add(out);
    }
    return add(Array.from(dt.files));
  }
  // Pasting an image or file works too.
  const addRef = useRef(add);
  useEffect(() => { addRef.current = add; });
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA)$/.test(el?.tagName) || el?.isContentEditable) return;
      if (e.clipboardData?.files.length) void addRef.current(Array.from(e.clipboardData.files));
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const w = useKitWords();
  const total = useMemo(() => files.reduce((a, f) => a + f.size, 0), [files]);
  const failed = files.filter((f) => status[idOf(f)]?.state === "failed").length;
  function end(e: DragEndEvent) {
    if (!e.over || e.active.id === e.over.id) return;
    const from = files.findIndex((f) => idOf(f) === e.active.id), to = files.findIndex((f) => idOf(f) === e.over!.id);
    if (from >= 0 && to >= 0) { setFiles(arrayMove(files, from, to)); setSort(""); }
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); void dropped(e.dataTransfer); }}
      className={`dropzone rounded-[20px] border-[1.5px] border-dashed p-4 transition-colors sm:p-5 ${over ? "border-ink bg-surface" : "border-line-strong bg-surface-2"}`}
      data-tray
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn btn-primary cursor-pointer">
          {/* A ZIP is unpacked, so the picker offers ZIPs beside the tool's own types. A tool that takes any file sets no filter at all: ".zip" alone would offer nothing else. */}
          <FileUp size={16} /> {w(files.length && many ? "ws.addFiles" : files.length ? "ws.chooseAnother" : many ? "ws.chooseFiles" : "ws.chooseFile")}
          <input type="file" className="sr-only" multiple={many} accept={tool.accept && many && !takesZip ? `${tool.accept},.zip` : tool.accept} onChange={(e) => { void add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        </label>
        {many && (
          <label className="btn cursor-pointer">
            <FolderOpen size={16} /> {w("ws.addFolder")}
            {/* @ts-expect-error webkitdirectory is not in React's input types */}
            <input type="file" className="sr-only" webkitdirectory="" multiple onChange={(e) => { void add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          </label>
        )}
        <span className="text-[14px] text-muted">{w(many ? "ws.dropFiles" : "ws.dropFile")}</span>
      </div>
      {note && <p className="mt-2 text-[13px] text-muted" role="status">{note}</p>}
      {files.length > 0 && (
        <>
          {many && files.length > 1 && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <label className="flex items-center gap-1.5">Sort
                <select className="field h-9 py-0" value={sort} onChange={(e) => { const s = e.target.value as Sort; setSort(s); if (s) setFiles(sorted(files, s)); }} data-tray-sort>
                  <option value="">As added (or dragged)</option>
                  {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <button type="button" className="pill h-9 px-3" onClick={() => { setFiles([...files].reverse()); setSort(""); }}>Reverse</button>
              <button type="button" className="pill h-9 px-3" onClick={() => setFiles([])}>Remove all</button>
            </div>
          )}
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={end}>
            <SortableContext items={files.map(idOf)} strategy={rectSortingStrategy}>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3" aria-label={w("ws.filesInOrder")}>
                {files.map((f, i) => (
                  <Row key={idOf(f)} file={f} status={status[idOf(f)]} sortable={many && files.length > 1}
                    onRemove={() => setFiles(files.filter((_, j) => j !== i))} onRetry={onRetry ? () => onRetry(f) : undefined} />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
          <p className="mt-2 text-[12.5px] text-muted tabular" data-tray-limits>
            {files.length} file{files.length > 1 ? "s" : ""} · {bytes(total)}{failed ? ` · ${failed} failed` : ""} · no upload and no set limit: very large batches are limited only by this device&apos;s memory.
          </p>
        </>
      )}
    </div>
  );
}

export { idOf as trayId };
