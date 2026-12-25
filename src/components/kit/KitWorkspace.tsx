"use client";

import { usePanels } from "@/components/panels";
import { afterSettle } from "@/lib/later";
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { trackRun } from "@/lib/stats";
import { CodeTest, Playback, ImageCheck, SvgEdges } from "./Inspect";
import { InputCheck } from "./InputCheck";
import { loadPanels } from "@/lib/panels/words";
import { Review, conversionRisk } from "./Review";
import { savedSettings, saveSettings, forgetSettings } from "@/lib/settings";

const noop = () => () => {};
import { ArrowLeftRight, Check, ClipboardPaste, Copy, Download, Loader2, Play, RotateCcw, Share2, X } from "lucide-react";
import type { FamilyId, KitTool, Opt, OptInfo, Out, OutFile, Vals } from "@/lib/kit/types";
import { bytes, filesOf, runKitTool, shownOpts, typedRange } from "@/lib/kit/types";
export { typedRange };
import { toCsv } from "@/lib/kit/lib/csv";
import { batchReport } from "@/lib/kit/batch-report";
import { rememberRecent } from "@/lib/kit/tool-history";
import { Machine } from "@/components/Machine";
import { ResultGallery } from "@/components/ResultGallery";
import { useDisplayUrl } from "@/components/useDisplayUrl";
import { accepts, clearHandoff, peekHandoff } from "./handoff";
import { Tray, trayId, type FileState } from "./Tray";
import { WaveSelect } from "./WaveSelect";
import { CropBox } from "./CropBox";
import { HistoryButtons, Presets, ShortcutHelp, ShortcutList, useHistory, useShortcuts } from "./OptTools";
import { kui as kuiIn, localizeTool, type KitStrings, type KitUiKey } from "@/lib/kit/i18n";
import { setKitWords } from "@/lib/kit/msg";
import { useI18n } from "@/components/I18n";
import { CoffeeNudge } from "@/components/Coffee";
import { KitWordsProvider, useKitWords } from "./words";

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

// What a family's tools load on demand (encoders and the like), fetched once
// its page has settled so the tools work offline after one visit.
const PREPARE: Partial<Record<FamilyId, () => Promise<unknown>>> = {
  images: () => import("@/lib/kit/images").then((m) => m.prepare()),
  social: () => import("@/lib/kit/social").then((m) => m.prepare()),
};

// Screens built for one job (timers, recorders, testers), by name.
const CUSTOM: Record<string, React.LazyExoticComponent<React.ComponentType<{ tool: KitTool }>>> = {
  keyboard: lazy(() => import("./custom/Keyboard")),
  stopwatch: lazy(() => import("./custom/Timers").then((m) => ({ default: m.Stopwatch }))),
  timer: lazy(() => import("./custom/Timers").then((m) => ({ default: m.Countdown }))),
  pomodoro: lazy(() => import("./custom/Timers").then((m) => ({ default: m.Pomodoro }))),
  metronome: lazy(() => import("./custom/Timers").then((m) => ({ default: m.Metronome }))),
  recorder: lazy(() => import("./custom/Recorder")),
  vframes: lazy(() => import("./custom/VideoFrames")),
  playground: lazy(() => import("./custom/Playground")),
  csv: lazy(() => import("./custom/CsvStudio")),
  photo: lazy(() => import("./custom/PhotoEditor")),
  imageeditor: lazy(() => import("./custom/Shot")),
  docs: lazy(() => import("./custom/DocEditor")),
  sheet: lazy(() => import("./custom/SheetEditor")),
  slideseditor: lazy(() => import("./custom/SlidesEditor")),
  color: lazy(() => import("./custom/ColorPicker")),
  qrscan: lazy(() => import("./custom/QrScanner")),
  worldclock: lazy(() => import("./custom/Timers").then((m) => ({ default: m.WorldClock }))),
  camera: lazy(() => import("./custom/WebcamPhoto")),
  redact: lazy(() => import("./custom/ImageRedact")),
  cutout: lazy(() => import("./custom/CutoutRefine")),
  folder: lazy(() => import("./custom/FolderInspector")),
  slides: lazy(() => import("./custom/PdfSlideshow")),
  http: lazy(() => import("./custom/HttpClient")),
  tts: lazy(() => import("./custom/TextToSpeech")),
};

const defaults = (opts: Opt[] = []) => Object.fromEntries(opts.map((o) => [o.key, o.default])) as Vals;

// `strings`: this tool's words in the page's language (toolStrings in lib/kit/i18n.ts); only what is shown changes.
export function KitWorkspace({ slug, family, strings, wait }: { slug: string; family: FamilyId; strings?: KitStrings; wait?: React.ReactNode }) {
  const { locale } = useI18n();
  const [tool, setTool] = useState<KitTool | null>(null);
  useEffect(() => {
    rememberRecent(slug);
    let live = true;
    // The run-time wording (src/lib/kit/msg.ts) in this page's language, set before the tool shows.
    Promise.all([LOADERS[family](), loadPanels(locale)]).then(([all]) => { const t = all.find((x) => x.slug === slug); if (!live) return; setKitWords(strings, locale); setTool(t ? localizeTool(t, strings) : null); });
    return () => { live = false; };
  }, [slug, family, strings, locale]);
  useEffect(() => {
    const code = () => Promise.all([LOADERS[family](), PREPARE[family]?.()]);
    return afterSettle(() => void import("@/lib/offline").then((m) => m.warmKit(slug, code)).catch(() => {}));
  }, [slug, family]);
  if (!tool) return <div className="kw-wait mx-auto grid max-w-[1080px]" aria-busy="true">{wait ?? <Loader2 className="animate-spin text-muted" />}</div>;
  if (tool.custom) {
    const C = CUSTOM[tool.custom];
    return (
      <div data-kit-tool={tool.slug} className="mx-auto min-w-0 w-full max-w-[1080px]">
        <KitWordsProvider value={{ s: strings, lang: locale }}>
          {/* The same skeleton, at the same height, while the screen's own code comes: nothing jumps in between. */}
          <Suspense fallback={<div className="kw-wait grid" aria-busy="true">{wait ?? <Loader2 className="animate-spin text-muted" />}</div>}>
            <C tool={tool} />
          </Suspense>
        </KitWordsProvider>
      </div>
    );
  }
  return <Generic key={tool.slug} tool={tool} s={strings} />;
}

