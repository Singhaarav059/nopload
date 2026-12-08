"use client";

import { useEffect, useRef, ViewTransition } from "react";
import { useI18n } from "../I18n";
import { Machine } from "../Machine";
import { LoadingOrb } from "../LoadingOrb";
import { toolById } from "@/lib/tools";
import { reducedMotion } from "@/lib/paper";
import type { ToolId } from "@/lib/tools";

// While a tool works, and only then: the tool's working machine (Machine.tsx), and the bar and
// percentage glide to each new value instead of jumping. The AI tools,
// whose work happens on the server, show the orb working instead (LoadingOrb.tsx).
export function Processing({ tool, value, label }: { tool: ToolId; value: number; label?: string; files?: File[] }) {
  const { t } = useI18n();
  const bar = useRef<HTMLDivElement>(null);
  const pct = useRef<HTMLParagraphElement>(null);
  const shown = useRef({ v: 0 });

  useEffect(() => {
    const target = Math.max(0.04, Math.min(1, value));
    const write = () => {
      if (bar.current) bar.current.style.transform = `scaleX(${shown.current.v})`;
      if (pct.current) pct.current.textContent = `${Math.round(shown.current.v * 100)}%`;
    };
    if (reducedMotion()) {
      shown.current.v = target;
      write();
      return;
    }
    // ease to the new value over 600 ms (power2.out), one rAF loop, no animation library
    const from = shown.current.v, start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 600);
      shown.current.v = from + (target - from) * (1 - (1 - k) * (1 - k));
      write();
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  if (toolById(tool).ai)
    return <LoadingOrb value={Math.max(0.04, value)} label={label ? `${t("ws.processing")} · ${label}` : t("ws.processing")} />;
  return (
    <>
      {/* The machine's tray (see MACHINE SLOT in Workspace.tsx): about 360x240, paper on the desk. */}
      <div className="tk-machine" data-machine-slot>
        <Machine tool={toolById(tool).slug} family="pdf" progress={value > 0 ? value : undefined} />
      </div>
      <p className="mt-4 text-[17px] font-medium tracking-[-0.01em]">{t("ws.processing")}</p>
      {label && <p className="mt-1 text-[14px] text-muted">{label}</p>}
      {/* the action button, become the bar (Workspace.tsx: shared name ws-act) */}
      <ViewTransition name="ws-act" share="m-morph" default="none">
        <div className="relative mt-6 h-1.5 w-full overflow-hidden rounded-full bg-line">
          <div ref={bar} className="progress-fill absolute inset-0 origin-left rounded-full rtl:origin-right" style={{ transform: "scaleX(0.04)" }} />
        </div>
      </ViewTransition>
      <p ref={pct} className="eyebrow mt-2.5 tabular">{Math.round(value * 100)}%</p>
    </>
  );
}
