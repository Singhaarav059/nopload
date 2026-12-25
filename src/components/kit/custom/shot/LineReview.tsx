"use client";

import { useRef, useState, useEffect } from "react";
import type { Elem } from "@/lib/kit/lib/shot-vision";
import { asset } from "./assets";

function Crop({ base, line }: { base: string; line: Elem }) {
  const box = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = box.current!;
    const k = Math.min(320 / line.w, 90 / line.h);
    canvas.width = Math.max(1, Math.round(k * line.w));
    canvas.height = Math.max(1, Math.round(k * line.h));
    canvas.getContext("2d")?.drawImage(asset(base), line.x, line.y, line.w, line.h, 0, 0, canvas.width, canvas.height);
  }, [base, line]);
  return <canvas ref={box} className="max-w-full max-h-14" aria-hidden />;
}
export function LineReview({
  base,
  lines,
  open,
}: {
  base: string;
  lines: { line: Elem; label: string; uncertain: boolean }[];
  open: (line: Elem) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState("");
  const [only, flag] = useState(false);
  const [show, setShow] = useState(false);
  const [limit, more] = useState(30);
  const uncertain = lines.filter((x) => x.uncertain).length;
  const visible = lines.filter(
    (x) => (!only || x.uncertain) && x.label.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  return (
    <>
      <button
        type="button"
        className="shot-pill"
        data-line-review
        onClick={() => {
          flag(!!uncertain);
          setFilter("");
          more(30);
          setShow(true);
          dialog.current?.showModal();
        }}
      >
        Review lines{uncertain ? " · " + uncertain : ""}
      </button>
      <dialog
        ref={dialog}
        onClose={() => setShow(false)}
        onKeyDown={(e) => e.stopPropagation()}
        aria-label="Review scanned text"
        className="m-auto w-[min(94vw,580px)] max-h-[80dvh] rounded-2xl bg-surface text-ink p-4 backdrop:bg-black/40"
      >
        {show && (
          <div className="grid gap-3 whitespace-normal">
            <div className="flex justify-between items-center">
              <strong>Review scanned text</strong>
              <button className="shot-pill" type="button" onClick={() => dialog.current?.close()}>
                Close
              </button>
            </div>
            <input
              className="field"
              type="search"
              placeholder="Find a line"
              aria-label="Find a line"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={only} onChange={(e) => flag(e.target.checked)} /> Only uncertain lines (
              {uncertain})
            </label>
            <div className="max-h-[46dvh] overflow-auto">
              {!visible.length && <p>No matching lines</p>}
              {visible.slice(0, limit).map(({ line, label, uncertain }) => (
                <button
                  key={line.id}
                  type="button"
                  className="grid w-full grid-cols-2 items-center gap-2 border-b border-line p-2 text-start hover:bg-surface-2"
                  onClick={() => {
                    dialog.current?.close();
                    open(line);
                  }}
                >
                  <Crop base={base} line={line} />
                  <span className="break-words">
                    {label}
                    {uncertain && <small className="block text-muted">Check reading</small>}
                  </span>
                </button>
              ))}
              {limit < visible.length && (
                <button type="button" className="shot-pill" onClick={() => more(limit + 30)}>
                  More lines
                </button>
              )}
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