function Generic({ tool, s }: { tool: KitTool; s?: KitStrings }) {
  const { locale } = useI18n();
  const kui = (_: KitStrings | undefined, k: KitUiKey, v?: Record<string, string | number>) => kuiIn(s, k, v, locale);
  const pm = usePanels();
  const privateMode = tool.family === "security" || tool.opts?.some(x=>x.type==="text" && x.secret);
  const mask = /^(password|passphrase|pin|secret|totp-secret|key-pair|ssh-key|rsa-key)-generator$/.test(tool.slug);
  const [clearCount,clearAgain]=useState(0);
  const cleared=useRef(false);
  const [revealed,reveal] = useState<Out | null>(null);
  const [settings, setSettings] = useState<{ values: Vals; edited: Set<string>; loaded: boolean }>(
    () => ({ values: defaults(tool.opts), edited: new Set(), loaded: false }),
  );
  const o = settings.values;
  const editOptions = useCallback((update: React.SetStateAction<Vals>, explicit: string[] = []) => {
    setSettings((old) => {
      const values = typeof update === "function" ? update(old.values) : update;
      if (old.loaded) return values === old.values ? old : { ...old, values };
      const edited = new Set(old.edited);
      for (const k of explicit) edited.add(k);
      for (const k of new Set([...Object.keys(old.values), ...Object.keys(values)])) {
        if (!Object.is(old.values[k], values[k])) edited.add(k);
      }
      return { ...old, values, edited };
    });
  }, []);
  const setO: React.Dispatch<React.SetStateAction<Vals>> = editOptions;
  // The settings this tool was last used with on this device (src/lib/settings.ts): put back once
  // the page is up, then every change kept. Reset (all defaults again) forgets them.
  // A pair page (json-to-csv, mov-to-mp4) always opens at its own pair: its From and To aren't kept.
  const keptOpts = useMemo(() => (tool.under && tool.convert ? (tool.opts ?? []).filter((x) => x.key !== tool.convert!.from && x.key !== tool.convert!.to) : tool.opts ?? []), [tool]);
  const loadSaved = useEffectEvent(() => {
    // Private tools (passwords, keys) start fresh: nothing typed in them is kept.
    const v = (privateMode ? {} : savedSettings(`kit:${tool.slug}`, keptOpts)) as Vals;
    // A converter opened for a pair (?from=pdf&to=svg, as other pages link to it) starts there.
    if (tool.convert) {
      const q = new URLSearchParams(location.search);
      for (const k of [tool.convert.from, tool.convert.to]) {
        const x = k && tool.opts?.find((y) => y.key === k), want = k && q.get(k);
        if (x && want && x.type === "select" && x.choices.some((c) => (Array.isArray(c) ? c[0] : c) === want)) v[k] = want;
      }
    }
    setSettings((old) => old.loaded ? old : {
      values: { ...old.values, ...Object.fromEntries(Object.entries(v).filter(([k]) => !old.edited.has(k))) },
      edited: new Set(), loaded: true,
    });
  });
  useEffect(() => { const id = setTimeout(loadSaved, 0); return () => clearTimeout(id); }, [tool.slug]);
  useEffect(() => { if (settings.loaded && !privateMode) saveSettings(`kit:${tool.slug}`, keptOpts, o); }, [tool, keptOpts, o, settings.loaded, privateMode]);
  // A converter: "From" can pick a file format (Excel) where the input is otherwise typed.
  const conv = tool.convert;
  const fromVal = conv?.from ? String(o[conv.from]) : "";
  const fromFile = !!conv?.files?.includes(fromVal);
  const fileInput = tool.input === "file" || tool.input === "files" || fromFile;
  // The tray takes every file the converter reads (From then follows what was dropped, below);
  // a converter of typed text takes the files of each of its file formats.
  const convAccept = conv?.accept && (conv.accept.any ?? (fromFile ? [...new Set((conv.files ?? []).flatMap((k) => (conv.accept![k] ?? "").split(",")).filter(Boolean))].join(",") : undefined));
  const trayTool = useMemo(() => (conv ? { ...tool, accept: convAccept || conv.accept?.[fromVal] || tool.accept, input: fromFile ? (conv.many ? "files" as const : "file" as const) : tool.input } : tool), [tool, conv, fromVal, fromFile, convAccept]);
  // On a pair page (From set to one format), files only "Any" takes switch From to Any.
  const fromOpt = conv?.from ? tool.opts?.find((x) => x.key === conv.from) : undefined;
  const anyOpt = fromOpt?.type === "select" ? fromOpt.choices.map((c) => (typeof c === "string" ? [c, c] : c)).find(([k]) => k === "any") : undefined;
  const widen = conv?.from && anyOpt && fromVal !== "any" && conv.accept?.any ? { accept: conv.accept.any, label: anyOpt[1], then: () => setO((p) => ({ ...p, [conv.from!]: "any" })) } : undefined;
  // A file dropped on "Drop anything" arrives already loaded.
  const [text, setText] = useState(() => (tool.input === "text" && peekHandoff()?.text) || tool.sample || "");
  const [text2, setText2] = useState(tool.sample2 ?? "");
  const [files, setFiles] = useState<File[]>(() => { const ok = fileInput ? (peekHandoff()?.files ?? []).filter((f) => accepts(tool.accept, f)) : []; return tool.input === "files" ? ok : ok.slice(0, 1); });
  useEffect(() => clearHandoff(), []);
  // Announce changes caused by a drop. A manual format choice remains
  // in force until the file list changes again.
  const [detected, setDetected] = useState("");
  const matchFiles = useEffectEvent(() => {
    const acc = conv?.accept, key = conv?.from;
    if (!acc || !key || !files.length) { setDetected(""); return; }
    const kinds = Object.keys(acc).filter((k) => k !== "any");
    const found = new Set(files.map((f) => kinds.find((k) => accepts(acc[k], f)) ?? "any"));
    const want = found.size === 1 ? [...found][0] : "any";
    if (want === "any" && !acc.any) return;
    setDetected(want !== fromVal ? want : "");
    setO((p) => (p[key] === want ? p : { ...p, [key]: want }));
  });
  useEffect(() => { const timer=setTimeout(matchFiles,0);return ()=>clearTimeout(timer); }, [files, conv]);
  const autoFormat = detected && detected === fromVal && fromOpt?.type === "select"
    ? fromOpt.choices.find((choice) => (typeof choice === "string" ? choice : choice[0]) === detected) : null;
  // The pictures' size in pixels, for settings whose note estimates the time (PNG squeeze).
  const wantsPixels = fileInput && (tool.opts ?? []).some((x) => x.note);
  const [dims, setDims] = useState<{ files: File[]; pixels: number } | null>(null);
  useEffect(() => {
    if (!wantsPixels || !files.length) return;
    let live = true;
    void pixelsOf(files).then((pixels) => { if (live) setDims({ files, pixels }); });
    return () => { live = false; };
  }, [wantsPixels, files]);
  const info = useMemo<OptInfo>(() => ({ files: files.length, pixels: dims && dims.files === files ? dims.pixels : 0 }), [files, dims]);
  const [sheet, setSheet] = useState(false);
  const [result, setOut] = useState<Out | null>(null);
  // An invoice can still have the previous balance or payment QR while the
  // debounced render is pending. Only expose the matching export and trace.
  const [documentOptions, setDocumentOptions] = useState<typeof o>();
  const waitingForDocument = tool.family === "business" && tool.live === true &&
    result && typeof result === "object" && ("pdf" in result || "files" in result) && documentOptions !== o;
  const out = waitingForDocument ? null : result;
  // A parser run has a potentially long cold start. Never offer its previous
  // export for different input or options while the next run is pending.
  const parserScoped = tool.slug === "js-minifier" || tool.slug === "css-minifier" || tool.slug === "css-formatter" || tool.slug === "html-minifier" || tool.slug === "html-formatter" || tool.slug === "yaml-formatter";
  const parserKey = tool.slug === "yaml-formatter" ? JSON.stringify([tool.slug, !!o.sort, o.optionalStart !== false]) :
    tool.slug === "html-minifier" ? JSON.stringify([tool.slug, !!o.comments, !!o.inlineCss, !!o.inlineJs, !!o.boolShort]) :
    tool.slug === "html-formatter" ? JSON.stringify([tool.slug, o.ind, !!o.comments, !!o.layout]) :
    tool.slug === "css-formatter" ? JSON.stringify([tool.slug, o.ind, !!o.sort]) :
    tool.slug === "css-minifier" ? JSON.stringify([tool.slug, !!o.keep, !!o.short]) : JSON.stringify([tool.slug, !!o.keep]);
  const [parserSource, setParserSource] = useState<{ text: string; key: string } | null>(null);
  // Swapping From and To turns the result into the input, as translators do: the old input
  // read the other way round gave a wrong answer (JSON taken for CSV) or an error.
  const swapped = () => {
    if (fileInput) return;
    const textOf = (x: Out): string | null => typeof x === "string" ? x : "text" in x ? x.text : "html" in x ? x.html : "parts" in x ? x.parts.map(textOf).find((v) => v !== null) ?? null : null;
    const r = out && !busy ? textOf(out) : null;
    if (r !== null) setText(r);
  };
  const [busy, setBusy] = useState(false);
  const visibleOut = !parserScoped || (!busy && parserSource !== null &&
    parserSource.text === text && parserSource.key === parserKey) ? out : null;
  const [progress, setProgress] = useState(0);
  const job = useRef(0);
  // Generators and file tools that are cheap run by themselves too.
  const auto = tool.live !== false && !(tool.input === "none" && tool.live === undefined);

  // Stop: batch tools end after the file in hand and keep what's done; others are let go.
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => {
    if (!parserScoped) return;
    job.current++;
    ctl.current?.abort();
  }, [tool.slug, parserScoped]);
  const [live, setLive] = useState<Record<string, FileState>>({});
  const [eta, setEta] = useState<number | null>(null);
  const [stopped, setStopped] = useState(false);
  const stop = useCallback(() => {
    if (!ctl.current) return;
    ctl.current.abort();
    setStopped(true);
    const id = job.current;
    // A tool that doesn't listen is let go after a moment; the last result stays.
    setTimeout(() => { if (id === job.current) { job.current++; setBusy(false); } }, 800);
  }, [setBusy]);
  // firstOnly: try the settings on the first file before running them all.
  const [previewOf, setPreviewOf] = useState<File | null>(null);
  const [lastBatch, setLastBatch] = useState<{ inputs: File[]; o: Vals; text: string; text2: string } | null>(null);
  // Batch tools: while on, changes run on the first file only, until "Process all".
  const [previewFirst, setPreviewFirst] = useState(false);
  function changeFiles(next: File[]) {
    // Clearing the tray or replacing its entire input also clears its results.
    // Invalidate first: a decoder that ignores AbortSignal may still finish.
    if (!next.length || (files.length > 0 && !next.some((f) => files.includes(f)))) {
      job.current++;
      ctl.current?.abort();
      ctl.current = null;
      setBusy(false);
      setProgress(0);
      setEta(null);
      setLive({});
      setStopped(false);
      setPreviewOf(null);
      setLastBatch(null);
      setPreviewFirst(false);
      setOut(null);
    }
    setFiles(next);
  }
  const firstMode = !!tool.perFile && previewFirst && files.length > 1;
  const run = useCallback(async (firstOnly = false) => {
    if (!tool.run) return;
    if (fileInput && !files.length) { job.current++; ctl.current?.abort(); setOut(null); setBusy(false); return; }
    cleared.current=false;reveal(null);
    const use = firstOnly === true ? files.slice(0, 1) : files;
    setPreviewOf(firstOnly === true ? files[0] : null);
    if (tool.perFile && use.length > 1) setLastBatch({ inputs: use, o: { ...o }, text, text2 });
    const id = ++job.current;
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    if (parserScoped) setParserSource(null);
    setBusy(true);
    setProgress(0);
    setEta(null);
    setLive({});
    setStopped(false);
    const t0 = performance.now();
    try {
      const r = await runKitTool(tool, {
        text, text2, files: use, o, signal: c.signal,
        progress: (p) => {
          if (id !== job.current) return;
          setProgress(p);
          // Time left, once there's enough done to judge by.
          const spent = performance.now() - t0;
          setEta(p > 0.04 && p < 1 && spent > 1500 ? (spent * (1 - p)) / p / 1000 : null);
        },
        onFile: (f, st) => { if (id === job.current) setLive((m) => ({ ...m, [trayId(f)]: st })); },
      });
      // One file in, several out: each comes from that file (for the {name} naming token).
      if (id === job.current && !(r && typeof r === "object" && "error" in r)) trackRun(tool.slug);
      if (id === job.current) {
        // Reveal a completed manual export on narrow screens. Keep the Run
        // button mounted for keyboard focus and let users reopen their options.
        if (!auto && fileInput && !firstOnly && hasNativeDownload(r) && matchMedia("(max-width: 859px)").matches) setSheet(false);
        if (parserScoped && !c.signal.aborted) setParserSource({ text, key: parserKey });
        if (tool.family === "business") setDocumentOptions(o);
        setOut(use.length === 1 && r && typeof r === "object" && "files" in r ? { ...r, files: r.files.map((f) => ({ from: use[0].name, ...f })) } : r);
      }
    } catch (e) {
      if (id === job.current && !(parserScoped && c.signal.aborted)) {
        if (parserScoped) setParserSource({ text, key: parserKey });
        setOut({ error: (e as Error)?.message || String(e) });
      }
    } finally {
      if (id === job.current) setBusy(false);
    }
  }, [tool, text, text2, files, o, fileInput, auto, setBusy, parserScoped, parserKey]);

  // Each input's state after a run: done (with how many results), or failed and why.
  const status = useMemo(() => {
    const st: Record<string, FileState> = {};
    if (!fileInput || !files.length) return st;
    // While running: what the tool has said about each file; tools that don't say show all as working.
    if (busy) { const told = Object.keys(live).length > 0; for (const f of files) st[trayId(f)] = live[trayId(f)] ?? (told ? { state: "waiting" } : { state: "working" }); return st; }
    if (!out || typeof out !== "object") return st;
    const failed = "failed" in out ? out.failed ?? [] : [];
    for (const f of files) {
      const bad = failed.find((x) => x.original === f);
      if (bad) { st[trayId(f)] = { state: "failed", error: bad.error }; continue; }
      if(live[trayId(f)]?.state==="done"){st[trayId(f)]=live[trayId(f)];continue}
      if ("files" in out) { const n = out.files.filter((x) => x.original === f).length; if (n) st[trayId(f)] = { state: "done", outputs: n }; }
      else if ((files.length === 1 || f === previewOf) && !("error" in out)) st[trayId(f)] = { state: "done", outputs: 1 };
    }
    return st;
  }, [busy, out, files, fileInput, live, previewOf]);

  // Retry an independent subset without replacing files that already worked.
  const priorFiles = out && typeof out === "object" && "files" in out ? out.files : [];
  const traceable = !priorFiles.length || !!lastBatch && priorFiles.every((item) => item.original instanceof File && lastBatch.inputs.includes(item.original));
  const canReport = tool.perFile && !!lastBatch && !busy && !previewOf && traceable && (out != null || stopped);
  const pending = !busy && !previewOf && traceable && lastBatch && (stopped || out && typeof out === "object" && "failed" in out)
    ? lastBatch.inputs.filter((f) => files.includes(f) && status[trayId(f)]?.state !== "done") : [];

  async function retryMany(inputs: File[], settings: { o: Vals; text: string; text2: string }) {
    if (!inputs.length || busy || !tool.perFile && !(out && typeof out === "object" && ("files" in out || "error" in out))) return;
    const id = ++job.current;
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setLive({ ...status, ...Object.fromEntries(inputs.map((f) => [trayId(f), { state: "waiting" as const }])) });
    setStopped(false);
    setProgress(0);
    setEta(null);
    setBusy(true);
    try {
      for (const [i, f] of inputs.entries()) {
        if (id !== job.current || c.signal.aborted) break;
        setLive((m) => ({ ...m, [trayId(f)]: { state: "working" } }));
        let result: ReturnType<typeof filesOf>;
        try {
          const response = await runKitTool(tool, {
            ...settings, files: [f], signal: c.signal,
            progress: (p) => { if (!c.signal.aborted && id === job.current) setProgress((i + p) / inputs.length); },
          });
          result = filesOf(response, f);
        } catch (e) {
          result = { error: e instanceof Error ? e.message : String(e) };
        }
        if (id !== job.current || c.signal.aborted) break;
        const state: FileState = "error" in result ? { state: "failed", error: result.error } : { state: "done", outputs: result.files.length };
        setLive((m) => ({ ...m, [trayId(f)]: state }));
        setOut((cur) => {
          const prior = cur && typeof cur === "object" && ("files" in cur || "error" in cur) ? cur : null;
          const previous = prior && "files" in prior ? prior.files : [];
          const failed = (prior?.failed ?? []).filter((x) => x.original !== f);
          if ("error" in result) {
            const problems = [...failed, { name: f.name, original: f, error: result.error }];
            return previous.length
              ? { files: previous, failed: problems, zip: prior && "files" in prior ? prior.zip : undefined }
              : { error: result.error, failed: problems };
          }
          return { files: [...previous.filter((x) => x.original !== f), ...result.files],
            zip: prior && "files" in prior ? prior.zip : undefined, failed };
        });
        setProgress((i + 1) / inputs.length);
      }
    } finally { if (id === job.current) setBusy(false); }
  }
  const retry = (f: File) => void retryMany([f], { text, text2, o });

  useEffect(() => {
    if (!auto || cleared.current) return;
    const h = setTimeout(() => run(firstMode), fileInput ? 250 : 120);
    return () => clearTimeout(h);
  }, [auto, run, fileInput, firstMode]);

  // Generators show a first result straight away.
  const first = useRef(false);
  useEffect(() => {
    if (first.current || auto || fileInput) return;
    first.current = true;
    run();
  }, [auto, fileInput, run]);

  const shown = shownOpts(tool.opts ?? [], o);
  const visible = conv ? shown.filter((x) => x.key !== conv.from && x.key !== conv.to) : shown;
  const barOpts = conv ? shown.filter((x) => x.key === conv.from || x.key === conv.to) : [];
  const wide = tool.input === "two";
  const changed = (tool.opts ?? []).some((x) => o[x.key] !== x.default);
  const needsButton = !auto || (fileInput && tool.live === false) || firstMode;
  const action = tool.actionLabel ?? (tool.input === "none" ? kui(s, "ws.generate") : fileInput ? (tool.input === "files" && files.length > 1 ? kui(s, "ws.processN", { n: files.length }) : kui(s, "ws.processFile")) : kui(s, "ws.run"));
  const button = needsButton && (
    <div className="grid gap-2 kw-go-row">
      {firstMode && !auto && <button type="button" className="btn" onClick={() => run(true)} disabled={busy} data-kit-preview-first>{kui(s, "ws.previewFirst")}</button>}
      <button type="button" className="btn btn-primary kw-go" onClick={() => { if (firstMode) { setPreviewFirst(false); if (!auto) run(); } else run(); }} disabled={busy || (fileInput && !files.length)} data-kit-run>
        {/* the label swaps by blurring through (motion.css .m-swap), keyed so the new one enters */}
        <span key={busy ? "busy" : "idle"} className="m-swap inline-flex items-center gap-2">
          {busy ? <Loader2 size={16} className="animate-spin" /> : tool.input === "none" ? <RotateCcw size={16} /> : <Play size={16} />}
          {busy ? kui(s, "ws.working") : firstMode ? kui(s, "ws.processAll", { n: files.length }) : action}
        </span>
      </button>
    </div>
  );
  const firstToggle = tool.perFile && files.length > 1 && (
    <label className="flex min-h-10 cursor-pointer items-center gap-3 text-[14px]" title="Settings are tried on the first file only, so changes show quickly. Process all when it looks right.">
      <input type="checkbox" checked={previewFirst} onChange={(e) => setPreviewFirst(e.target.checked)} className="h-4 w-4 accent-(--brand)" data-kit-first-toggle />
      Preview the first file only while I adjust
    </label>
  );
  const panel = visible.length > 0 || needsButton || !!firstToggle;
  const hist = useHistory(o, setO);
  const risk = conv && conversionRisk(String(o[conv.to]),fromVal);
  function clearPrivate(){
    ctl.current?.abort(); job.current++;
    clearAgain(n=>n+1);cleared.current=true;
    hist.clear(defaults(tool.opts));
    setBusy(false); setFiles([]); setText(""); setText2(""); setOut(null); reveal(null); setLive({});
    forgetSettings("kit:"+tool.slug);
    try {localStorage.removeItem("nopload:presets:"+tool.slug)} catch {}
  }
  const [keysOpen, setKeysOpen] = useShortcuts({ run: needsButton ? () => run(firstMode && !auto) : undefined, stop, h: hist, busy });
  const sheetBodyId = useId();

  return (
    <KitWordsProvider value={{ s, lang: locale }}>
    <div key={clearCount} onChangeCapture={() => { cleared.current = false; }} data-kit-tool={tool.slug} data-manual-download-ready={!auto && fileInput && !busy && hasNativeDownload(out) ? "" : undefined} data-live-settings={auto && tool.input === "none" && panel ? "" : undefined}
      data-live-text-settings={auto && panel && !fileInput && (tool.input === "text" || wide) ? "" : undefined} className={`kw ${panel ? "kw-split" : ""}`}>
      <div className="kw-main">
        {barOpts.length > 0 && <ConvertBar opts={barOpts} o={o} setO={setO} slug={tool.slug} from={conv!.from} to={conv!.to} onSwap={swapped} info={info} />}
        {privateMode && <div className="flex flex-wrap items-center gap-2">
          <button className="btn btn-sm" type="button" onClick={clearPrivate}>{pm("Clear private data")}</button>
          <span className="text-[13px] text-muted">{pm("Clears this tool and its presets. Your clipboard stays unchanged.")}</span>
        </div>}
        {conv&&files.length>0&&files.some(f=>/^(audio|video|image)\//.test(f.type)||f.type==="application/pdf")&&<InputCheck key={String(o[conv.to])} files={files} to={String(o[conv.to])}/>}
        {risk && <p className="text-[13px] text-muted">{risk}</p>}
        {autoFormat && <p role="status" className="text-[13px] text-muted" data-detected-format>
          {fromOpt?.label} → {typeof autoFormat === "string" ? autoFormat : autoFormat[1]}
        </p>}
        {tool.input === "text" && !fromFile && (
          <Area label={tool.inputLabel ?? kui(s, "ws.input")} value={text} onChange={setText} onClear={() => setText("")} sample={tool.sample} />
        )}
        {wide && (
          <div className="grid gap-4 md:grid-cols-2">
            <Area label={tool.inputLabel ?? kui(s, "ws.original")} value={text} onChange={setText} onClear={() => setText("")} sample={tool.sample} />
            <Area label={tool.input2Label ?? kui(s, "ws.changed")} value={text2} onChange={setText2} onClear={() => setText2("")} sample={tool.sample2} />
          </div>
        )}
        {fileInput && <Tray tool={trayTool} files={files} setFiles={changeFiles} status={status} onRetry={tool.input === "files" ? retry : undefined} widen={widen} />}
        {tool.family==="media" && files.length>0 && /^(audio|video)\//.test(files[0].type) && <Playback input trim={/^(audio|video)-trimmer$/.test(tool.slug)?(a,b)=>setO(prev=>({...prev,from:String(a),to:String(b)})):undefined} key={"playback-"+trayId(files[0])} blob={files[0]}/>}
        {canReport && lastBatch && (
          <button type="button" className="btn btn-sm min-h-11 justify-self-start" data-kit-batch-report onClick={() => {
            const report = batchReport(tool.slug, lastBatch.inputs, priorFiles, out && typeof out === "object" && "failed" in out ? out.failed ?? [] : []);
            save(new Blob([JSON.stringify(report, null, 2) + "\n"], { type: "application/json" }), `${tool.slug}-batch-report.json`);
          }}>
            <Download size={14} aria-hidden /> {kui(s, "ws.batchReport")}
          </button>
        )}
        {tool.perFile && lastBatch && pending.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-kit-batch-recovery>
            <button type="button" className="btn btn-sm min-h-11" data-kit-batch-retry onClick={() => void retryMany(pending, lastBatch)}>
              <RotateCcw size={14} aria-hidden /> {kui(s, "ws.retryIncomplete", { n: pending.length })}
            </button>
            <small className="text-muted">{kui(s, "ws.retrySettings")}</small>
          </div>
        )}
        {fileInput && tool.box && files[0] && (!tool.box.when || tool.box.when.is.includes(o[tool.box.when.key])) && <CropBox key={trayId(files[0])} file={files[0]} spec={tool.box} o={o} setO={setO} many={files.length > 1} />}
        {fileInput && tool.wave && files[0] && <WaveSelect key={trayId(files[0])} file={files[0]} spec={tool.wave} o={o} setO={setO} opts={tool.opts ?? []} many={files.length > 1} />}
        {/* MACHINE SLOT: the working machine (src/components/Machine.tsx) in this paper tray, after 300 ms of work. */}
        {busy && progress < 1 && <div className="tk-machine" data-machine-slot><Working slug={tool.slug} family={tool.family} progress={progress > 0 ? progress : undefined} /></div>}
        {busy && (
          <div className="grid gap-1.5" data-kit-progress>
            {progress > 0 && progress < 1 && <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}><div className="m-bar h-full w-full origin-left bg-brand rtl:origin-right" style={{ transform: `scaleX(${progress})` }} /></div>}
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted tabular">
              {progress > 0 && <span>{Math.round(progress * 100)}%{eta !== null ? ` · about ${eta < 60 ? `${Math.max(1, Math.round(eta))} s` : `${Math.round(eta / 60)} min`} left` : ""}</span>}
              <button type="button" className="btn btn-sm ms-auto h-11 sm:h-9" onClick={stop} disabled={stopped} data-kit-stop>{kui(s, stopped ? "ws.stopping" : "ws.stop")}</button>
            </div>
          </div>
        )}
        <section aria-live="polite" aria-busy={busy || !!waitingForDocument} className="kw-out min-w-0">
          {waitingForDocument && <p role="status">{kui(s, "ws.working")}</p>}
          {out != null && previewOf && !busy && <p className="mb-3 rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-muted" data-kit-preview-note>Preview of the first file only ({previewOf.name}). When it looks right, press {firstMode ? kui(s, "ws.processAll", { n: files.length }) : action}.</p>}
          {stopped && !busy && <p className="mb-3 text-[13px] text-muted" role="status" data-kit-stopped>Stopped. {visibleOut && typeof visibleOut === "object" && "files" in visibleOut ? "The files done before stopping are below." : visibleOut ? "The result below is from before." : "Nothing was finished."}</p>}
          {mask && visibleOut != null && !(typeof visibleOut === "object" && "error" in visibleOut) ? <>
            <button type="button" className="btn btn-sm" onClick={()=>reveal(revealed === visibleOut ? null : visibleOut)}>{revealed === visibleOut?pm("Hide result"):pm("Reveal result")}</button>
            {revealed === visibleOut && <Result out={visibleOut} tool={tool}/>}
          </> : visibleOut != null && <Result out={visibleOut} tool={tool} />}
          {/* After a run the visitor started (a file tool, or one with its own button), not under live previews. */}
          {out != null && !busy && !stopped && (fileInput || !auto) && finished(out) && <CoffeeNudge />}
          {out == null && fileInput && !files.length && <p className="kw-empty">{tool.emptyHint ?? kui(s, tool.input === "files" ? "ws.emptyFiles" : "ws.emptyFile")}</p>}
        </section>
        {!privateMode && out!=null && <div data-kit-review hidden={busy}><Review tool={tool} o={o} text={text} text2={text2} setText={setText} files={files} status={status} retry={(f) => retryMany(Array.isArray(f) ? f : [f], { text, text2, o })} out={out}/></div>}
      </div>
      {panel && (
        <aside className="kw-panel" aria-label={kui(s, "ws.settings")} data-sheet={visible.length > 0 ? (sheet ? "open" : "shut") : undefined}>
          {visible.length > 0 && (
            <button type="button" className="tk-grab" aria-controls={sheetBodyId} aria-expanded={sheet} onClick={() => setSheet((v) => !v)}>
              <span aria-hidden className="tk-grab-bar" />{kui(s, "ws.settings")}<span aria-hidden className="tk-grab-chev" />
            </button>
          )}
          {(visible.length > 0 || keysOpen || firstToggle) && (
            <div id={sheetBodyId} className="kw-panel-body">
              {visible.length > 0 && (
                <div className="kw-panel-head">
                  <h2 className="kw-panel-title">{kui(s, "ws.settings")}</h2>
                  <span className="flex items-center">
                    {changed && <button type="button" className="kw-reset" onClick={() => { const reset = defaults(tool.opts); editOptions(reset, Object.keys(reset)); }}><RotateCcw size={13} /> {kui(s, "ws.reset")}</button>}
                    <HistoryButtons h={hist} />
                    <ShortcutHelp open={keysOpen} setOpen={setKeysOpen} />
                  </span>
                </div>
              )}
              {keysOpen && <ShortcutList />}
              {visible.length > 0 && !privateMode && <Presets opts={keptOpts} slug={tool.slug} o={o} apply={(v) => editOptions((cur) => ({ ...cur, ...v }), Object.keys(v))} />}
              {visible.length > 0 && <Options opts={visible} o={o} setO={setO} slug={tool.slug} layout="stack" info={info} />}
              {firstToggle}
            </div>
          )}
          {button}
        </aside>
      )}
    </div>
    </KitWordsProvider>
  );
}

