"use client";

import { useState } from "react";
import { FolderOpen, Loader2 } from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { bytes, fmt } from "@/lib/kit/types";
import { maxFolderPathDepth } from "@/lib/kit/lib/folder-path-depth";
import { Result } from "../KitWorkspace";
import { useKitT, type KitT } from "../words";

type Entry = { path: string; size: number; modified: number };

// Pick or drop a whole folder: what's in it, what takes the space, and what
// looks duplicated. Only names, sizes and dates are read, not the contents.
export default function FolderInspector({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const [out, setOut] = useState<Out | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  async function show(load: () => Promise<{ root: string; entries: Entry[]; dirs: Set<string>; base?: number }>) {
    setBusy(true); setOut(null);
    try {
      const { root, entries, dirs, base } = await load();
      setOut(entries.length || dirs.size ? report(t, root, entries, dirs, base) : { error: t("That folder is empty.") });
    } catch (e) { setOut({ error: (e as Error).message || t("Couldn't read that folder.") }); }
    setBusy(false);
  }
  const fromInput = (list: FileList | null) => {
    const files = Array.from(list ?? []); if (!files.length) return;
    void show(async () => {
      const entries = files.map((f) => ({ path: f.webkitRelativePath || f.name, size: f.size, modified: f.lastModified }));
      const root = entries[0].path.split("/")[0], dirs = new Set<string>();
      for (const e of entries) { const parts = e.path.split("/"); for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/")); }
      return { root, entries, dirs };
    });
  };
  const fromDrop = (items: DataTransferItemList) => {
    const roots = Array.from(items).map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
    if (!roots.length) return;
    void show(async () => {
      const entries: Entry[] = [], dirs = new Set<string>();
      const walk = async (e: FileSystemEntry, path: string): Promise<void> => {
        if (e.isFile) { const f = await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no)); entries.push({ path, size: f.size, modified: f.lastModified }); return; }
        dirs.add(path);
        const reader = (e as FileSystemDirectoryEntry).createReader();
        // readEntries hands back the listing in batches, until an empty one.
        for (;;) {
          const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
          if (!batch.length) break;
          for (const c of batch) await walk(c, `${path}/${c.name}`);
        }
      };
      for (const r of roots) await walk(r, r.name);
      // Several dropped items have no common folder: each one is a first-level entry (base 0).
      return { root: roots.length === 1 ? roots[0].name : t("{n|one:# item|other:# items}", { n: roots.length }), entries, dirs, base: roots.length === 1 && roots[0].isDirectory ? 1 : 0 };
    });
  };

  return (
    <div className="grid gap-4">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); fromDrop(e.dataTransfer.items); }}
        className={`grid place-items-center gap-3 rounded-[24px] border-2 border-dashed p-8 text-center ${over ? "border-brand bg-surface-2" : "border-line bg-surface"}`}
      >
        <FolderOpen size={28} className="text-muted" aria-hidden />
        <label className="btn btn-primary cursor-pointer"><FolderOpen size={16} />{t("Choose a folder")}<input type="file" multiple className="sr-only" {...{ webkitdirectory: "", directory: "" }} onChange={(e) => { fromInput(e.target.files); e.target.value = ""; }} /></label>
        <span className="text-[14px] text-muted">{t("or drop one here. Only names, sizes and dates are read; nothing is uploaded.")}</span>
      </div>
      <section aria-live="polite" aria-busy={busy} className="min-w-0">
        {busy && <div className="grid place-items-center p-6"><Loader2 className="animate-spin text-muted" /></div>}
        {out && <Result out={out} tool={tool} />}
      </section>
    </div>
  );
}

