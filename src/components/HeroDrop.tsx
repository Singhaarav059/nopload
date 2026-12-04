"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, FileText, Plus, RotateCcw, Upload } from "lucide-react";
import { Still } from "./Still";
import { CATEGORY_COLOUR } from "@/lib/palette";
import { useI18n } from "./I18n";
import { useFileIntake } from "./workspace/Dropzone";
import { handOffTo, toolsFor } from "@/lib/handoff";
import { descKey, toolById, type Tool, type ToolId } from "@/lib/tools";

// The jobs people come for most, first; everything else after, in the
// registry's order.
const FIRST: ToolId[] = [
  "compress", "merge", "split", "edit", "sign", "pdfToWord", "jpgToPdf", "protect", "rotate", "organize",
  "pdfToJpg", "ocr", "summarize", "chat", "watermark", "pageNumbers", "redact", "unlock", "translate", "wordToPdf",
];
const rank = (t: Tool) => {
  const i = FIRST.indexOf(t.id);
  return i < 0 ? FIRST.length : i;
};
const SHOWN = 6;

// The home page's desk: a file goes in, the tools that take it come out.
// Drop or pick a file anywhere on the page and its tools replace the popular
// ones; choosing one hands the file over (src/lib/handoff.ts), as "Open with"
// does, so it never has to be picked twice. The hero's "Select a file" button
// is a label for this panel's input (#desk-file).
const POPULAR: ToolId[] = ["compress", "merge", "pdfToWord", "split", "sign", "jpgToPdf"];
// What it takes, at a glance (the drop card's chips).
const FORMATS = ["PDF", "Word", "Excel", "JPG", "PNG", "HEIC", "CSV", "JSON", "MP4", "ZIP"];
const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);

export function HeroDrop({ total = 0 }: { total?: number }) {
  const { t, href } = useI18n();
  const router = useRouter();
  const [files, setFiles] = useState<File[] | null>(null);
  const [all, setAll] = useState(false);
  const over = useFileIntake((f) => {
    setFiles(f);
    setAll(false);
  });

  const tools = files ? [...toolsFor(files)].sort((a, b) => rank(a) - rank(b)) : [];
  const shown = all ? tools : tools.slice(0, SHOWN);
  const has = !!files?.length;

  const open = (tool: Tool) => {
    if (!files) return;
    void handOffTo(tool.id, files);
    router.push(href(`/${tool.slug}`));
  };
  const pick = (list: FileList | null) => {
    if (list?.length) {
      setFiles([...list]);
      setAll(false);
    }
  };

  return (
    // Two cards in the hero's grid (the wrapper is display: contents): the
    // drop card under the title, and the tools card beside it.
    <div aria-live="polite" data-over={over || undefined} className="desk">
      <section className="desk-drop">
        <div className="desk-file">
          <span className="desk-file-icon" aria-hidden>{has ? <FileText size={20} strokeWidth={1.8} /> : <Plus size={22} strokeWidth={2} />}</span>
          <div className="min-w-0 flex-1">
            {has ? (
              <>
                <p className="desk-file-name">{files.length > 1 ? `${files[0].name} +${files.length - 1}` : files[0].name}</p>
                <p className="desk-file-meta">{size(files.reduce((a, f) => a + f.size, 0))} · {t("home.privateBadge")}</p>
              </>
            ) : (
              <>
                <p className="desk-file-name">{over ? t("ws.dropActive") : t("home.dropTitle")}</p>
                <p className="desk-file-meta">{t("home.dropBody")}</p>
              </>
            )}
          </div>
          {has ? (
            <button type="button" className="icon-btn shrink-0" aria-label={t("res.startOver")} onClick={() => setFiles(null)}>
              <RotateCcw size={16} />
            </button>
          ) : (
            <label className="btn btn-ink btn-sm shrink-0 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-(--focus)">
              <Upload size={15} strokeWidth={1.9} aria-hidden /> <span className="max-sm:sr-only">{t("ws.selectOne")}</span>
              <input id="desk-file" type="file" multiple className="sr-only" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
            </label>
          )}
        </div>
        <ul className="desk-formats" aria-hidden lang="en">
          {FORMATS.map((f) => <li key={f}>{f}</li>)}
        </ul>
        <p className="desk-safe"><span aria-hidden /> {t("home.privateBadge")}</p>
      </section>

      <section className="desk-picks" aria-label={has ? t("open.tools") : t("home.popular")}>
        <p className="desk-label">{has ? t("open.tools") : t("home.popular")}</p>
        {has && !tools.length ? (
          <p className="text-pretty text-[14px] text-ink-2">{t("open.noTool")}</p>
        ) : (
          <ul className="desk-opts">
            {(has ? shown : POPULAR.map(toolById)).map((tool, i) => (
              <li key={tool.id}>
                <a
                  href={href(`/${tool.slug}`)}
                  data-first={i === 0 && has ? "" : undefined}
                  onClick={(e) => {
                    if (!has) return;
                    e.preventDefault();
                    open(tool);
                  }}
                  className="desk-opt"
                  style={{ "--fam": CATEGORY_COLOUR[tool.category] } as React.CSSProperties}
                >
                  <span className="desk-opt-still" aria-hidden><Still id={tool.id} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="desk-opt-name">{t(`tool.${tool.id}.name`)}</span>
                    <span className="desk-opt-desc">{t(descKey(tool))}</span>
                  </span>
                  <ArrowRight size={15} aria-hidden className="desk-opt-go rtl:rotate-180" />
                </a>
              </li>
            ))}
          </ul>
        )}
        {has && tools.length > SHOWN && !all && (
          <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={() => setAll(true)}>
            {t("home.showAll", { n: tools.length })}
          </button>
        )}
        {!has && total > 0 && (
          <a href="#tools" className="desk-more">{t("home.browseAll", { n: total })} <ArrowRight size={14} aria-hidden className="rotate-90" /></a>
        )}
      </section>
    </div>
  );
}
