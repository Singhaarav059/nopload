"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Glyph } from "@/components/Glyph";
import type { GlyphOf } from "@/lib/iconfor";
import { FolderIcon } from "./FolderIcon";
import { rampOf } from "@/lib/ramps";

export type FolderTool = { key: string; name: string; desc: string; href: string; icon: GlyphOf };
export type FolderData = { id: string; name: string; n: number; c: string; d: string; tc: string; href: string; tools: FolderTool[] };

// One curve for all of it (bench.css --b-ease): fast out, settles without overshoot.
const EASE = "cubic-bezier(.32,.72,0,1)";
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// The families as folders in a row (Bench: neutral folders, the family's
// colour only on the tab). A folder opens where it stands: its flap tips back,
// its tools fan out as cards beside it (each a drawing of what it does) and end in "See all",
// and the folders after it slide down a row, the rest of the page with them.
// The first frame is the final layout: PDF comes open in the HTML.
export function Folders({ folders, first = "pdf", toolsWord, seeAll, closeLabel }: { folders: FolderData[]; first?: string | null; toolsWord: string; seeAll: string; closeLabel: string }) {
  const [open, setOpen] = useState<string | null>(first);
  const root = useRef<HTMLDivElement>(null);
  const before = useRef<{ rects: Map<string, DOMRect>; below: number; from: DOMRect | null } | null>(null);

  const toggle = (id: string) => {
    const el = root.current;
    if (el && !still()) {
      const rects = new Map<string, DOMRect>();
      el.querySelectorAll<HTMLElement>("[data-fd]").forEach((f) => rects.set(f.dataset.fd!, f.getBoundingClientRect()));
      const below = document.getElementById("tk-below")?.getBoundingClientRect().top ?? 0;
      before.current = { rects, below, from: rects.get(id) ?? null };
    }
    setOpen((o) => (o === id ? null : id));
  };

  // FLIP: every folder slides from where it was; the cards leave the folder's mouth one by one.
  useLayoutEffect(() => {
    const b = before.current;
    const el = root.current;
    before.current = null;
    if (!b || !el) return;
    el.querySelectorAll<HTMLElement>("[data-fd]").forEach((f) => {
      const was = b.rects.get(f.dataset.fd!);
      if (!was) return;
      const now = f.getBoundingClientRect();
      const dx = was.left - now.left, dy = was.top - now.top;
      if (Math.abs(dx) + Math.abs(dy) > 1) f.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration: 420, easing: EASE });
    });
    const below = document.getElementById("tk-below");
    if (below) {
      const dy = b.below - below.getBoundingClientRect().top;
      if (Math.abs(dy) > 1) below.animate([{ translate: `0 ${dy}px` }, { translate: "0 0" }], { duration: 440, easing: EASE });
    }
    const mouth = open && el.querySelector<HTMLElement>(`[data-fd="${open}"]`)?.getBoundingClientRect();
    if (!mouth) return;
    el.querySelectorAll<HTMLElement>(".tk-fan > *").forEach((c, i) => {
      const r = c.getBoundingClientRect();
      const dx = mouth.left + 6 - r.left, dy = mouth.top + 10 - r.top;
      c.animate(
        [{ transform: `translate(${dx}px, ${dy}px) rotate(${-4 + i}deg) scale(.6)`, opacity: 0 }, { transform: "none", opacity: 1 }],
        { duration: 460, delay: 60 + i * 40, easing: EASE, fill: "backwards" },
      );
    });
  }, [open]);

  return (
    <div ref={root} className="tk-fds" data-open={open ?? undefined}>
      {/* The open folder comes to the front of the row, as in b.html; the rest slide down after it. */}
      {[...folders.filter((f) => f.id === open), ...folders.filter((f) => f.id !== open)].map((f) => {
        const on = open === f.id;
        const folder = (
          <button
            key={f.id}
            type="button"
            data-fd={f.id}
            data-ramp={rampOf(f.id)}
            className="tk-fd"
            aria-expanded={on}
            aria-controls={on ? `tk-fan-${f.id}` : undefined}
            title={on ? closeLabel : undefined}
            onClick={() => toggle(f.id)}
            style={{ "--c": f.c, "--d": f.d, "--tc": f.tc } as React.CSSProperties}
          >
            <span className="tk-fd-bk" aria-hidden />
            <span className="tk-fd-pp" aria-hidden />
            <span className="tk-fd-pp" aria-hidden />
            <span className="tk-fd-fr">
              <FolderIcon id={f.id} />
              <b lang={f.id === "pdf" ? undefined : "en"}>{f.name}</b>
              <small>{f.n} {toolsWord}</small>
            </span>
          </button>
        );
        if (!on) return folder;
        return (
          <div key={f.id} className="tk-fd-group" data-ramp={rampOf(f.id)}>
            {folder}
            <ul id={`tk-fan-${f.id}`} className="tk-fan" aria-label={f.name}>
              {f.tools.map((x, i) => (
                <li key={x.key} className="tk-fan-i" style={{ "--i": i } as React.CSSProperties}>
                  <a href={x.href} className="tk-card" data-zoom>
                    <Glyph of={x.icon} size={40} className="tk-card-ico" />
                    <span className="tk-card-name">{x.name}</span>
                    <span className="tk-card-desc">{x.desc}</span>
                  </a>
                </li>
              ))}
              <li className="tk-fan-i tk-fan-more">
                <a href={f.href} className="tk-more">
                  <span className="tk-more-dot" aria-hidden>→</span>
                  <span>{seeAll.replace("{n}", String(f.n)).replace("{family}", f.name)}</span>
                </a>
              </li>
            </ul>
          </div>
        );
      })}
    </div>
  );
}
