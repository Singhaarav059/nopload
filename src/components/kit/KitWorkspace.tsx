"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

const noop = () => () => {};
import { Check, ClipboardPaste, Copy, Download, FileUp, Loader2, Play, RotateCcw, X } from "lucide-react";
import type { FamilyId, KitTool, Opt, Out, Vals } from "@/lib/kit/types";
import { bytes } from "@/lib/kit/types";
import { rememberRecent } from "./KitSearch";
import { ToolObject } from "@/components/three/ToolObject";
import { accepts, clearHandoff, peekHandoff } from "./handoff";

// A family's tools, code and all, loaded when one of them opens.
const LOADERS: Record<FamilyId, () => Promise<KitTool[]>> = {
  text: () => import("@/lib/kit/text").then((m) => m.TEXT_TOOLS),
  developer: () => import("@/lib/kit/developer").then((m) => m.DEV_TOOLS),
  data: () => import("@/lib/kit/data").then((m) => m.DATA_TOOLS),
  utilities: () => import("@/lib/kit/utilities").then((m) => m.UTILITY_TOOLS),
  business: () => import("@/lib/kit/business").then((m) => m.BUSINESS_TOOLS),
  security: () => import("@/lib/kit/security").then((m) => m.SECURITY_TOOLS),
  design: () => import("@/lib/kit/design").then((m) => m.DESIGN_TOOLS),
  images: () => import("@/lib/kit/images").then((m) => m.IMAGE_TOOLS),
  files: () => import("@/lib/kit/files").then((m) => m.FILE_TOOLS),
  social: () => import("@/lib/kit/social").then((m) => m.SOCIAL_TOOLS),
  media: () => import("@/lib/kit/media").then((m) => m.MEDIA_TOOLS),
  pdf: () => import("@/lib/kit/pdf").then((m) => m.PDF_EXTRA_TOOLS),
};

// Screens built for one job (timers, recorders, testers), by name.
const CUSTOM: Record<string, React.LazyExoticComponent<React.ComponentType<{ tool: KitTool }>>> = {
  keyboard: lazy(() => import("./custom/Keyboard")),
  stopwatch: lazy(() => import("./custom/Timers").then((m) => ({ default: m.Stopwatch }))),
  timer: lazy(() => import("./custom/Timers").then((m) => ({ default: m.Countdown }))),
  pomodoro: lazy(() => import("./custom/Timers").then((m) => ({ default: m.Pomodoro }))),
  metronome: lazy(() => import("./custom/Timers").then((m) => ({ default: m.Metronome }))),
  recorder: lazy(() => import("./custom/Recorder")),
  playground: lazy(() => import("./custom/Playground")),
  csv: lazy(() => import("./custom/CsvStudio")),
  photo: lazy(() => import("./custom/PhotoEditor")),
  color: lazy(() => import("./custom/ColorPicker")),
  qrscan: lazy(() => import("./custom/QrScanner")),
  worldclock: lazy(() => import("./custom/Timers").then((m) => ({ default: m.WorldClock }))),
  camera: lazy(() => import("./custom/WebcamPhoto")),
  redact: lazy(() => import("./custom/ImageRedact")),
  folder: lazy(() => import("./custom/FolderInspector")),
  slides: lazy(() => import("./custom/PdfSlideshow")),
  http: lazy(() => import("./custom/HttpClient")),
  tts: lazy(() => import("./custom/TextToSpeech")),
};

const defaults = (opts: Opt[] = []) => Object.fromEntries(opts.map((o) => [o.key, o.default])) as Vals;

export function KitWorkspace({ slug, family }: { slug: string; family: FamilyId }) {
  const [tool, setTool] = useState<KitTool | null>(null);
  useEffect(() => {
    rememberRecent(slug);
    let live = true;
    LOADERS[family]().then((all) => live && setTool(all.find((t) => t.slug === slug) ?? null));
    return () => { live = false; };
  }, [slug, family]);
  if (!tool) return <div className="mx-auto grid min-h-[320px] max-w-[1080px] place-items-center"><Loader2 className="animate-spin text-muted" /></div>;
  if (tool.custom) {
    const C = CUSTOM[tool.custom];
    return (
      <div data-kit-tool={tool.slug} className="mx-auto max-w-[1080px]">
        <Suspense fallback={<div className="grid min-h-[320px] place-items-center"><Loader2 className="animate-spin text-muted" /></div>}>
          <C tool={tool} />
        </Suspense>
      </div>
    );
  }
  return <Generic tool={tool} />;
}

