"use client";

import { useEffect, useRef, useState } from "react";

type Step = { word: string; rest: string; body: string };

// How it works (after Kade): a two-weight headline per step, a short line, a live demo of the tool working,
// and tabs with thin progress bars along the bottom. Advances every 4.5 s while on screen; stops on hover,
// focus, a hidden tab or reduced motion. Tabs are a real tablist (arrows move between them).
export function HowSteps({ label, steps }: { label: string; steps: Step[] }) {
  const [at, setAt] = useState(0);
  const [run, setRun] = useState(0);
  const root = useRef<HTMLElement>(null);
  const hold = useRef({ off: true, hover: false, still: false });
  useEffect(() => {
    const el = root.current!;
    hold.current.still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (hold.current.still) el.setAttribute("data-still", "");
    const io = new IntersectionObserver(([e]) => { hold.current.off = !e.isIntersecting; }, { threshold: 0.4 });
    io.observe(el);
    const t = setInterval(() => {
      const h = hold.current;
      if (!h.off && !h.hover && !h.still && !document.hidden) { setAt((a) => (a + 1) % steps.length); setRun((r) => r + 1); }
    }, 4500);
    return () => { io.disconnect(); clearInterval(t); };
  }, [steps.length]);
  const pick = (i: number) => { setAt(i); setRun((r) => r + 1); };
  const s = steps[at];
  return (
    <section ref={root} className="hw sec" aria-labelledby="hw-title"
      onPointerEnter={() => (hold.current.hover = true)} onPointerLeave={() => (hold.current.hover = false)}
      onFocus={() => (hold.current.hover = true)} onBlur={() => (hold.current.hover = false)}>
      <p className="hw-eyebrow mono">{label}</p>
      <div className="hw-top" id={`hw-panel`} role="tabpanel" aria-labelledby={`hw-tab-${at}`}>
        <h2 id="hw-title" className="hw-title"><b>{s.word}</b> {s.rest}</h2>
        <p className="hw-body">{s.body}</p>
      </div>
      <div className="hw-demo" data-step={at} key={run} aria-hidden>
        {at === 0 && <DemoDrop />}
        {at === 1 && <DemoWork />}
        {at === 2 && <DemoDone />}
      </div>
      <div className="hw-tabs" role="tablist" aria-label={label}
        onKeyDown={(e) => { if (e.key === "ArrowRight") pick((at + 1) % steps.length); if (e.key === "ArrowLeft") pick((at - 1 + steps.length) % steps.length); }}>
        {steps.map((x, i) => (
          <button key={x.word} id={`hw-tab-${i}`} type="button" role="tab" aria-selected={i === at} aria-controls="hw-panel" tabIndex={i === at ? 0 : -1} className="hw-tab" onClick={() => pick(i)}>
            <span className="hw-bar"><i key={i === at ? run : -1} data-on={i === at || undefined} data-done={i < at || undefined} /></span>
            <span className="hw-tab-n mono">{String(i + 1).padStart(2, "0")}</span> {x.word.replace(/,$/, "")}
          </button>
        ))}
      </div>
    </section>
  );
}

// A file falls into the tray; the tray takes its weight.
function DemoDrop() {
  return (
    <svg viewBox="0 0 420 260" className="demo">
      <g className="d-tray"><path d="M60 170h300l-24 52H84z" fill="var(--card-face)" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /><path d="M60 170h300" stroke="currentColor" strokeWidth="1.5" /><path d="M150 196h120" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 6" opacity=".5" /></g>
      <g className="d-file"><path d="M178 40h48l20 20v78h-68z" fill="#FFFDF8" stroke="#1D1B17" strokeWidth="1.5" strokeLinejoin="round" /><path d="M226 40v20h20" fill="none" stroke="#1D1B17" strokeWidth="1.5" /><path d="M190 76h40M190 88h44M190 100h30" stroke="#C4532F" strokeWidth="1.5" strokeLinecap="round" /><text x="186" y="128" fontFamily="ui-monospace,monospace" fontSize="10" fill="#1D1B17">scan.pdf</text></g>
      <text x="300" y="250" className="d-cap" fontFamily="var(--hand)" fontSize="20" fill="currentColor">opened on this device</text>
    </svg>
  );
}
// The tool at work: the file is pressed and its size counts down.
function DemoWork() {
  return (
    <svg viewBox="0 0 420 260" className="demo">
      <g className="d-press"><rect x="120" y="30" width="180" height="16" rx="4" fill="currentColor" /><path d="M210 0v30" stroke="currentColor" strokeWidth="3" /></g>
      <g className="d-squash"><path d="M150 60h96l24 24v120H150z" fill="#FFFDF8" stroke="#1D1B17" strokeWidth="1.5" strokeLinejoin="round" /><path d="M164 100h80M164 116h90M164 132h70M164 148h86" stroke="#4D4840" strokeWidth="1.5" strokeLinecap="round" /></g>
      <g fontFamily="ui-monospace,monospace" fill="currentColor"><text x="300" y="150" fontSize="12" opacity=".6" className="d-from">18.4 MB</text><text x="300" y="178" fontSize="22" fontWeight="700" fill="#C4532F" className="d-to">2.1 MB</text></g>
      <g className="d-bars">{[0, 1, 2, 3, 4].map((i) => <rect key={i} x={40 + i * 14} y={120} width="8" height="80" rx="2" fill="currentColor" opacity=".18" style={{ "--k": i } as React.CSSProperties} />)}</g>
    </svg>
  );
}
// The result prints as a receipt and gets its stamp.
function DemoDone() {
  return (
    <svg viewBox="0 0 420 260" className="demo">
      <rect x="130" y="12" width="160" height="14" rx="7" fill="currentColor" />
      <g className="d-receipt">
        <path d="M146 20h128v190l-10.7-6-10.7 6-10.7-6-10.7 6-10.7-6-10.7 6-10.7-6-10.7 6-10.7-6-10.7 6-10.7-6-10.7 6z" fill="#FFFDF8" stroke="rgb(29 27 23 / .2)" />
        <g fontFamily="ui-monospace,monospace" fill="#1D1B17"><text x="160" y="52" fontSize="10">ALLKIT</text><text x="160" y="78" fontSize="9" opacity=".7">scan.pdf</text><text x="160" y="96" fontSize="9" opacity=".7">3 pages · merged</text><text x="160" y="134" fontSize="14" fontWeight="700" fill="#C4532F">Done</text><text x="160" y="160" fontSize="8" opacity=".7">0 BYTES UPLOADED</text></g>
        <path d="M160 112h100" stroke="#1D1B17" strokeDasharray="2 3" />
      </g>
      <g className="d-stamp"><circle cx="300" cy="170" r="30" fill="none" stroke="#C4532F" strokeWidth="2" /><path d="M286 170l10 10 18-20" fill="none" stroke="#C4532F" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" pathLength={1} /></g>
    </svg>
  );
}