function Area({ label, value, onChange, onClear, sample }: { label: string; value: string; onChange: (v: string) => void; onClear: () => void; sample?: string }) {
  const w = useKitWords();
  const words = value.trim() ? value.trim().split(/\s+/).length : 0;
  const lineCount = value ? value.split("\n").length : 0;
  return (
    <div className="card kw-area">
      <span className="kw-area-head">
        <label className="kw-area-label" htmlFor={`area-${label}`}>{label}</label>
        <span className="flex items-center gap-1.5">
          <span className="tabular kw-count">{w("ws.counts", { c: [...value].length.toLocaleString(), w: words.toLocaleString(), l: lineCount.toLocaleString() })}</span>
          <PasteBtn onPaste={onChange} />
          {!value && sample && <button type="button" className="btn btn-quiet btn-sm" onClick={() => onChange(sample)}>{w("ws.sample")}</button>}
          {value && <button type="button" onClick={onClear} className="btn btn-quiet btn-sm" aria-label={w("ws.clearWhat", { x: label })}><X size={14} /> {w("ws.clear")}</button>}
        </span>
      </span>
      <textarea id={`area-${label}`} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} rows={8} className="field min-h-[200px] resize-y font-mono text-[14px] leading-relaxed" />
    </div>
  );
}

function PasteBtn({ onPaste }: { onPaste: (v: string) => void }) {
  const w = useKitWords();
  const can = useSyncExternalStore(noop, () => !!navigator.clipboard?.readText, () => false);
  if (!can) return null;
  return <button type="button" className="btn btn-quiet btn-sm" onClick={async () => { try { onPaste(await navigator.clipboard.readText()); } catch { /* clipboard blocked */ } }}><ClipboardPaste size={14} /> {w("ws.paste")}</button>;
}



