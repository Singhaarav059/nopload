"use client";

import { afterSettle } from "@/lib/later";
import { addTransitionType, startTransition, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, ViewTransition } from "react";

// A change of step (drop → files → working → result, and back) is one transition, so it morphs
// (motion.css, .m-step): the old step dissolves as the new one rises into focus, and the action
// button becomes the progress bar and then Download (the shared name ws-act). Everything the step
// change sets goes inside fn, so the page never shows a half-changed step.
const morph = (fn: () => void) => startTransition(() => { addTransitionType("ws-step"); fn(); });
import { trackRun } from "@/lib/stats";
import { rememberRecent } from "@/lib/kit/tool-history";
import dynamic from "next/dynamic";
import { AlertTriangle, ArrowRight, ChevronDown, Download, Loader2, RotateCcw, X } from "lucide-react";
import { savedSettings, saveSettings, forgetSettings } from "@/lib/settings";
import { RecentFiles } from "../RecentFiles";
import { useI18n } from "../I18n";
import type { Stamp } from "./StampPreview";
import { Dropzone, useFileIntake } from "./Dropzone";
import { FileBoard, type Item } from "./FileBoard";
import { Options } from "./Options";
import { StepTrail } from "./StepTrail";
import { Processing } from "./Processing";
import { LoadingOrb } from "../LoadingOrb";
import { ToolFacts } from "./ToolFacts";
import { PdfConvertBar, PDF_CONVERTERS } from "./PdfConvertBar";
import { useSplitHints } from "./splitHints";
import { COMPUTED_SPLITS, ComputedSplit, MergePlan, MergeRepeats, SplitPreview } from "./SplitPreview";
import type { SmartReview } from "@/lib/pdf/split-plan";
import { ImagePicker } from "./ImagePicker";
import type { ImageChoice } from "@/lib/pdf/optimize";
import type { PageItem } from "./PageBoard";
import { AiNotice } from "./AiNotice";
import { ErrorBox, useProblem, type Problem } from "./ErrorBox";
import { peekHandoff, restoreHandoff } from "@/lib/handoff";
import { forgetSession, hasUnsavedEdits, resumeSession, setSessionSource, type EditorSnapshot } from "@/lib/session";
import { fileExt, humanSize, pageSet, type Output, type Progress } from "@/lib/pdf/common";
import type { FileState, Track } from "@/lib/pdf/run";
import { dpiOf, estimateJob, memoryBudget, pagesThatFit, RASTER_TOOLS } from "@/lib/budget";
import { fileError, PdfError } from "@/lib/pdf/errors";
import { markUnrestricted, PERMISSIONS, protectProblem } from "@/lib/pdf/password";
import { pageCount } from "@/lib/pdf/thumbs";
import { reducedMotion } from "@/lib/paper";
import { defaultOptions, LIGHT_OFFICE, LIMITS, toolById, type ToolId } from "@/lib/tools";
import { measure, type RunEgress } from "@/lib/egress";
import type { OfficeDownload } from "@/lib/office/libreoffice";

type Stage = "select" | "work" | "busy" | "done";
type Caps = { chrome: boolean; libreoffice: boolean };
type Job = { files: File[]; options: Record<string, unknown>; reloaded: boolean; agreed?: boolean };

const uid = () => crypto.randomUUID();
// The least time the busy view stays up, so a quick job's machine can be seen at work.
const SHOW_MS = 2200;

// Each mode's view is loaded when a tool uses it (P3-03), so a tool that only
// lists files doesn't carry the editor, the page board or the scanner.
// One import() per view, shared by the view and by the offline warm-up: Turbopack
// gives each import() call its own chunk, and warming a copy the page never
// loads left the view out of the offline cache.
const load = {
  Editor: () => import("./Editor"),
  PdfEditor: () => import("../pdfedit/PdfEditor"),
  PageBoard: () => import("./PageBoard"),
  Scanner: () => import("./Scanner"),
  CompareView: () => import("./CompareView"),
  SignatureCheck: () => import("./SignatureCheck"),
  ChatView: () => import("./ChatView"),
  ListenView: () => import("./ListenView"),
  ViewerView: () => import("./ViewerView"),
  PrintResults: () => import("./PrintResults"),
  PasteHtml: () => import("./PasteHtml"),
  Results: () => import("./Results"),
  StampPreview: () => import("./StampPreview"),
};
// While a view's code loads, its place is held: the viewer's backdrop full
// screen at once, the editor's room on the page, so nothing jumps when it arrives.
function ViewerShell() {
  return <div className="vw vw-shell" aria-busy="true"><div className="vw-loading"><LoadingOrb small /></div></div>;
}
function EditorShell() {
  return <div className="flex min-h-[70vh] items-center justify-center rounded-2xl border border-line bg-surface" aria-busy="true"><LoadingOrb small /></div>;
}
const Editor = dynamic(() => load.Editor().then((m) => m.Editor), { ssr: false, loading: EditorShell });
const PageBoard = dynamic(() => load.PageBoard().then((m) => m.PageBoard), { ssr: false });
const Scanner = dynamic(() => load.Scanner().then((m) => m.Scanner), { ssr: false });
const CompareView = dynamic(() => load.CompareView().then((m) => m.CompareView), { ssr: false });
const SignatureCheck = dynamic(() => load.SignatureCheck().then((m) => m.SignatureCheck), { ssr: false });
const ChatView = dynamic(() => load.ChatView().then((m) => m.ChatView), { ssr: false });
const ListenView = dynamic(() => load.ListenView().then((m) => m.ListenView), { ssr: false });
const ViewerView = dynamic(() => load.ViewerView().then((m) => m.ViewerView), { ssr: false, loading: ViewerShell });
const PrintResults = dynamic(() => load.PrintResults().then((m) => m.PrintResults), { ssr: false });
const PasteHtml = dynamic(() => load.PasteHtml().then((m) => m.PasteHtml), { ssr: false });
// The result view's code is loaded before the step changes to it (execute, below) and handed over with
// the change, so the morph into the result never morphs into an empty step (a lazy component would
// show nothing for a frame, and a Suspense around the steps would empty them in the server HTML).
type ResultsView = (typeof import("./Results"))["Results"];
const StampPreview = dynamic(() => load.StampPreview().then((m) => m.StampPreview), { ssr: false });
const PdfEditor = dynamic(() => load.PdfEditor(), { ssr: false, loading: EditorShell });
// Edit PDF has its own editor (components/pdfedit); Sign, Forms, Redact and Crop share Editor.tsx.
const prepareEditor = (id: ToolId) => (id === "edit" ? load.PdfEditor().then(() => import("@/lib/pdf/edit/client")) : load.Editor().then((m) => m.prepareEditor(id)));
const prepareCompare = () => load.CompareView().then((m) => m.prepareCompare());
const prepareCheck = () => load.SignatureCheck().then((m) => m.prepareCheck());
const prepareChat = () => load.ChatView().then((m) => m.prepareChat());
const prepareListen = () => load.ListenView().then((m) => m.prepareListen());
const prepareViewer = () => load.ViewerView().then((m) => m.prepareViewer());
// The tools with a live preview (StampPreview.tsx).
const STAMPS: string[] = ["watermark", "pageNumbers", "headerFooter"];

