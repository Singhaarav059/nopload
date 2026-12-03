"use client";

import { useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { useI18n } from "../I18n";
import { ToolObject, createDriver } from "../three/ToolObject";
import { ToolIcon } from "../ToolIcon";
import { LoadingOrb } from "../LoadingOrb";
import { toolById } from "@/lib/tools";
import { reducedMotion } from "@/lib/paper";
import type { ToolId } from "@/lib/tools";

// While a tool works, and only then: the tool's own 3D object does its job,
// advanced by the real progress (src/components/three), and the bar and
// percentage glide to each new value instead of jumping. The AI tools,
// whose work happens on the server, show the orb working instead (LoadingOrb.tsx).
export function Processing({ tool, value, label }: { tool: ToolId; value: number; label?: string; files?: File[] }) {
  const { t } = useI18n();
  const bar = useRef<HTMLDivElement>(null);
  const pct = useRef<HTMLParagraphElement>(null);
  const shown = useRef({ v: 0 });
  const [driver] = useState(() => createDriver(0));

  useEffect(() => {
    const target = Math.max(0.04, Math.min(1, value));
    const write = () => {
      if (bar.current) bar.current.style.transform = `scaleX(${shown.current.v})`;
      if (pct.current) pct.current.textContent = `${Math.round(shown.current.v * 100)}%`;
      driver.set(shown.current.v);
    };
    if (reducedMotion()) {
      shown.current.v = target;
      write();
      return;
    }
    const tween = gsap.to(shown.current, { v: target, duration: 0.6, ease: "power2.out", onUpdate: write });
    return () => {
      tween.kill();
    };
  }, [value, driver]);

  if (toolById(tool).ai)
    return <LoadingOrb value={Math.max(0.04, value)} label={label ? `${t("ws.processing")} · ${label}` : t("ws.processing")} />;
  return (
    <>
      <ToolObject tool={tool} mode="driven" driver={driver} className="ws-object" fallback={<ToolIcon tool={toolById(tool)} size={72} />} />
      <p className="mt-4 text-[17px] font-medium tracking-[-0.01em]">{t("ws.processing")}</p>
      {label && <p className="mt-1 text-[14px] text-muted">{label}</p>}
      <div className="relative mt-6 h-1.5 w-full overflow-hidden rounded-full bg-line">
        <div ref={bar} className="progress-fill absolute inset-0 origin-left rounded-full rtl:origin-right" style={{ transform: "scaleX(0.04)" }} />
      </div>
      <p ref={pct} className="eyebrow mt-2.5 tabular">{Math.round(value * 100)}%</p>
    </>
  );
}