// The pictures among `files`, in pixels all told: up to six are measured, one at a time
// (a batch of big photos all open at once would take a lot of memory), and the rest
// counted at their average. 0 when none can be opened here.
async function pixelsOf(files: File[]): Promise<number> {
  const pics = files.filter((f) => /^image\//.test(f.type) || /\.(png|jpe?g|webp|avif|gif|bmp|tiff?|heic|heif)$/i.test(f.name));
  const seen: number[] = [];
  for (const f of pics.slice(0, 6)) {
    try { const b = await createImageBitmap(f); seen.push(b.width * b.height); b.close(); } catch { /* a format this browser can't open here */ }
  }
  return seen.length ? Math.round((seen.reduce((a, b) => a + b, 0) / seen.length) * pics.length) : 0;
}

// Each setting's note (see Opt.note) for these settings and files, worked out again only
// when they change (not on every render, such as each tick of a progress bar).
const NO_OPTS: Opt[] = [];
const NO_INFO: OptInfo = { files: 0, pixels: 0 };
function useNotes(opts: Opt[], o: Vals, info: OptInfo = NO_INFO): Record<string, string> {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const keys = opts.filter((x) => x.note).map((x) => x.key);
  const sig = keys.length ? JSON.stringify([keys, o, info.files, info.pixels]) : "";
  const work = useEffectEvent(() => Promise.all(opts.filter((x) => x.note).map(async (x): Promise<[string, string | null]> => {
    try { return [x.key, await x.note!(o, info)]; } catch { return [x.key, null]; }
  })));
  useEffect(() => {
    if (!sig) return;
    let live = true;
    void work().then((rs) => {
      if (!live) return;
      const next = Object.fromEntries(rs.filter((r): r is [string, string] => !!r[1]));
      setNotes((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
    });
    return () => { live = false; };
  }, [sig]);
  return notes;
}

// A converter's From → To, first on the page: the two selects, with a swap between them
// when each side's value is a choice on the other. A note on either (what the chosen
// format will make) runs under the whole bar.
function ConvertBar({ opts, o, setO, slug, from, to, onSwap, info }: { opts: Opt[]; o: Vals; setO: React.Dispatch<React.SetStateAction<Vals>>; slug: string; from?: string; to: string; onSwap?: () => void; info?: OptInfo }) {
  const w = useKitWords();
  const notes = useNotes(opts, o, info);
  const f = opts.find((x) => x.key === from), t = opts.find((x) => x.key === to);
  const has = (x: Opt | undefined, v: unknown) => x?.type === "select" && x.choices.some((c) => (Array.isArray(c) ? c[0] : c) === v);
  const canSwap = !!f && !!t && has(f, o[to]) && has(t, o[from!]);
  return (
    <div className="kw-conv" data-kit-convert>
      {f && <Options opts={[f]} o={o} setO={setO} slug={slug} layout="bar" />}
      {f && (
        <button type="button" className="kw-swap" onClick={() => { onSwap?.(); setO((p) => ({ ...p, [from!]: p[to], [to]: p[from!] })); }} disabled={!canSwap} aria-label={w("ws.swap")} title={w("ws.swap")}>
          <ArrowLeftRight size={16} aria-hidden />
        </button>
      )}
      {t && <Options opts={[t]} o={o} setO={setO} slug={slug} layout="bar" />}
      {opts.map((x) => (x.note && notes[x.key] ? <p key={x.key} className="kw-help kw-conv-note" aria-live="polite" data-kit-convert-note={x.key}>{notes[x.key]}</p> : null))}
    </div>
  );
}

// The value that stands for "Custom…" in a select (no tool uses it as a choice).
const OWN = "__custom__";

export function Options({ opts, o, setO, slug = "", layout = "grid", info }: { opts: Opt[]; o: Vals; setO: React.Dispatch<React.SetStateAction<Vals>>; slug?: string; layout?: "grid" | "stack" | "bar"; info?: OptInfo }) {
  const w = useKitWords();
  // The converter bar shows its own notes under the whole bar.
  const notes = useNotes(layout === "bar" ? NO_OPTS : opts, o, info);
  const set = (k: string, v: string | number | boolean) => setO((p) => ({ ...p, [k]: v }));
  // Selects whose Custom… was picked: the field stays while a value is typed or
  // cleared, even when it passes a choice ("1" on the way to "12", "" = Detect).
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  // Image options: the last file picked wasn't a PNG or JPEG within the size.
  const [pickError, setPickError] = useState<Record<string, boolean>>({});
  // Choices this browser can't do, with the reason (from each select's `check`).
  const [blocked, setBlocked] = useState<Record<string, Record<string, string>>>({});
  useEffect(() => {
    let live = true;
    for (const x of opts) {
      if (x.type !== "select" || !x.check) continue;
      const check = x.check;
      Promise.all(x.choices.map(async (c) => { const val = Array.isArray(c) ? c[0] : c; const r = await Promise.resolve(check(val)).catch((e: Error) => e.message); return [val, r] as const; }))
        .then((rs) => { if (live) setBlocked((b) => ({ ...b, [x.key]: Object.fromEntries(rs.filter(([, r]) => r !== true) as [string, string][]) })); });
    }
    return () => { live = false; };
  }, [opts]);
  // A long settings panel is folded into its groups, one open at a time, so it fits the screen instead of scrolling.
  const accordion = layout === "stack" && new Set(opts.map((x) => x.group).filter(Boolean)).size >= 2;
  const items = opts.map((x, i) => {
        const head = layout === "stack" && !accordion && x.group && x.group !== opts[i - 1]?.group ? <p key={`g-${x.group}`} className="kw-group">{x.group}</p> : null;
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
                  {x.choices.map((c) => { const [val, lab] = Array.isArray(c) ? c : [c, c]; const why = blocked[x.key]?.[val]; return <option key={val} value={val} disabled={!!why} title={why}>{why ? w("ws.notHere", { x: lab }) : lab}</option>; })}
                  {x.custom && <option value={OWN}>{w("ws.custom")}</option>}
                </select>
                {blocked[x.key]?.[String(v)] && <span role="alert" className="text-[12px] font-normal text-danger">{blocked[x.key][String(v)]}</span>}
                {Object.keys(blocked[x.key] ?? {}).length > 0 && !blocked[x.key][String(v)] && <span className="text-[12px] font-normal">{Object.entries(blocked[x.key]).map(([val, why]) => { const c = x.choices.find((c) => (Array.isArray(c) ? c[0] : c) === val); return `${Array.isArray(c) ? c[1] : val}: ${why}`; }).join(" ")}</span>}
                {own?.kind === "number" && (
                  <NumberBox label={`${x.label}, custom`} value={Number(v)} min={own.min} max={own.max} step={own.step ?? "any"} unit={own.unit} onChange={(n) => set(x.key, String(n))} />
                )}
                {own?.kind === "text" && (
                  <input aria-label={w("ws.ownValue", { x: x.label })} className="field font-mono" value={String(v)} placeholder={own.placeholder} onChange={(e) => set(x.key, e.target.value)} />
                )}
              </>
            ) : x.type === "textarea" ? (
              <>
                <textarea id={id} className="field font-mono text-[13px]" rows={x.rows ?? 4} value={String(v)} placeholder={x.placeholder} onChange={(e) => set(x.key, e.target.value)} />
                {x.fromFile && (
                  <span className="flex">
                    <button type="button" className="btn btn-sm" onClick={(e) => (e.currentTarget.nextElementSibling as HTMLInputElement).click()}>Open a file…</button>
                    <input type="file" accept={x.fromFile} aria-label={w("ws.fromFile", { x: x.label })} className="sr-only" tabIndex={-1} data-from-file={x.key}
                      onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) f.text().then((t) => set(x.key, t)); }} />
                  </span>
                )}
              </>
            ) : x.type === "color" ? (
              <span className="flex gap-2">
                <input id={id} type="color" value={/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : "#000000"} onChange={(e) => set(x.key, e.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-line bg-surface p-1" />
                <input aria-label={w("ws.valueOf", { x: x.label })} className="field font-mono" value={String(v)} onChange={(e) => set(x.key, e.target.value)} />
              </span>
            ) : x.type === "number" ? (
              <span className="relative">
                {/* max is only a hint, left off the field so it isn't shown as an error: a typed value past it reaches the tool, which checks what it must. */}
                <input id={id} type="number" inputMode="decimal" className="field tabular" min={x.min} step={x.step ?? "any"} value={Number.isNaN(Number(v)) ? "" : String(v)} onChange={(e) => set(x.key, e.target.value === "" ? NaN : +e.target.value)} />
                {x.unit && <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">{x.unit}</span>}
              </span>
            ) : x.type === "text" && x.secret ? (
              <SecretField id={id} value={String(v)} set={(s) => set(x.key, s)} />
            ) : (
              <input id={id} type={x.type === "date" ? "date" : x.type === "datetime" ? "datetime-local" : "text"} className="field" value={String(v)} placeholder={"placeholder" in x ? x.placeholder : undefined} onChange={(e) => set(x.key, e.target.value)} />
            )}
          </label>
        );
        })();
        // Back to this one setting's default, saying what that is.
        const dflt = x.type === "select" ? (x.choices.find((c) => (Array.isArray(c) ? c[0] : c) === x.default) ?? x.default) : x.default;
        const shown = Array.isArray(dflt) ? dflt[1] : typeof dflt === "boolean" ? (dflt ? "on" : "off") : String(dflt ?? "");
        const back = layout === "stack" && x.type !== "image" && o[x.key] !== undefined && o[x.key] !== x.default && !(x.type === "range" || x.type === "number" ? +String(o[x.key]) === +String(x.default) : false)
          ? <button type="button" className="kw-reset-one" onClick={() => set(x.key, x.default as string | number | boolean)} aria-label={w("ws.resetTo", { x: x.label, v: shown })} data-opt-reset={x.key}><RotateCcw size={11} /> Reset{shown && shown.length < 24 ? ` to ${shown}` : ""}</button>
          : null;
        const note = layout !== "bar" && x.note && notes[x.key] ? <span className="kw-help kw-note" aria-live="polite" data-opt-note={x.key}>{notes[x.key]}</span> : null;
        return { g: x.group, key: x.key, el: head || help || back || note ? <div key={x.key} className="kw-opt">{head}{field}{back}{note}{help}</div> : field };
  });
  const cls = layout === "stack" ? "kw-opts" : layout === "bar" ? "kw-conv-side" : "card grid gap-x-5 gap-y-3 p-4 sm:grid-cols-2 lg:grid-cols-3";
  if (!accordion) return <div className={cls}>{items.map((x) => x.el)}</div>;
  const groups: { g: string; els: React.ReactNode[] }[] = [];
  for (const x of items) {
    const last = groups[groups.length - 1];
    if (last && last.g === (x.g ?? "")) last.els.push(x.el);
    else groups.push({ g: x.g ?? "", els: [x.el] });
  }
  return (
    <div className={cls}>
      {groups.map((gr, gi) => gr.g
        ? <details key={gr.g} name={`kw-${slug}`} open={gi === 0} className="kw-acc"><summary className="kw-group">{gr.g}</summary><div className="kw-opts">{gr.els}</div></details>
        : <div key={`n${gi}`} className="kw-opts">{gr.els}</div>)}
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

// A blob's URL, revoked once nothing shows it: when the blob changes or the
// picture goes, not when React runs an effect's cleanup and set-up again in
// development (that left the picture pointing at a revoked URL).
function useUrl(blob: Blob | null) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : ""), [blob]);
  const shown = useRef({ url: "", alive: false });
  useEffect(() => {
    shown.current = { url, alive: true };
    return () => {
      shown.current.alive = false;
      setTimeout(() => { if (url && (!shown.current.alive || shown.current.url !== url)) URL.revokeObjectURL(url); }, 0);
    };
  }, [url]);
  return url;
}

