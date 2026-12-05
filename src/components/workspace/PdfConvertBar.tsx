"use client";

import { useRouter } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { useI18n } from "../I18n";
import { handOff, toolsFor } from "@/lib/handoff";
import { toolById, type Tool, type ToolId } from "@/lib/tools";

// One converter for the PDF family, as the kit's converters have: every
// PDF converter page shows From and To, and picking another pair opens that
// converter with the files already chosen (when it takes them). The pages stay
// apart, so each keeps its own address and options.
type Fmt = "pdf" | "images" | "word" | "powerpoint" | "excel" | "html" | "pdfa" | "markdown";
const PAIRS: [Fmt, Fmt, ToolId][] = [
  ["pdf", "images", "pdfToJpg"], ["pdf", "word", "pdfToWord"], ["pdf", "powerpoint", "pdfToPpt"], ["pdf", "excel", "pdfToExcel"],
  ["pdf", "pdfa", "pdfToPdfa"], ["pdf", "markdown", "pdfToMarkdown"],
  ["images", "pdf", "jpgToPdf"], ["word", "pdf", "wordToPdf"], ["powerpoint", "pdf", "pptToPdf"], ["excel", "pdf", "excelToPdf"], ["html", "pdf", "htmlToPdf"],
];
export const PDF_CONVERTERS = new Set<ToolId>(PAIRS.map((p) => p[2]));
const FROM: Fmt[] = ["pdf", "images", "word", "powerpoint", "excel", "html"];
const NAME: Record<Fmt, string> = { pdf: "PDF", images: "", word: "Word", powerpoint: "PowerPoint", excel: "Excel", html: "HTML", pdfa: "PDF/A", markdown: "Markdown" };
const pairOf = (from: Fmt, to: Fmt) => PAIRS.find((p) => p[0] === from && p[1] === to)?.[2];

export function PdfConvertBar({ tool, files }: { tool: Tool; files: File[] }) {
  const { t, href } = useI18n();
  const router = useRouter();
  const here = PAIRS.find((p) => p[2] === tool.id);
  if (!here) return null;
  const [from, to] = here;
  const label = (f: Fmt) => (f === "images" ? t("conv.images") : NAME[f]);
  const tos = (f: Fmt) => PAIRS.filter((p) => p[0] === f).map((p) => p[1]);
  const go = (id: ToolId | undefined) => {
    if (!id || id === tool.id) return;
    const next = toolById(id);
    // The files come along when the other converter takes them all.
    if (files.length && toolsFor(files).some((x) => x.id === id)) handOff(files);
    router.push(href(`/${next.slug}`));
  };
  const back = pairOf(to, from);
  return (
    <div className="kw-conv mx-auto mb-5 max-w-[760px]" data-pdf-convert>
      <label className="kw-conv-side gap-1">
        <span className="text-[12.5px] text-muted">{t("conv.from")}</span>
        <select className="field" value={from} onChange={(e) => { const f = e.target.value as Fmt; go(pairOf(f, tos(f).includes(to) ? to : tos(f)[0])); }}>
          {FROM.map((f) => <option key={f} value={f}>{label(f)}</option>)}
        </select>
      </label>
      <button type="button" className="kw-swap" disabled={!back} onClick={() => go(back)} aria-label={t("conv.swap")} title={t("conv.swap")}>
        <ArrowLeftRight size={16} aria-hidden />
      </button>
      <label className="kw-conv-side gap-1">
        <span className="text-[12.5px] text-muted">{t("conv.to")}</span>
        <select className="field" value={to} onChange={(e) => go(pairOf(from, e.target.value as Fmt))}>
          {tos(from).map((f) => <option key={f} value={f}>{label(f)}</option>)}
        </select>
      </label>
    </div>
  );
}
