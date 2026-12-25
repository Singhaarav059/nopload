"use client";
import { usePanels } from "@/components/panels";
import { useState } from "react";
import { PdfThumb } from "@/components/PdfThumb";
import type { PageAudit } from "@/lib/office/topdf";
export type LayoutInfo = { audit: PageAudit[]; fonts: string[]; pages?: number };
export function layoutInfo(root: HTMLElement): LayoutInfo {
  const fonts = new Set<string>();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (node.textContent?.trim() && node.parentElement)
      fonts.add(getComputedStyle(node.parentElement).fontFamily.split(",")[0].replace(/["']/g, ""));
  }
  return { fonts: [...fonts], audit: [] };
}
export function PageReview({ file, source }: { file: Blob; source: LayoutInfo }) {
  const pm = usePanels();
  const [pages, set] = useState<{ start: string; fonts: string[] }[]>([]);
  const [status, say] = useState("");
  const [focus, choose] = useState(0);
  async function read() {
    try {
      say(pm("Reading PDF…"));
      const { docFor } = await import("@/lib/pdf/thumbs");
      const doc = await docFor(file);
      const data = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const text = await page.getTextContent();
        const start = text.items
          .map((x) => ("str" in x ? x.str : ""))
          .join(" ")
          .trim()
          .slice(0, 72);
        const fonts = Array.from(new Set(Object.values(text.styles).map((x) => x.fontFamily)));
        data.push({ start, fonts });
      }
      set(data);
      say(
        pm("PDF pages: {n}", { n: data.length }) +
          (source.pages
            ? " · " + pm("Source slides: {n}", { n: source.pages }) + (source.pages === data.length ? "" : " · " + pm("Page count changed"))
            : ""),
      );
    } catch {
      say(pm("PDF preview unavailable."));
    }
  }
  const log = source.audit[focus];
  const normal = (name: string) =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .replace(/(?:regular|bold|italic|oblique|medium|psmt|mt|[0-9]+)+$/, "");
  const changes = Object.entries(log?.fonts ?? {}).flatMap(([wanted, names]) =>
    names.filter((name) => normal(name) !== normal(wanted)).map((name) => wanted + " → " + name),
  );
  return (
    <details
      className="mb-3 text-sm"
      onToggle={(e) => {
        if (e.currentTarget.open && !status) void read();
      }}
    >
      <summary className="cursor-pointer">{pm("Check page breaks and fonts")}</summary>
      <p role="status">{status}</p>
      <p>{pm("Editor fonts")} · {source.fonts.join(", ") || pm("None detected")}</p>
      {pages.length > 0 && log && (
        <div data-font-report className="break-words">
          <strong>
            {pm("Page {n}", { n: focus + 1 })} · {pm("{n} font substitutions", { n: changes.length })}
          </strong>
          {changes.map((change) => (
            <p key={change}>{change}</p>
          ))}
          {log.wider > 0 && (
            <p>{pm("Check spacing on this page. Text runs wider than their original boxes: {n}.", { n: log.wider })}</p>
          )}
          {log.clipped > 0 && <p>{pm("Check page edges. Text or image boxes that cross the page boundary: {n}.", { n: log.clipped })}</p>}
          {log.skipped.length > 0 && <p role="alert">{pm("Skipped during export")} · {log.skipped.join(", ")}</p>}
          <p>{pm("Compared the requested layout fonts with embedded PDF faces. A fallback may cover only some characters.")}</p>
        </div>
      )}
      {pages.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <div className="max-h-48 overflow-auto min-w-0 flex-1">
            {pages.map((page, i) => (
              <button
                className="block text-start p-1 break-words"
                type="button"
                aria-pressed={focus === i}
                key={i}
                onClick={() => choose(i)}
              >
                {pm("Page {n}", { n: i + 1 })} · {page.start || pm("No extractable text")} · {page.fonts.join(", ")}
              </button>
            ))}
          </div>
          <PdfThumb file={file} page={focus} width={230} className="max-w-full" alt={pm("Exported page {n}", { n: focus + 1 })} />
        </div>
      )}
    </details>
  );
}