function CopyBtn({ text, label }: { text: string; label?: string }) {
  const w = useKitWords();
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn btn-quiet btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1400); } catch { /* clipboard blocked */ } }}>
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? w("ws.copied") : label ?? w("ws.copy")}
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

function DlBtn({ blob, name, label }: { blob: Blob; name: string; label?: string }) {
  const w = useKitWords();
  return <button type="button" className="btn btn-primary btn-sm" onClick={() => save(blob, name)}><Download size={14} /> {label ?? w("ws.download")}</button>;
}

// A run that produced something: not an error, and not a batch where every file failed.
const finished = (out: Out) => typeof out === "string" ? out.length > 0 : !("error" in out) && !("files" in out && out.files.length === 0);

// An SVG result as a PNG: at the size the SVG gives itself (a QR code's pixels
// per module, a barcode's bar width), or 1024 px on its long side when it gives
// none. A transparent background stays transparent.
async function svgToPng(svg: string) {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
    const sized = parseFloat(root.getAttribute("width") ?? "") > 0 && parseFloat(root.getAttribute("height") ?? "") > 0;
    let w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
    if (!sized) { const k = 1024 / Math.max(w, h); w *= k; h *= k; }
    const c = document.createElement("canvas");
    c.width = Math.round(w); c.height = Math.round(h);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no PNG"))), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}
function PngBtn({ svg, name }: { svg: string; name: string }) {
  const [err, setErr] = useState("");
  return (
    <>
      <button type="button" className="btn btn-primary btn-sm" data-kit-png onClick={async () => {
        setErr("");
        try { save(await svgToPng(svg), name.replace(/\.svg$/i, "") + ".png"); } catch { setErr("This browser couldn't draw it as a PNG; save the SVG instead."); }
      }}><Download size={14} /> PNG</button>
      {err && <span role="alert" className="self-center text-[13px] text-muted">{err}</span>}
    </>
  );
}

// The phone's share sheet (Messages, Mail, Drive…), where the browser can share files.
function ShareBtn({ blob, name }: { blob: Blob; name: string }) {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    try { const f = new File([blob], name, { type: blob.type }); queueMicrotask(() => setOk(!!navigator.canShare?.({ files: [f] }))); } catch { /* no share */ }
  }, [blob, name]);
  if (!ok) return null;
  return <button type="button" className="btn btn-sm" data-kit-share onClick={async () => { try { await navigator.share({ files: [new File([blob], name, { type: blob.type })] }); } catch { /* cancelled */ } }}><Share2 size={14} /> Share</button>;
}

