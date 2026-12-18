"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Download, FileUp, Plus, Search, Trash2, Undo2, X } from "lucide-react";
import { columnType, isNum, pivotTable, stats, table as parseTable, toCsv, toNum, type Agg, type Table } from "@/lib/kit/lib/csv";
import { fmt } from "@/lib/kit/types";
import { clearHandoff, peekHandoff } from "../handoff";
import { N_, useKitT } from "../words";

// columnType's answers (lib/kit/lib/csv), in words to translate.
const TYPE_NAME: Record<string, string> = { empty: N_("empty"), integer: N_("integer"), number: N_("number"), boolean: N_("boolean"), date: N_("date"), text: N_("text") };

const SAMPLE = `city,country,population,area_km2,founded
Mumbai,India,12478447,603,1507
Delhi,India,16787941,1484,
Tokyo,Japan,13960000,2194,1457
London,United Kingdom,8982000,1572,47
São Paulo,Brazil,12330000,1521,1554
Lagos,Nigeria,15388000,1171,1472
Paris,France,2161000,105,-250
Tokyo,Japan,13960000,2194,1457`;

function fromJson(s: string): Table | null {
  try {
    const d = JSON.parse(s), arr = Array.isArray(d) ? d : Object.values(d).find(Array.isArray);
    if (!Array.isArray(arr) || !arr.length || typeof arr[0] !== "object") return null;
    const head = [...new Set(arr.flatMap((r) => Object.keys(r ?? {})))];
    return { head, rows: arr.map((r) => head.map((h) => { const v = r?.[h]; return v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); })) };
  } catch { return null; }
}
const load = (s: string, header: boolean) => (/^\s*[[{]/.test(s) && fromJson(s)) || parseTable(s, undefined, header);

type Sort = { col: number; dir: 1 | -1 } | null;
const PAGE = 200;

export default function CsvStudio() {
  const t = useKitT();
  const typeName = (x: string) => (TYPE_NAME[x] ? t(TYPE_NAME[x]) : x);
  // A CSV or JSON dropped on "Drop anything" opens instead of the sample.
  const [first] = useState(() => { const h = peekHandoff(); return h?.text ? { text: h.text, name: h.files[0]?.name ?? "data" } : { text: SAMPLE, name: "data" }; });
  useEffect(() => clearHandoff(), []);
  const [data, setDataRaw] = useState<Table>(() => load(first.text, true));
  // Every change to the table can be stepped back (up to 50).
  const [past, setPast] = useState<Table[]>([]);
  const setData = (next: Table) => { setPast((p) => [...p.slice(-49), data]); setDataRaw(next); };
  const undo = () => { if (!past.length) return; setDataRaw(past[past.length - 1]); setPast(past.slice(0, -1)); setMsg(t("Undone.")); };
  const [name, setName] = useState(first.name.replace(/\.\w+$/, ""));
  const [header, setHeader] = useState(true);
  const [raw, setRaw] = useState<string | null>(first.text);
  const [q, setQ] = useState("");
  const [colQ, setColQ] = useState<{ col: number; v: string }>({ col: -1, v: "" });
  const [sort, setSort] = useState<Sort>(null);
  const [show, setShow] = useState(PAGE);
  const [focus, setFocus] = useState(0); // column in the profile panel
  const [edit, setEdit] = useState<{ r: number; c: number } | null>(null);
  const [msg, setMsg] = useState("");
  const [paste, setPaste] = useState<string | null>(null);
  const [pivotOpen, setPivotOpen] = useState(false);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z" && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName)) { e.preventDefault(); undo(); } };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  });
  const open = (text: string, n = "data") => { setRaw(text); setName(n.replace(/\.\w+$/, "")); setDataRaw(load(text, header)); setPast([]); setSort(null); setQ(""); setColQ({ col: -1, v: "" }); setShow(PAGE); setFocus(0); setMsg(""); };
  const onFiles = async (f?: File | null) => { if (f) open(await f.text(), f.name); };

  const types = useMemo(() => data.head.map((_, i) => columnType(data.rows.slice(0, 2000).map((r) => r[i] ?? ""))), [data]);
  // Rows keep their index into data.rows so edits land in the right place.
  const view = useMemo(() => {
    const needle = q.trim().toLowerCase(), cq = colQ.v.trim().toLowerCase();
    let idx = data.rows.map((_, i) => i);
    if (needle) idx = idx.filter((i) => data.rows[i].some((c) => c.toLowerCase().includes(needle)));
    if (cq && colQ.col >= 0) {
      const m = cq.match(/^([<>]=?|=|!=)\s*(-?[\d.]+)$/);
      idx = idx.filter((i) => {
        const v = data.rows[i][colQ.col] ?? "";
        if (m && isNum(v)) { const a = toNum(v), b = +m[2]; return m[1] === ">" ? a > b : m[1] === ">=" ? a >= b : m[1] === "<" ? a < b : m[1] === "<=" ? a <= b : m[1] === "=" ? a === b : a !== b; }
        return v.toLowerCase().includes(cq);
      });
    }
    if (sort) {
      const num = types[sort.col] === "integer" || types[sort.col] === "number", c = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
      idx.sort((a, b) => {
        const x = data.rows[a][sort.col] ?? "", y = data.rows[b][sort.col] ?? "";
        if (!x && y) return 1; if (x && !y) return -1;
        return (num ? toNum(x) - toNum(y) : c.compare(x, y)) * sort.dir;
      });
    }
    return idx;
  }, [data, q, colQ, sort, types]);

  const profile = useMemo(() => {
    const vals = data.rows.map((r) => r[focus] ?? ""), filled = vals.filter((v) => v.trim() !== "");
    const counts = new Map<string, number>(); filled.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
    // Every value, most common first; the card shows as many as asked for.
    const top = [...counts].sort((a, b) => b[1] - a[1]);
    const st = types[focus] === "integer" || types[focus] === "number" ? stats(filled.filter(isNum).map(toNum)) : null;
    return { filled: filled.length, empty: vals.length - filled.length, unique: counts.size, top, st, max: top[0]?.[1] ?? 1 };
  }, [data, focus, types]);

  // How many common values the card lists, per column (8 until "Show more").
  const [topN, setTopN] = useState({ col: -1, n: 8 });
  const shown = topN.col === focus ? topN.n : 8;
  const mutate = (rows: string[][], head = data.head, note = "") => { setData({ head, rows }); setMsg(note); };
  const actions: [string, () => void][] = [
    [t("Remove duplicate rows"), () => { const seen = new Set<string>(), rows = data.rows.filter((r) => { const k = JSON.stringify(r); return seen.has(k) ? false : (seen.add(k), true); }); mutate(rows, data.head, t("{n|one:Removed # duplicate row.|other:Removed # duplicate rows.}", { n: data.rows.length - rows.length })); }],
    [t("Trim spaces"), () => { let n = 0; mutate(data.rows.map((r) => r.map((c) => { const x = c.replace(/\s+/g, " ").trim(); if (x !== c) n++; return x; })), data.head, t("{n|one:Cleaned # cell.|other:Cleaned # cells.}", { n })); }],
    [t("Remove empty rows"), () => { const rows = data.rows.filter((r) => r.some((c) => c.trim())); mutate(rows, data.head, t("{n|one:Removed # empty row.|other:Removed # empty rows.}", { n: data.rows.length - rows.length })); }],
    [t("Keep only filtered rows"), () => { mutate(view.map((i) => data.rows[i]), data.head, t("Kept {n} of {total} rows.", { n: view.length, total: data.rows.length })); setQ(""); setColQ({ col: -1, v: "" }); }],
    [t("Transpose"), () => { const all = [data.head, ...data.rows]; const tr = data.head.map((_, c) => all.map((r) => r[c] ?? "")); mutate(tr.slice(1), tr[0], t("Rows and columns swapped.")); }],
  ];
  const dropCol = (c: number) => { mutate(data.rows.map((r) => r.filter((_, i) => i !== c)), data.head.filter((_, i) => i !== c), t("Removed column “{name}”.", { name: data.head[c] })); setSort(null); setFocus(0); };
  const addRow = () => { mutate([...data.rows, data.head.map(() => "")]); setShow((s) => Math.max(s, data.rows.length + 1)); };
  const delRow = (i: number) => mutate(data.rows.filter((_, j) => j !== i));
  const setCell = (r: number, c: number, v: string) => { const rows = data.rows.slice(); rows[r] = rows[r].slice(); rows[r][c] = v; setData({ ...data, rows }); };
  const renameCol = (c: number, v: string) => setData({ ...data, head: data.head.map((h, i) => (i === c ? v : h)) });

  const exportAs = (kind: "csv" | "tsv" | "json" | "md" | "sql", filtered: boolean) => {
    const rows = filtered ? view.map((i) => data.rows[i]) : data.rows;
    const typed = (v: string, c: number) => ((types[c] === "integer" || types[c] === "number") && isNum(v) ? toNum(v) : v);
    const body = kind === "csv" ? "﻿" + toCsv([data.head, ...rows]) : kind === "tsv" ? toCsv([data.head, ...rows], "\t")
      : kind === "json" ? JSON.stringify(rows.map((r) => Object.fromEntries(data.head.map((h, c) => [h, r[c] === "" ? null : typed(r[c], c)]))), null, 2)
      : kind === "md" ? [`| ${data.head.join(" | ")} |`, `| ${data.head.map((_, c) => (types[c] === "integer" || types[c] === "number" ? "---:" : "---")).join(" | ")} |`, ...rows.map((r) => `| ${r.map((x) => x.replace(/\|/g, "\\|")).join(" | ")} |`)].join("\n")
      : rows.map((r) => `INSERT INTO "${name}" (${data.head.map((h) => `"${h.replace(/"/g, '""')}"`).join(", ")}) VALUES (${r.map((v, c) => (v === "" ? "NULL" : typeof typed(v, c) === "number" ? String(typed(v, c)) : `'${v.replace(/'/g, "''")}'`)).join(", ")});`).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([body], { type: kind === "json" ? "application/json" : "text/plain;charset=utf-8" })); a.download = `${name}.${kind}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  const numCol = (c: number) => types[c] === "integer" || types[c] === "number";
  return (
    <div className="grid gap-4" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void onFiles(e.dataTransfer.files[0]); }}>
      <div className="card flex flex-wrap items-center gap-2 p-3">
        <label className="btn btn-primary cursor-pointer"><FileUp size={16} />{t("Open CSV, TSV or JSON")}<input type="file" className="sr-only" accept=".csv,.tsv,.txt,.json,text/csv,application/json" onChange={(e) => { void onFiles(e.target.files?.[0]); e.target.value = ""; }} /></label>
        <button type="button" className="btn" onClick={() => setPaste(paste === null ? "" : null)}>{t("Paste data")}</button>
        <label className="flex h-10 items-center gap-2 px-2 text-[15px]"><input type="checkbox" checked={header} onChange={(e) => { setHeader(e.target.checked); if (raw) setData(load(raw, e.target.checked)); }} />{t("First row is the header")}</label>
        <span className="ms-auto text-[14px] text-muted tabular">{t("{n|one:# row|other:# rows}", { n: data.rows.length })} × {t("{n|one:# column|other:# columns}", { n: data.head.length })}{view.length !== data.rows.length && ` · ${t("{n} shown", { n: view.length.toLocaleString() })}`}</span>
      </div>

      {paste !== null && (
        <div className="card grid gap-2 p-3">
          <textarea autoFocus value={paste} onChange={(e) => setPaste(e.target.value)} rows={6} placeholder={t("Paste CSV, TSV (from a spreadsheet) or a JSON array")} className="field font-mono text-[13px]" aria-label={t("Data to load")} />
          <div className="flex gap-2"><button type="button" className="btn btn-primary" disabled={!paste.trim()} onClick={() => { open(paste, "pasted"); setPaste(null); }}>{t("Load")}</button><button type="button" className="btn" onClick={() => setPaste(null)}>{t("Cancel")}</button></div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] flex-1"><Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted" /><input value={q} onChange={(e) => { setQ(e.target.value); setShow(PAGE); }} placeholder={t("Search all cells")} className="field ps-9" /></label>
        <select className="field w-44" value={colQ.col} onChange={(e) => setColQ({ ...colQ, col: +e.target.value })} aria-label={t("Filter column")}><option value={-1}>{t("Filter a column…")}</option>{data.head.map((h, i) => <option key={i} value={i}>{h}</option>)}</select>
        {colQ.col >= 0 && <input value={colQ.v} onChange={(e) => setColQ({ ...colQ, v: e.target.value })} placeholder={numCol(colQ.col) ? t("e.g. > 1000000") : t("contains…")} className="field w-44" />}
      </div>

      <div className="card overflow-auto p-0" style={{ maxHeight: 560 }}>
        <table className="w-full border-collapse text-[14px]">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr>
              <th className="w-10 border-b border-line p-2 text-[12px] text-muted">#</th>
              {data.head.map((h, c) => (
                <th key={c} className={`group border-b border-line p-0 text-left ${focus === c ? "bg-surface-2" : ""}`}>
                  <div className="flex items-center gap-1 px-2 py-1.5">
                    {/* size: as wide as the name, not the browser's 20 characters a column, so the table fits a phone where it can. */}
                    <input value={h} size={Math.min(24, Math.max(4, h.length + 1))} onChange={(e) => renameCol(c, e.target.value)} onFocus={() => setFocus(c)} aria-label={t("Column {n} name", { n: c + 1 })} className="min-w-[56px] flex-1 bg-transparent font-semibold outline-none pointer-coarse:min-h-11" />
                    <span className="text-[12px] font-normal text-muted">{typeName(types[c])}</span>
                    <button type="button" className="icon-btn h-6 w-6" aria-label={t("Sort by {name}", { name: h })} onClick={() => setSort(sort?.col === c ? (sort.dir === 1 ? { col: c, dir: -1 } : null) : { col: c, dir: 1 })}>{sort?.col === c ? (sort.dir === 1 ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUp size={13} className="opacity-30" />}</button>
                    <button type="button" className="icon-btn h-6 w-6 opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(pointer:coarse)]:opacity-100" aria-label={t("Delete column {name}", { name: h })} onClick={() => dropCol(c)}><X size={13} /></button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular">
            {view.slice(0, show).map((r) => (
              <tr key={r} className="group border-b border-line/70 hover:bg-surface-2/60">
                <td className="p-2 text-center text-[12px] text-muted"><span className="group-hover:hidden group-focus-within:hidden [@media(pointer:coarse)]:hidden">{r + 1}</span>{/* In the tab order, shown on hover or focus, so keyboard users can delete rows too. */}<button type="button" className="sr-only text-[#b91c1c] group-hover:not-sr-only focus:not-sr-only [@media(pointer:coarse)]:not-sr-only [@media(pointer:coarse)]:inline-grid [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 [@media(pointer:coarse)]:place-items-center" aria-label={t("Delete row {n}", { n: r + 1 })} onClick={() => delRow(r)}><Trash2 size={13} /></button></td>
                {data.head.map((_, c) => (
                  <td key={c} tabIndex={0} className={`max-w-[320px] px-2 py-1.5 ${numCol(c) ? "text-right" : ""}`} onDoubleClick={() => setEdit({ r, c })}
                    onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === "F2")) { e.preventDefault(); setEdit({ r, c }); } }}>
                    {edit?.r === r && edit.c === c
                      ? <input autoFocus defaultValue={data.rows[r][c]} onBlur={(e) => { setCell(r, c, e.target.value); setEdit(null); }} onKeyDown={(e) => { const td = e.currentTarget.closest("td"); if (e.key === "Enter") { e.currentTarget.blur(); td?.focus(); } if (e.key === "Escape") { setEdit(null); td?.focus(); } }} className="field h-8 w-full px-2" />
                      : <span className="block max-w-[320px] truncate" title={data.rows[r][c]}>{data.rows[r][c]}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {view.length > show && <div className="p-3 text-center"><button type="button" className="btn" onClick={() => setShow(show + PAGE * 5)}>{t("Show more ({n} left)", { n: (view.length - show).toLocaleString() })}</button></div>}
        {!view.length && <div className="p-6 text-center text-muted">{t("No rows match.")}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[14px]">
        <button type="button" className="btn" onClick={addRow}><Plus size={16} />{t("Add row")}</button>
        <button type="button" className="btn" onClick={undo} disabled={!past.length} title="Ctrl+Z / ⌘Z"><Undo2 size={16} />{t("Undo")}{past.length ? ` (${past.length})` : ""}</button>
        {actions.map(([label, f]) => <button key={label} type="button" className="pill h-9 px-3" onClick={f}>{label}</button>)}
        <button type="button" className="pill h-9 px-3" aria-pressed={pivotOpen} onClick={() => setPivotOpen(!pivotOpen)}>{t("Pivot table")}</button>
        <span className="text-muted">{t("Double-click a cell, or select it and press Enter, to edit it.")}</span>
      </div>
      {msg && <p role="status" className="text-[14px] text-muted">{msg}</p>}
      {pivotOpen && data.head.length > 0 && <PivotPanel data={data} name={name} onUse={(p) => { setData(p); setSort(null); setFocus(0); setShow(PAGE); setMsg(t("The pivot is now the table. Undo brings your data back.")); setPivotOpen(false); }} />}

      {data.head.length > 0 && (
        <section className="grid gap-4 md:grid-cols-2">
          <div className="card grid content-start gap-3 p-4">
            <label className="flex items-center gap-2 text-[13px] font-medium text-muted">{t("Column profile")}
              <select className="field h-8 w-auto py-0" value={focus} onChange={(e) => setFocus(+e.target.value)}>{data.head.map((h, i) => <option key={i} value={i}>{h}</option>)}</select>
            </label>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[14px] tabular">
              {([[t("Type"), typeName(types[focus])], [t("Filled"), profile.filled.toLocaleString()], [t("Empty"), profile.empty.toLocaleString()], [t("Unique values"), profile.unique.toLocaleString()],
                ...(profile.st ? [[t("Sum"), fmt(profile.st.sum)], [t("Mean"), fmt(profile.st.mean)], [t("Median"), fmt(profile.st.median)], [t("Min"), fmt(profile.st.min)], [t("Max"), fmt(profile.st.max)], [t("Std. deviation"), fmt(profile.st.sd)]] : [])] as [string, string][]).map(([k, v]) => (
                <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>
              ))}
            </dl>
          </div>
          <div className="card grid content-start gap-2 p-4">
            <div className="text-[13px] font-medium text-muted">{t("Most common values")}</div>
            {profile.top.slice(0, shown).map(([v, n]) => (
              <button key={v} type="button" onClick={() => setColQ({ col: focus, v })} className="grid grid-cols-[1fr_auto] items-center gap-3 text-left text-[14px] pointer-coarse:min-h-11" title={t("Filter to this value")}>
                <span className="relative overflow-hidden rounded-md px-2 py-1"><span className="absolute inset-y-0 start-0 bg-surface-2" style={{ width: `${(n / profile.max) * 100}%` }} /><span className="relative block truncate">{v}</span></span>
                <span className="tabular text-muted">{n}</span>
              </button>
            ))}
            {profile.top.length > shown && (
              <button type="button" className="btn btn-ghost justify-self-start text-[13px]" onClick={() => setTopN({ col: focus, n: shown + 50 })}>
                {t("Show {n} more of {total}", { n: Math.min(50, profile.top.length - shown).toLocaleString(), total: (profile.top.length - shown).toLocaleString() })}
              </button>
            )}
          </div>
        </section>
      )}

      <div className="card flex flex-wrap items-center gap-2 p-3">
        <span className="me-2 text-[14px] font-medium">{view.length !== data.rows.length ? t("Export (filtered rows)") : t("Export")}</span>
        {(["csv", "tsv", "json", "md", "sql"] as const).map((k) => <button key={k} type="button" className="btn" onClick={() => exportAs(k, true)}><Download size={16} />{k === "md" ? "Markdown" : k.toUpperCase()}</button>)}
      </div>
    </div>
  );
}

// ---- Pivot table: fields dragged (or picked) into rows, columns and values ----

const AGG_NAME: Record<Agg, string> = { sum: N_("Sum"), count: N_("Count"), avg: N_("Average"), min: N_("Min"), max: N_("Max") };
type Zone = "rows" | "cols" | "vals";

function PivotPanel({ data, name, onUse }: { data: Table; name: string; onUse: (t: Table) => void }) {
  const t = useKitT();
  const [rows, setRows] = useState<number[]>([]);
  const [cols, setCols] = useState(-1);
  const [val, setVal] = useState(-1);
  const [agg, setAgg] = useState<Agg>("sum");
  const [drag, setDrag] = useState<number | null>(null);
  const h = (c: number) => data.head[c] || t("Column {n}", { n: c + 1 });
  const types = useMemo(() => data.head.map((_, i) => columnType(data.rows.slice(0, 2000).map((r) => r[i] ?? ""))), [data]);
  // The table can change under the panel (a column deleted); fields past the end are ignored.
  const width = data.head.length;
  const rowsOk = useMemo(() => rows.filter((c) => c < width), [rows, width]), colsOk = cols < width ? cols : -1, valOk = val < width ? val : -1;
  const result = useMemo(() => (rowsOk.length && (agg === "count" || valOk >= 0) ? pivotTable(data, rowsOk, colsOk, valOk, agg) : null), [data, rowsOk, colsOk, valOk, agg]);

  const drop = (z: Zone, c: number | null) => {
    if (c == null) return;
    if (z === "rows") setRows((r) => (r.includes(c) ? r : [...r, c].slice(-2)));
    else if (z === "cols") setCols(c);
    else { setVal(c); if (agg !== "count" && types[c] !== "integer" && types[c] !== "number") setAgg("count"); }
    setDrag(null);
  };
  const zoneBox = (z: Zone, label: string, chips: number[], clear: (c: number) => void) => (
    <div className={`min-h-[72px] rounded-lg border border-dashed p-2 ${drag != null ? "border-ink/60" : "border-line"}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); drop(z, drag); }}>
      <div className="mb-1 text-[12px] font-medium text-muted">{label}</div>
      <div className="flex flex-wrap items-center gap-1.5">
        {chips.map((c) => <span key={c} className="pill inline-flex h-8 items-center gap-1 ps-3 pe-1 text-[13px]">{h(c)}<button type="button" className="icon-btn h-6 w-6" aria-label={t("Remove {name}", { name: h(c) })} onClick={() => clear(c)}><X size={12} /></button></span>)}
        <select className="field h-8 w-auto py-0 text-[13px] pointer-coarse:h-11" value="" aria-label={t("Add to {zone}", { zone: label })} onChange={(e) => { if (e.target.value) drop(z, +e.target.value); }}>
          <option value="">{t("Add field…")}</option>{data.head.map((_, i) => <option key={i} value={i}>{h(i)}</option>)}
        </select>
      </div>
    </div>
  );
  const f = (n: number) => (Number.isNaN(n) ? "" : agg === "count" ? n.toLocaleString() : fmt(n));
  const cell = (x: string | number) => (typeof x === "number" ? (Number.isNaN(x) ? "" : x) : x);
  const bars = result ? result.rowTotals.slice(0, 30) : [], bmax = Math.max(1e-9, ...bars.map((b) => Math.abs(b) || 0));
  const download = () => {
    if (!result) return;
    const total = [t("Total"), ...Array(Math.max(0, rowsOk.length - 1)).fill(""), ...(colsOk >= 0 ? [...result.colTotals, result.total] : [result.total])];
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + toCsv([result.head, ...result.rows.map((r) => r.map(cell)), total])], { type: "text/csv;charset=utf-8" })); a.download = `${name}-pivot.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  return (
    <section className="card grid gap-3 p-4" aria-label={t("Pivot table")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[14px] font-medium">{t("Pivot table")}</span>
        <span className="text-[13px] text-muted">{t("Drag a field into Rows, Columns or Values, or use the pickers.")}</span>
      </div>
      <div className="flex flex-wrap gap-1.5" aria-label={t("Fields")}>
        {data.head.map((_, c) => <span key={c} draggable onDragStart={() => setDrag(c)} onDragEnd={() => setDrag(null)} className="pill h-8 cursor-grab px-3 text-[13px]">{h(c)}</span>)}
      </div>
      <div className="grid gap-2 md:grid-cols-3">
        {zoneBox("rows", t("Rows (up to 2)"), rowsOk, (c) => setRows(rows.filter((x) => x !== c)))}
        {zoneBox("cols", t("Columns"), colsOk >= 0 ? [colsOk] : [], () => setCols(-1))}
        <div className="grid gap-2">
          {zoneBox("vals", t("Values"), valOk >= 0 ? [valOk] : [], () => setVal(-1))}
          <label className="flex items-center gap-2 text-[13px] text-muted">{t("Combine with")}
            <select className="field h-8 w-auto py-0 text-[13px] pointer-coarse:h-11" value={agg} onChange={(e) => setAgg(e.target.value as Agg)}>{(Object.keys(AGG_NAME) as Agg[]).map((k) => <option key={k} value={k}>{t(AGG_NAME[k])}</option>)}</select>
          </label>
        </div>
      </div>
      {!result && <p className="text-[14px] text-muted">{agg === "count" || valOk >= 0 ? t("Add a field to Rows to see the table.") : t("Pick a number field for Values, or choose Count.")}</p>}
      {result && (
        <>
          <div className="overflow-auto rounded-lg border border-line" style={{ maxHeight: 360 }}>
            <table className="w-full border-collapse text-[14px] tabular">
              <thead className="sticky top-0 bg-surface"><tr>{result.head.map((x, i) => <th key={i} className={`border-b border-line p-2 text-left font-semibold ${i >= rowsOk.length ? "text-right" : ""}`}>{colsOk < 0 && i === rowsOk.length ? t(AGG_NAME[agg]) : x}</th>)}</tr></thead>
              <tbody>
                {result.rows.slice(0, 500).map((r, ri) => <tr key={ri} className="border-b border-line/70">{r.map((x, i) => <td key={i} className={`p-2 ${i >= rowsOk.length ? "text-right" : ""}`}>{typeof x === "number" ? f(x) : x}</td>)}</tr>)}
              </tbody>
              <tfoot><tr className="font-semibold"><td className="p-2" colSpan={rowsOk.length}>{t("Total")}</td>{colsOk >= 0 && result.colTotals.map((x, i) => <td key={i} className="p-2 text-right">{f(x)}</td>)}<td className="p-2 text-right">{f(result.total)}</td></tr></tfoot>
            </table>
          </div>
          {result.rows.length > 500 && <p className="text-[13px] text-muted">{t("Showing the first 500 groups; the download has all {n}.", { n: result.rows.length.toLocaleString() })}</p>}
          <div className="grid gap-1" aria-label={t("Chart")}>
            {bars.map((b, i) => (
              <div key={i} className="grid grid-cols-[minmax(80px,160px)_1fr_auto] items-center gap-2 text-[13px]">
                <span className="truncate" title={result.rowKeys[i].join(" · ")}>{result.rowKeys[i].join(" · ")}</span>
                <span className="h-4 rounded-sm bg-surface-2"><span className="block h-full rounded-sm bg-ink/70" style={{ width: `${((Math.abs(b) || 0) / bmax) * 100}%` }} /></span>
                <span className="tabular text-muted">{f(b)}</span>
              </div>
            ))}
            {result.rowTotals.length > bars.length && <span className="text-[13px] text-muted">{t("The chart shows the first {n} groups.", { n: bars.length })}</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={download}><Download size={16} />{t("Download pivot as CSV")}</button>
            <button type="button" className="btn" onClick={() => onUse({ head: result.head, rows: result.rows.map((r) => r.map((x) => String(cell(x)))) })}>{t("Open the pivot as the table")}</button>
          </div>
        </>
      )}
    </section>
  );
}