// base: how many leading path parts are the inspected folder itself (1 for one folder, 0 for several dropped items).
function report(t: KitT, root: string, entries: Entry[], dirs: Set<string>, base = 1): Out {
  const total = entries.reduce((a, e) => a + e.size, 0);
  const pct = (n: number) => (total ? `${fmt((n / total) * 100, 1)}%` : "—");
  const date = (ms: number) => (ms ? new Date(ms).toISOString().slice(0, 16).replace("T", " ") : "—");
  const ext = (p: string) => { const n = p.split("/").pop()!; const i = n.lastIndexOf("."); return i > 0 ? n.slice(i + 1).toLowerCase() : none; };

  const none = t("(none)"), topFiles = t("(top level files)");
  const types = new Map<string, { n: number; size: number }>();
  for (const e of entries) { const x = ext(e.path), v = types.get(x) ?? { n: 0, size: 0 }; v.n++; v.size += e.size; types.set(x, v); }

  // Space by first-level subfolder (files at the top level count as their own row).
  const tops = new Map<string, { n: number; size: number }>();
  for (const e of entries) { const parts = e.path.split("/"), key = parts.length > base + 1 ? `${parts[base]}/` : topFiles, v = tops.get(key) ?? { n: 0, size: 0 }; v.n++; v.size += e.size; tops.set(key, v); }

  const groups = new Map<string, Entry[]>();
  for (const e of entries) { if (!e.size) continue; const k = `${e.path.split("/").pop()!.toLowerCase()}|${e.size}`; groups.set(k, [...(groups.get(k) ?? []), e]); }
  const dupes = [...groups.values()].filter((g) => g.length > 1).sort((a, b) => b[0].size * b.length - a[0].size * a.length);
  const wasted = dupes.reduce((a, g) => a + g[0].size * (g.length - 1), 0);

  const sorted = [...entries].sort((a, b) => b.size - a.size);
  const dated = entries.filter((e) => e.modified).sort((a, b) => a.modified - b.modified);
  const depth = maxFolderPathDepth(entries);
  const hidden = entries.filter((e) => e.path.split("/").some((p, i) => i >= base && p.startsWith("."))).length;

  const csv = ["path,bytes,modified", ...entries.map((e) => `"${e.path.replace(/"/g, '""')}",${e.size},${date(e.modified)}`)].join("\n");
  const parts: Out[] = [
    { stats: [[t("Folder"), root], [t("Files"), fmt(entries.length, 0)], [t("Folders"), fmt(Math.max(0, dirs.size - base), 0)], [t("Total size"), bytes(total)], [t("Average file"), bytes(entries.length ? total / entries.length : 0)], [t("Largest file"), sorted[0] ? `${sorted[0].path.split("/").pop()} (${bytes(sorted[0].size)})` : "—"], [t("Deepest nesting"), t("{n|one:# level|other:# levels}", { n: depth })], [t("Empty files"), entries.filter((e) => !e.size).length], [t("Hidden files"), hidden], [t("Oldest change"), date(dated[0]?.modified ?? 0)], [t("Newest change"), date(dated.at(-1)?.modified ?? 0)], [t("Possible duplicates"), dupes.length ? t("{n|one:# set|other:# sets}, {size} extra", { n: dupes.length, size: bytes(wasted) }) : t("None")]] },
    { table: { head: [t("Type"), t("Files"), t("Size"), t("Share")], rows: [...types].sort((a, b) => b[1].size - a[1].size).map(([x, v]) => [x, v.n, bytes(v.size), pct(v.size)]) }, csv: true },
    { table: { head: [t("Subfolder"), t("Files"), t("Size"), t("Share")], rows: [...tops].sort((a, b) => b[1].size - a[1].size).map(([x, v]) => [x, v.n, bytes(v.size), pct(v.size)]) }, csv: true },
    { table: { head: [t("Largest files"), t("Size"), t("Modified")], rows: sorted.slice(0, 200).map((e) => [e.path, bytes(e.size), date(e.modified)]) }, csv: true },
  ];
  if (dupes.length) parts.push({ table: { head: [t("Same name and size"), t("Copies"), t("Each"), t("Where")], rows: dupes.map((g) => [g[0].path.split("/").pop()!, g.length, bytes(g[0].size), g.map((e) => e.path.split("/").slice(0, -1).join("/") || "/").join(" · ")]) } });
  parts.push({ files: [{ name: `${root.replace(/[^\w.-]+/g, "-")}-files.csv`, blob: new Blob([csv], { type: "text/csv" }) }], note: t("Every file with its size and date, as CSV") });
  return { parts };
}