function Generic({ tool }: { tool: KitTool }) {
  const [o, setO] = useState<Vals>(() => defaults(tool.opts));
  const fileInput = tool.input === "file" || tool.input === "files";
  // A file dropped on "Drop anything" arrives already loaded.
  const [text, setText] = useState(() => (tool.input === "text" && peekHandoff()?.text) || tool.sample || "");
  const [text2, setText2] = useState(tool.sample2 ?? "");
  const [files, setFiles] = useState<File[]>(() => { const ok = fileInput ? (peekHandoff()?.files ?? []).filter((f) => accepts(tool.accept, f)) : []; return tool.input === "files" ? ok : ok.slice(0, 1); });
  useEffect(() => clearHandoff(), []);
  const [out, setOut] = useState<Out | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const job = useRef(0);
  // Generators and file tools that are cheap run by themselves too.
  const auto = tool.live !== false && !(tool.input === "none" && tool.live === undefined);

  const run = useCallback(async () => {
    if (!tool.run) return;
    if (fileInput && !files.length) { setOut(null); return; }
    const id = ++job.current;
    setBusy(true);
    setProgress(0);
    try {
      // A number field left empty means its default, not "not a number".
      const vals = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" && Number.isNaN(v) ? (tool.opts?.find((x) => x.key === k)?.default ?? v) : v])) as Vals;
      const r = await tool.run({ text, text2, files, o: vals, progress: (p) => id === job.current && setProgress(p) });
      if (id === job.current) setOut(r);
    } catch (e) {
      if (id === job.current) setOut({ error: (e as Error)?.message || String(e) });
    } finally {
      if (id === job.current) setBusy(false);
    }
  }, [tool, text, text2, files, o, fileInput]);

  useEffect(() => {
    if (!auto) return;
    const h = setTimeout(run, fileInput ? 250 : 120);
    return () => clearTimeout(h);
  }, [auto, run, fileInput]);

  // Generators show a first result straight away.
  const first = useRef(false);
  useEffect(() => {
    if (first.current || auto || fileInput) return;
    first.current = true;
    run();
  }, [auto, fileInput, run]);

  const visible = (tool.opts ?? []).filter((x) => !x.when || x.when.is.includes(o[x.when.key] as string | boolean));
  const wide = tool.input === "two";
  const changed = (tool.opts ?? []).some((x) => o[x.key] !== x.default);
  const needsButton = !auto || (fileInput && tool.live === false);
  const action = tool.actionLabel ?? (tool.input === "none" ? "Generate" : fileInput ? `Process ${tool.input === "files" && files.length > 1 ? `${files.length} files` : "file"}` : "Run");
  const button = needsButton && (
    <button type="button" className="btn btn-primary kw-go" onClick={run} disabled={busy || (fileInput && !files.length)}>
      {busy ? <Loader2 size={16} className="animate-spin" /> : tool.input === "none" ? <RotateCcw size={16} /> : <Play size={16} />}
      {busy ? "Working…" : action}
    </button>
  );
  const panel = visible.length > 0 || needsButton;

  return (
    <div data-kit-tool={tool.slug} className={`kw ${panel ? "kw-split" : ""}`}>
      <div className="kw-main">
        {tool.input === "text" && (
          <Area label={tool.inputLabel ?? "Input"} value={text} onChange={setText} onClear={() => setText("")} sample={tool.sample} />
        )}
        {wide && (
          <div className="grid gap-4 md:grid-cols-2">
            <Area label={tool.inputLabel ?? "Original"} value={text} onChange={setText} onClear={() => setText("")} sample={tool.sample} />
            <Area label={tool.input2Label ?? "Changed"} value={text2} onChange={setText2} onClear={() => setText2("")} sample={tool.sample2} />
          </div>
        )}
        {fileInput && <Drop tool={tool} files={files} setFiles={setFiles} />}
        {busy && progress > 0 && progress < 1 && <Working family={tool.family} />}
        {busy && progress > 0 && progress < 1 && (
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-brand transition-[width]" style={{ width: `${progress * 100}%` }} /></div>
        )}
        <section aria-live="polite" aria-busy={busy} className="kw-out min-w-0">
          {out != null && <Result out={out} tool={tool} />}
          {out == null && fileInput && !files.length && <p className="kw-empty">{tool.emptyHint ?? `Add ${tool.input === "files" ? "files" : "a file"} to see the result here.`}</p>}
        </section>
      </div>
      {panel && (
        <aside className="kw-panel" aria-label="Settings">
          {visible.length > 0 && (
            <div className="kw-panel-head">
              <h2 className="kw-panel-title">Settings</h2>
              {changed && <button type="button" className="kw-reset" onClick={() => setO(defaults(tool.opts))}><RotateCcw size={13} /> Reset</button>}
            </div>
          )}
          {visible.length > 0 && <Options opts={visible} o={o} setO={setO} slug={tool.slug} layout="stack" />}
          {button}
        </aside>
      )}
    </div>
  );
}

