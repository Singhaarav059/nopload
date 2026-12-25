"use client";

import { usePanels } from "@/components/panels";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronUp, Download, FolderOpen, Link2, Loader2, Play, Plus, Save, Trash2, Upload, Workflow, X } from "lucide-react";
import Link from "next/link";
import { useI18n } from "./I18n";
import { ToolIcon } from "./ToolIcon";
import { PageMark } from "./PageMark";
import {WorkflowRoutes} from "./WorkflowRoutes";
import { HueStack } from "./HueStack";
import { Options } from "./workspace/Options";
import { Dropzone, useFileIntake } from "./workspace/Dropzone";
import { Results } from "./workspace/Results";
import { ErrorBox, useProblem, type Problem } from "./workspace/ErrorBox";
import { defaultOptions, TOOLS, toolById, type ToolId } from "@/lib/tools";
import type { Output } from "@/lib/pdf/common";
import { sizeFromMb } from "@/lib/pdf/split-plan";
import { markUnrestricted, PERMISSIONS, protectProblem } from "@/lib/pdf/password";
import { portableSettings } from "@/lib/settings";
import { cleanSteps, isRecipe, readRecipe, recipeHash, type Step } from "@/lib/recipe";
import { canPickFolders, listPdfs, pickFolder, writeUnique } from "@/lib/folder";
import { BRAND } from "@/lib/brand";

type Saved = { id: string; name: string; steps: Step[] };
type BuilderStep = Step & { rowId: string };

const CHAINABLE = TOOLS.filter((t) => t.chainable);
const LOCAL_KEY = "workflows";
const noSubscribe = () => () => {};

function readLocal(): Saved[] {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? "[]");
  } catch {
    return [];
  }
}
function writeLocal(list: Saved[]) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
  } catch {
    /* storage blocked: workflow still runs this session */
  }
}
// Bates numbers always ran on from file to file before that became a choice.
const batesRunOn = (s: Step) =>
  s.tool === "pageNumbers" && s.options.numberFormat === "bates" && !("continueNumbers" in s.options) ? { continueNumbers: true } : {};
// Saved, imported and linked steps, filled out with the options added since.
const withDefaults = (steps: Step[]) =>
  steps.map((s) => ({ rowId: crypto.randomUUID(), tool: s.tool, options: { ...defaultOptions(toolById(s.tool)), ...sizeFromMb(s.options), ...batesRunOn(s), ...s.options } }));

function canMove(steps: Step[], from: number, to: number) {
  // Merge consumes the original files together, so it only belongs first.
  return to >= 0 && to < steps.length && steps[from]?.tool !== "merge" && steps[to]?.tool !== "merge";
}

