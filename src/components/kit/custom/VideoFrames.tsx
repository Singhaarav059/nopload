"use client";

// Video to Images: play and scrub the video, step frame by frame and grab the
// one on screen, or take many at once (every N seconds or frames, N in all,
// keyframes, scene changes, a list of times) from a part of it chosen on the
// timeline. Blurry and repeated frames can be skipped. Every frame lands in
// the gallery, where the ones to keep are picked before saving.
import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, ChevronLeft, ChevronRight, FileUp, Square } from "lucide-react";
import type { KitTool, Opt, Vals } from "@/lib/kit/types";
import { bytes, nm, rg, sel, shownOpts, tog } from "@/lib/kit/types";
import { Options } from "../KitWorkspace";
import { N_, useKitT, type KitT } from "../words";
import { clearHandoff, peekHandoff } from "../handoff";
import { ResultGallery, type GalleryItem } from "@/components/ResultGallery";
import { NameTemplate, useNaming } from "@/components/NameTemplate";
import { makeName, unique } from "@/lib/naming";
import { imgFmt, encFrom } from "@/lib/kit/fmtopts";
import { encode, encodeUnder, extOf, type Fmt } from "@/lib/kit/lib/img";
import { IMAGE_FORMATS, type ImageFormatId } from "@/lib/formats";
import { fmtTime, parseTime } from "@/lib/kit/lib/audio";
import { estimate, extract, probe, type Filters, type Pick, type Probe } from "@/lib/kit/lib/vframes";

const FORMAT_OPTS: Opt[] = [
  ...imgFmt(N_("Save frames as"), "jpeg"),
  { ...sel("size", N_("Size"), [["orig", N_("Original")], ["w", N_("Width")], ["h", N_("Height")], ["long", N_("Long side")], ["pct", N_("Percent")]]), group: N_("Size") } as Opt,
  { ...nm("sizev", N_("Pixels"), 1280, 16, 16384, 1, "px"), when: { key: "size", is: ["w", "h", "long"] }, group: N_("Size") } as Opt,
  { ...rg("pct", N_("Percent"), 50, 1, 100, 1, "%"), when: { key: "size", is: ["pct"] }, group: N_("Size") } as Opt,
  { ...tog("sheet", N_("Also make a contact sheet (thumbnails with times)")), group: N_("Extras") } as Opt,
  { ...nm("cols", N_("Sheet columns"), 5, 1, 12), when: { key: "sheet", is: [true] }, group: N_("Extras") } as Opt,
];
// The settings above in the page language (keys and values stay as they are).
const localOpts = (opts: Opt[], t: KitT): Opt[] => opts.map((x) => {
  const y = { ...x, label: t(x.label), ...(x.group ? { group: t(x.group) } : {}), ...(x.help ? { help: t(x.help) } : {}) } as Opt;
  if (x.type === "select" && y.type === "select") y.choices = x.choices.map((c) => (Array.isArray(c) ? [c[0], t(c[1])] as [string, string] : c));
  return y;
});
const defaults = (opts: Opt[]) => Object.fromEntries(opts.map((o) => [o.key, o.default])) as Vals;
const WARN_AT = 500;
const clock = () => performance.now();

type Mode = Pick["kind"];