function Area({ label, value, onChange, onClear, sample }: { label: string; value: string; onChange: (v: string) => void; onClear: () => void; sample?: string }) {
  const words = value.trim() ? value.trim().split(/\s+/).length : 0;
  const lineCount = value ? value.split("\n").length : 0;
  return (
    <div className="card kw-area">
      <span className="kw-area-head">
        <label className="kw-area-label" htmlFor={`area-${label}`}>{label}</label>
        <span className="flex items-center gap-1.5">
          <span className="tabular kw-count">{[...value].length.toLocaleString()} chars · {words.toLocaleString()} words · {lineCount.toLocaleString()} lines</span>
          <PasteBtn onPaste={onChange} />
          {!value && sample && <button type="button" className="btn btn-quiet btn-sm" onClick={() => onChange(sample)}>Sample</button>}
          {value && <button type="button" onClick={onClear} className="btn btn-quiet btn-sm" aria-label={`Clear ${label}`}><X size={14} /> Clear</button>}
        </span>
      </span>
      <textarea id={`area-${label}`} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} rows={8} className="field min-h-[200px] resize-y font-mono text-[14px] leading-relaxed" />
    </div>
  );
}

function PasteBtn({ onPaste }: { onPaste: (v: string) => void }) {
  const can = useSyncExternalStore(noop, () => !!navigator.clipboard?.readText, () => false);
  if (!can) return null;
  return <button type="button" className="btn btn-quiet btn-sm" onClick={async () => { try { onPaste(await navigator.clipboard.readText()); } catch { /* clipboard blocked */ } }}><ClipboardPaste size={14} /> Paste</button>;
}