export function Workflows() {
  const { t, tOr, locale, href } = useI18n();
  const problem = useProblem();
  const [saved, setSaved] = useState<Saved[]>([]);
  const [name, setName] = useState("");
  const [steps, setSteps] = useState<BuilderStep[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<Problem | null>(null);
  const say = (text: string) => setError({ text });
  const [outputs, setOutputs] = useState<Output[] | null>(null);
  const builder = useRef<HTMLElement>(null);
  const movedFocus = useRef<{ rowId: string; direction: "up" | "down" } | null>(null);
  useEffect(() => {
    const moved = movedFocus.current;
    if (!moved) return;
    movedFocus.current = null;
    const row = builder.current?.querySelector(`[data-workflow-row="${moved.rowId}"]`);
    const target = row?.querySelector<HTMLButtonElement>(`[data-move="${moved.direction}"]:enabled`)
      ?? row?.querySelector<HTMLButtonElement>("[data-move]:enabled");
    target?.focus();
  }, [steps]);
  // What the last folder run, recipe link or copy did.
  const [notice, setNotice] = useState<string | null>(null);
  // Whole folders need the File System Access API (Chromium on desktop); false while prerendering.
  const folders = useSyncExternalStore(noSubscribe, canPickFolders, () => false);
  // The running workflow's controller: Cancel or leaving the page stops its engines.
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const addFiles = (f: File[]) => setFiles((list) => [...list, ...f.filter((x) => /\.pdf$/i.test(x.name))]);
  // Dropped or pasted anywhere on the page.
  const over = useFileIntake(addFiles);

  // Saved workflows live in this browser only.
  const load = () => setSaved(readLocal());
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => live && setSaved(readLocal()));
    return () => {
      live = false;
    };
  }, []);

  // A recipe link (#recipe=…) fills in its steps, to run or save.
  const fromLink = useEffectEvent(() => {
    const r = readRecipe(location.hash);
    if (!r) return;
    if (r === "bad") return setError({ text: t("wf.recipeBad") });
    setSteps(withDefaults(r.steps));
    setName(r.name);
    setNotice(t("wf.recipeLoaded"));
  });
  // After the first render, which matches the prerendered page.
  useEffect(() => void Promise.resolve().then(fromLink), []);

  // Only share switches, numbers and fixed choices. A typed watermark,
  // file path, secret or recipient name should stay on the device.
  const pm = usePanels();
  const [shareText,includeText]=useState(false);
  const publicSteps = (list: Step[]) => shareText?cleanSteps(list):cleanSteps(list).map(s=>({
    tool:s.tool,
    options:portableSettings(toolById(s.tool).options.filter(x=>x.type!=="multi" && (x.type!=="select" || !x.custom)),s.options)
  }));
  const [stepLog,setStepLog]=useState<string[]>([]);
  const copyLink = async () => {
    setError(null);
    if (!steps.length) return say(t("wf.needSteps"));
    const hash = recipeHash({ name: name.trim(), steps:publicSteps(steps) });
    // Too long to open again as a link: the workflow stays as it is, and a file is the way to share it.
    if (!hash) return setError({ text: t("wf.linkTooLong") });
    const link = `${location.origin}${location.pathname}${hash}`;
    // The address bar carries it too, so it can be copied from there, or bookmarked.
    history.replaceState(null, "", link);
    try {
      await navigator.clipboard.writeText(link);
      setNotice(t("wf.linkCopied"));
    } catch {
      setNotice(t("wf.linkInBar"));
    }
  };

  const addStep = (id: ToolId) => {
    const step = { rowId: crypto.randomUUID(), tool: id, options: defaultOptions(toolById(id)) };
    setSteps((s) => [...s, step]);
  };
  const moveStep = (from: number, to: number, restoreFocus: boolean) => {
    if (!canMove(steps, from, to)) return;
    if (restoreFocus) movedFocus.current = { rowId: steps[from].rowId, direction: to < from ? "up" : "down" };
    setSteps((s) => {
      if (!canMove(s, from, to)) return s;
      const next = [...s];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  };

  const save = async () => {
    if (!steps.length) return say(t("wf.needSteps"));
    const wfName = name.trim() || steps.map((s) => t(`tool.${s.tool}.name`)).join(" → ");
    writeLocal([{ id: crypto.randomUUID(), name: wfName, steps: cleanSteps(steps) }, ...readLocal()]);
    setName("");
    load();
  };

  const remove = (id: Saved["id"]) => {
    writeLocal(readLocal().filter((w) => w.id !== id));
    load();
  };

  const exportAll = () => {
    const data = { app: BRAND.name, version: 1, workflows: saved.map(({ name, steps }) => ({ name, steps:publicSteps(steps) })) };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${BRAND.name.toLowerCase()}-workflows.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const importFile = async (file: File) => {
    setError(null);
    let list: { name: string; steps: Step[] }[] = [];
    try {
      const data = JSON.parse(await file.text());
      list = (Array.isArray(data?.workflows) ? data.workflows : []).filter(isRecipe)
        .map((w: { name: string; steps: Step[] }) => ({ name: w.name.slice(0, 80), steps: cleanSteps(w.steps) }));
    } catch {
      /* not JSON */
    }
    if (!list.length) return say(t("wf.importBad"));
    writeLocal([...list.map((w) => ({ id: crypto.randomUUID(), ...w })), ...readLocal()]);
    load();
  };

  // Why the steps can't run as they are set, or null.
  const stepsProblem = (): string | null => {
    if (!steps.length) return t("wf.needSteps");
    const protect = steps.find((s) => s.tool === "protect");
    const o = protect?.options ?? {};
    const bad = protect && protectProblem({
      ...Object.fromEntries(PERMISSIONS.map((k) => [k, o[k] !== false])),
      openPassword: o.openPassword !== false, password: String(o.password ?? ""), confirmPassword: String(o.confirmPassword ?? ""), ownerPassword: String(o.ownerPassword ?? ""),
    });
    if (bad?.code === "passwordEmpty") return t("ws.passwordEmpty");
    if (bad?.code === "noRestriction") return t("ws.noRestriction");
    if (bad?.code === "passwordMismatch") return t("ws.passwordMismatch");
    if (bad?.code === "ownerSameAsOpen") return t("ws.ownerSameAsOpen");
    if (bad?.code === "passwordTooLong") return t("ws.passwordTooLong", { max: bad.max });
    return null;
  };

  // Runs every step on `input`, each step on the files the one before made.
  const chain = async (input: File[], signal: AbortSignal, onStep?: (i: number) => void) => {
    const { runTool } = await import("@/lib/pdf/run");
    let current = input;
    let out: Output[] = [];
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      onStep?.(i);
      out = await runTool(s.tool, current, s.options, undefined, {
        page: tOr("ws.page", "Page {n}"), pageOf: tOr("ws.processingPage", "Page {n} of {total}"), nOf: tOr("fmt.nOfTotal", "{n} of {total}"),
        index: { title: tOr("pn.indexTitle", "Exhibit index"), file: tOr("pn.indexFile", "File"), numbers: tOr("pn.indexNumbers", "Numbers"), pages: tOr("pn.indexPages", "Pages") },
        say: t, locale,
      }, signal);
      // The next step takes the PDFs; a report beside them (Make PDF accessible's) stops here.
      if(onStep) setStepLog(prev=>[...prev, t(`tool.${s.tool}.name`)+" · "+pm("Files: {n}",{n:out.length})+" · "+pm("{n} bytes",{n:out.reduce((n,item)=>n+item.blob.size,0).toLocaleString()})]);
      const pdfs = out.filter((o) => /\.pdf$/i.test(o.name));
      current = (pdfs.length ? pdfs : out).map((o) => new File([o.blob], o.name, { type: "application/pdf" }));
    }
    return steps.some((s) => s.tool === "protect" || s.tool === "unlock") ? out : markUnrestricted(input, out);
  };

  const runAll = async () => {
    setStepLog([]);
    setError(null);
    setNotice(null);
    const bad = stepsProblem();
    if (bad) return say(bad);
    if (!files.length) return say(t("ws.needMore", { n: 1 }));
    const controller = (abort.current = new AbortController());
    try {
      setOutputs(await chain(files, controller.signal, (i) => setStatus(t("wf.running", { n: i + 1, total: steps.length, tool: t(`tool.${steps[i].tool}.name`) }))));
    } catch (e) {
      if (!controller.signal.aborted) setError(problem(e));
    } finally {
      if (abort.current === controller) abort.current = null;
      setStatus(null);
    }
  };

  // Every PDF in a folder, each through the steps on its own (all together
  // when the first step is Merge), the results written to a second folder.
  const runFolder = async () => {
    setError(null);
    setNotice(null);
    const bad = stepsProblem();
    if (bad) return say(bad);
    let input: FileSystemDirectoryHandle, output: FileSystemDirectoryHandle;
    try {
      input = await pickFolder("read", "workflow-in");
    } catch {
      return; // the picker was closed
    }
    const list = await listPdfs(input);
    if (!list.length) return say(t("wf.folderEmpty"));
    try {
      output = await pickFolder("readwrite", "workflow-out");
    } catch {
      return;
    }
    const groups = steps[0].tool === "merge" ? [list] : list.map((x) => [x]);
    const controller = (abort.current = new AbortController());
    const used = new Set<string>();
    const skipped: string[] = [];
    let written = 0;
    try {
      for (let g = 0; g < groups.length; g++) {
        setStatus(t("wf.folderStatus", { n: g + 1, total: groups.length, name: groups[g].length > 1 ? input.name : groups[g][0].path }));
        try {
          for (const o of await chain(groups[g].map((x) => x.file), controller.signal)) {
            await writeUnique(output, o.name, o.blob, used);
            written++;
          }
        } catch (e) {
          if (controller.signal.aborted) throw e;
          skipped.push(groups[g].length > 1 ? input.name : groups[g][0].path);
        }
      }
    } catch {
      /* cancelled: what was written stays */
    } finally {
      if (abort.current === controller) abort.current = null;
      setStatus(null);
    }
    setNotice(t("wf.folderDone", { n: written, folder: output.name }) + (skipped.length ? ` ${t("wf.folderSkipped", { list: skipped.join(", ") })}` : ""));
  };

  if (outputs) {
    return (
      <div className="px-4 pt-12">
        {stepLog.length>0 && <details className="my-3 text-[14px]"><summary>{pm("Step results")}</summary><ol className="list-decimal ps-5">{stepLog.map((item,i)=><li key={i}>{item}</li>)}</ol></details>}
        <Results originals={files} tool={toolById(steps[steps.length - 1].tool)} outputs={outputs} onReset={() => { setOutputs(null); setFiles([]); }} />
      </div>
    );
  }

  const pdfTool = toolById("merge");

  return (
    <div className="tp tp-solo tp-wide pb-16">
      <div className="tp-main">
      <header className="tp-head">
        <HueStack />
        <PageMark icon={Workflow} />
        <div className="tp-head-copy">
          <nav data-web-only aria-label={t("nav.breadcrumb")} className="tp-crumbs">
            <Link href={href("/")}>{t("nav.allTools")}</Link>
          </nav>
          <h1 className="tp-title">{t("wf.title")}</h1>
          <p className="tp-lede">{t("wf.subtitle")}</p>
        </div>
      </header>

      <div className="wf-board mt-7 grid gap-5">
        {/* Saved workflows: a strip above the builder, so no short column sits beside it. */}
        <aside className="wf-saved min-w-0 rounded-[var(--radius)] bg-surface-2 p-5">
          <div className="min-w-0">
            <h2 className="mb-1 text-[15px] font-semibold">{t("wf.title")}</h2>
            <p className="text-[13px] text-muted">{t("wf.savedHere")}</p>
          </div>
          {saved.length === 0 ? <p className="text-[15px] text-muted">{t("wf.empty")}</p> : (
            <ul className="wf-saved-list">
              {saved.map((w) => (
                <li key={w.id} className="flex min-w-0 items-center gap-2 rounded-xl border border-line bg-surface p-2.5">
                  <button className="min-w-0 flex-1 text-start" disabled={!!status} onClick={() => { setSteps(withDefaults(w.steps)); setName(w.name); }}>
                    <p className="truncate text-[15px] font-medium">{w.name}</p>
                    <p className="truncate text-[13px] text-muted">{w.steps.map((s) => t(`tool.${s.tool}.name`)).join(" → ")}</p>
                  </button>
                  <button className="icon-btn hover:text-danger" aria-label={t("wf.delete")} onClick={() => remove(w.id)}><Trash2 size={16} /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-quiet btn-sm grow" disabled={!saved.length} onClick={exportAll}>
              <Download size={15} /> {t("wf.export")}
            </button>
            <label className="btn btn-quiet btn-sm grow cursor-pointer">
              <Upload size={15} /> {t("wf.import")}
              <input type="file" accept=".json,application/json" className="sr-only"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importFile(f); }} />
            </label>
          </div>
        </aside>
        <section ref={builder} className="card wf-builder min-w-0 p-5 sm:p-6">
          <h2 className="mb-4 text-[15px] font-semibold">{t("wf.new")}</h2>
          <input className="field mb-5" placeholder={t("wf.name")} aria-label={t("wf.name")} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />

          <ol className="space-y-2">
            {steps.map((s, i) => {
              const tool = toolById(s.tool);
              return (
                <li key={s.rowId} data-workflow-row={s.rowId} className="relative min-w-0 rounded-xl border border-line bg-surface">
                  <details open={tool.options.length > 0 && i === steps.length - 1}>
                    <summary className="flex min-h-[52px] min-w-0 cursor-pointer list-none items-center gap-2 py-3 ps-3 pe-[132px] pointer-coarse:pe-[144px]">
                      <span aria-label={t("wf.step", { n: i + 1 })} className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-semibold tabular-nums text-bg">{i + 1}</span>
                      <span className="hidden shrink-0 sm:inline-flex"><ToolIcon tool={tool} size={28} /></span>
                      <span className="min-w-0 flex-1 break-words text-start font-medium">{t(`tool.${tool.id}.name`)}</span>
                    </summary>
                    {tool.options.length > 0 && (
                      <fieldset disabled={!!status} className="min-w-0 border-t border-line p-4">
                        <Options defs={tool.options} values={s.options}
                          onChange={(k, v) => setSteps((list) => list.map((x, j) => (j === i ? { ...x, options: { ...x.options, [k]: v } } : x)))} />
                      </fieldset>
                    )}
                  </details>
                  <div className="absolute end-1 top-1 flex items-center sm:end-2" role="group" aria-label={t("wf.step", { n: i + 1 })}>
                    <button type="button" data-move="up" className="icon-btn disabled:opacity-30" title={t("ws.moveUp")} aria-label={t("ws.moveUp")} disabled={!!status || !canMove(steps, i, i - 1)} onClick={(e) => moveStep(i, i - 1, e.detail === 0)}><ChevronUp size={17} /></button>
                    <button type="button" data-move="down" className="icon-btn disabled:opacity-30" title={t("ws.moveDown")} aria-label={t("ws.moveDown")} disabled={!!status || !canMove(steps, i, i + 1)} onClick={(e) => moveStep(i, i + 1, e.detail === 0)}><ChevronDown size={17} /></button>
                    <button type="button" className="icon-btn hover:text-danger" title={t("ws.remove")} aria-label={t("ws.remove")} disabled={!!status} onClick={() => setSteps((list) => list.filter((x) => x.rowId !== s.rowId))}><X size={16} /></button>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="mt-4">
            <p className="mb-2.5 text-[12.5px] text-muted">{t("wf.addStep")}</p>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]">
              {CHAINABLE.map((tool) => (
                <button key={tool.id} className="group flex min-w-0 items-center gap-2 rounded-lg border border-line bg-surface py-1 ps-1 pe-2.5 pointer-coarse:min-h-11 text-start text-[13.5px] transition-colors hover:border-ink"
                  disabled={!!status || (tool.id === "merge" && steps.length > 0)} onClick={() => addStep(tool.id)}>
                  <ToolIcon tool={tool} size={24} /> <span className="min-w-0 flex-1 truncate">{t(`tool.${tool.id}.name`)}</span> <Plus size={14} className="shrink-0 text-muted group-hover:text-ink" />
                </button>
              ))}
            </div>
          </div>

          <div className="mt-8 border-t border-line pt-6">
            {files.length === 0 ? (
              <Dropzone tool={{ ...pdfTool, multiple: true }} onFiles={addFiles} over={over} />
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {files.map((f) => <span key={f.name + f.size} className="rounded-md bg-surface-2 px-2.5 py-1 text-[13px]">{f.name}</span>)}
                <button className="icon-btn" aria-label={t("ws.remove")} onClick={() => setFiles([])}><X size={16} /></button>
              </div>
            )}
          </div>

          {error && <ErrorBox problem={error} className="mt-4" />}
          <div className="mt-6 flex flex-wrap gap-2">
            <button className="btn btn-primary" disabled={!!status} onClick={runAll}>
              {status ? <Loader2 size={17} className="animate-spin" /> : <Play size={17} />} {t("wf.run")}
            </button>
            {folders && (
              <button className="btn btn-quiet" disabled={!!status} onClick={runFolder}><FolderOpen size={17} /> {t("wf.runFolder")}</button>
            )}
            <button className="btn btn-quiet" onClick={save}><Save size={17} /> {t("wf.save")}</button>
            <button className="btn btn-quiet" onClick={copyLink}><Link2 size={17} /> {t("wf.copyLink")}</button>
          </div>
          <details className="mt-3 text-[13px] text-muted">
            <summary className="cursor-pointer">{pm("Preview shared settings")}</summary>
            <p>{pm("Links and exported workflows include names and settings. Files and password fields are omitted. Re-enter omitted text before running a shared workflow.")}</p>
            <label><input type="checkbox" checked={shareText} onChange={e=>includeText(e.target.checked)}/> {pm("Include typed settings in the link and all exported workflows. Check for private details first.")}</label>
            <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words">{JSON.stringify({v:1,name:name.trim().slice(0,80),steps:publicSteps(steps)},null,2)}</pre>
          </details>
          {notice && <p role="status" className="mt-3 text-[14px] text-ink-2">{notice}</p>}
          {status && (
            <div className="mt-3 flex items-center gap-3">
              <p className="text-[14px] text-muted" aria-live="polite">{status}</p>
              <button className="btn btn-quiet btn-sm" onClick={() => abort.current?.abort()}>{t("ws.cancel")}</button>
            </div>
          )}
        </section>

      </div>
      <WorkflowRoutes/>
      </div>
    </div>
  );
}