export default function VideoFrames({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [info, setInfo] = useState<Probe | null>(null);
  const [err, setErr] = useState("");
  const [now, setNow] = useState(0);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [mode, setMode] = useState<Mode>("seconds");
  const [every, setEvery] = useState(1);
  const [everyF, setEveryF] = useState(10);
  const [count, setCount] = useState(12);
  const [sens, setSens] = useState(5);
  const [list, setList] = useState("0:00, 0:05, 0:10");
  const [blurry, setBlurry] = useState(0);
  const [same, setSame] = useState(0);
  const [o, setO] = useState<Vals>(() => defaults(FORMAT_OPTS));
  const [naming, setNaming] = useNaming(tool.slug, { template: "{name}-{time}", prefix: "", suffix: "", start: 1 });
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [busy, setBusy] = useState<{ done: number; total: number; started: number; at: number; left?: number } | null>(null);
  const [note, setNote] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const stop = useRef<AbortController | null>(null);

  async function load(f?: File | null) {
    if (!f) return;
    setErr(""); setItems([]); setNote(""); setInfo(null);
    if (url) URL.revokeObjectURL(url);
    setFile(f); setUrl(URL.createObjectURL(f));
    try { const p = await probe(f); setInfo(p); setRange([0, p.duration]); }
    catch (e) { setErr((e as Error).message || t("This browser can't open that video.")); }
  }
  useEffect(() => {
    const f = peekHandoff()?.files.find((x) => x.type.startsWith("video/") || /\.(mp4|webm|mov|m4v|mkv)$/i.test(x.name));
    clearHandoff();
    if (f) queueMicrotask(() => void load(f));
    return () => { stop.current?.abort(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, for a file handed over

  const fps = info?.fps ?? 30;
  const base = (file?.name ?? "video").replace(/\.[^.]+$/, "");
  const fmt = String(o.fmt) as ImageFormatId;
  const pick = (): Pick | string => {
    if (mode === "seconds") return every > 0 ? { kind: "seconds", every } : t("Pick a gap above 0 seconds.");
    if (mode === "frames") return { kind: "frames", every: Math.max(1, Math.round(everyF)) };
    if (mode === "count") return count >= 1 ? { kind: "count", n: Math.round(count) } : t("Pick at least 1 frame.");
    if (mode === "keyframes") return { kind: "keyframes" };
    if (mode === "scenes") return { kind: "scenes", sensitivity: sens };
    const times = list.split(/[\s,;]+/).filter(Boolean).map(parseTime);
    if (!times.length || times.some((x) => !Number.isFinite(x))) return t("Write times like 0:05, 1:10.5 or 75, separated by commas.");
    return { kind: "list", times };
  };
  const p0 = pick();
  const howMany = info && typeof p0 !== "string" ? estimate(p0, range[0], range[1], fps) : 0;
  const size = useMemo(() => {
    if (!info) return [0, 0] as const;
    const W = info.width, H = info.height, v = Math.max(1, +o.sizev || 1);
    const k = o.size === "w" ? v / W : o.size === "h" ? v / H : o.size === "long" ? v / Math.max(W, H) : o.size === "pct" ? Math.max(1, +o.pct) / 100 : 1;
    const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
    return [even(W * k), even(H * k)] as const;
  }, [info, o.size, o.sizev, o.pct]);
  const ext = extOf(fmt as Fmt);
  const shown = localOpts(shownOpts(FORMAT_OPTS, o), t);
  const samples = Array.from({ length: 3 }, (_, i) => ({ name: base, n: i, w: size[0], h: size[1], time: range[0] + i * (mode === "seconds" ? every : 1), ext, format: IMAGE_FORMATS[fmt]?.label }));

  async function save(c: OffscreenCanvas | HTMLCanvasElement, time: number, n: number) {
    const cv = new OffscreenCanvas(c.width, c.height);
    cv.getContext("2d")!.drawImage(c, 0, 0);
    const x = encFrom(o), kb = +(o.e_kb ?? 0);
    const blob = kb > 0 && IMAGE_FORMATS[fmt]?.controls.includes("target") ? (await encodeUnder(cv, fmt as Fmt, kb * 1024, x)).blob : await encode(cv, fmt as Fmt, +(o.q ?? 0.9), true, x);
    return { name: makeName(naming, { name: base, n, w: cv.width, h: cv.height, time, ext, format: IMAGE_FORMATS[fmt]?.label }), blob, detail: fmtTime(time) } satisfies GalleryItem;
  }

  // The frame on screen, as it is.
  async function grab() {
    const v = video.current;
    if (!v || !info) return;
    const c = new OffscreenCanvas(size[0], size[1]);
    c.getContext("2d")!.drawImage(v, 0, 0, size[0], size[1]);
    const it = await save(c, v.currentTime, items.filter((x) => x.detail !== t("Contact sheet")).length);
    setItems((all) => { const next = [...all, it]; const names = unique(next.map((x) => x.name)); return next.map((x, i) => ({ ...x, name: names[i] })); });
  }
  const step = (frames: number) => { const v = video.current; if (!v) return; v.pause(); v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + frames / fps)); };

  async function run() {
    if (!file || !info || typeof p0 === "string") return;
    const ctl = new AbortController();
    stop.current = ctl;
    const got: GalleryItem[] = [], thumbs: { blob: Blob; time: number }[] = [];
    const started = clock();
    setItems([]); setNote(""); setErr("");
    setBusy({ done: 0, total: howMany, started, at: range[0] });
    const filters: Filters = { skipBlurry: blurry, skipSame: same };
    const job = extract(file, info, p0, range[0], range[1], size[0], size[1], filters, ctl.signal, (at) => setBusy((b) => (b ? { ...b, at } : b)));
    try {
      for await (const fr of job.frames) {
        got.push(await save(fr.canvas, fr.time, fr.index));
        if (o.sheet) {
          const th = new OffscreenCanvas(240, Math.max(2, Math.round((240 * fr.canvas.height) / fr.canvas.width)));
          th.getContext("2d")!.drawImage(fr.canvas, 0, 0, th.width, th.height);
          thumbs.push({ blob: await th.convertToBlob({ type: "image/jpeg", quality: 0.75 }), time: fr.time });
        }
        // Show what's ready every few frames, so a long run can be looked at (and stopped) as it goes.
        if (got.length % 12 === 1) setItems([...got]);
        const done = got.length, spent = clock() - started;
        setBusy((b) => (b ? { ...b, done, left: done > 2 && b.total ? ((spent / done) * Math.max(0, b.total - done)) / 1000 : undefined } : b));
      }
    } catch (e) { setErr((e as Error).message || t("Reading the video failed.")); }
    const names = unique(got.map((x) => x.name));
    const all = got.map((x, i) => ({ ...x, name: names[i] }));
    if (o.sheet && thumbs.length) all.unshift({ name: `${base}-contact-sheet.jpg`, blob: await sheet(thumbs, Math.max(1, +o.cols || 5), file.name), detail: t("Contact sheet") });
    setItems(all);
    const sk = job.skipped, parts = [t("{n|one:# frame|other:# frames}", { n: got.length })];
    if (sk.blurry) parts.push(t("{n} blurry skipped", { n: sk.blurry }));
    if (sk.same) parts.push(t("{n} repeats skipped", { n: sk.same }));
    if (ctl.signal.aborted) parts.push(t("stopped early: these are the frames made so far"));
    if (!info.exact) parts.push(t("times are as close as this browser can seek"));
    setNote(parts.join(" · "));
    setBusy(null);
    stop.current = null;
  }

  const pct = busy ? Math.min(1, Math.max(0, (busy.at - range[0]) / Math.max(0.001, range[1] - range[0]))) : 0;

  if (!file) return (
    <div className="card grid place-items-center gap-3 p-10 text-center" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void load(e.dataTransfer.files[0]); }}>
      <FileUp className="text-muted" />
      <label className="btn btn-primary cursor-pointer">{t("Choose a video")}<input type="file" accept={tool.accept ?? "video/*"} className="sr-only" onChange={(e) => void load(e.target.files?.[0])} /></label>
      <p className="text-[13px] text-muted">{t("MP4, WebM, MOV or MKV. It stays on this device.")}</p>
      {err && <p role="alert" className="text-danger">{err}</p>}
    </div>
  );

  return (
    <div className="grid gap-4" data-vframes>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="card grid gap-3 p-3" onKeyDown={(e) => {
          if ((e.target as HTMLElement).tagName === "INPUT" || (e.target as HTMLElement).tagName === "TEXTAREA") return;
          if (e.key === "," || e.key === ".") { e.preventDefault(); step(e.key === "," ? -1 : 1); }
          else if (e.key === "g" || e.key === "G") { e.preventDefault(); void grab(); }
          else if (e.key === "[") setRange(([, b]) => [Math.min(now, b), b]);
          else if (e.key === "]") setRange(([a]) => [a, Math.max(now, a)]);
        }}>
          <video ref={video} src={url} controls playsInline className="max-h-[60vh] w-full rounded-lg bg-black" onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} onSeeked={(e) => setNow(e.currentTarget.currentTime)} />
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <button type="button" className="icon-btn h-11 w-11" aria-label={t("Back one frame (,)")} onClick={() => step(-1)}><ChevronLeft size={18} /></button>
            <span className="tabular min-w-20 text-center">{fmtTime(now)}</span>
            <button type="button" className="icon-btn h-11 w-11" aria-label={t("Forward one frame (.)")} onClick={() => step(1)}><ChevronRight size={18} /></button>
            <button type="button" className="btn btn-sm h-11" onClick={() => void grab()} data-vframes-grab><Camera size={15} /> {t("Grab this frame (G)")}</button>
            <span className="ms-auto text-muted">{info ? `${info.width} × ${info.height} · ${fps.toFixed(fps % 1 ? 2 : 0)} fps · ${fmtTime(info.duration)}` : t("Reading…")}</span>
          </div>
          {info && (
            <fieldset className="grid gap-2 text-[13px]">
              <legend className="mb-1 font-medium text-muted">{t("Part of the video")}</legend>
              <div className="relative h-8" aria-hidden>
                <div className="absolute inset-y-3 inset-x-0 rounded bg-line" />
                <div className="absolute inset-y-3 rounded bg-ink/60" style={{ left: `${(range[0] / info.duration) * 100}%`, right: `${100 - (range[1] / info.duration) * 100}%` }} />
                <div className="absolute inset-y-1 w-0.5 bg-danger" style={{ left: `${(now / info.duration) * 100}%` }} />
                {busy && <div className="absolute inset-y-3 rounded bg-emerald-500/70" style={{ left: `${(range[0] / info.duration) * 100}%`, width: `${pct * ((range[1] - range[0]) / info.duration) * 100}%` }} />}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1">{t("From")} <input type="range" min={0} max={info.duration} step={1 / fps} value={range[0]} onChange={(e) => setRange(([, b]) => [Math.min(+e.target.value, b), b])} aria-label={t("Start")} /></label>
                <label className="grid gap-1">{t("To")} <input type="range" min={0} max={info.duration} step={1 / fps} value={range[1]} onChange={(e) => setRange(([a]) => [a, Math.max(+e.target.value, a)])} aria-label={t("End")} /></label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="tabular">{fmtTime(range[0])} – {fmtTime(range[1])} ({fmtTime(range[1] - range[0])})</span>
                <button type="button" className="pill h-9 px-3" onClick={() => setRange(([, b]) => [Math.min(now, b), b])}>{t("Start here ([)")}</button>
                <button type="button" className="pill h-9 px-3" onClick={() => setRange(([a]) => [a, Math.max(now, a)])}>{t("End here (])")}</button>
                <button type="button" className="pill h-9 px-3" onClick={() => setRange([0, info.duration])}>{t("Whole video")}</button>
              </div>
            </fieldset>
          )}
        </div>

        <aside className="card grid content-start gap-4 p-4 text-[13px]">
          <label className="grid gap-1 font-medium text-muted">{t("Take")}
            <select className="field" value={mode} onChange={(e) => setMode(e.target.value as Mode)} data-vframes-mode>
              <option value="seconds">{t("Every few seconds")}</option>
              <option value="frames">{t("Every few frames")}</option>
              <option value="count">{t("A number of frames, evenly")}</option>
              <option value="keyframes">{t("Keyframes (the file's own)")}</option>
              <option value="scenes">{t("Scene changes")}</option>
              <option value="list">{t("At these times")}</option>
            </select>
          </label>
          {mode === "seconds" && <label className="grid gap-1 font-medium text-muted">{t("Every (seconds)")}<input className="field tabular" type="number" min={0.001} step="any" value={every} onChange={(e) => setEvery(+e.target.value)} /></label>}
          {mode === "frames" && <label className="grid gap-1 font-medium text-muted">{t("Every (frames)")}<input className="field tabular" type="number" min={1} step={1} value={everyF} onChange={(e) => setEveryF(+e.target.value)} /><span className="font-normal">{t("1 = every single frame ({n} in this part)", { n: Math.round((range[1] - range[0]) * fps) })}</span></label>}
          {mode === "count" && <label className="grid gap-1 font-medium text-muted">{t("Frames")}<input className="field tabular" type="number" min={1} step={1} value={count} onChange={(e) => setCount(+e.target.value)} /></label>}
          {mode === "scenes" && <label className="grid gap-1 font-medium text-muted">{t("Sensitivity: {n}", { n: sens })}<input type="range" min={1} max={10} value={sens} onChange={(e) => setSens(+e.target.value)} /><span className="font-normal">{t("1 finds only hard cuts; 10 small changes too.")}</span></label>}
          {mode === "list" && <label className="grid gap-1 font-medium text-muted">{t("Times")}<textarea className="field font-mono" rows={3} value={list} onChange={(e) => setList(e.target.value)} /><span className="font-normal">{t("Like 0:05, 1:10.5 or 75 (seconds).")}</span></label>}
          {mode === "keyframes" && !info?.exact && <p className="text-danger" role="alert">{t("This browser can't read this video's keyframes. Pick another way, or try Chrome or Edge.")}</p>}

          <fieldset className="grid gap-2">
            <legend className="mb-1 font-medium text-muted">{t("Skip")}</legend>
            <label className="grid gap-1">{blurry ? t("Blurry frames: level {n}", { n: blurry }) : t("Blurry frames: off")}<input type="range" min={0} max={10} value={blurry} onChange={(e) => setBlurry(+e.target.value)} /></label>
            <label className="grid gap-1">{same ? t("Repeats (nearly the same as the last one kept): level {n}", { n: same }) : t("Repeats (nearly the same as the last one kept): off")}<input type="range" min={0} max={10} value={same} onChange={(e) => setSame(+e.target.value)} /></label>
          </fieldset>

          <Options opts={shown} o={o} setO={setO} slug={tool.slug} layout="stack" />
          <p className="text-muted tabular">{t("Each frame: {w} × {h} px", { w: size[0], h: size[1] })}</p>
          <NameTemplate value={naming} onChange={setNaming} samples={samples} />

          {typeof p0 === "string" ? <p role="alert" className="text-danger">{p0}</p> : (
            <p className={howMany > WARN_AT ? "text-danger" : "text-muted"} data-vframes-estimate>
              {mode === "keyframes" || mode === "scenes" ? t("Found while reading.") : t("{n|one:About # frame.|other:About # frames.}", { n: howMany })}
              {howMany > WARN_AT && mode !== "keyframes" && mode !== "scenes" ? ` ${t("That's a lot: it takes a while, and the ZIP gets big. You can stop at any time and keep what's done.")}` : ""}
            </p>
          )}
          {busy ? (
            <div className="grid gap-2" aria-live="polite">
              <div className="h-2 overflow-hidden rounded bg-line"><div className="h-full bg-ink" style={{ width: `${(busy.total ? Math.min(1, busy.done / busy.total) : pct) * 100}%` }} /></div>
              <span className="tabular">{busy.left !== undefined ? t("{n} made · about {time} left", { n: busy.done, time: fmtTime(busy.left) }) : t("{n} made", { n: busy.done })}</span>
              <button type="button" className="btn h-11" onClick={() => stop.current?.abort()}><Square size={14} /> {t("Stop and keep these")}</button>
            </div>
          ) : (
            <button type="button" className="btn btn-primary btn-lg w-full" disabled={!info || typeof p0 === "string" || (mode === "keyframes" && !info.exact)} onClick={() => void run()} data-vframes-run>{t("Extract frames")}</button>
          )}
          <label className="text-muted">{t("Another video")} <input type="file" accept={tool.accept ?? "video/*"} className="text-[12px]" onChange={(e) => void load(e.target.files?.[0])} /></label>
          {err && <p role="alert" className="text-danger">{err}</p>}
        </aside>
      </div>
      {items.length > 0 && <div className="card p-4"><ResultGallery tool={tool.slug} naming={false} items={items} zipName={`${base}-frames.zip`} note={note || `${items.length} · ${bytes(items.reduce((a, x) => a + x.blob.size, 0))}`} /></div>}
    </div>
  );
}