function Drop({ tool, files, setFiles }: { tool: KitTool; files: File[]; setFiles: (f: File[]) => void }) {
  const [over, setOver] = useState(false);
  const many = tool.input === "files";
  const add = (list: FileList | null) => {
    if (!list?.length) return;
    const arr = Array.from(list);
    setFiles(many ? [...files, ...arr] : arr.slice(0, 1));
  };
  // Pasting an image or file works too.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA)$/.test(el?.tagName)) return;
      if (e.clipboardData?.files.length) add(e.clipboardData.files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
      className={`dropzone rounded-[20px] border-[1.5px] border-dashed p-5 transition-colors ${over ? "border-ink bg-surface" : "border-line-strong bg-surface-2"}`}
    >
      <div className="flex flex-wrap items-center gap-3">
        <label className="btn btn-primary cursor-pointer">
          <FileUp size={16} /> {files.length && many ? "Add files" : files.length ? "Choose another" : many ? "Choose files" : "Choose a file"}
          <input type="file" className="sr-only" multiple={many} accept={tool.accept} onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        </label>
        <span className="text-[14px] text-muted">or drop {many ? "files" : "a file"} here, or paste. Nothing is uploaded.</span>
      </div>
      {files.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2">
          {files.map((f, i) => (
            <li key={i} className="pill h-8 gap-2 ps-3 pe-1">
              <span className="max-w-[220px] truncate">{f.name}</span>
              <span className="tabular text-muted">{bytes(f.size)}</span>
              <button type="button" aria-label={`Remove ${f.name}`} className="icon-btn h-6 w-6" onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={12} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Ranges whose max is the real end, not just as far as the slider goes:
// shares (0–1, or % of something), angles, 8-bit levels, colour distances and
// audio levels past which the result breaks or clips. The rest take a typed
// value up to 10 times the slider's reach.
const HARD_KEYS = new Set(["q", "op", "opacity", "alpha", "amt", "sev", "vol", "deg", "angle", "rot", "hue", "tol", "soft", "t", "th", "cents", "pitch", "dark", "sh", "gs", "inv", "sep", "contrast", "border", "a", "skx", "sky", "rx", "ry", "x", "y", "w", "h", "cw", "ch", "target"]);
const HARD = new Set([
  "rounded-corners:r", "square-image:pad", "favicon-generator:pad", "circle-crop:rw", "text-favicon:size", "logo-watermark:size",
  "adjust-image:b", "adjust-image:c", "neumorphism-generator:int", "wave-generator:height", "border-radius-generator:tl", "border-radius-generator:tr",
  "border-radius-generator:br", "border-radius-generator:bl", "border-radius-generator:tl2", "border-radius-generator:tr2", "border-radius-generator:br2",
  "border-radius-generator:bl2", "text-to-speech:rate", "video-speed-changer:s", "frequency-sweep:b", "tone-generator:f", "ringtone-maker:len",
]);
export function typedRange(slug: string, x: Extract<Opt, { type: "range" }>): [number, number] {
  const hard = x.hard ?? (HARD.has(`${slug}:${x.key}`) || HARD_KEYS.has(x.key) || /%|°|deg/.test(x.unit ?? "") || (x.min >= 0 && x.max <= 1));
  if (hard) return [x.typedMin ?? x.min, x.typedMax ?? x.max];
  const reach = x.max - Math.min(0, x.min);
  return [x.typedMin ?? (x.min < 0 ? x.min * 10 : x.min), x.typedMax ?? x.max + reach * 9];
}

// The value that stands for "Custom…" in a select (no tool uses it as a choice).
const OWN = "__custom__";

export function Options({ opts, o, setO, slug = "", layout = "grid" }: { opts: Opt[]; o: Vals; setO: React.Dispatch<React.SetStateAction<Vals>>; slug?: string; layout?: "grid" | "stack" }) {
  const set = (k: string, v: string | number | boolean) => setO((p) => ({ ...p, [k]: v }));
  // Selects whose Custom… was picked: the field stays while a value is typed or
  // cleared, even when it passes a choice ("1" on the way to "12", "" = Detect).
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  // Image options: the last file picked wasn't a PNG or JPEG within the size.
  const [pickError, setPickError] = useState<Record<string, boolean>>({});
  return (
    <div className={layout === "stack" ? "kw-opts" : "card grid gap-x-5 gap-y-3 p-4 sm:grid-cols-2 lg:grid-cols-3"}>
      {opts.map((x, i) => {
        const head = layout === "stack" && x.group && x.group !== opts[i - 1]?.group ? <p key={`g-${x.group}`} className="kw-group">{x.group}</p> : null;
        const help = x.help ? <span className="kw-help">{x.help}</span> : null;
        const field = (() => {
        const id = `opt-${x.key}`;
        const v = o[x.key];
        if (x.type === "toggle") {
          return (
            <label key={x.key} className="flex min-h-10 cursor-pointer items-center gap-3 text-[14px]">
              <input type="checkbox" checked={!!v} onChange={(e) => set(x.key, e.target.checked)} className="h-4 w-4 accent-(--brand)" />
              {x.label}
            </label>
          );
        }
        if (x.type === "range") {
          const [lo, hi] = typedRange(slug, x);
          return (
            <div key={x.key} className="grid gap-1.5 text-[13px] font-medium text-muted">
              <span className="flex items-center justify-between gap-2">
                <label htmlFor={id}>{x.label}</label>
                <span className="flex items-center gap-1 text-ink">
                  <NumberBox label={`${x.label} value`} value={Number(v)} min={lo} max={hi} step={x.step ?? 1} onChange={(n) => set(x.key, n)}
                    className="h-8 w-[5.5rem] py-0 text-end" />
                  {x.unit && <span className="text-muted">{x.unit}</span>}
                </span>
              </span>
              <input id={id} type="range" min={x.min} max={x.max} step={x.step ?? 1} value={Number(v)} onChange={(e) => set(x.key, +e.target.value)} className="h-10 accent-(--brand)" />
            </div>
          );
        }
        if (x.type === "image") {
          const max = x.maxBytes ?? 4 * 1024 * 1024;
          return (
            <div key={x.key} className="grid gap-1.5 text-[13px] font-medium text-muted">
              <label htmlFor={id}>{x.label}</label>
              <span className="flex items-center gap-2">
                {v ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={String(v)} alt="" className="h-10 max-w-24 rounded border border-line bg-surface object-contain" />
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => set(x.key, "")}>Remove</button>
                  </>
                ) : null}
                <input id={id} type="file" accept="image/png,image/jpeg" className="min-w-0 flex-1 text-[13px]"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f) return;
                    if (f.size > max || !/^image\/(png|jpeg)$/.test(f.type)) { setPickError((p) => ({ ...p, [x.key]: true })); return; }
                    setPickError((p) => ({ ...p, [x.key]: false }));
                    const r = new FileReader();
                    r.onload = () => set(x.key, String(r.result));
                    r.readAsDataURL(f);
                  }} />
              </span>
              {pickError[x.key] && <span role="alert" className="text-[12px] font-normal text-danger">A PNG or JPEG of at most {Math.round(max / 1048576)} MB.</span>}
            </div>
          );
        }
        const own = x.type === "select" && x.custom && (picked[x.key] || !x.choices.some((c) => (Array.isArray(c) ? c[0] : c) === String(v))) ? x.custom : undefined;
        return (
          <label key={x.key} htmlFor={id} className={`grid gap-1.5 text-[13px] font-medium text-muted ${x.type === "textarea" && layout === "grid" ? "sm:col-span-2 lg:col-span-3" : ""}`}>
            <span className="flex justify-between gap-2">
              {x.label}
            </span>
            {x.type === "select" ? (
              <>
                <select id={id} className="field" value={own ? OWN : String(v)} onChange={(e) => {
                  const mine = e.target.value === OWN;
                  setPicked((p) => ({ ...p, [x.key]: mine }));
                  set(x.key, mine && x.custom ? x.custom.default : e.target.value);
                }}>
                  {x.choices.map((c) => { const [val, lab] = Array.isArray(c) ? c : [c, c]; return <option key={val} value={val}>{lab}</option>; })}
                  {x.custom && <option value={OWN}>Custom…</option>}
                </select>
                {own?.kind === "number" && (
                  <NumberBox label={`${x.label}, custom`} value={Number(v)} min={own.min} max={own.max} step={own.step ?? "any"} unit={own.unit} onChange={(n) => set(x.key, String(n))} />
                )}
                {own?.kind === "text" && (
                  <input aria-label={`${x.label}, custom`} className="field font-mono" value={String(v)} placeholder={own.placeholder} onChange={(e) => set(x.key, e.target.value)} />
                )}
              </>
            ) : x.type === "textarea" ? (
              <textarea id={id} className="field font-mono text-[13px]" rows={x.rows ?? 4} value={String(v)} placeholder={x.placeholder} onChange={(e) => set(x.key, e.target.value)} />
            ) : x.type === "color" ? (
              <span className="flex gap-2">
                <input id={id} type="color" value={/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : "#000000"} onChange={(e) => set(x.key, e.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-line bg-surface p-1" />
                <input aria-label={`${x.label} value`} className="field font-mono" value={String(v)} onChange={(e) => set(x.key, e.target.value)} />
              </span>
            ) : x.type === "number" ? (
              <span className="relative">
                {/* max is only a hint, left off the field so it isn't shown as an error: a typed value past it reaches the tool, which checks what it must. */}
                <input id={id} type="number" inputMode="decimal" className="field tabular" min={x.min} step={x.step ?? "any"} value={Number.isNaN(Number(v)) ? "" : String(v)} onChange={(e) => set(x.key, e.target.value === "" ? NaN : +e.target.value)} />
                {x.unit && <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">{x.unit}</span>}
              </span>
            ) : (
              <input id={id} type={x.type === "date" ? "date" : x.type === "datetime" ? "datetime-local" : "text"} className="field" value={String(v)} placeholder={"placeholder" in x ? x.placeholder : undefined} onChange={(e) => set(x.key, e.target.value)} />
            )}
          </label>
        );
        })();
        return head || help ? <div key={x.key} className="kw-opt">{head}{field}{help}</div> : field;
      })}
    </div>
  );
}

// A number typed freely: a keystroke that makes a number in [min, max] counts
// at once; anything else is brought into range when the field is left.
function NumberBox({ label, value, min, max, step, unit, className = "", onChange }: {
  label: string; value: number; min: number; max: number; step: number | "any"; unit?: string; className?: string; onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const ok = (n: number) => Number.isFinite(n) && n >= min && n <= max;
  return (
    <span className="relative block">
      <input type="number" inputMode="decimal" aria-label={label} className={`field tabular ${unit ? "pe-12" : ""} ${className}`} min={min} max={max} step={step}
        value={draft ?? (Number.isFinite(value) ? String(value) : "")}
        onChange={(e) => { const t = e.target.value; setDraft(t); if (t.trim() !== "" && ok(Number(t))) onChange(Number(t)); }}
        onBlur={() => {
          if (draft === null) return;
          const n = Number(draft);
          onChange(draft.trim() === "" || !Number.isFinite(n) ? (ok(value) ? value : min) : Math.min(max, Math.max(min, n)));
          setDraft(null);
        }} />
      {unit && <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">{unit}</span>}
    </span>
  );
}

function useUrl(blob: Blob | null) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : ""), [blob]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return url;
}

function CopyBtn({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn btn-quiet btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1400); } catch { /* clipboard blocked */ } }}>
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? "Copied" : label}
    </button>
  );
}