// A cell holding one long unbroken run (a hash, URL, base64) may break
// anywhere, so it doesn't stretch the table; prose still breaks between words.
const longRun = (s: string) => /\S{24,}/.test(s);

/** `n`: this table's number when a result has several, so each scrolling
 * region gets its own name ("Result table 2"). */
function hasNativeDownload(out: Out | null): boolean {
  return !!out && typeof out === "object" && ("image" in out || "audio" in out || "video" in out || "pdf" in out || ("files" in out && out.files.length > 0));
}

export function Result({ out, tool, n }: { out: Out; tool: KitTool; n?: number }) {
  const w = useKitWords();
  if (typeof out === "string") return <TextOut text={out} name={`${tool.slug}.txt`} />;
  if ("parts" in out) {
    const isTable = (p: Out) => typeof p === "object" && "table" in p;
    const several = out.parts.filter(isTable).length > 1;
    let k = 0;
    return <div className="grid min-w-0 gap-4">{out.parts.map((p, i) => <Result key={i} out={p} tool={tool} n={several && isTable(p) ? ++k : undefined} />)}</div>;
  }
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
      <div className="card min-w-0 max-w-full overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2 text-[13px] text-muted">
          <span className="tabular">{rows.length.toLocaleString()} rows{rows.length > 2000 && ", the first 2,000 shown; Copy and CSV have them all"}</span>
          <span className="flex gap-2">
            <CopyBtn text={toCsv([head, ...rows], "\t")} />
            <DlBtn blob={new Blob([toCsv([head, ...rows])], { type: "text/csv" })} name={`${tool.slug}.csv`} label="CSV" />
          </span>
        </div>
        {out.note && <p className="border-b border-line px-4 py-2 text-sm text-muted">{out.note}</p>}
        <div className="max-h-[520px] max-w-full overflow-auto" tabIndex={0} role="region" aria-label={n ? `${w("ws.resultTable")} ${n}` : w("ws.resultTable")}>
          <table className="w-full text-start text-[13.5px]">
            <thead className="sticky top-0 bg-surface-2"><tr>{head.map((h, i) => <th key={i} className="whitespace-nowrap px-3 py-2 text-start font-semibold">{h}</th>)}</tr></thead>
            <tbody>{rows.slice(0, 2000).map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => { const s = String(c); return <td key={j} className={`max-w-[44ch] px-3 py-1.5 align-top font-mono text-[13px] ${longRun(s) ? "min-w-[16ch] [overflow-wrap:anywhere]" : "[overflow-wrap:break-word]"}`}>{s}</td>; })}</tr>)}</tbody>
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
        {out.svg.includes("viewBox") && <SvgEdges key={out.svg} svg={out.svg}/>}
        {out.payload!==undefined && <CodeTest key={out.svg} svg={out.svg} expected={out.payload}/>}
        <div className="flex flex-wrap gap-2"><DlBtn blob={blob} name={out.name ?? `${tool.slug}.svg`} label="SVG" /><PngBtn svg={out.svg} name={out.name ?? `${tool.slug}.svg`} /><CopyBtn text={out.svg} label="Copy SVG" /></div>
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
  if ("files" in out) return <FilesOut files={out.files} zip={out.zip} note={out.note} tool={tool.slug} />;
  return null;
}

