"use client";

import { useEffect, useState } from "react";
import { PdfThumb } from "../PdfThumb";
import { pageCount } from "@/lib/pdf/thumbs";
import { rangeLabel, rangesGroups } from "@/lib/pdf/split-plan";

// Split PDF: the pages as they will be cut, one coloured box per file the
// split makes, its number and pages on the box. Updates as the options
// change; shows nothing for splits only known once they run (size,
// bookmarks, blank pages, text), whose line under the options says so.
// That line also reads the files out, so the drawing is hidden from screen readers.
const HUES = [24, 205, 145, 280, 330, 60, 175, 250];
const MAX_FILES = 24;

export function SplitPreview({ file, options }: { file: File; options: Record<string, unknown> }) {
  const [total, setTotal] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    pageCount(file).then((n) => live && setTotal(n)).catch(() => {});
    return () => {
      live = false;
    };
  }, [file]);
  if (!total || total < 2) return null;
  const groups = rangesGroups(options, total);
  if (!groups?.length) return null;
  const shown = groups.slice(0, MAX_FILES);
  return (
    <ol data-split-preview className="mt-5 flex flex-wrap gap-3" aria-hidden>
      {shown.map((pages, i) => {
        const hue = HUES[i % HUES.length];
        // Long parts: the first two pages, a gap, the last one.
        const thumbs: (number | null)[] = pages.length > 4 ? [pages[0], pages[1], null, pages[pages.length - 1]] : pages;
        const label = pages.every((p, k) => !k || p === pages[k - 1] + 1) ? rangeLabel(pages) : pages.length > 4 ? `${pages[0] + 1}, ${pages[1] + 1}, …, ${pages[pages.length - 1] + 1}` : pages.map((p) => p + 1).join(", ");
        return (
          <li key={i} data-split-part={i + 1} className="rounded-2xl border-2 p-2.5 [animation:card-in_500ms_var(--ease-spring)_backwards]"
            style={{ borderColor: `oklch(0.7 0.14 ${hue})`, background: `oklch(0.7 0.14 ${hue} / 0.08)`, animationDelay: `${Math.min(i, 8) * 40}ms` }}>
            <p className="mb-2 flex items-center gap-1.5 text-[12px] font-medium tabular">
              <span className="grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] text-black" style={{ background: `oklch(0.78 0.13 ${hue})` }}>{i + 1}</span>
              <span className="text-muted">{label}</span>
            </p>
            <div className="flex items-end gap-1.5">
              {thumbs.map((p, k) => p === null
                ? <span key={`gap${k}`} aria-hidden className="self-center px-0.5 text-muted">…</span>
                : <PdfThumb key={p} file={file} page={p} width={56} className="rounded-[3px]" />)}
            </div>
          </li>
        );
      })}
      {groups.length > MAX_FILES && (
        <li aria-hidden className="grid place-items-center rounded-2xl border-2 border-dashed border-line px-4 text-[13px] text-muted tabular">+{groups.length - MAX_FILES}</li>
      )}
    </ol>
  );
}
