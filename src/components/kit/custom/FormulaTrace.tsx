"use client";
import { usePanels } from "@/components/panels";
import { useRef, useState } from "react";
import type { Engine } from "@/lib/kit/lib/sheet";

export function FormulaTrace({
  engine,
  si,
  c,
  r,
  jump,
}: {
  engine: Engine;
  si: number;
  c: number;
  r: number;
  jump: (si: number, address: string) => void;
}) {
  const pm = usePanels();
  const ref = useRef<HTMLDialogElement>(null);
  const [trace, show] = useState<ReturnType<Engine["dependencies"]>>();
  const [page, setPage] = useState(0);
  const cycle = trace?.rows.find((row) => row.cycle);
  function visit(index: number, address: string) {
    ref.current?.close();
    jump(index, address);
  }
  return (
    <>
      <button
        type="button"
        className="btn btn-sm"
        onClick={() => {
          show(engine.dependencies(si, c, r));
          setPage(0);
          ref.current?.showModal();
        }}
      >
        {pm("Trace")}
      </button>
      <dialog
        ref={ref}
        onKeyDown={(e) => e.stopPropagation()}
        aria-label={pm("Formula references")}
        className="m-auto w-[min(94vw,640px)] max-h-[80dvh] rounded-xl bg-surface text-ink p-4 backdrop:bg-black/50"
      >
        {trace && (
          <div className="grid gap-3 text-[14px]">
            <div className="flex justify-between items-center">
              <strong>{pm("Cells in formula trace: {n}", { n: trace.rows.length })}</strong>
              <button type="button" className="btn btn-sm" onClick={() => ref.current?.close()}>
                {pm("Close")}
              </button>
            </div>
            <p>{pm("Includes references in conditional branches, even if unused.")}</p>
            {trace.clipped && <p>{pm("Partial trace. Some ranges or long paths exceeded the display limit.")}</p>}
            {cycle && (
              <button type="button" className="btn btn-sm" onClick={() => visit(cycle.si, cycle.address)}>
                {pm("Jump to circular reference")} · {engine.book.sheets[cycle.si].name}!{cycle.address}
              </button>
            )}
            <div className="max-h-[42dvh] overflow-auto" key={page}>
              {trace.rows.slice(page, page + 100).map((row, i) => (
                <button
                  type="button"
                  key={i}
                  className="block w-full border-b border-line p-2 text-start font-mono break-words"
                  onClick={() => visit(row.si, row.address)}
                >
                  {row.depth} · {engine.book.sheets[row.si].name}!{row.address}　{row.formula}
                </button>
              ))}
            </div>
            <div className="flex gap-2 items-center">
              <button type="button" className="btn btn-sm" disabled={!page} onClick={() => setPage(page - 100)}>
                {pm("Previous")}
              </button>
              {page + 1} – {Math.min(page + 100, trace.rows.length)}
              <button
                type="button"
                className="btn btn-sm"
                disabled={page + 100 >= trace.rows.length}
                onClick={() => setPage(page + 100)}
              >
                {pm("Next")}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
