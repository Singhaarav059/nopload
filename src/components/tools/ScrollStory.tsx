"use client";

// How a tool works, told by its own object: the object stays pinned while the
// tool's steps scroll past, and the scroll runs the job (the press comes down
// on Merge, the blade on Split, the roller on Redact). One step reads at a
// time; the object holds while it is read and moves between steps, so motion
// and reading never compete. Reduced motion: the finished object, still.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ToolObject, createDriver } from "@/components/three/ToolObject";

type Props = { tool: string; title: string; steps: string[]; side?: "start" | "end"; fallback?: ReactNode; children?: ReactNode };

export function ScrollStory({ tool, title, steps, side = "end", fallback, children }: Props) {
  const root = useRef<HTMLElement>(null);
  const [driver] = useState(() => createDriver(0));
  const [active, setActive] = useState(0);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let raf = 0;
    const measure = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const span = r.height - innerHeight * 0.6;
      const p = Math.min(1, Math.max(0, (innerHeight * 0.35 - r.top) / Math.max(1, span)));
      // hold on each step, move between them: an eased stair over the steps
      const n = steps.length;
      const x = p * n;
      const i = Math.min(n - 1, Math.floor(x));
      const f = x - i;
      const move = f < 0.55 ? 0 : (f - 0.55) / 0.45;
      const eased = move < 0.5 ? 2 * move * move : 1 - Math.pow(-2 * move + 2, 2) / 2;
      driver.set(Math.min(1, (i + (i === n - 1 ? Math.min(1, f * 1.4) : eased)) / n));
      setActive(i);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    raf = requestAnimationFrame(measure);
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("scroll", onScroll);
      removeEventListener("resize", onScroll);
    };
  }, [driver, steps.length]);

  return (
    <section ref={root} className="story" data-side={side} aria-label={title}>
      <div className="story-stage">
        <ToolObject tool={tool} mode="driven" driver={driver} className="story-object" fallback={fallback} />
      </div>
      <div className="story-copy">
        <h2 className="story-title">{title}</h2>
        <ol className="story-steps">
          {steps.map((s, i) => (
            <li key={i} className="story-step" data-active={i === active ? "" : undefined}>
              <p>{s}</p>
            </li>
          ))}
        </ol>
        {children}
      </div>
    </section>
  );
}
