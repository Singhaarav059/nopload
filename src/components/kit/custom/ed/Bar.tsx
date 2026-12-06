"use client";

// The full editors' toolbar: one row that never wraps. Whatever doesn't fit at the right goes
// into a "More" popover (the controls themselves, so a select or a colour still works there);
// the items stay laid out, hidden, so they're measured without a second pass. A separator
// (.ed-sep) between groups becomes a divider line in the popover. On a phone the row scrolls
// sideways instead, as phone office apps do.
import { Children, isValidElement, useEffect, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { useKitT } from "../../words";

const PHONE = "(max-width: 767px)";
const isSep = (c: React.ReactNode) => isValidElement(c) && typeof (c.props as { className?: unknown }).className === "string" && /\bed-sep\b/.test((c.props as { className: string }).className);

export function EdBar({ label, children }: { label: string; children: React.ReactNode }) {
  const t = useKitT();
  const items = Children.toArray(children);
  const row = useRef<HTMLDivElement>(null), moreBtn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(items.length);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);

  // How many fit, from where each item ends (all of them stay laid out): measured when the row
  // changes size and when its contents change.
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const mq = matchMedia(PHONE);
    const measure = () => {
      const wraps = [...el.children];
      if (mq.matches) { setN(wraps.length); return; }
      // The width the row would have without the More button.
      const more = el.nextElementSibling?.classList.contains("ed-more") ? (el.nextElementSibling as HTMLElement).offsetWidth + 2 : 0;
      const left = el.getBoundingClientRect().left, avail = el.clientWidth + more;
      const ends = wraps.map((w) => ((w.lastElementChild ?? w) as HTMLElement).getBoundingClientRect().right - left);
      let fit = ends.length;
      if (ends.length && ends[ends.length - 1] > avail + 0.5) {
        const room = avail - 40; // the More button and its gap
        fit = 0;
        while (fit < ends.length && ends[fit] <= room) fit++;
        // Not a divider left hanging at the end of the row.
        while (fit > 0 && wraps[fit - 1].firstElementChild?.classList.contains("ed-sep")) fit--;
      }
      setN(fit);
    };
    const ro = new ResizeObserver(measure), mo = new MutationObserver(measure);
    ro.observe(el);
    mo.observe(el, { childList: true, subtree: true });
    mq.addEventListener("change", measure);
    return () => { ro.disconnect(); mo.disconnect(); mq.removeEventListener("change", measure); };
  }, []);

  const over = n < items.length;
  const rest = items.slice(n);
  while (rest.length && isSep(rest[0])) rest.shift();
  const shut = () => { if (open && !closing) setClosing(true); };
  // Closes on a press outside or Escape; and when everything fits again.
  useEffect(() => {
    if (!open) return;
    // (A colour palette opened from inside it is drawn in <body>: a press there isn't outside.)
    const down = (e: PointerEvent) => { const tg = e.target as Element; if (!pop.current?.contains(tg) && !moreBtn.current?.contains(tg) && !tg.closest?.(".ed-swatch-pop")) setClosing(true); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".ed-swatch-pop")) { setClosing(true); moreBtn.current?.focus(); } };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", down, true); document.removeEventListener("keydown", key); };
  }, [open]);
  if (open && !over) { setOpen(false); setClosing(false); }

  return (
    <div className="ed-bar" role="toolbar" aria-label={label}>
      <div ref={row} className="ed-bar-row">
        {items.map((c, i) => (
          <span key={isValidElement(c) && c.key != null ? c.key : i} className="ed-it" data-over={i >= n || undefined} aria-hidden={i >= n || undefined} inert={i >= n || undefined}>{c}</span>
        ))}
      </div>
      {over && (
        <button ref={moreBtn} type="button" className="icon-btn ed-more h-8 w-8 shrink-0" aria-label={t("More tools")} title={t("More tools")} aria-haspopup="true" aria-expanded={open}
          onMouseDown={(e) => e.preventDefault()} onClick={() => { if (open) shut(); else { setOpen(true); setClosing(false); } }}>
          <MoreHorizontal size={16} />
        </button>
      )}
      {open && over && (
        <div ref={pop} className="ed-more-pop ed-anim" data-leaving={closing || undefined} role="group" aria-label={t("More tools")}
          // A command chosen from it closes it, as an office app's overflow menu does (a button that opens its own palette doesn't).
          onClick={(e) => { const b = (e.target as Element).closest("button"); if (b && !b.hasAttribute("aria-haspopup")) shut(); }}
          onChange={(e) => { if ((e.target as Element).tagName === "SELECT") shut(); }}
          onAnimationEnd={(e) => { if (closing && e.target === e.currentTarget) { setOpen(false); setClosing(false); } }}>
          {rest.map((c, i) => (isSep(c) ? <span key={`s${i}`} className="ed-more-div" aria-hidden="true" /> : <span key={i} className="ed-it">{c}</span>))}
        </div>
      )}
    </div>
  );
}