function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function DlBtn({ blob, name, label = "Download" }: { blob: Blob; name: string; label?: string }) {
  return <button type="button" className="btn btn-primary btn-sm" onClick={() => save(blob, name)}><Download size={14} /> {label}</button>;
}

const csvOf = (head: string[], rows: (string | number)[][]) =>
  [head, ...rows].map((r) => r.map((c) => { const s = String(c); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n");

export function Result({ out, tool }: { out: Out; tool: KitTool }) {
  if (typeof out === "string") return <TextOut text={out} name={`${tool.slug}.txt`} />;
  if ("parts" in out) return <div className="grid gap-4">{out.parts.map((p, i) => <Result key={i} out={p} tool={tool} />)}</div>;
  if ("error" in out) return <p role="alert" className="card border-danger/40 p-4 text-[14px] text-danger">{out.error}</p>;
  if ("text" in out) return <TextOut text={out.text} name={out.name ?? `${tool.slug}.txt`} />;
  if ("stats" in out) {
    return (
      <div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {out.stats.map(([k, v]) => (
            <div key={k} className="card p-4">
              <dt className="text-[12.5px] font-medium text-muted">{k}</dt>
              <dd className={`mt-1 break-words tabular ${String(v).length > 22 ? "text-[14.5px] font-medium leading-snug" : "text-[1.35rem] font-semibold tracking-[-0.02em]"}`}>{v}</dd>
            </div>
          ))}
        </dl>
        {out.note && <p className="mt-2 text-[13px] text-muted">{out.note}</p>}
      </div>
    );
  }
  if ("table" in out) {
    const { head, rows } = out.table;
    return (
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2 text-[13px] text-muted">
          <span className="tabular">{rows.length.toLocaleString()} rows{rows.length > 2000 && ", the first 2,000 shown; Copy and CSV have them all"}</span>
          <span className="flex gap-2">
            <CopyBtn text={csvOf(head, rows).replace(/,/g, "\t")} label="Copy" />
            <DlBtn blob={new Blob([csvOf(head, rows)], { type: "text/csv" })} name={`${tool.slug}.csv`} label="CSV" />
          </span>
        </div>
        <div className="max-h-[520px] overflow-auto" tabIndex={0} role="region" aria-label="Result table">
          <table className="w-full text-start text-[13.5px]">
            <thead className="sticky top-0 bg-surface-2"><tr>{head.map((h, i) => <th key={i} className="whitespace-nowrap px-3 py-2 text-start font-semibold">{h}</th>)}</tr></thead>
            <tbody>{rows.slice(0, 2000).map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="px-3 py-1.5 align-top font-mono text-[13px] break-all">{String(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </div>
    );
  }
  if ("html" in out) {
    return (
      <div className="card overflow-hidden">
        <div className="flex justify-end gap-2 border-b border-line px-3 py-2">
          {out.name && <DlBtn blob={new Blob([out.html], { type: "text/html" })} name={out.name} label="Save HTML" />}
        </div>
        <iframe title="Preview" sandbox="" srcDoc={out.html} className="h-[460px] w-full bg-white" />
      </div>
    );
  }
  if ("css" in out) return <CssOut css={out.css} preview={out.preview} inner={out.inner} />;
  if ("svg" in out) {
    const blob = new Blob([out.svg], { type: "image/svg+xml" });
    return (
      <div className="card grid gap-3 p-4">
        <SvgPreview blob={blob} />
        <div className="flex flex-wrap gap-2"><DlBtn blob={blob} name={out.name ?? `${tool.slug}.svg`} label="SVG" /><CopyBtn text={out.svg} label="Copy SVG" /></div>
      </div>
    );
  }
  if ("swatches" in out) {
    return (
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {out.swatches.map((c, i) => (
          <li key={i} className="card overflow-hidden">
            <div className="h-20" style={{ background: c }} />
            <div className="flex items-center justify-between gap-1 p-2 font-mono text-[12.5px]"><span className="truncate">{c}</span><CopyBtn text={c} label="" /></div>
          </li>
        ))}
      </ul>
    );
  }
  if ("image" in out) return <MediaOut kind="image" blob={out.image} name={out.name} note={out.note} />;
  if ("audio" in out) return <MediaOut kind="audio" blob={out.audio} name={out.name} note={out.note} />;
  if ("video" in out) return <MediaOut kind="video" blob={out.video} name={out.name} note={out.note} />;
  if ("pdf" in out) return <PdfOut blob={out.pdf} name={out.name} note={out.note} />;
  if ("files" in out) return <FilesOut files={out.files} zip={out.zip} note={out.note} />;
  return null;
}

function SvgPreview({ blob }: { blob: Blob }) {
  const url = useUrl(blob);
  // eslint-disable-next-line @next/next/no-img-element
  return <div className="checker grid min-h-[200px] place-items-center rounded-2xl p-4">{url && <img src={url} alt="Result" className="max-h-[420px] max-w-full" />}</div>;
}

function TextOut({ text, name }: { text: string; name: string }) {
  return (
    <div className="card p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-[13px] text-muted">
        <span>Result</span>
        <span className="flex gap-2"><CopyBtn text={text} /><DlBtn blob={new Blob([text], { type: "text/plain;charset=utf-8" })} name={name} label="Save" /></span>
      </div>
      <textarea readOnly aria-label="Result" value={text} rows={Math.min(22, Math.max(4, text.split("\n").length + 1))} className="field resize-y font-mono text-[14px] leading-relaxed" />
    </div>
  );
}

function CssOut({ css, preview, inner }: { css: string; preview: string; inner?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!box.current) return;
    box.current.setAttribute("style", preview);
    box.current.innerHTML = inner ?? "";
  }, [preview, inner]);
  return (
    <div className="grid gap-4 md:grid-cols-[1.1fr_1fr]">
      <div className="checker grid min-h-[300px] place-items-center overflow-hidden rounded-[16px] border border-line p-8"><div ref={box} /></div>
      <div className="card p-3">
        <div className="mb-2 flex items-center justify-between text-[13px] text-muted">CSS <CopyBtn text={css} /></div>
        <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-all rounded-xl bg-surface-2 p-3 font-mono text-[13px]">{css}</pre>
      </div>
    </div>
  );
}

function MediaOut({ kind, blob, name, note }: { kind: "image" | "audio" | "video"; blob: Blob; name: string; note?: string }) {
  const url = useUrl(blob);
  return (
    <div className="card grid gap-3 p-4">
      {kind === "image" && (
        // eslint-disable-next-line @next/next/no-img-element
        <div className="checker grid min-h-[200px] place-items-center overflow-hidden rounded-2xl p-3">{url && <img src={url} alt="Result" className="max-h-[560px] max-w-full rounded-lg object-contain" />}</div>
      )}
      {kind === "audio" && url && <audio controls src={url} className="w-full" />}
      {kind === "video" && url && <video controls src={url} className="max-h-[520px] w-full rounded-xl bg-black" />}
      <div className="flex flex-wrap items-center gap-3">
        <DlBtn blob={blob} name={name} />
        <span className="text-[13px] text-muted tabular">{name} · {bytes(blob.size)}{note ? ` · ${note}` : ""}</span>
      </div>
    </div>
  );
}

function PdfOut({ blob, name, note }: { blob: Blob; name: string; note?: string }) {
  const url = useUrl(blob);
  return (
    <div className="card grid gap-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <DlBtn blob={blob} name={name} label="Download PDF" />
        <span className="text-[13px] text-muted tabular">{name} · {bytes(blob.size)}{note ? ` · ${note}` : ""}</span>
      </div>
      {url && <iframe title="PDF preview" src={url} className="h-[640px] w-full rounded-xl border border-line bg-white" />}
    </div>
  );
}

function FilesOut({ files, zip, note }: { files: { name: string; blob: Blob }[]; zip?: string; note?: string }) {
  const [zipError, setZipError] = useState(false);
  const zipAll = async () => {
    const { zipBlob, ZipTooLargeError } = await import("@/lib/zipstream");
    setZipError(false);
    try {
      save(await zipBlob(files), zip ?? "files.zip");
    } catch (e) {
      if (!(e instanceof ZipTooLargeError)) throw e;
      setZipError(true);
    }
  };
  const images = files.filter((f) => f.blob.type.startsWith("image/")).slice(0, 60);
  return (
    <div className="card grid gap-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        {files.length > 1 && <button type="button" className="btn btn-primary btn-sm" onClick={zipAll}><Download size={14} /> All as ZIP</button>}
        <span className="text-[13px] text-muted tabular">{files.length} file{files.length === 1 ? "" : "s"} · {bytes(files.reduce((a, f) => a + f.blob.size, 0))}{note ? ` · ${note}` : ""}</span>
      </div>
      {zipError && <p role="alert" className="text-[13px] text-danger">A ZIP can hold up to 4 GB and 65,535 files: download these one by one.</p>}
      {images.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">
          {images.map((f) => <Thumb key={f.name} f={f} />)}
        </ul>
      )}
      <ul className="max-h-[320px] divide-y divide-line overflow-auto rounded-xl border border-line">
        {files.map((f) => (
          <li key={f.name} className="flex items-center justify-between gap-3 px-3 py-2 text-[13.5px]">
            <span className="min-w-0 truncate font-mono">{f.name}</span>
            <span className="flex shrink-0 items-center gap-2"><span className="tabular text-muted">{bytes(f.blob.size)}</span><button type="button" className="icon-btn h-8 w-8" aria-label={`Download ${f.name}`} onClick={() => save(f.blob, f.name)}><Download size={14} /></button></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Thumb({ f }: { f: { name: string; blob: Blob } }) {
  const url = useUrl(f.blob);
  // eslint-disable-next-line @next/next/no-img-element
  return <li className="checker aspect-square overflow-hidden rounded-lg border border-line">{url && <img src={url} alt={f.name} className="h-full w-full object-contain" />}</li>;
}

export { save, CopyBtn, DlBtn };

// A long job's own object at work: only while a job that reports progress is
// still running after 400 ms, so quick and live runs never flash it.
function Working({ family }: { family: FamilyId }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShow(true), 400);
    return () => clearTimeout(id);
  }, []);
  return show ? <ToolObject tool={`kit-${family}`} mode="play" duration={2.4} className="ws-object ws-object-kit" /> : null;
}
