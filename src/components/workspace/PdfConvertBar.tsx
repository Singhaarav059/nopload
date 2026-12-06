"use client";

import { useRouter } from "next/navigation";
import { ArrowLeftRight } from "lucide-react";
import { useI18n } from "../I18n";
import { handOff, toolsFor } from "@/lib/handoff";
import { setHandoff } from "@/components/kit/handoff";
import { toolById, type Tool, type ToolId } from "@/lib/tools";
import { STATIC } from "@/lib/mode";

// One converter for the PDF family, as the kit's converters have: every
// PDF converter page shows From and To, and picking another pair opens that
// converter with the files already chosen (when it takes them). The pages stay
// apart, so each keeps its own address and options.
//
// Pictures and PDFs also meet in Convert Images (the kit's one image converter):
// any picture format to PDF, and PDF pages to any picture format (PNG, WebP, SVG,
// TIFF, ICNS…). Those formats are listed here too; picking one opens it there,
// set to the pair, with the files carried over.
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
// Picture formats Convert Images writes from a PDF's pages (beside this page's own JPG).
const IMAGE_TO: [string, string][] = [["png", "PNG"], ["webp", "WebP"], ["avif", "AVIF"], ["jxl", "JPEG XL"], ["tiff", "TIFF"], ["gif", "GIF"], ["bmp", "BMP"], ["svg", "SVG"], ["ico", "ICO"], ["icns", "ICNS"], ["tga", "TGA"], ["qoi", "QOI"], ["ppm", "PPM"]];
const IMG = "img:";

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
  // Convert Images, set to PDF → `fmt` (or pictures → `fmt`), with the files in hand.
  const toImages = (src: string, fmt: string) => {
    if (files.length) setHandoff(files);
    // The static build has the kit under /en only; the server build in every language.
    router.push(`${STATIC ? "/en/image-converter" : href("/image-converter")}?from=${src}&to=${fmt}`);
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
        <select className="field" value={to} data-pdf-convert-to onChange={(e) => { const v = e.target.value; if (v.startsWith(IMG)) toImages(from === "pdf" ? "pdf" : "any", v.slice(IMG.length)); else go(pairOf(from, v as Fmt)); }}>
          {tos(from).map((f) => <option key={f} value={f}>{label(f)}</option>)}
          {/* Pictures to another picture format, or a PDF's pages as any picture format: Convert Images. */}
          {(from === "pdf" || from === "images") && (
            <optgroup label="Convert Images">
              {IMAGE_TO.map(([k, l]) => <option key={k} value={`${IMG}${k}`}>{l}</option>)}
            </optgroup>
          )}
        </select>
      </label>
    </div>
  );
}