function SvgPreview({ blob }: { blob: Blob }) {
  const url = useUrl(blob);
  // eslint-disable-next-line @next/next/no-img-element
  return <div className="checker grid min-h-[200px] place-items-center rounded-2xl p-4">{url && <img src={url} alt="Result" className="max-h-[420px] max-w-full" />}</div>;
}

function TextOut({ text, name }: { text: string; name: string }) {
  const w = useKitWords();
  return (
    <div className="card p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-[13px] text-muted">
        <span>{w("ws.result")}</span>
        <span className="flex gap-2"><CopyBtn text={text} /><DlBtn blob={new Blob([text], { type: "text/plain;charset=utf-8" })} name={name} label={w("ws.save")} /></span>
      </div>
      <textarea readOnly aria-label={w("ws.result")} value={text} rows={Math.min(22, Math.max(4, text.split("\n").length + 1))} className="field resize-y font-mono text-[14px] leading-relaxed" />
    </div>
  );
}

function CssOut({ css, preview, inner }: { css: string; preview: string; inner?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const pm = usePanels();
  const [surface,paint]=useState("");
  const [clipped,flag]=useState(false);
  useEffect(() => {
    if (!box.current) return;
    box.current.setAttribute("style", preview);
    box.current.innerHTML = inner ?? "";
    const child=box.current, frame=child.parentElement!;
    const observer=new ResizeObserver(()=>{
      const a=child.getBoundingClientRect(), b=frame.getBoundingClientRect();
      flag(a.left<b.left-1 || a.right>b.right+1 || a.top<b.top-1 || a.bottom>b.bottom+1 || child.scrollWidth>child.clientWidth+1 || child.scrollHeight>child.clientHeight+1);
    });
    observer.observe(child);observer.observe(frame);
    return ()=>observer.disconnect();
  }, [preview, inner]);
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] gap-4">
      <div><div style={surface?{background:surface}:undefined} className="checker grid min-h-[300px] min-w-0 grid-cols-[minmax(0,1fr)] place-items-center overflow-hidden rounded-[16px] border border-line p-8"><div ref={box} className="max-w-full" /></div>
      <div className="mt-2 flex gap-2 flex-wrap">{[["",pm("Grid")],["#fff",pm("Light")],["#14161a",pm("Dark")]].map(([color,label])=><button key={label} type="button" className="btn btn-sm" aria-pressed={color===surface} onClick={()=>paint(color)}>{label}</button>)}</div>
      {clipped&&<p role="status">{pm("Part of the design extends outside the preview.")}</p>}</div>
      <div className="card min-w-0 p-3">
        <div className="mb-2 flex items-center justify-between text-[13px] text-muted">CSS <CopyBtn text={css} /></div>
        <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-all rounded-xl bg-surface-2 p-3 font-mono text-[13px]">{css}</pre>
      </div>
    </div>
  );
}

