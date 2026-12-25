"use client";

// Every set of files a tool makes, in one place (kit tools and the main PDF
// tools alike): thumbnails or a list, a full-size view with previous/next
// (arrow keys, swipe), zoom and before/after, selection (all, none, invert,
// every Nth, shift-click ranges), and the selected files as a ZIP, one by one,
// shared or copied. Items can be renamed or removed (with undo). Thumbnails
// are made only when they scroll into view, so hundreds of frames or pages stay
// light; there is no cap on how many are shown.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight, Copy, Download, FileArchive, FileText, Film, Grid2x2, List, Music, Pencil, Share2, Trash2, Undo2, X, ZoomIn, ZoomOut } from "lucide-react";
import { useI18n } from "./I18n";
import { PdfThumb, useFitWidth } from "./PdfThumb";
import { NameTemplate, useNaming } from "./NameTemplate";
import { DEFAULT_NAMING, makeName, unique, type Naming } from "@/lib/naming";

// original: the file it was made from (for before/after and {name}); folder: groups it in the ZIP; detail: a note such as "38% smaller";
// page and time: where in a PDF or a video it comes from, for the {page} and {time} name tokens; from: the input file's name.
import { ImageCheck, Playback } from "./kit/Inspect";

export type GalleryItem = { name: string; blob: Blob; original?: Blob; folder?: string; detail?: string; page?: number; time?: number; from?: string };
type Item = GalleryItem & { id: number };

// A ZIP without ZIP64 (src/lib/zipstream.ts): up to 4 GB and 65,535 files.
const ZIP_FILES = 65535, ZIP_BYTES = 0xffffffff - 64 * 1024 * 1024;

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function size(n: number, locale: string) {
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toLocaleString(locale, { maximumFractionDigits: i ? 1 : 0 })} ${u[i]}`;
}

const kindOf = (it: GalleryItem) => {
  const t = it.blob.type, n = it.name.toLowerCase();
  if (t.startsWith("image/") || /\.(png|jpe?g|webp|avif|gif|bmp|ico|svg)$/.test(n)) return "image";
  if (t === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  if (t.startsWith("video/") || /\.(mp4|webm|mov|mkv)$/.test(n)) return "video";
  if (t.startsWith("audio/") || /\.(wav|mp3|m4a|ogg|opus|flac|aiff?)$/.test(n)) return "audio";
  if (t.startsWith("text/") || /\.(txt|md|csv|tsv|json|xml|html?|css|js|srt|vtt|svg)$/.test(n)) return "text";
  return "file";
};
const extOf = (n: string) => (n.match(/\.[^./]+$/)?.[0] ?? "");

// Every item's name from a template. {name} is the file it was made from, where
// known (else its own name), {page} its page (else its place in the list).
async function namesFor(items: GalleryItem[], nm: Naming): Promise<string[]> {
  const sized = /\{[wh]\}/.test(nm.template);
  const dims = await Promise.all(items.map(async (it) => {
    if (!sized || kindOf(it) !== "image") return null;
    try { const b = await createImageBitmap(await displayBlob(it.blob, it.name)); const d = [b.width, b.height] as const; b.close(); return d; } catch { return null; }
  }));
  return unique(items.map((it, i) => {
    const from = it.original instanceof File ? it.original.name : it.from ?? it.name;
    return makeName(nm, { name: from.replace(/\.[^./]+$/, ""), n: i, w: dims[i]?.[0], h: dims[i]?.[1], page: it.page ?? i + 1, time: it.time, ext: extOf(it.name).slice(1) || "bin" });
  }));
}

// Keep downloads in the requested format. Only the preview and clipboard
// need a browser-readable bitmap for formats an HTML image cannot display.
const previews = new WeakMap<Blob, Promise<Blob>>();
async function displayBlob(blob: Blob, name: string): Promise<Blob> {
  if (!/\.(icns|tga|pcx|qoi|ppm|pgm|pbm|pam|xbm|cur|tiff?|jxl|heic|heif)$/i.test(name)) return blob;
  let preview = previews.get(blob);
  if (!preview) {
    preview = import("@/lib/kit/lib/img").then(async ({ decode, canvas, ctx }) => {
      const bitmap = await decode(new File([blob], name, { type: blob.type }));
      try {
        const c = canvas(bitmap.width, bitmap.height);
        ctx(c).drawImage(bitmap, 0, 0);
        return await c.convertToBlob({ type: "image/png" });
      } finally { bitmap.close(); }
    });
    previews.set(blob, preview);
  }
  return preview;
}

function useUrl(blob: Blob | null | undefined, name: string, ref?: React.RefObject<Element | null>) {
  const [view, setView] = useState<{ source: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!blob) return;
    let disposed = false, url = "";
    const show = () => {
      void displayBlob(blob, name).then((image) => {
        if (disposed) return;
        url = URL.createObjectURL(image);
        setView({ source: blob, url });
      }).catch(() => previews.delete(blob));
    };
    const observer = ref?.current ? new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer?.disconnect();
      show();
    }, { rootMargin: "600px" }) : null;
    if (observer && ref?.current) observer.observe(ref.current);
    else show();
    return () => {
      disposed = true;
      observer?.disconnect();
      if (url) URL.revokeObjectURL(url);
    };
  }, [blob, name, ref]);
  return view && view.source === blob ? view.url : null;
}

function Thumb({ item, big = false }: { item: GalleryItem; big?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const kind = kindOf(item);
  const url = useUrl(item.blob, item.name, ref);
  const icon = kind === "video" ? <Film size={big ? 28 : 22} /> : kind === "audio" ? <Music size={big ? 28 : 22} /> : <FileText size={big ? 28 : 22} />;
  return (
    <div ref={ref} className={`checker grid h-full w-full place-items-center overflow-hidden ${big ? "" : "rounded-lg"}`}>
      {kind === "image" && url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" />
      ) : kind === "pdf" ? (
        <PdfThumb file={item.blob} page={0} width={240} fill />
      ) : kind === "video" && url ? (
        <video src={`${url}#t=0.1`} muted preload="metadata" className="h-full w-full object-contain" />
      ) : (
        <span className="grid justify-items-center gap-1 text-muted">{icon}<span className="text-[12px] font-medium uppercase">{extOf(item.name).slice(1) || "file"}</span></span>
      )}
    </div>
  );
}

