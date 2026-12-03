"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, FileText, RotateCcw, Upload } from "lucide-react";
import { useI18n } from "./I18n";
import { useFileIntake } from "./workspace/Dropzone";
import { handOffTo, toolsFor } from "@/lib/handoff";
import { toolById, type Tool, type ToolId } from "@/lib/tools";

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
const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);

export function HeroDrop() {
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
    <section aria-live="polite" data-over={over || undefined} className="desk">
      <div className="desk-zone">
        <div className="desk-file">
          <span className="desk-file-icon" aria-hidden><FileText size={18} strokeWidth={1.6} /></span>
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
            <label className="btn btn-quiet btn-sm shrink-0 cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-(--focus)">
              <Upload size={15} strokeWidth={1.75} aria-hidden /> <span className="max-sm:sr-only">{t("ws.selectOne")}</span>
              <input id="desk-file" type="file" multiple className="sr-only" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
            </label>
          )}
        </div>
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
                >
                  <span className="truncate">{t(`tool.${tool.id}.name`)}</span>
                  <ArrowRight size={14} aria-hidden className="desk-opt-go rtl:rotate-180" />
                </a>
              </li>
            ))}
          </ul>
        )}
        {has && tools.length > SHOWN && !all && (
          <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => setAll(true)}>
            {t("home.showAll", { n: tools.length })}
          </button>
        )}
      </div>
    </section>
  );
}
