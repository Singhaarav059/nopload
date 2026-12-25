"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ArrowRight, FileText, Plus, RotateCcw, Upload } from "lucide-react";
import { Still } from "./Still";
import { Glyph } from "./Glyph";
import { CATEGORY_COLOUR, FAMILY_COLOUR } from "@/lib/palette";
import { useI18n } from "./I18n";
import { useFileIntake } from "./workspace/Dropzone";
import { handOffTo, toolsFor } from "@/lib/handoff";
import { descKey, toolById, type Tool, type ToolId } from "@/lib/tools";
import { kindOf, setHandoff, suggestionsFor, TEXTY } from "./kit/handoff";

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
// opens this panel's persistent file input (#desk-file).
const POPULAR: ToolId[] = ["compress", "merge", "pdfToWord", "split", "sign", "jpgToPdf"];
// What it takes, at a glance (the drop card's chips).
const FORMATS = ["PDF", "Word", "Excel", "JPG", "PNG", "HEIC", "CSV", "JSON", "MP4", "ZIP"];
const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toFixed(1)} MB`);

// A localized Kit tool the desk can offer.
type KitPick = { slug: string; name: string; desc: string; family: string };

// After the main tools, the kit's for that kind of file (a CSV, a song, a
// ZIP…), as "Drop anything" offers them: a file only the kit takes still gets tools.
export function HeroDrop({ total = 0, kit = [], kitAt = "en" }: { total?: number; kit?: KitPick[]; kitAt?: string }) {
  const { t, href, locale } = useI18n();
  const router = useRouter();
  const [files, setFiles] = useState<File[] | null>(null);
  const [all, setAll] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const over = useFileIntake((f) => {
    setFiles(f);
    setAll(false);
  });

  const main = files ? [...toolsFor(files)].sort((a, b) => rank(a) - rank(b)) : [];
  const byKit = new Map(kit.map((k) => [k.slug, k]));
  const kitTools = files?.length ? suggestionsFor(kindOf(files[0])).flatMap((s) => byKit.get(s) ?? []) : [];
  const tools: (Tool | KitPick)[] = [...main, ...kitTools];
  const shown = all ? tools : tools.slice(0, SHOWN);
  const has = !!files?.length;

  const open = async (tool: Tool | KitPick) => {
    if (!files) return;
    if ("id" in tool) {
      void handOffTo(tool.id, files);
      router.push(href(`/${tool.slug}`));
      return;
    }
    // Text up to 20 MB goes straight into the kit tool, as from "Drop anything".
    const text = TEXTY.includes(kindOf(files[0])) && files[0].size < 20_000_000 ? await files[0].text() : undefined;
    setHandoff(files, text);
    router.push(`/${kitAt}/${tool.slug}`);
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
    <div aria-live="polite" data-over={over || undefined} data-has={has || undefined} className="desk">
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
            <button type="button" className="btn btn-ink btn-sm desk-open shrink-0" onClick={() => fileInput.current?.click()}>
              <Upload size={15} strokeWidth={1.9} aria-hidden /> <span className="max-sm:sr-only">{t("ws.selectOne")}</span>
            </button>
          )}
          <input ref={fileInput} id="desk-file" type="file" multiple hidden onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
        </div>
        <ul className="desk-formats" aria-hidden lang="en">
          {FORMATS.map((f) => <li key={f}>{f}</li>)}
        </ul>
      </section>

      <section className="desk-picks" aria-label={has ? t("open.tools") : t("home.popular")}>
        <p className="desk-label">{has ? t("open.tools") : t("home.popular")}</p>
        {has && !tools.length ? (
          <p className="text-pretty text-[14px] text-ink-2">{t("open.noTool")}</p>
        ) : (
          <ul className="desk-opts">
            {(has ? shown : POPULAR.map(toolById)).map((tool, i) => (
              <li key={tool.slug}>
                <a
                  href={"id" in tool ? href(`/${tool.slug}`) : `/${kitAt}/${tool.slug}`}
                  lang={"id" in tool || locale === kitAt ? undefined : kitAt}
                  data-first={i === 0 && has ? "" : undefined}
                  onClick={(e) => {
                    if (!has) return;
                    e.preventDefault();
                    void open(tool);
                  }}
                  className="desk-opt"
                  style={{ "--fam": "id" in tool ? CATEGORY_COLOUR[tool.category] : FAMILY_COLOUR[tool.family as keyof typeof FAMILY_COLOUR] } as React.CSSProperties}
                >
                  <span className="desk-opt-still" aria-hidden>{"id" in tool ? <Still id={tool.id} /> : <Glyph of={tool} size={0} className="still" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="desk-opt-name">{"id" in tool ? t(`tool.${tool.id}.name`) : tool.name}</span>
                    <span className="desk-opt-desc">{"id" in tool ? t(descKey(tool)) : tool.desc}</span>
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