export function ResultGallery({ items, zipName, note, extra, tool = "", naming: namingPanel = true }: {
  items: GalleryItem[];
  zipName: string;
  note?: string;
  // The tool, so its naming template is remembered; naming: false where the tool names files itself.
  tool?: string;
  naming?: boolean;
  // More actions for the selected items (such as "Continue with…").
  extra?: (selected: GalleryItem[]) => React.ReactNode;
}) {
  const { t, locale } = useI18n();
  const [source, setSource] = useState(items);
  const [list, setList] = useState<Item[]>(() => items.map((it, id) => ({ ...it, id })));
  const [sel, setSel] = useState<Set<number>>(() => new Set(items.map((_, id) => id)));
  // New results replace the old ones (state follows the items passed in).
  if (source !== items) {
    setSource(items);
    setList(items.map((it, id) => ({ ...it, id })));
    setSel(new Set(items.map((_, id) => id)));
  }
  const [view, setView] = useState<"grid" | "list">(() => (items.some((i) => ["image", "pdf", "video"].includes(kindOf(i))) ? "grid" : "list"));
  const [open, setOpen] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [removed, setRemoved] = useState<Item[] | null>(null);
  const [nth, setNth] = useState(2);
  const [name, setName] = useState(zipName.replace(/\.zip$/i, ""));
  const [squeeze, setSqueeze] = useState(false);
  const [folders, setFolders] = useState(true);
  const [zipping, setZipping] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const last = useRef<number | null>(null);
  const [naming, setNaming] = useNaming(`gallery:${tool}`, DEFAULT_NAMING);
  const useTemplate = namingPanel && !!naming.on;
  // Names from the template, made from the items as they came (so they never compound).
  // {w} and {h} need each picture's size, read only when the template uses them.
  const wasOn = useRef(false);
  useEffect(() => {
    if (!useTemplate) {
      if (wasOn.current) setList((l) => l.map((x) => ({ ...x, name: source[x.id]?.name ?? x.name })));
      wasOn.current = false;
      return;
    }
    wasOn.current = true;
    let live = true;
    namesFor(source, naming).then((names) => { if (live) setList((l) => l.map((x) => ({ ...x, name: names[x.id] ?? x.name }))); });
    return () => { live = false; };
  }, [useTemplate, naming, source]);

  const chosen = useMemo(() => list.filter((i) => sel.has(i.id)), [list, sel]);
  const chosenBytes = chosen.reduce((a, i) => a + i.blob.size, 0);
  const tooBig = chosen.length > ZIP_FILES || chosenBytes > ZIP_BYTES;
  const hasFolders = list.some((i) => i.folder);
  const images = chosen.filter((i) => kindOf(i) === "image");
  const canShare = typeof navigator !== "undefined" && !!navigator.canShare && chosen.length > 0 && (() => { try { return navigator.canShare({ files: chosen.map((i) => new File([i.blob], i.name, { type: i.blob.type })) }); } catch { return false; } })();

  const toggle = (id: number, range: boolean) => {
    setSel((s) => {
      const n = new Set(s);
      const on = !s.has(id);
      if (range && last.current !== null) {
        const a = list.findIndex((i) => i.id === last.current), b = list.findIndex((i) => i.id === id);
        for (const it of list.slice(Math.min(a, b), Math.max(a, b) + 1)) if (on) n.add(it.id); else n.delete(it.id);
      } else if (on) n.add(id); else n.delete(id);
      return n;
    });
    last.current = id;
  };

  async function zip() {
    if (!chosen.length || tooBig) return;
    setZipping(0);
    try {
      const { zipBlob } = await import("@/lib/zipstream");
      const text = /\.(md|txt|csv|tsv|html?|json|xml|svg|css|js|srt|vtt)$/i;
      save(await zipBlob(chosen.map((i) => ({ name: folders && i.folder ? `${i.folder}/${i.name}` : i.name, blob: i.blob, level: squeeze || text.test(i.name) ? 6 : 0 })), (f) => setZipping(f)), `${name.trim() || "files"}.zip`);
    } finally {
      setZipping(null);
    }
  }
  async function eachOne() {
    for (const [k, i] of chosen.entries()) { save(i.blob, i.name); if (k < chosen.length - 1) await new Promise((r) => setTimeout(r, 350)); }
  }
  async function share() {
    try { await navigator.share({ files: chosen.map((i) => new File([i.blob], i.name, { type: i.blob.type })) }); } catch { /* cancelled */ }
  }
  async function copyImage(it: GalleryItem) {
    try {
      let png = await displayBlob(it.blob, it.name);
      if (png.type !== "image/png") {
        const bmp = await createImageBitmap(png);
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        c.getContext("2d")!.drawImage(bmp, 0, 0);
        bmp.close();
        png = await c.convertToBlob({ type: "image/png" });
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  }
  const remove = (ids: number[]) => {
    const gone = list.filter((i) => ids.includes(i.id));
    if (!gone.length) return;
    setRemoved(gone);
    setList((l) => l.filter((i) => !ids.includes(i.id)));
    setSel((s) => new Set([...s].filter((x) => !ids.includes(x))));
    if (open !== null && ids.includes(open)) setOpen(null);
  };
  const undo = () => {
    if (!removed) return;
    setList((l) => [...l, ...removed].sort((a, b) => a.id - b.id));
    setRemoved(null);
  };
  const rename = (id: number, to: string) => {
    setRenaming(null);
    const v = to.trim().replace(/[\\/:*?"<>|]/g, "-");
    if (!v) return;
    setList((l) => l.map((i) => (i.id === id ? { ...i, name: extOf(v) ? v : v + extOf(i.name) } : i)));
  };

  if (!list.length && !removed) return null;
  const idx = open === null ? -1 : list.findIndex((i) => i.id === open);
  return (
    <section className="grid gap-3" data-result-gallery aria-label={t("gal.title")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] text-muted tabular" data-gallery-count aria-live="polite">
          {t("gal.selected", { n: chosen.length, total: list.length })} · {size(chosenBytes, locale)}{note ? ` · ${note}` : ""}
        </span>
        <span className="ms-auto flex items-center gap-1" role="group" aria-label={t("gal.view")}>
          <button type="button" className={`icon-btn h-8 w-8 ${view === "grid" ? "text-ink" : "text-muted"}`} aria-pressed={view === "grid"} aria-label={t("gal.grid")} onClick={() => setView("grid")}><Grid2x2 size={15} /></button>
          <button type="button" className={`icon-btn h-8 w-8 ${view === "list" ? "text-ink" : "text-muted"}`} aria-pressed={view === "list"} aria-label={t("gal.list")} onClick={() => setView("list")}><List size={15} /></button>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-[13px]" role="group" aria-label={t("gal.selection")}>
        <button type="button" className="pill h-8 px-3" onClick={() => setSel(new Set(list.map((i) => i.id)))}>{t("gal.all")}</button>
        <button type="button" className="pill h-8 px-3" onClick={() => setSel(new Set())}>{t("gal.none")}</button>
        <button type="button" className="pill h-8 px-3" onClick={() => setSel((s) => new Set(list.filter((i) => !s.has(i.id)).map((i) => i.id)))}>{t("gal.invert")}</button>
        <span className="flex items-center gap-1">
          <button type="button" className="pill h-8 px-3" onClick={() => setSel(new Set(list.filter((_, k) => k % Math.max(1, nth) === 0).map((i) => i.id)))}>{t("gal.everyNth", { n: nth })}</button>
          <input type="number" min={1} max={Math.max(1, list.length)} value={nth} onChange={(e) => setNth(Math.max(1, Math.floor(+e.target.value) || 1))} className="field h-8 w-16 px-2" aria-label={t("gal.nth")} />
        </span>
        <span className="text-muted">{t("gal.rangeHint")}</span>
      </div>

      {view === "grid" ? (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {list.map((it) => (
            <li key={it.id} data-gallery-item={it.name} className={`group relative grid grid-cols-1 gap-1 rounded-xl border p-1.5 ${sel.has(it.id) ? "border-ink" : "border-line"}`}>
              <button type="button" className="aspect-square w-full" onClick={() => setOpen(it.id)} aria-label={t("gal.open", { name: it.name })}><Thumb item={it} /></button>
              <label className="absolute start-2.5 top-2.5 grid h-7 w-7 cursor-pointer place-items-center rounded-md bg-surface/90 shadow-sm">
                <input type="checkbox" data-gallery-check className="h-4 w-4" checked={sel.has(it.id)} onClick={(e) => { e.preventDefault(); toggle(it.id, e.shiftKey); }} onChange={() => {}} aria-label={t("gal.select", { name: it.name })} />
              </label>
              <ItemRow item={it} renaming={renaming === it.id} onRename={(v) => rename(it.id, v)} onStartRename={() => setRenaming(it.id)} onRemove={() => remove([it.id])} compact locale={locale} t={t} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className="max-h-[480px] divide-y divide-line overflow-auto rounded-xl border border-line">
          {list.map((it) => (
            <li key={it.id} data-gallery-item={it.name} className="flex items-center gap-2 px-2 py-1.5">
              {/* The label is the finger's target: the box itself is 16px. */}
              <label className="-mx-1 grid h-10 w-7 shrink-0 cursor-pointer place-items-center pointer-coarse:h-11"><input type="checkbox" data-gallery-check className="h-4 w-4" checked={sel.has(it.id)} onClick={(e) => { e.preventDefault(); toggle(it.id, e.shiftKey); }} onChange={() => {}} aria-label={t("gal.select", { name: it.name })} /></label>
              <button type="button" className="h-10 w-10 shrink-0 pointer-coarse:h-11 pointer-coarse:w-11" onClick={() => setOpen(it.id)} aria-label={t("gal.open", { name: it.name })}><Thumb item={it} /></button>
              <ItemRow item={it} renaming={renaming === it.id} onRename={(v) => rename(it.id, v)} onStartRename={() => setRenaming(it.id)} onRemove={() => remove([it.id])} locale={locale} t={t} />
            </li>
          ))}
        </ul>
      )}

      {removed && (
        <p className="flex items-center gap-2 text-[13px] text-muted" role="status">
          {t("gal.removed", { n: removed.length })}
          <button type="button" className="pill h-7 px-2.5" onClick={undo}><Undo2 size={13} /> {t("gal.undo")}</button>
        </p>
      )}

      <div data-gallery-bar className="sm:sticky has-[details[open]]:static bottom-2 z-10 grid gap-2 rounded-xl border border-line bg-surface p-3 shadow-[0_-6px_16px_rgb(0_0_0/0.12)] [:root[data-tabs]_&]:bottom-[calc(var(--tabbar-h)+env(safe-area-inset-bottom)+8px)]">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary btn-sm" data-gallery-zip onClick={zip} disabled={!chosen.length || tooBig || zipping !== null}>
            <FileArchive size={14} /> {zipping !== null ? t("gal.zipping", { pct: Math.round(zipping * 100) }) : t("gal.zipSelected", { n: chosen.length })}
          </button>
          <button type="button" className="btn btn-sm" onClick={eachOne} disabled={!chosen.length}><Download size={14} /> {t("gal.eachSelected")}</button>
          {canShare && <button type="button" className="btn btn-sm" onClick={share}><Share2 size={14} /> {t("gal.share")}</button>}
          {images.length === 1 && typeof ClipboardItem !== "undefined" && <button type="button" className="btn btn-sm" onClick={() => copyImage(images[0])}>{copied ? <Check size={14} /> : <Copy size={14} />} {t(copied ? "gal.copied" : "gal.copyImage")}</button>}
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => remove(chosen.map((i) => i.id))} disabled={!chosen.length}><Trash2 size={14} /> {t("gal.removeSelected")}</button>
          {extra?.(chosen)}
        </div>
        <details className="group text-[13px] text-muted" open={useTemplate || undefined}>
          <summary className="inline-flex cursor-pointer list-none items-center gap-1 font-medium text-ink-2 [&::-webkit-details-marker]:hidden">{t("ws.options")}<span aria-hidden className="transition-transform group-open:rotate-180">▾</span></summary>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-1.5">{t("gal.zipName")}<input className="field h-8 w-44 px-2" value={name} onChange={(e) => setName(e.target.value)} />.zip</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={squeeze} onChange={(e) => setSqueeze(e.target.checked)} />{t("gal.squeeze")}</label>
          {hasFolders && <label className="flex items-center gap-1.5"><input type="checkbox" checked={folders} onChange={(e) => setFolders(e.target.checked)} />{t("gal.folders")}</label>}
          {namingPanel && <label className="flex items-center gap-1.5"><input type="checkbox" checked={useTemplate} onChange={(e) => setNaming({ ...naming, on: e.target.checked })} data-gallery-naming />{t("gal.nameUse")}</label>}
        </div>
        {useTemplate && (
          <NameTemplate value={naming} onChange={(v) => setNaming({ ...v, on: true })} samples={[]} preview={list.map((i) => i.name)}
            labels={{ title: t("gal.nameTitle"), template: t("gal.nameTemplate"), tokens: t("gal.nameTokens"), prefix: t("gal.namePrefix"), suffix: t("gal.nameSuffix"), start: t("gal.nameStart"), reset: t("gal.nameReset") }} />
        )}
        <p className="mt-2 text-[12.5px] text-muted">{t("gal.zipLimit")}</p>
        </details>
        {tooBig && <p className="text-[12.5px] text-danger" role="alert">{t("gal.zipOver")}</p>}
      </div>

      {idx >= 0 && typeof document !== "undefined" && createPortal(<Lightbox items={list} index={idx} onIndex={(k) => setOpen(list[k].id)} onClose={() => setOpen(null)} selected={sel.has(list[idx].id)} onSelect={() => toggle(list[idx].id, false)} locale={locale} t={t} />, document.body)}
    </section>
  );
}

type T = ReturnType<typeof useI18n>["t"];

function ItemRow({ item, renaming, onRename, onStartRename, onRemove, compact = false, locale, t }: { item: Item; renaming: boolean; onRename: (v: string) => void; onStartRename: () => void; onRemove: () => void; compact?: boolean; locale: string; t: T }) {
  return (
    // In a grid card the name has its own line, the buttons a row under it.
    <div className={`flex min-w-0 flex-1 items-center gap-1 ${compact ? "flex-wrap justify-end text-[12px]" : "text-[13.5px]"}`}>
      {renaming ? (
        <input autoFocus defaultValue={item.name} className={`field h-7 min-w-0 flex-1 px-1.5 font-mono text-[12px] ${compact ? "basis-full" : ""}`} aria-label={t("gal.rename")}
          onKeyDown={(e) => { if (e.key === "Enter") onRename(e.currentTarget.value); if (e.key === "Escape") onRename(item.name); }} onBlur={(e) => onRename(e.currentTarget.value)} />
      ) : (
        <span className={`min-w-0 flex-1 ${compact ? "basis-full px-0.5" : ""}`} title={item.detail ? `${item.name} · ${item.detail}` : item.name}>
          <span className="block truncate font-mono">{item.name}</span>
          {item.detail && <span className={`block text-muted ${compact ? "truncate text-[12px]" : "text-[12px]"}`} data-file-note>{item.detail}</span>}
        </span>
      )}
      {!compact && <span className="shrink-0 tabular text-muted">{size(item.blob.size, locale)}</span>}
      <button type="button" className="icon-btn h-7 w-7 shrink-0" aria-label={`${t("gal.rename")} ${item.name}`} onClick={onStartRename}><Pencil size={12} /></button>
      <button type="button" className="icon-btn h-7 w-7 shrink-0" aria-label={t("gal.download", { name: item.name })} onClick={() => save(item.blob, item.name)}><Download size={13} /></button>
      <button type="button" className="icon-btn h-7 w-7 shrink-0" aria-label={`${t("gal.remove")} ${item.name}`} onClick={onRemove}><X size={13} /></button>
    </div>
  );
}

function Lightbox({ items, index, onIndex, onClose, selected, onSelect, locale, t }: { items: Item[]; index: number; onIndex: (k: number) => void; onClose: () => void; selected: boolean; onSelect: () => void; locale: string; t: T }) {
  const it = items[index];
  const kind = kindOf(it);
  const url = useUrl(it.blob, it.name);
  const before = useUrl(it.original, it.original instanceof File ? it.original.name : "");
  const [zoom, setZoom] = useState(0); // 0 = fit
  const pdfFit = useFitWidth(900);
  const [dim, setDim] = useState<[number, number] | null>(null);
  const [split, setSplit] = useState(50);
  // How a result with its original is shown: a slider over one picture, the two side by side, or the result alone.
  const [mode, setMode] = useState<"slider" | "side" | "result">("slider");
  const [text, setText] = useState<string | null>(null);
  const close = useRef<HTMLButtonElement>(null);
  const touch = useRef<number | null>(null);
  const fingers = useRef(0);
  const go = useCallback((d: number) => { const k = index + d; if (k >= 0 && k < items.length) { onIndex(k); setZoom(0); setDim(null); } }, [index, items.length, onIndex]);

  useEffect(() => { close.current?.focus(); const o = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = o; }; }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(8, (z || 1) * 1.5));
      else if (e.key === "-") setZoom((z) => (z <= 1 ? 0 : z / 1.5));
      else if (e.key === "0") setZoom(0);
      else if (e.key === " " && (e.target as HTMLElement)?.tagName !== "INPUT") { e.preventDefault(); onSelect(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go, onClose, onSelect]);
  useEffect(() => {
    let live = true;
    if (kind === "text" && it.blob.size < 2_000_000) it.blob.text().then((s) => live && setText(s));
    return () => { live = false; };
  }, [it, kind]);

  const imgStyle = zoom && dim ? { width: dim[0] * zoom, maxWidth: "none", maxHeight: "none" } : undefined;
  return (
    <div role="dialog" aria-modal="true" aria-label={it.name} className="fixed inset-0 z-[100] grid grid-rows-[auto_1fr_auto] bg-black/95 text-white"
      onPointerDown={(e) => { fingers.current++; touch.current = fingers.current > 1 || (e.target as HTMLElement).closest("input, button, select, label") ? null : e.clientX; }}
      onPointerUp={(e) => {
        fingers.current = Math.max(0, fingers.current - 1);
        // A swipe steps; a pinch, or a swipe while pinch-zoomed in, only moves the picture.
        const pinched = (window.visualViewport?.scale ?? 1) > 1.01;
        if (touch.current !== null && !zoom && !pinched && Math.abs(e.clientX - touch.current) > 60) go(e.clientX < touch.current ? 1 : -1);
        touch.current = null;
      }}
      onPointerCancel={() => { fingers.current = 0; touch.current = null; }}>
      <div className="flex items-center gap-2 px-3 py-2 text-[13px]">
        <label className="flex items-center gap-2"><input type="checkbox" checked={selected} onChange={onSelect} />{t("gal.selectThis")}</label>
        <span className="min-w-0 flex-1 truncate text-center font-mono">{it.name}</span>
        <span className="tabular text-white/70">{index + 1} / {items.length}</span>
        <button ref={close} type="button" className="grid h-10 w-10 place-items-center rounded-lg hover:bg-white/10" aria-label={t("gal.close")} onClick={onClose}><X size={20} /></button>
      </div>
      <div className="relative grid min-h-0 place-items-center overflow-auto p-2">
        {kind === "image" && url && (
          before && mode === "side" ? (
            <div className={`grid max-w-full gap-2 select-none ${zoom ? "grid-cols-[max-content_max-content]" : "grid-cols-2"}`} data-compare="side">
              {[[before, t("gal.before")], [url, t("gal.after")]].map(([src, label]) => (
                <figure key={label} className="relative grid min-w-0 place-items-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={label} className={zoom ? "" : "max-h-[72dvh] max-w-full object-contain"} style={zoom && dim ? { width: dim[0] * zoom, maxWidth: "none" } : undefined}
                    onLoad={(e) => src === url && setDim([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])} />
                  <figcaption className="absolute start-2 top-2 rounded bg-black/60 px-1.5 text-[12px]">{label}</figcaption>
                </figure>
              ))}
            </div>
          ) : before && mode === "slider" ? (
            <div className="relative max-w-full select-none" data-compare="slider" style={zoom && dim ? { width: dim[0] * zoom } : undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={it.name} className={zoom ? "w-full max-w-none" : "max-h-[75dvh] max-w-full object-contain"} onLoad={(e) => setDim([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={before} alt="" className="absolute inset-0 h-full w-full object-contain" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
              <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(+e.target.value)} aria-label={t("gal.compare")} className="absolute inset-x-0 bottom-2 mx-auto w-2/3" />
              <span className="absolute start-2 top-2 rounded bg-black/60 px-1.5 text-[12px]">{t("gal.before")}</span>
              <span className="absolute end-2 top-2 rounded bg-black/60 px-1.5 text-[12px]">{t("gal.after")}</span>
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt={it.name} className={zoom ? "" : "max-h-[78dvh] max-w-full object-contain"} style={imgStyle} onLoad={(e) => setDim([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])} onDoubleClick={() => setZoom((z) => (z ? 0 : 1))} />
          )
        )}
        {kind === "pdf" && <div className="bg-white" style={{ width: pdfFit }}><PdfThumb file={it.blob} page={0} width={pdfFit} /></div>}
        {kind === "video" && url && <video src={url} controls className="max-h-[78dvh] max-w-full" />}
        {kind === "audio" && url && <audio src={url} controls className="w-[min(560px,90vw)]" />}
        {kind === "text" && <pre className="max-h-[78dvh] w-[min(900px,92vw)] overflow-auto whitespace-pre-wrap rounded-lg bg-white/5 p-4 text-[13px]">{text ?? ""}</pre>}
        {kind === "file" && <p className="text-white/70">{extOf(it.name).slice(1).toUpperCase() || "File"} · {size(it.blob.size, locale)}</p>}
        <button type="button" className="absolute start-2 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-black/50 disabled:opacity-30" aria-label={t("gal.prev")} disabled={index === 0} onClick={() => go(-1)}><ChevronLeft className="rtl:rotate-180" /></button>
        <button type="button" className="absolute end-2 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-black/50 disabled:opacity-30" aria-label={t("gal.next")} disabled={index === items.length - 1} onClick={() => go(1)}><ChevronRight className="rtl:rotate-180" /></button>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-2 text-[13px]">
        <span className="tabular text-white/70">{dim ? `${dim[0]} × ${dim[1]} px · ` : ""}{size(it.blob.size, locale)}{before && it.original ? ` (${t("gal.before").toLowerCase()} ${size(it.original.size, locale)})` : ""}</span>
        {(kind==="audio"||kind==="video")&&<Playback key={it.id} blob={it.blob}/>}
        {kind === "image" && <ImageCheck key={it.id} blob={it.blob} before={it.original}/>}
        {kind === "image" && before && it.original && (
          <span className={`rounded px-1.5 tabular ${it.blob.size <= it.original.size ? "bg-sky-500/20 text-sky-200" : "bg-amber-500/20 text-amber-200"}`} data-size-delta>
            {it.blob.size <= it.original.size ? t("gal.smaller", { pct: Math.floor((1 - it.blob.size / it.original.size) * 100) }) : t("gal.larger", { pct: Math.ceil((it.blob.size / it.original.size - 1) * 100) })}
          </span>
        )}
        {kind === "image" && before && (
          <span className="flex items-center rounded-lg bg-white/10 p-0.5" role="group" aria-label={t("gal.compare")}>
            {([["slider", t("gal.modeSlider")], ["side", t("gal.modeSide")], ["result", t("gal.modeResult")]] as const).map(([m, label]) => (
              <button key={m} type="button" aria-pressed={mode === m} className={`h-9 rounded-md px-2.5 ${mode === m ? "bg-white text-black" : "hover:bg-white/10"}`} onClick={() => setMode(m)} data-compare-mode={m}>{label}</button>
            ))}
          </span>
        )}
        {kind === "image" && (
          <>
            <button type="button" className="grid h-10 w-10 place-items-center rounded-lg hover:bg-white/10" aria-label={t("gal.zoomOut")} onClick={() => setZoom((z) => (z <= 1 ? 0 : z / 1.5))}><ZoomOut size={18} /></button>
            <button type="button" className="h-10 rounded-lg px-2 tabular hover:bg-white/10" onClick={() => setZoom((z) => (z ? 0 : 1))}>{zoom ? `${Math.round(zoom * 100)}%` : t("gal.fit")}</button>
            <button type="button" className="grid h-10 w-10 place-items-center rounded-lg hover:bg-white/10" aria-label={t("gal.zoomIn")} onClick={() => setZoom((z) => Math.min(8, (z || 1) * 1.5))}><ZoomIn size={18} /></button>
          </>
        )}
        <button type="button" className="flex h-10 items-center gap-1.5 rounded-lg bg-white px-3 font-medium text-black" onClick={() => save(it.blob, it.name)}><Download size={16} /> {t("gal.downloadOne")}</button>
      </div>
    </div>
  );
}