function MediaOut({ kind, blob, name, note }: { kind: "image" | "audio" | "video"; blob: Blob; name: string; note?: string }) {
  const { url, unavailable } = useDisplayUrl(blob, name);
  return (
    <div className="card grid gap-3 p-4">
      {kind === "image" && !unavailable && (
        // eslint-disable-next-line @next/next/no-img-element
        <div className="checker grid min-h-[200px] place-items-center overflow-hidden rounded-2xl p-3">{url && <img src={url} alt="Result" className="max-h-[min(560px,48svh)] max-w-full rounded-lg object-contain" />}</div>
      )}
      {kind==="image"?<ImageCheck key={url} blob={blob}/>:<Playback blob={blob}/>}
      {kind === "audio" && url && <audio controls src={url} className="w-full" />}
      {kind === "video" && url && <video controls src={url} className="max-h-[520px] w-full rounded-xl bg-black" />}
      <div data-gallery-bar className="sticky bottom-2 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3 shadow-[0_-6px_16px_rgb(0_0_0/0.12)] [:root[data-tabs]_&]:bottom-[calc(var(--tabbar-h)+env(safe-area-inset-bottom)+8px)]">
        <DlBtn blob={blob} name={name} />
        <ShareBtn blob={blob} name={name} />
        <span className="text-[13px] text-muted tabular">{name} · {bytes(blob.size)}{note ? ` · ${note}` : ""}</span>
      </div>
    </div>
  );
}

function PdfOut({ blob, name, note }: { blob: Blob; name: string; note?: string }) {
  const url = useUrl(blob);
  return (
    <div className="card grid gap-3 p-4">
      <div data-gallery-bar className="sticky bottom-2 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3 shadow-[0_-6px_16px_rgb(0_0_0/0.12)] [:root[data-tabs]_&]:bottom-[calc(var(--tabbar-h)+env(safe-area-inset-bottom)+8px)]">
        <DlBtn blob={blob} name={name} label="Download PDF" />
        <ShareBtn blob={blob} name={name} />
        <span className="text-[13px] text-muted tabular">{name} · {bytes(blob.size)}{note ? ` · ${note}` : ""}</span>
      </div>
      {url && <iframe title="PDF preview" src={url} className="h-[640px] w-full rounded-xl border border-line bg-white" />}
    </div>
  );
}

// Several files out: the shared gallery (thumbnails, full view, selection, ZIP of the selection).
function FilesOut({ files, zip, note, tool }: { files: OutFile[]; zip?: string; note?: string; tool: string }) {
  return <div className="card p-4"><ResultGallery items={files} zipName={zip ?? "files.zip"} note={note} tool={tool} /></div>;
}

export { save, CopyBtn, DlBtn };

// A long job's working machine (Machine.tsx): only once a run has gone on for
// 300 ms, so quick runs and live previews (a run per keystroke) never flash it.
function Working({ slug, family, progress }: { slug: string; family: FamilyId; progress?: number }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShow(true), 300);
    return () => clearTimeout(id);
  }, []);
  return show ? <Machine tool={slug} family={family} progress={progress} /> : null;
}

// A password typed into a tool: hidden by default, shown on request, kept out
// of the browser's autofill and spellcheck.
function SecretField({ id, value, set }: { id: string; value: string; set: (v: string) => void }) {
  const [show, setShow] = useState(false);
  return (
    <span className="relative block">
      <input id={id} type={show ? "text" : "password"} className="field pe-16" value={value} onChange={(e) => set(e.target.value)} autoComplete="new-password" spellCheck={false} autoCapitalize="off" />
      <button type="button" className="absolute inset-y-0 end-0 inline-flex items-center rounded-e-[12px] px-3 text-[12px] font-medium text-muted hover:text-ink" aria-pressed={show} onClick={() => setShow((s) => !s)}>{show ? "Hide" : "Show"}</button>
    </span>
  );
}
