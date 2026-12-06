"use client";

// A colour button for a toolbar: the icon with a bar of the current colour under it, opening a
// small palette (as office apps have) with "None" and the system picker for anything else.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useKitT } from "../../words";

const GREYS = ["#000000", "#434343", "#666666", "#999999", "#b7b7b7", "#d9d9d9", "#efefef", "#ffffff"];
const HUES = [
  ["#1f2b4d", "#c0392b", "#f7941d", "#f2c94c", "#2f80ed", "#8e44ad", "#d35490", "#795548"],
  ["#e4e8f2", "#f9d6d2", "#fde7cc", "#fdf3c4", "#d6e6fb", "#e7d9f0", "#f8d9e7", "#eadfda"],
  ["#aab4cf", "#ec9a90", "#f9c784", "#f8e08e", "#9cc2f5", "#c4a6dc", "#eca6c5", "#c8b3aa"],
  ["#3d4763", "#962d22", "#c76a00", "#b7912c", "#1d5fb8", "#5f2d77", "#a33a69", "#4e342e"],
];

export function Swatch({ label, value, icon, onPick, none }: { label: string; value?: string; icon: React.ReactNode; onPick: (c: string | undefined) => void; none?: string }) {
  const t = useKitT();
  const [open, setOpen] = useState(false), [leaving, setLeaving] = useState(false);
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null);
  const close = () => { if (open) setLeaving(true); };
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { const tg = e.target as Node; if (!pop.current?.contains(tg) && !btn.current?.contains(tg)) setLeaving(true); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setLeaving(true); btn.current?.focus(); } };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("keydown", key, true); };
  }, [open]);
  const pick = (c: string | undefined) => { onPick(c); close(); };
  // Drawn in <body> (the toolbar row clips what overflows it), under the button.
  const [at, setAt] = useState({ left: 0, top: 0 });
  const place = (b: HTMLElement) => { const r = b.getBoundingClientRect(); setAt({ left: Math.max(6, Math.min(r.left, innerWidth - 236)), top: r.bottom + 6 }); };
  return (
    <span className="ed-swatch">
      <button ref={btn} type="button" className="icon-btn h-8 w-8 shrink-0" aria-label={label} title={label} aria-haspopup="true" aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()} onClick={(e) => { if (open) close(); else { place(e.currentTarget); setOpen(true); setLeaving(false); } }}>
        <span className="flex flex-col items-center gap-[2px]">{icon}<span className="ed-swatch-bar" style={{ background: value ?? "transparent" }} /></span>
      </button>
      {open && createPortal(
        <div ref={pop} className="ed-swatch-pop ed-anim" role="group" aria-label={label} data-leaving={leaving || undefined} style={at}
          onAnimationEnd={(e) => { if (leaving && e.target === e.currentTarget) { setOpen(false); setLeaving(false); } }}>
          {none && <button type="button" className="ed-swatch-none" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(undefined)}>{none}</button>}
          <div className="ed-swatch-grid">
            {[GREYS, ...HUES].flat().map((c) => (
              <button key={c} type="button" aria-label={c} title={c} aria-pressed={value?.toLowerCase() === c} style={{ background: c }} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)} />
            ))}
          </div>
          <label className="ed-swatch-more">
            <input type="color" aria-label={t("Custom colour")} value={value ?? "#1f2b4d"} onChange={(e) => onPick(e.target.value)} />
            {t("Custom colour")}…
          </label>
        </div>,
        document.body,
      )}
    </span>
  );
}