// `preset`: options to start from instead of the defaults (a landing page's, see src/lib/landings.ts).
export function Workspace({ toolId, preset }: { toolId: ToolId; preset?: Record<string, unknown> }) {
  const tool = toolById(toolId);
  const { t, tOr, locale } = useI18n();
  const problem = useProblem();
  // Files handed over from the previous tool's result, or from the browser
  // add-on, start the workspace pre-filled, when this tool takes them.
  const handed = () => (peekHandoff() ?? []).filter((f) => tool.accept.includes(fileExt(f.name)));
  const [items, setItems] = useState<Item[]>(() => handed().map((file) => ({ id: uid(), file })));
  const [options, setOptions] = useState<Record<string, unknown>>(() => ({ ...defaultOptions(tool), ...preset }));
  useEffect(() => { rememberRecent(tool.slug); }, [tool.slug]);
  const [qrReview, setQrReview] = useState<{ file: File; id: string; starts: number[]; review?: SmartReview } | null>(null);
  const [qrSession, setQrSession] = useState(0);
  const [qrBusy, setQrBusy] = useState<File | null>(null);
  const onQrBusy = useCallback((file: File, busy: boolean) => setQrBusy(current => busy ? file : current === file ? null : current), []);
  const [savedReview, setSavedReview] = useState<{ file: File; keep: boolean; value: SmartReview } | null>(null);
  const [savedNames, setSavedNames] = useState<{ file: File; mode: string; value: string } | null>(null);
  // The settings this tool was last used with on this device (src/lib/settings.ts), once the
  // page is up (storage isn't there while the server renders). A landing page's preset wins.
  const [fromSaved, setFromSaved] = useState(false);
  const remember = useRef(false);
  const loadSaved = useEffectEvent(() => {
    if (preset) return;
    const s = savedSettings(tool.id, tool.options);
    if (!Object.keys(s).length) return;
    setOptions((o) => ({ ...o, ...s }));
    setFromSaved(true);
  });
  useEffect(() => { const id = setTimeout(loadSaved, 0); return () => clearTimeout(id); }, [toolId]);
  // Only what the person sets is remembered, not what a hint or a file filled in.
  useEffect(() => {
    if (!remember.current) return;
    remember.current = false;
    saveSettings(tool.id, tool.options, options);
  }, [tool, options]);
  const setOpt = (k: string, v: unknown) => { if (k === "splitMode") setQrReview(null); remember.current = true; setOptions((o) => ({ ...o, [k]: v })); };
  const resetOpts = () => { forgetSettings(tool.id); setFromSaved(false); setQrSession((n) => n + 1); setQrReview(null); setSavedReview(null); setSavedNames(null); setOptions({ ...defaultOptions(tool), ...preset }); };
  const changedOpts = tool.options.some((d) => "default" in d && d.key in options && String(options[d.key]) !== String(d.default));
  const savedLine = (fromSaved || changedOpts) && (
    <p data-saved-settings className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
      {fromSaved && <span>{t("ws.savedSettings")}</span>}
      {changedOpts && <button type="button" className="inline-flex items-center gap-1 font-medium text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink [@media(pointer:coarse)]:min-h-11" onClick={resetOpts}><RotateCcw size={13} aria-hidden />{t("ws.resetDefaults")}</button>}
    </p>
  );
  const [Results, setResults] = useState<ResultsView | null>(null);
  const [stage, setStage] = useState<Stage>(() => (handed().length ? "work" : "select"));
  const openedWithFiles = useRef(items.length > 0);
  const [progress, setProgress] = useState<{ value: number; label?: string }>({ value: 0 });
  // Phones: the options are a bottom sheet over the action bar (bench.css), opened from it.
  const [optsOpen, setOptsOpen] = useState(false);
  const [outputs, setOutputs] = useState<Output[]>([]);
  // What left the device while the last job ran (src/lib/egress.ts), shown with its result.
  const [runEgress, setRunEgress] = useState<RunEgress | null>(null);
  const [error, setError] = useState<Problem | null>(null);
  const [pages, setPages] = useState<PageItem[]>([]);
  // The pages as the files list them, for the board's Reset.
  const [original, setOriginal] = useState<PageItem[]>([]);
  // A new intake can briefly render beside the old plan. Never export until
  // the plan was built for this exact file list, including any just-added files.
  const [plannedItems, setPlannedItems] = useState<Item[] | null>(null);
  const pagePlanReady = tool.mode !== "pages" || plannedItems === items;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [url, setUrl] = useState("");
  const [caps, setCaps] = useState<Caps | null>(null);
  // An Office job waiting for the user to agree to LibreOffice's download,
  // and one brought back over a reload.
  const [ask, setAsk] = useState<Job | null>(null);
  const [resumed, setResumed] = useState<Job | null>(null);
  // LibreOffice's download while a job waits on it (or "ready" when it's kept on
  // this device), heard from src/lib/office/libreoffice.ts, and how to stop hearing it.
  const [download, setDownload] = useState<OfficeDownload | null>(null);
  const unwatch = useRef<(() => void) | null>(null);
  const run = useRef(0);
  // The running job's controller: Cancel, a reset or leaving the page aborts it,
  // which stops its engines and frees what they hold (src/lib/pdf/run.ts).
  const abort = useRef<AbortController | null>(null);
  const stop = () => {
    run.current++;
    abort.current?.abort();
    abort.current = null;
  };
  useEffect(() => () => {
    abort.current?.abort();
    unwatch.current?.();
  }, []);
  // A job's machine is what to watch: on a phone the tool's header can push
  // it below the fold, so it comes up into view when the job starts.
  const busyView = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = busyView.current;
    if (stage !== "busy" || !el) return;
    // After the step's morph (420 ms): a scroll during a view transition moves the page under the
    // frozen picture, and it would jump when the picture lifts.
    const id = setTimeout(() => {
      const top = el.getBoundingClientRect().top;
      if (top < 0 || top > innerHeight * 0.3) el.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
    }, reducedMotion() ? 0 : 440);
    return () => clearTimeout(id);
  }, [stage]);
  const files = useMemo(() => items.map((i) => i.file), [items]);
  const keepDividers = options.dropBlank === false;
  const splitMode = String(options.splitMode ?? "ranges");
  const qrScope = tool.id === "split" && splitMode === "smart" && files.length === 1;
  const qr = qrScope && qrReview && qrReview.file === files[0] && qrReview.id === items[0]?.id ? qrReview : null;
  const scanningQr = qrScope && qrBusy === files[0];
  const textReview = tool.id === "split" && files.length === 1 && savedReview && savedReview.file === files[0] && savedReview.keep === keepDividers ? savedReview.value : undefined;
  const smartReview = qr ? qr.review : textReview;
  const splitOutputNames = tool.id === "split" && files.length === 1 && savedNames?.file === files[0] && savedNames.mode === splitMode ? savedNames.value : "";
  // Rotate turns every page by the chosen angle, on top of each page's own turn.
  const turn = tool.id === "rotate" ? Number(options.angle) || 0 : 0;
  // Office → PDF in the static build, which has a fidelity choice.
  // Office files converted in this browser: always in the static build; in the server build when chosen.
  const office = tool.options.some((o) => o.key === "fidelity") && options.officeWhere !== "server";
  const notes = useSplitHints(tool, files.length === 1 ? files[0] : undefined, options, setOptions, !!qr || scanningQr);
  // More than this device comfortably holds at once (src/lib/budget.ts): a warning, never a refusal.
  // Tools that draw every page as a picture count the pages first; that's where phones run out.
  const bytes = useMemo(() => files.reduce((n, f) => n + f.size, 0), [files]);
  const [counted, setCounted] = useState<{ files: File[]; pages: number[] } | null>(null);
  const raster = tool.runtime === "browser" && RASTER_TOOLS.includes(tool.id);
  useEffect(() => {
    if (!raster || !files.length) return;
    let live = true;
    Promise.all(files.map((f) => pageCount(f).catch(() => 0))).then((ns) => { if (live) setCounted({ files, pages: ns }); });
    return () => { live = false; };
  }, [raster, files]);
  // Only the pages it will draw: a page range counts in each file.
  const range = String(options.pageRange ?? "");
  const drawn = raster && counted?.files === files ? counted.pages.reduce((sum, n) => sum + (n ? pageSet(range, n).size : 0), 0) : 0;
  const budget = useMemo(() => memoryBudget(), []);
  const need = tool.runtime === "browser" ? estimateJob(tool.id, bytes, drawn, options) : 0;
  const heavy = need > budget ? need : null;
  // Each file's state in a batch, while it runs.
  const [fileStates, setFileStates] = useState<FileState[]>([]);

  useEffect(() => {
    if (tool.runtime === "browser") return;
    fetch("/api/capabilities").then((r) => r.json()).then(setCaps).catch(() => setCaps(null));
  }, [tool.runtime]);

  // Open a file for Sign as soon as it is picked, while the editor code and
  // step transition load in parallel. Password exceptions need neither the
  // editor nor a thumbnail. pageCount and the editor share the same pdf.js
  // document through docFor; never guess from an /Encrypt marker.
  const signOpening = useRef<{ file: File; result: Promise<PdfError | null> } | null>(null);
  const [signReady, setSignReady] = useState<string | null>(null);
  const openForSign = useCallback((file: File) => {
    if (signOpening.current?.file === file) return signOpening.current.result;
    const result = pageCount(file).then((count) => {
      if (!count) throw new PdfError("no_pages", file.name);
      return null;
    }).catch((e: unknown) => fileError(e, file));
    signOpening.current = { file, result };
    void load.Editor().catch(() => {});
    return result;
  }, []);
  const signInput = tool.id === "sign" ? items[0] : undefined;
  useEffect(() => {
    if (!signInput) {
      signOpening.current = null;
      return;
    }
    const { id, file } = signInput;
    let live = true;
    void openForSign(file).then((failure) => {
      if (!live || signOpening.current?.file !== file) return;
      if (failure) {
        setError(problem(failure));
        setItems((list) => list.filter((item) => item.id !== id));
      } else {
        setSignReady(id);
      }
    });
    return () => { live = false; };
  }, [signInput, openForSign, problem]);

  const addFiles = useCallback(async (incoming: File[], base?: Item[]) => {
    setError(null);
    const ok: File[] = [];
    for (const f of incoming) {
      const ext = fileExt(f.name);
      const image = tool.accept.includes("jpg") && f.type.startsWith("image/");
      if (!tool.accept.includes(ext) && !image) {
        setError({ text: t("ws.wrongType", { name: f.name }) });
        continue;
      }
      // Tools that run on the device take any size; only the server has a cap.
      if (tool.runtime === "server" && f.size > LIMITS.mb * 1024 * 1024) {
        setError({ text: t("ws.tooBig", { name: f.name, mb: LIMITS.mb }) });
        continue;
      }
      ok.push(f);
    }
    if (!ok.length) return;
    const next = tool.multiple ? [...(base ?? items), ...ok.map((file) => ({ id: uid(), file }))] : [{ id: uid(), file: ok[0] }];
    const maxFiles = tool.mode === "compare" ? 2 : tool.runtime === "server" ? LIMITS.files : Infinity;
    if (next.length > maxFiles) {
      setError({ text: t("ws.tooMany", { n: maxFiles }) });
      next.length = maxFiles;
    }
    if (tool.id === "sign") void openForSign(next[0].file);
    // Files arriving on the drop step: the step morphs into the list (one commit, see morph).
    if (stage === "work") setItems(next);
    else morph(() => { setItems(next); setStage("work"); });
  }, [items, t, tool, stage, openForSign]);

  // Files handed over before a full page load (from /{lang}/open, offline)
  // come from storage once the page is up.
  const restored = useEffectEvent((handed: File[]) => void (handed.length && addFiles(handed, [])));
  useEffect(() => void restoreHandoff(toolId).then(restored), [toolId]);
  // Work kept from this tool before a change of language (src/lib/session.ts).
  const [keptEdits, setResumedEdits] = useState<EditorSnapshot | null>(null);
  useEffect(() => {
    if (openedWithFiles.current) return;
    void resumeSession(toolId).then((kept) => {
      if (!kept) return;
      setOptions((o) => ({ ...o, ...kept.options }));
      if (kept.editor) setResumedEdits(kept.editor);
      restored(kept.files);
    });
  }, [toolId]);
  // What this page holds, for a change of language to take along.
  useEffect(() => {
    setSessionSource(() => (items.length ? { tool: toolId, files: items.map((i) => i.file), options } : null));
    return () => setSessionSource(null);
  }, [items, options, toolId]);
  // The reader opened at a document (?doc=, from Back after handing it to a
  // tool, or a reload): it comes from Recent, where it was kept.
  useEffect(() => {
    if (tool.mode !== "view" || openedWithFiles.current) return;
    const doc = new URLSearchParams(location.search).get("doc");
    if (doc) void import("@/lib/library").then((m) => m.openRecent(doc)).then((f) => f && restored([f]));
  }, [tool.mode]);

  // Once the page has settled, load what this tool runs on, so it also works
  // offline. The imports match the ones each stage makes when it runs.
  useEffect(() => {
    const engine =
      tool.mode === "pages" ? () => import("@/lib/pdf/organize")
      : tool.mode === "editor" ? () => prepareEditor(tool.id)
      : tool.mode === "compare" ? prepareCompare
      : tool.mode === "check" ? prepareCheck
      : tool.mode === "chat" ? prepareChat
      : tool.mode === "listen" ? prepareListen
      : tool.mode === "view" ? prepareViewer
      : () => import("@/lib/pdf/run").then((m) => m.prepare(tool.id));
    // The views this tool shows load on demand too (the dynamic imports above),
    // so they're fetched with its code, for offline use.
    const views = () => Promise.all([
      load.Results().then((m) => m.prepareResults()), load.PrintResults(),
      tool.mode === "pages" ? load.PageBoard() : null,
      tool.mode === "scan" ? load.Scanner() : null,
      tool.id === "htmlToPdf" ? load.PasteHtml() : null,
      STAMPS.includes(tool.id) ? load.StampPreview().then((m) => m.prepareStampPreview()) : null,
    ]);
    const code = () => Promise.all([engine(), views()]);
    return afterSettle(() => void import("@/lib/offline").then((m) => m.warm(tool.id, code)).catch(() => {}));
  }, [tool.id, tool.mode]);

  // PDF/A: resolution and text layer only matter when some page has to become an image.
  const pdfaLevel = tool.id === "pdfToPdfa" ? String(options.pdfaLevel) : null;
  useEffect(() => {
    if (!pdfaLevel) return;
    let live = true;
    void import("@/lib/pdf/pdfa").then(async (m) => {
      const level = m.PDFA_LEVELS.find((l) => l === pdfaLevel) ?? "2b";
      // One file at a time, stopping at the first that needs rendering; a newer run cancels this one.
      const raster = await m.pdfaPreflight(files, level, () => live);
      if (raster !== undefined) setOptions((o) => (o.pdfaRaster === raster ? o : { ...o, pdfaRaster: raster }));
    });
    return () => {
      live = false;
    };
  }, [pdfaLevel, files]);

  // A file that can't be opened leaves the list, and the reason is shown.
  const drop = useCallback(async (id: string, file: File, e: unknown) => {
    setError(problem(await fileError(e, file)));
    setItems((list) => list.filter((i) => i.id !== id));
  }, [problem]);

  // Page tools: one card per page of every file. Edits to pages that were
  // already listed survive adding more files.
  useEffect(() => {
    if (tool.mode !== "pages" || !items.length) return;
    let live = true;
    (async () => {
      const built: PageItem[] = [];
      let failed = false;
      for (let fi = 0; fi < items.length; fi++) {
        try {
          const n = await pageCount(items[fi].file);
          // Nothing to pick from: say so rather than show an empty board.
          if (!n) throw new PdfError("no_pages", items[fi].file.name);
          for (let p = 0; p < n; p++) built.push({ key: `${items[fi].id}:${p}`, file: fi, page: p, rotate: 0 });
        } catch (e) {
          failed = true;
          if (live) void drop(items[fi].id, items[fi].file, e);
        }
      }
      // Dropping a file re-runs this with the files that are left.
      if (!live || failed) return;
      setOriginal(built);
      setPages((prev) => {
        const existing = new Map(prev.map((p) => [p.key, p]));
        const kept = built.map((p) => ({ ...(existing.get(p.key) ?? p), file: p.file }));
        // Order from earlier reordering wins; new pages go at the end.
        const order = prev.filter((p) => p.blank || kept.some((k) => k.key === p.key)).map((p) => p.key);
        const fresh = kept.filter((k) => !order.includes(k.key));
        const byKey = new Map([...prev, ...kept].map((p) => [p.key, p]));
        return [...order.map((k) => byKey.get(k)!), ...fresh];
      });
      setPlannedItems(items);
    })();
    return () => {
      live = false;
    };
  }, [items, tool.mode, drop]);

  const reset = () => {
    stop();
    void forgetSession();
    setResumedEdits(null);
    setItems([]);
    setQrReview(null);
    setSavedReview(null);
    setSavedNames(null);
    setPages([]);
    setPlannedItems(null);
    setSelected(new Set());
    setOutputs([]);
    setError(null);
    setUrl("");
    setStage("select");
  };

  // Files dropped or pasted anywhere, at any stage. On the result screen
  // they start a new run; while one is running they're ignored.
  const over = useFileIntake((incoming) => {
    if (stage === "busy") return;
    if (stage === "done") {
      reset();
      void addFiles(incoming, []);
    } else void addFiles(incoming);
  });
  const dropHint = over && (
    <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-[color-mix(in_oklab,var(--bg)_70%,transparent)]">
      <p className="rounded-xl border border-dashed border-ink bg-surface px-6 py-4 text-[16px] font-medium shadow-card">{t("ws.dropActive")}</p>
    </div>
  );

  const fail = (e: unknown) => {
    // Typed errors (src/lib/pdf/errors.ts) name the file; a lone file is the one to blame otherwise.
    const p = problem(e, files.length === 1 ? files[0].name : undefined);
    morph(() => { setError(p); setStage(items.length || url ? "work" : "select"); });
  };

  const execute = async (job: (p: Progress, signal: AbortSignal, track: Track) => Promise<Output[]>) => {
    stop();
    const ticket = run.current;
    const controller = (abort.current = new AbortController());
    setError(null);
    setProgress({ value: 0 });
    setFileStates(files.map(() => "wait"));
    const track: Track = (i, state) => ticket === run.current && setFileStates((list) => list.map((s, k) => (k === i ? state : s)));
    morph(() => setStage("busy"));
    void load.Results(); // the result's code, ready by the time it's needed
    const began = performance.now();
    const measured = measure();
    try {
      const made = await job((done, total) => ticket === run.current && setProgress((p) => ({ ...p, value: total ? Math.min(1, done / total) : 0 })), controller.signal, track);
      const out = tool.id === "protect" || tool.id === "unlock" ? made : await markUnrestricted(files, made);
      if (ticket !== run.current) return;
      if (!out.length) throw new Error(t("res.error"));
      // A quick job still lets its machine finish its show (src/components/machines).
      const left = SHOW_MS - (performance.now() - began);
      if (left > 0 && !reducedMotion()) {
        setProgress((p) => ({ ...p, value: 1 }));
        await new Promise((ok) => setTimeout(ok, left));
        if (ticket !== run.current) return;
      }
      trackRun(tool.slug);
      const egress = measured();
      const view = (await load.Results()).Results;
      if (ticket !== run.current) return;
      morph(() => { setResults(() => view); setOutputs(out); setRunEgress(egress); setStage("done"); });
    } catch (e) {
      if (ticket === run.current) fail(e);
    } finally {
      if (abort.current === controller) abort.current = null;
    }
  };

  const validate = (): string | null => {
    if (tool.id === "protect") {
      const problem = protectProblem({
        ...Object.fromEntries(PERMISSIONS.map((k) => [k, options[k] !== false])),
        openPassword: options.openPassword !== false, password: String(options.password ?? ""), confirmPassword: String(options.confirmPassword ?? ""), ownerPassword: String(options.ownerPassword ?? ""),
      });
      if (problem?.code === "passwordEmpty") return t("ws.passwordEmpty");
      if (problem?.code === "noRestriction") return t("ws.noRestriction");
      if (problem?.code === "passwordMismatch") return t("ws.passwordMismatch");
      if (problem?.code === "ownerSameAsOpen") return t("ws.ownerSameAsOpen");
      if (problem?.code === "passwordTooLong") return t("ws.passwordTooLong", { max: problem.max });
    }
    if (tool.minFiles && files.length < tool.minFiles) return t("ws.needMore", { n: tool.minFiles });
    if (tool.id === "extract" && selected.size === 0) return t("ws.pickPages");
    if (tool.id === "remove" && (selected.size === 0 || selected.size >= pages.length)) return t("ws.pickPagesRemove");
    if (tool.runtime !== "browser" && !office && typeof navigator !== "undefined" && !navigator.onLine) return t("ws.offline");
    return null;
  };

  // Office → PDF (src/lib/office/route.ts): LibreOffice once the user has agreed
  // to its one-time download, after a reload when the page must become
  // cross-origin isolated first; the print route otherwise.
  const convertOffice = async (job: Job) => {
    setError(null);
    const { officeRoute, officeEnv, officeConsented, consentToOffice } = await import("@/lib/office/route");
    if (job.agreed) consentToOffice();
    const route = officeRoute(String(job.options.fidelity), job.files.map((f) => f.name), await officeEnv(job.reloaded));
    if (route === "unavailable") return setError({ text: t("ws.officeReload") });
    if (route !== "print" && !job.agreed && !officeConsented()) return setAsk(job);
    if (route === "reload") {
      try {
        const { saveJob } = await import("@/lib/resume");
        await saveJob({ tool: tool.id, files: job.files, options: job.options, agreed: job.agreed });
        location.reload();
        return;
      } catch {
        // Nowhere to keep the files over a reload: carry on as if it had happened and not helped.
        return convertOffice({ ...job, reloaded: true });
      }
    }
    unwatch.current?.();
    unwatch.current = null;
    setDownload(null);
    const watching = route === "libreoffice" ? (await import("@/lib/office/libreoffice")).watchOfficeDownload(setDownload) : null;
    unwatch.current = watching;
    await execute(async (progress, signal, track) => {
      const { runTool } = await import("@/lib/pdf/run");
      return runTool(tool.id, job.files, { ...job.options, fidelity: route === "print" ? "standard" : job.options.fidelity }, progress, undefined, signal, track);
    });
    // Done with this job: a later warm-up's download needn't re-render the page.
    if (watching && unwatch.current === watching) {
      watching();
      unwatch.current = null;
    }
  };

  // Once the user has agreed to LibreOffice's download before, it starts
  // loading as soon as a file is added, so Convert finds it ready. Only where
  // the job would use it anyway, and not when the browser asks to save data.
  useEffect(() => {
    if (!office || !files.length) return;
    let live = true;
    void (async () => {
      const { officeRoute, officeEnv, officeConsented } = await import("@/lib/office/route");
      if (!live || !officeConsented() || (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
      const route = officeRoute(String(options.fidelity), files.map((f) => f.name), await officeEnv(false));
      if (live && route === "libreoffice") (await import("@/lib/office/libreoffice")).warmOffice();
    })();
    return () => { live = false; };
  }, [office, files, options.fidelity]);

  // Back from that reload: the job's files and options are put back, and once
  // they show, it carries on by itself (a failure then leaves them in place).
  useEffect(() => {
    if (!office) return;
    let live = true;
    import("@/lib/resume")
      .then(async ({ peekJob, clearJob }) => {
        const job = await peekJob(tool.id);
        if (!live || !job) return;
        await clearJob(tool.id);
        setItems(job.files.map((file) => ({ id: uid(), file })));
        setOptions(job.options);
        setStage("work");
        setResumed({ files: job.files, options: job.options, reloaded: true, agreed: job.agreed });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [office, tool.id]);
  const resume = useEffectEvent((job: Job) => void convertOffice(job));
  useEffect(() => {
    if (resumed) resume(resumed);
  }, [resumed]);

  const start = () => {
    if (!pagePlanReady || scanningQr) return;
    const problem = validate();
    if (problem) {
      setError({ text: problem });
      return;
    }
    if (office) {
      void convertOffice({ files, options, reloaded: false });
      return;
    }
    if (tool.mode === "pages") {
      void execute(async () => {
        const org = await import("@/lib/pdf/organize");
        const stem = files[0].name.replace(/\.pdf$/i, "");
        if (tool.id === "extract") {
          const chosen = pages.filter((p) => selected.has(p.key));
          if (options.separate) return org.extractSeparate(files[0], chosen.map((p) => p.page));
          return [{ name: `${stem}-extracted.pdf`, blob: await org.buildFromPlan(files, chosen, { extract: true }) }];
        }
        // Rotate: one PDF back for each file in.
        if (tool.id === "rotate" && files.length > 1) {
          const { byFile } = await import("@/lib/pageplan");
          const plans = byFile(pages.map((p) => ({ ...p, rotate: (p.rotate + turn) % 360 })), files.length);
          return Promise.all(files.map(async (f, fi) => ({ name: `${f.name.replace(/\.pdf$/i, "")}-rotated.pdf`, blob: await org.buildFromPlan([f], plans[fi]) })));
        }
        const plan = tool.id === "remove" ? pages.filter((p) => !selected.has(p.key)) : pages.map((p) => ({ ...p, rotate: (p.rotate + turn) % 360 }));
        const suffix = tool.id === "remove" ? "trimmed" : tool.id === "rotate" ? "rotated" : "organised";
        return [{ name: `${stem}-${suffix}.pdf`, blob: await org.buildFromPlan(files, plan) }];
      });
      return;
    }
    void execute(async (progress, signal, track) => {
      const { runTool, QR_SPLIT_STARTS_OPTION } = await import("@/lib/pdf/run");
      return runTool(tool.id, files, { ...options, smartReview, [QR_SPLIT_STARTS_OPTION]: qr?.starts, splitOutputNames, url, ...(tool.id === "merge" ? { mergeTurns: items.map((i) => i.turn ?? 0).join(",") } : {}) }, progress, {
        page: tOr("ws.page", "Page {n}"), pageOf: tOr("ws.processingPage", "Page {n} of {total}"), nOf: tOr("fmt.nOfTotal", "{n} of {total}"),
        index: { title: tOr("pn.indexTitle", "Exhibit index"), file: tOr("pn.indexFile", "File"), numbers: tOr("pn.indexNumbers", "Numbers"), pages: tOr("pn.indexPages", "Pages") },
        say: t, locale,
      }, signal, track);
    });
  };

  const needsChrome = caps && (
    (tool.id === "htmlToPdf" && !caps.chrome) ||
    (tool.runtime === "server" && tool.id !== "htmlToPdf" && !caps.chrome && !caps.libreoffice)
  );
  const unavailable = needsChrome ? t("ws.needsChrome") : null;

  // ── Render
  // Back to the first step once the last file has gone.
  const view = stage === "work" && !items.length && !url ? "select" : stage;
  // Every stage below returns its own view; the step trail sits above them all.
  const body = (() => {
  if (view === "done") {
    return outputs[0]?.print
      ? <PrintResults outputs={outputs} onReset={reset} />
      : Results ? <Results tool={tool} mergeOptions={tool.id==="merge"?options:undefined} outputs={outputs} onReset={reset} egress={runEgress} originals={files} /> : null;
  }

  const errorBox = error && <ErrorBox problem={error} toolId={tool.id} />;
  // PDF converters: From and To, to switch to another pair with the same files.
  const convertBar = PDF_CONVERTERS.has(tool.id) && <PdfConvertBar tool={tool} files={files} />;
  // Doing part of it first: the pages that fit, or a lighter resolution.
  const fit = heavy && drawn ? pagesThatFit(tool.id, bytes, options) : Infinity;
  const partFirst = heavy && tool.options.some((o) => o.key === "pageRange") && !String(options.pageRange ?? "").trim() && fit < drawn ? fit : 0;
  const lighter = heavy && drawn && !partFirst && dpiOf(options) > 150 && tool.options.some((o) => o.key === "dpi") ? 150 : 0;
  const heavyNote = heavy && (
    <div role="note" data-heavy-job={Math.round(heavy / 2 ** 20)} className="mx-auto mb-5 flex max-w-[760px] items-start gap-2 rounded-xl border border-line bg-surface p-4 text-[14px] text-ink-2">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" />
      <div className="flex flex-col items-start gap-2">
        <p>{drawn && need > bytes ? t("ws.heavyJob", { size: humanSize(heavy), budget: humanSize(budget), pages: drawn }) : t("ws.bigBatch", { size: humanSize(heavy) })}</p>
        {partFirst > 0 && <button type="button" className="btn btn-quiet btn-sm" data-part-first onClick={() => setOpt("pageRange", `1-${partFirst}`)}>{t("ws.partFirst", { n: partFirst })}</button>}
        {lighter > 0 && <button type="button" className="btn btn-quiet btn-sm" data-lighter onClick={() => setOpt("dpi", "150")}>{t("ws.lighterDpi", { dpi: lighter })}</button>}
      </div>
    </div>
  );

  // LibreOffice's download under the bar: how much of it, how fast and how long is
  // left; nothing to wait for when its files are already kept on this device.
  const timeLeft = (s: number) => {
    const [n, unit] = s < 60 ? [Math.max(5, Math.ceil(s / 5) * 5), "second"] : [Math.ceil(s / 60), "minute"];
    return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "long" }).format(n);
  };
  const officeLine = !office || !download ? undefined
    : download.state === "ready" ? t("ws.officeReadyOffline")
    : [t("ws.officeDownloadProgress", { got: humanSize(download.got), total: humanSize(download.total) }),
      download.speed > 0 && download.got < download.total ? t("ws.officeDownloadRate", { speed: humanSize(download.speed), time: timeLeft(download.left) }) : ""].filter(Boolean).join(" · ");

  const printable = ask?.files.every((f) => LIGHT_OFFICE.includes(fileExt(f.name)));
  const consent = ask && (
    <section aria-labelledby="office-consent" className="rise mx-auto mb-5 max-w-[760px] rounded-xl border border-line bg-surface p-5">
      <p id="office-consent" className="text-[16px] font-medium">{t("ws.officeConsentTitle")}</p>
      <p className="mt-1 text-[15px] text-ink-2">{t("ws.officeConsentBody")}</p>
      <p className="mt-1 text-[15px] text-ink-2">{t("ws.officeConsentKept")}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className="btn btn-primary" autoFocus onClick={() => { setAsk(null); void convertOffice({ ...ask, agreed: true }); }}>
          <Download size={18} /> {t("ws.officeConsentYes")}
        </button>
        {printable ? (
          <button className="btn btn-quiet" onClick={() => { setAsk(null); void convertOffice({ ...ask, options: { ...ask.options, fidelity: "standard" } }); }}>
            {t("ws.officeConsentPrint")}
          </button>
        ) : (
          <button className="btn btn-quiet" onClick={() => setAsk(null)}>{t("ws.officeConsentLater")}</button>
        )}
      </div>
    </section>
  );

  const warn = unavailable && (
    <p className="mx-auto mb-5 flex max-w-[760px] items-start gap-2 rounded-xl border border-line bg-surface p-4 text-[14px] text-ink-2">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {unavailable}
    </p>
  );

  if (view === "busy") {
    return (
      <div ref={busyView} className="mx-auto flex max-w-[520px] scroll-mt-24 flex-col items-center py-8 text-center" aria-live="polite">
        {/* MACHINE SLOT: the working machine (src/components/Machine.tsx) sits in Processing's paper tray (.tk-machine). */}
        <Processing tool={tool.id} value={progress.value} label={officeLine ?? progress.label} files={files} />
        {fileStates.length > 1 && fileStates.some((st) => st !== "wait") && (
          <ul aria-label={t("ws.fileQueue")} className="mt-6 max-h-[40vh] w-full overflow-y-auto rounded-xl border border-line bg-surface text-start text-[14px]">
            {files.map((f, i) => (
              <li key={i} className="flex items-center gap-3 border-b border-line px-4 py-2 last:border-b-0">
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className={`shrink-0 ${fileStates[i] === "fail" ? "text-danger" : fileStates[i] === "done" ? "text-success" : "text-muted"}`}>
                  {fileStates[i] === "work" ? <Loader2 size={14} className="me-1 inline animate-spin" /> : null}
                  {t(`ws.file.${fileStates[i] ?? "wait"}`)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <button className="btn btn-quiet btn-sm mt-6" onClick={() => { stop(); morph(() => setStage("work")); }}>{t("ws.cancel")}</button>
      </div>
    );
  }

  // URL tool: an address field instead of (or as well as) a dropzone.
  if (tool.mode === "url" && view === "select") {
    return (
      <div>
        {warn}
        {errorBox}
        {convertBar}
        <form className="mx-auto flex max-w-[760px] flex-col gap-3 rounded-2xl border border-line bg-surface p-3 sm:flex-row"
          onSubmit={(e) => { e.preventDefault(); if (url.trim()) setStage("work"); }}>
          <label className="sr-only" htmlFor="url">{t("ws.urlLabel")}</label>
          <input id="url" type="url" inputMode="url" required className="field h-12 flex-1 text-[16px]" placeholder={t("ws.urlPlaceholder")} value={url} onChange={(e) => setUrl(e.target.value)} />
          <button className="btn btn-lg btn-primary">{t("tool.htmlToPdf.action")}</button>
        </form>
        <p className="my-6 text-center text-[14px] text-muted">{t("ws.orHtmlFile")}</p>
        <Dropzone tool={tool} onFiles={addFiles} over={over} />
      </div>
    );
  }

  if (view === "select") {
    // Our own small sample file, to see what the tool does before using a real one.
    // Not for tools whose input must be special (a locked or signed PDF).
    const sample = ["unlock", "verify"].includes(tool.id) || tool.mode === "scan" ? null
      : tool.accept.includes("pdf") ? { url: "/samples/sample.pdf", name: "sample.pdf", type: "application/pdf" }
      : tool.accept.includes("png") ? { url: "/samples/sample.png", name: "sample.png", type: "image/png" } : null;
    return (
      <div>
        {warn}
        {errorBox}
        {convertBar}
        {tool.mode === "scan" && (
          <div className="mx-auto mb-6 flex max-w-[760px] justify-center">
            <Scanner onCapture={(f) => addFiles(f)} />
          </div>
        )}
        {/* The reader's library comes first: what was read lately, one tap away. */}
        {tool.mode === "view" && <RecentFiles onOpen={(f) => void addFiles([f])} className="mx-auto mb-8 max-w-[760px]" />}
        {/* Wide screens: the drop area with the tool's facts beside it. */}
        <div className="select-grid">
          <Dropzone tool={tool} onFiles={addFiles} over={over} />
          <div className="select-side">
            <ToolFacts tool={tool} />
            {sample && (
              <p className="select-sample">
                <button type="button" data-try-sample className="text-[14px] text-ink-2 underline pointer-coarse:-my-3 pointer-coarse:min-h-11 pointer-coarse:px-2 decoration-line-strong underline-offset-4 hover:text-ink"
                  onClick={async () => {
                    const r = await fetch(sample.url).catch(() => null);
                    if (!r?.ok) return;
                    const blob = await r.blob();
                    // A tool that needs two files (merge, compare) gets the sample twice.
                    const n = Math.max(1, tool.minFiles ?? 1);
                    void addFiles(Array.from({ length: n }, (_, i) => new File([blob], n > 1 ? sample.name.replace(".", `-${i + 1}.`) : sample.name, { type: sample.type })));
                  }}>
                  {t("ws.trySample")}
                </button>
              </p>
            )}
          </div>
        </div>
        {tool.id === "htmlToPdf" && <PasteHtml onFile={(f) => void addFiles([f])} />}
      </div>
    );
  }

  // Compare shows its result as soon as two files are in.
  if (tool.mode === "compare") {
    return (
      <div>
        {dropHint}
        {errorBox}
        <FileBoard items={items} onChange={(n) => { setItems(n); if (!n.length) setStage("select"); }} sortable>
          {items.length < 2 && <Dropzone tool={tool} onFiles={addFiles} compact />}
        </FileBoard>
        <div className="mt-8">
          {items.length === 2 ? (
            <CompareView key={`${items[0].id}:${items[1].id}`} a={files[0]} b={files[1]}
              onError={(e, file) => { const item = items.find((i) => i.file === file); if (item) void drop(item.id, file, e); }} />
          ) : <p className="text-center text-muted">{t("ws.needMore", { n: 2 })}</p>}
        </div>
      </div>
    );
  }

  // Read aloud shows the text in reading order as soon as the file is in.
  if (tool.mode === "listen") {
    return (
      <div>
        {dropHint}
        {errorBox}
        <ListenView key={items[0].id} file={files[0]} onError={(e) => void drop(items[0].id, files[0], e)} onClose={() => { setItems([]); reset(); }} />
      </div>
    );
  }

  // The viewer opens full screen as soon as the file is in, straight to the
  // document (nothing of the tool page shows first); closing it starts over.
  if (tool.mode === "view") {
    return <ViewerView key={items[0].id} file={files[0]} onClose={reset} onError={(e) => void drop(items[0].id, files[0], e)} />;
  }

  // Chat reads the file as soon as it's in, and answers questions about it.
  if (tool.mode === "chat") {
    return (
      <div>
        {dropHint}
        {errorBox}
        {/* No file board: the chat names its file in a slim bar of its own. */}
        <ChatView key={items[0].id} file={files[0]} options={options} defs={tool.options}
          onOption={setOpt} onError={(e) => void drop(items[0].id, files[0], e)}
          onClose={() => { setItems([]); reset(); }} />
      </div>
    );
  }

  // Checking signatures is a report on the one file, shown as soon as it's in.
  if (tool.mode === "check") {
    return (
      <div>
        {dropHint}
        {errorBox}
        <FileBoard items={items} onChange={(n) => { setItems(n); if (!n.length) setStage("select"); }} sortable={false} />
        <div className="mt-8">
          {items[0] && <SignatureCheck key={items[0].id} file={files[0]} onError={(e) => void drop(items[0].id, files[0], e)} />}
        </div>
      </div>
    );
  }

  if (tool.mode === "editor") {
    return (
      <div>
        {dropHint}
        {errorBox}
        {tool.options.length > 0 && tool.options.length <= 2 && (
          <div className="mb-4 max-w-[420px]"><Options restore defs={tool.options} values={options} onChange={setOpt} /></div>
        )}
        {/* Several settings (Redact's resolution, box look, OCR language): folded, so the page
            comes first instead of a screen further down. */}
        {tool.options.length > 2 && (
          <details className="group mb-4 max-w-[420px] rounded-xl border border-line bg-surface px-4 py-3" data-editor-options>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
              {t("ws.options")} <ChevronDown size={18} aria-hidden className="text-muted transition-transform group-open:rotate-180" />
            </summary>
            {/* Not displayed while folded: a closed <details> still lays its content out at no
                height, under the file list and the page that follow (phones: controls "covered"). */}
            <div className="mt-3 hidden group-open:block">{savedLine}<Options restore defs={tool.options} values={options} onChange={setOpt} /></div>
          </details>
        )}
        {/* Crop and redact take a batch: the first file is on the canvas, the rest get the same box or searches. */}
        {tool.multiple && (
          <ul aria-label={t("ws.fileQueue")} className="mb-4 flex flex-wrap items-center gap-2">
            <li><Dropzone tool={tool} onFiles={addFiles} compact /></li>
            {items.length > 1 && items.map((it) => (
              <li key={it.id} className="inline-flex max-w-[260px] items-center gap-1 rounded-lg border border-line bg-surface py-1 pe-1 ps-3 text-[13px]">
                <span className="truncate" title={it.file.name}>{it.file.name}</span>
                <button className="icon-btn h-7 w-7 shrink-0 hover:text-danger" aria-label={`${t("ws.remove")} ${it.file.name}`}
                  onClick={() => setItems((list) => list.filter((x) => x.id !== it.id))}>
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {heavyNote}
        {signInput && signInput.id !== signReady ? <EditorShell /> : tool.id === "edit" ? (
          <PdfEditor key={items[0].id} file={files[0]} actionLabel={t("tool.edit.action")} onRun={execute} resume={keptEdits}
            onCancel={() => {
              if (hasUnsavedEdits() && !confirm(t("ed.discardChanges"))) return;
              if (openedWithFiles.current) { void forgetSession(); history.back(); } else reset();
            }}
            onError={(e) => void drop(items[0].id, files[0], e)} />
        ) : <Editor key={items[0].id} toolId={tool.id} file={files[0]} others={files.slice(1)} options={options} actionLabel={t(`tool.${tool.id}.action`)} onRun={execute} resume={keptEdits}
          onCancel={() => {
            if (hasUnsavedEdits() && !confirm(t("ed.discardChanges"))) return;
            // A file brought from another screen (the reader's Edit) goes back there; one added here, back to adding.
            if (openedWithFiles.current) {
              void forgetSession();
              history.back();
            } else reset();
          }}
          onError={(e) => void drop(items[0].id, files[0], e)} />}
      </div>
    );
  }

  const board =
    tool.mode === "pages" ? (
      <PageBoard mode={tool.id} files={files} pages={pages} setPages={setPages} selected={selected} setSelected={setSelected} turn={turn} original={original} rangeReady={pagePlanReady}
        toolbar={tool.multiple ? <Dropzone tool={tool} onFiles={addFiles} compact /> : null} />
    ) : tool.mode === "url" ? (
      <div className="card flex items-center gap-3 p-5">
        <span className="min-w-0 flex-1 truncate text-[16px] font-medium">{files[0]?.name ?? url}</span>
        <button className="btn btn-quiet btn-sm" onClick={reset}>{t("res.startOver")}</button>
      </div>
    ) : (
      <FileBoard items={items} onChange={(n) => { setItems(n); if (!n.length) reset(); }} sortable={["merge", "jpgToPdf", "scan", "mix"].includes(tool.id)} turnable={tool.id === "merge"}>
        {tool.multiple && <Dropzone tool={tool} onFiles={addFiles} compact />}
        {tool.mode === "scan" && <Scanner onCapture={(f) => addFiles(f)} />}
      </FileBoard>
    );

  return (
    <div>
      {dropHint}
      {warn}
      {heavyNote}
      {errorBox}
      {convertBar}
      {consent}
      <div className="grid gap-6 min-[860px]:grid-cols-[1fr_340px]">
        <div className="min-w-0">
          {board}
          {STAMPS.includes(tool.id) && files[0] && <StampPreview key={items[0].id} tool={tool.id as Stamp} file={files[0]} options={options} />}
          {tool.id === "split" && files.length === 1 && <SplitPreview key={`${items[0].id}:${qrSession}`} file={files[0]} options={options} setOptions={setOptions} review={smartReview}
            qrStarts={qr?.starts} qrBusy={scanningQr} onQrBusy={onQrBusy}
            onQrStarts={(file, starts) => setQrReview({ file, id: items[0].id, starts })} onQrReset={() => setQrReview(null)}
            onReview={(value) => qr ? setQrReview({ ...qr, review: value ?? undefined }) : setSavedReview(value ? { value, file: files[0], keep: keepDividers } : null)}
            namesInput={splitOutputNames} onNames={(value) => setSavedNames({ value, file: files[0], mode: splitMode })} />}
          {tool.id === "split" && files.length === 1 && COMPUTED_SPLITS.includes(String(options.splitMode)) && <ComputedSplit key={`${items[0].id}:${JSON.stringify(options)}`} file={files[0]} options={options} />}
          {tool.id === "merge" && files.length > 1 && <MergePlan files={files} options={options} />}
          {tool.id === "merge" && files.length > 1 && !options.mergeFirstPages && <MergeRepeats files={files} options={options} setOptions={setOptions} />}
          {tool.id === "compress" && files.length === 1 && options.targetKb === "off" && (
            <ImagePicker key={items[0].id} file={files[0]} level={String(options.level)} plan={(options.imagePlan ?? {}) as Record<string, ImageChoice>} setPlan={(p) => setOptions((o) => ({ ...o, imagePlan: p }))} />
          )}
        </div>
        <aside id="ws-opts" data-sheet={optsOpen ? "open" : "shut"} className="ws-opts card h-max p-5 min-[860px]:sticky min-[860px]:top-[88px] min-[860px]:max-h-[calc(100svh-176px)] min-[860px]:overflow-y-auto">
          <p className="mb-5 text-[14px] font-medium">{t("ws.options")}</p>
          {savedLine}
          <Options restore defs={tool.options} values={options} notes={notes} onChange={setOpt} />
          {tool.ai && <AiNotice task={tool.id} />}
        </aside>
      </div>
      {/* The action stays in reach at the bottom of the window (a short window pushes the options panel's end below the fold). */}
      <div data-sticky-action className="sticky bottom-0 z-30 -mx-4 mt-6 border-t border-line bg-[color-mix(in_oklab,var(--bg)_92%,transparent)] px-4 py-3 backdrop-blur min-[860px]:mx-0 min-[860px]:ms-auto min-[860px]:w-[340px] min-[860px]:rounded-t-2xl min-[860px]:border-x min-[860px]:px-5">
        {tool.options.length > 0 && (
          <button type="button" className="tk-grab tk-grab-ws" aria-expanded={optsOpen} aria-controls="ws-opts" onClick={() => setOptsOpen((v) => !v)}>
            <span aria-hidden className="tk-grab-bar" />{t("ws.options")}<span aria-hidden className="tk-grab-chev" />
          </button>
        )}
        {!pagePlanReady && <p id="ws-plan-status" role="status" className="mb-2 text-sm text-muted">{t("listen.loading")}</p>}
        {/* becomes the progress bar while it works, then Download (Processing.tsx, Results.tsx) */}
        <ViewTransition name="ws-act" share="m-morph" default="none">
          <button className="btn btn-primary btn-lg w-full" disabled={!pagePlanReady || scanningQr} aria-describedby={!pagePlanReady ? "ws-plan-status" : undefined} onClick={start}>
            {t(`tool.${tool.id}.action`)} <ArrowRight size={18} className="rtl:rotate-180" />
          </button>
        </ViewTransition>
      </div>
    </div>
  );
  })();
  return (
    // data-view lets the tool page fold its head away once there's work on it
    <div data-view={view} className="contents">
      {/* The viewer has nothing to set up or download: no steps. */}
      {tool.mode !== "view" && <StepTrail view={view} mode={tool.mode} cat={tool.category} edit={tool.id === "edit"} onBack={view === "done" ? () => morph(() => { setOutputs([]); setError(null); setStage("work"); }) : () => { if (tool.mode === "editor" && !window.confirm(t("ed.discardChanges"))) return; morph(reset); }} />}
      {/* The step, morphing as a whole on a step change only (not on every edit inside it). */}
      <ViewTransition name="ws-stage" update={{ "ws-step": "m-step", default: "none" }} enter="none" exit="none" default="none">
        <div className="ws-stage">{body}</div>
      </ViewTransition>
    </div>
  );
}
