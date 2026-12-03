"use client";

import Link from "next/link";
import { useState } from "react";
import { useParams } from "next/navigation";
import { FileUp, X } from "lucide-react";
import type { KitMeta } from "@/lib/kit";
import { handOffTo, toolsFor } from "@/lib/handoff";
import { bytes } from "@/lib/kit/types";
import { FamilyChip } from "./FamilyChip";
import { kindOf, PDF_SITE_NAMES, setHandoff, suggestionsFor, TEXTY, type Kind } from "./handoff";

const KIND_NAME: Record<Kind, string> = { pdf: "PDF", image: "image", svg: "SVG image", heic: "HEIC photo", audio: "audio file", video: "video", csv: "CSV table", json: "JSON file", xml: "XML file", yaml: "YAML file", markdown: "Markdown file", text: "text file", excel: "spreadsheet", word: "Word document", powerpoint: "presentation", zip: "ZIP archive", font: "font", other: "file" };

// Drop any file (or several) and get the tools that can open it. The file goes
// along to the tool picked, already loaded: kit tools through memory, the PDF
// tools through the site's own handoff.
export function DropAnything({ tools }: { tools: KitMeta[] }) {
  const lang = String(useParams()?.lang ?? "en");
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const bySlug = new Map(tools.map((t) => [t.slug, t]));
  const kind = files.length ? kindOf(files[0]) : "other";
  const site = new Map(toolsFor(files).map((t) => [t.slug, t.id]));
  const picks = files.length ? suggestionsFor(kind).filter((s) => bySlug.has(s) || site.has(s)) : [];

  const take = async (list: FileList | null) => {
    const arr = Array.from(list ?? []);
    if (!arr.length) return;
    setFiles(arr);
    const k = kindOf(arr[0]);
    // Text up to 20 MB goes straight into the tool; bigger files open the tool empty, to pick there.
    const text = TEXTY.includes(k) && arr[0].size < 20_000_000 ? await arr[0].text() : undefined;
    setHandoff(arr, text);
  };

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files); }}
      className={`rounded-[24px] border-2 border-dashed p-5 transition-colors ${over ? "border-brand bg-surface-2" : "border-line bg-surface"}`}
    >
      {!files.length ? (
        <div className="flex flex-wrap items-center gap-3">
          <label className="btn btn-primary cursor-pointer"><FileUp size={16} />Drop anything<input type="file" multiple data-drop-input className="sr-only" onChange={(e) => { void take(e.target.files); e.target.value = ""; }} /></label>
          <span className="text-[15px] text-muted">A PDF, photo, song, video, spreadsheet, CSV, JSON, ZIP… and see every tool that can open it. Nothing is uploaded.</span>
        </div>
      ) : (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="pill h-8 gap-2 ps-3 pe-1">
              <span className="max-w-[260px] truncate">{files.length > 1 ? `${files.length} files` : files[0].name}</span>
              <span className="tabular text-muted">{bytes(files.reduce((a, f) => a + f.size, 0))}</span>
              <button type="button" className="icon-btn h-6 w-6" aria-label="Clear" onClick={() => setFiles([])}><X size={12} /></button>
            </span>
            <span className="text-[15px] text-muted">{picks.length ? `Looks like ${/^[aeiou]/i.test(KIND_NAME[kind]) ? "an" : "a"} ${KIND_NAME[kind]}. Pick a tool; it opens with your file loaded.` : "No tool reads this kind of file yet."}</span>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {picks.map((s) => {
              const kit = bySlug.get(s), id = site.get(s);
              return (
                <li key={s}>
                  <Link
                    href={`/${kit ? "en" : lang}/${s}`}
                    data-drop-tool={s}
                    onClick={() => { if (id) void handOffTo(id, files); }}
                    className="card flex h-full items-center gap-3 p-3 hover:bg-surface-2"
                  >
                    <FamilyChip id={kit?.family ?? "pdf"} size={36} />
                    <span className="min-w-0"><span className="block truncate font-medium">{kit?.name ?? PDF_SITE_NAMES[s] ?? s}</span>{kit?.desc && <span className="block truncate text-[13px] text-muted">{kit.desc}</span>}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
