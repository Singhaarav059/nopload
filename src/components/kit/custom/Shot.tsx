"use client";

// The Screenshot & Image Editor (image-editor): open, paste or drop a picture, or carry on with
// the one left open last time (kept on this device). The editor itself (shot/Editor.tsx) loads
// only once a picture is chosen, so the page's first paint stays light.
import { useCallback, useEffect, useRef, useState } from "react";
import { FileUp, History } from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { clearHandoff, peekHandoff } from "../handoff";
import { useKitT } from "../words";
import type { Doc } from "./shot/doc";

// Imported by hand, not with lazy() and Suspense: React holds back a suspended part for 300 ms
// before showing it, which was most of the wait between choosing a picture and seeing it.
type EditorT = typeof import("./shot/Editor").Editor;
const editor = () => import("./shot/Editor").then((m) => m.Editor);
// (Named statically too, type only, so `kit-i18n scan` finds the editor's words for this page.)
export type { Reading } from "./shot/Editor";

export default function Shot({ tool: _kit }: { tool: KitTool }) {
  void _kit;
  const t = useKitT();
  const [open, setOpen] = useState<{ name: string; doc: Doc; n: number; Editor: EditorT } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [last, setLast] = useState<{ name: string; w: number; h: number } | null>(null);
  const load = useCallback(async (f?: File | null) => {
    if (!f) return;
    setErr(""); setBusy(true);
    try {
      const [{ decode }, A, D, S, Editor] = await Promise.all([import("@/lib/kit/lib/img"), import("./shot/assets"), import("./shot/doc"), import("./shot/store"), editor()]);
      const bm = await decode(f), c = A.copyOf(bm);
      bm.close?.();
      const doc = D.newDoc(A.keep(c), c.width, c.height);
      void S.save(doc, f.name).catch(() => {});
      setOpen((o) => ({ name: f.name, doc, n: (o?.n ?? 0) + 1, Editor }));
    } catch (e) { setErr((e as Error).message || t("Couldn't open that picture.")); } finally { setBusy(false); }
  }, [t]);
  const resume = useCallback(async () => {
    setBusy(true);
    try {
      const [S, Editor] = await Promise.all([import("./shot/store"), editor()]);
      const got = await S.load();
      if (got) setOpen((o) => ({ name: got.name, doc: got.doc, n: (o?.n ?? 0) + 1, Editor }));
    } catch { setErr(t("Couldn't open the last picture.")); } finally { setBusy(false); }
  }, [t]);
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; });
  useEffect(() => {
    const f = peekHandoff()?.files.find((x) => /^image\//.test(x.type) || /\.(heic|heif|tiff?|avif)$/i.test(x.name));
    clearHandoff();
    if (f) void Promise.resolve().then(() => loadRef.current(f));
  }, []);
  useEffect(() => {
    if (open) return;
    let live = true;
    void import("./shot/store").then((S) => S.peek()).then((p) => { if (live) setLast(p); });
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f) { e.preventDefault(); void loadRef.current(f); }
    };
    document.addEventListener("paste", onPaste);
    return () => { live = false; document.removeEventListener("paste", onPaste); };
  }, [open]);

  return (
    <div className="shot-intake">
      <label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void load(e.dataTransfer.files[0]); }} className="dropzone shot-drop grid cursor-pointer place-items-center gap-3 rounded-[24px] border-2 border-dashed border-line bg-surface p-10 text-center">
        <FileUp size={28} className="text-muted" aria-hidden />
        <span className="btn btn-primary">{busy ? t("Opening…") : t("Choose a picture")}</span>
        <span className="max-w-[40ch] text-[13.5px] text-muted">{t("Drop or paste (Ctrl+V) a screenshot or any picture. It stays on your device.")}</span>
        <input type="file" accept="image/*,.heic,.heif,.tif,.tiff" className="sr-only" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {last && !open && (
        <button type="button" className="btn shot-resume justify-self-center" onClick={() => void resume()}><History size={16} aria-hidden />{t("Continue editing {name}", { name: last.name })}</button>
      )}
      {/* Without JavaScript nothing above works: say so, instead of a button that does nothing. */}
      <noscript><p role="alert" className="text-center text-[14px] text-[var(--danger)]">{t("This editor runs in your browser and needs JavaScript. Turn JavaScript on for this site, then reload the page.")}</p></noscript>
      {err && <p role="alert" className="text-[14px] text-[var(--danger)]">{err}</p>}
      {open && (
        <open.Editor key={open.n} name={open.name} start={open.doc} onClose={() => setOpen(null)} onOpen={(f) => void load(f)} />
      )}
    </div>
  );
}
