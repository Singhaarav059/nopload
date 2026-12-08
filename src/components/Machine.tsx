"use client";

import { useEffect, useRef } from "react";
import { useI18n } from "./I18n";
import { LOAD } from "@/lib/machines/load";
import type { Ctl, State } from "@/lib/machines/core";

// The working machine (src/lib/machines): a small built object that does the
// tool's own job while the file is worked on. The drawing is a fixed 320×220,
// scaled down to fit a narrower tray, in a box that keeps its size from the first
// paint (no layout shift). Its rules, its kind and the core load after first
// paint, each tool page only its own machine. `progress` is 0–1, or undefined
// while the job hasn't said how far it is.
export function Machine({ tool, family, progress, state = "working" }: { tool: string; family?: string; progress?: number; state?: State }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const ctl = useRef<Ctl | null>(null);
  const last = useRef<{ progress?: number; state: State }>({ progress, state });

  useEffect(() => {
    last.current = { progress, state };
    ctl.current?.set(progress, state);
  }, [progress, state]);

  useEffect(() => {
    let dead = false;
    const go = async () => {
      const { machineFor } = await import("@/lib/machines/rules");
      const v = machineFor(tool, family);
      const [core, mod] = await Promise.all([import("@/lib/machines/core"), LOAD[v.kind]()]);
      if (dead || !stage.current) return;
      ctl.current = core.mount(stage.current, mod.default, v);
      ctl.current.set(last.current.progress, last.current.state);
    };
    const id = requestAnimationFrame(() => void go()); // after the frame that shows the tray
    return () => {
      dead = true;
      cancelAnimationFrame(id);
      ctl.current?.destroy();
      ctl.current = null;
    };
  }, [tool, family]);

  // fit the 320 px drawing to the box (phones)
  useEffect(() => {
    const el = box.current, st = stage.current;
    if (!el || !st) return;
    const fit = () => {
      const s = Math.min(1, el.clientWidth / 320);
      st.style.transform = s < 1 ? `scale(${s.toFixed(4)})` : "";
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const status = state === "done" ? t("machine.done") : state === "error" ? t("machine.error") : state === "working" ? t("ws.processing") : "";
  return (
    <div ref={box} className="relative mx-auto max-w-full" style={{ width: 320, aspectRatio: "320 / 220" }}>
      <div aria-hidden="true" dir="ltr" className="absolute inset-0">
        <div ref={stage} style={{ width: 320, height: 220, transformOrigin: "0 0" }} />
      </div>
      <span role="status" className="sr-only">{status}</span>
    </div>
  );
}