// Thumbnails in a grid with their times; at most 100, spread evenly over all of them.
async function sheet(thumbs: { blob: Blob; time: number }[], cols: number, title: string) {
  const pickN = Math.min(100, thumbs.length), chosen = Array.from({ length: pickN }, (_, i) => thumbs[Math.floor((i * thumbs.length) / pickN)]);
  const imgs = await Promise.all(chosen.map((t) => createImageBitmap(t.blob)));
  const w = imgs[0].width, h = imgs[0].height, gap = 8, head = 44, label = 20, rows = Math.ceil(imgs.length / cols);
  const c = new OffscreenCanvas(cols * (w + gap) + gap, head + rows * (h + label + gap)), g = c.getContext("2d")!;
  g.fillStyle = "#111827"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#f9fafb"; g.font = "600 16px system-ui, sans-serif"; g.fillText(title.slice(0, 90), gap, 28);
  g.font = "12px system-ui, sans-serif";
  imgs.forEach((im, i) => {
    const x = gap + (i % cols) * (w + gap), y = head + Math.floor(i / cols) * (h + label + gap);
    g.drawImage(im, x, y);
    g.fillStyle = "#d1d5db"; g.fillText(fmtTime(chosen[i].time), x + 2, y + h + 14);
  });
  return c.convertToBlob({ type: "image/jpeg", quality: 0.88 });
}
