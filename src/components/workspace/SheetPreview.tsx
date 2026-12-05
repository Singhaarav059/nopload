"use client";

import { useEffect, useState } from "react";
import { useI18n } from "../I18n";
import type { SheetMode, SheetSide } from "@/lib/pdf/sheetplan";

const MAX_SHEETS = 8;

// A small panel over the board's corner (nothing reflows): how the pages, in
// the board's current order, would sit on printed sheets.
export function SheetPreview({ count, onClose }: { count: number; onClose: () => void }) {
  const { t } = useI18n();
  const [mode, setMode] = useState<SheetMode>("booklet");
  const [binding, setBinding] = useState<"left" | "right">("left");
  const [sides, setSides] = useState<SheetSide[]>([]);
  useEffect(() => {
    let live = true;
    void import("@/lib/pdf/sheetplan").then((m) => { if (live) setSides(m.sheetPlan(count, mode, binding)); });
    return () => { live = false; };
  }, [count, mode, binding]);
  const sheets = new Set(sides.map((s) => s.sheet)).size;
  const shown = sides.filter((s) => s.sheet <= MAX_SHEETS);
  const modes: [SheetMode, string][] = [["booklet", t("ws.sheetBooklet")], ["2up", t("ws.sheet2up")], ["4up", t("ws.sheet4up")]];
  return (
    <div
      data-sheet-preview
      role="dialog"
      aria-label={t("ws.sheetPreview")}
      className="absolute end-1 top-0 z-20 flex max-h-[min(420px,calc(100svh-260px))] w-[300px] flex-col rounded-xl border border-line bg-surface p-3 shadow-card max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:top-auto max-sm:max-h-[60svh] max-sm:w-auto max-sm:rounded-b-none"
    >
      <div className="mb-2 flex items-center gap-1.5">
        <div className="flex flex-1 gap-1">
          {modes.map(([m, label]) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`btn btn-sm max-sm:min-h-11 ${mode === m ? "btn-primary" : "btn-quiet"}`}>{label}</button>
          ))}
        </div>
        <button type="button" className="btn btn-quiet btn-sm max-sm:min-h-11" onClick={onClose}>{t("ws.sheetClose")}</button>
      </div>
      {mode === "booklet" && (
        <label className="mb-2 flex items-center gap-2 text-[13px] text-muted">
          <input type="checkbox" checked={binding === "right"} onChange={(e) => setBinding(e.target.checked ? "right" : "left")} />
          {t("ws.sheetRight")}
        </label>
      )}
      <p className="mb-2 text-[13px] text-muted">{t("ws.sheetNote", { n: sheets })}</p>
      <ul className="grid min-h-0 grid-cols-2 gap-2 overflow-y-auto overscroll-contain pe-1">
        {shown.map((s, i) => (
          <li key={i} className="text-[12px] text-muted">
            <div className="mb-0.5 flex justify-between"><span>{t("ws.sheetN", { n: s.sheet })}</span>{mode === "booklet" && <span>{s.side === "front" ? t("ws.sheetFront") : t("ws.sheetBack")}</span>}</div>
            <div
              className="relative grid aspect-[7/5] gap-px bg-line p-px"
              style={{ gridTemplateColumns: `repeat(${s.cols}, 1fr)`, gridTemplateRows: `repeat(${s.rows}, 1fr)` }}
            >
              {s.cells.map((c, k) => (
                <span key={k} className={`tabular grid place-items-center text-[15px] ${c ? "bg-white text-ink" : "bg-surface text-muted"}`}>{c ?? "·"}</span>
              ))}
              {mode === "booklet" && <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 border-s border-dashed border-muted" />}
            </div>
          </li>
        ))}
      </ul>
      {sheets > MAX_SHEETS && <p className="mt-2 text-[12px] text-muted">{t("ws.sheetMore", { n: sheets - MAX_SHEETS })}</p>}
    </div>
  );
}
