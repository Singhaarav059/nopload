"use client";

import { useEffect, useRef, useState } from "react";
import type { FamilyItem } from "./scene";
import "@/app/world/world.css";

type Fam = FamilyItem & { n: number; href: string; tagline: string };
type Props = { families: Fam[]; total: number; homeHref: string; privacyHref?: string; toolsHref: string; embedded?: boolean };

// The home page as one file's journey. A fixed WebGL canvas behind semantic chapters; native scroll is the
// conductor (exact progress from section anchors, smoothed inside the scene). The poster shows first; the scene
// loads after it. Every 3D object has a real link mirrored in the page, in reading order.
export function WorldHome({ families, total, homeHref, toolsHref, embedded = false }: Props) {
  const [past, setPast] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const state = useRef({ p: 0, night: 0 });
  const [ready, setReady] = useState(false);
  const [labels, setLabels] = useState<{ id: string; x: number; y: number; on: boolean; visible: boolean }[]>([]);
  const [p, setP] = useState(0);
  const [night, setNight] = useState(false);
  const [lite, setLite] = useState(false);
  const [capture, setCapture] = useState<number | null>(null);

  // exact progress from the chapter anchors
  useEffect(() => {
    const secs = Array.from(root.current!.querySelectorAll<HTMLElement>("[data-ch]"));
    let anchors: number[] = [];
    const measure = () => {
      const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      const top0 = root.current!.getBoundingClientRect().top + scrollY;
      anchors = secs.map((s, i) => { const t = s.getBoundingClientRect().top + scrollY; return i === 0 ? top0 : i === secs.length - 1 ? Math.min(max, t + s.offsetHeight / 2 - innerHeight / 2) : Math.min(max, t + s.offsetHeight / 2 - innerHeight / 2); });
      for (let i = 1; i < anchors.length; i++) anchors[i] = Math.max(anchors[i], anchors[i - 1] + 1);
    };
    const read = () => {
      const y = scrollY;
      let v = 0;
      for (let i = 0; i < anchors.length - 1; i++) if (y >= anchors[i]) v = i + Math.min(1, (y - anchors[i]) / (anchors[i + 1] - anchors[i]));
      setPast(root.current!.getBoundingClientRect().bottom < innerHeight * 0.55);
      if (new URLSearchParams(location.search).has("poster")) return;
      state.current.p = v;
      setP(v);
    };
    measure(); read();
    addEventListener("scroll", read, { passive: true });
    const onResize = () => { measure(); read(); };
    addEventListener("resize", onResize);
    const ro = new ResizeObserver(onResize);
    ro.observe(document.body);
    return () => { removeEventListener("scroll", read); removeEventListener("resize", onResize); ro.disconnect(); };
  }, []);

  // the scene, after the poster has painted
  useEffect(() => {
    let undo = () => {};
    let dead = false;
    const frame = requestAnimationFrame(() => {
      const bgq = new URLSearchParams(location.search);
      if (bgq.get("backdrop")) { setCapture(0); import("./scene").then(({ renderBackdrop }) => { if (!dead && canvas.current) { canvas.current.style.opacity = "1"; renderBackdrop(canvas.current, { mood: bgq.get("backdrop") as "day", object: bgq.get("obj") || undefined, seedN: Number(bgq.get("n") || 0), objX: bgq.get("x") ? Number(bgq.get("x")) : undefined }); document.body.dataset.done = "1"; } }); return; }
      const obj = new URLSearchParams(location.search).get("object");
      if (obj) { setCapture(0); import("./scene").then(({ renderObject }) => { if (!dead && canvas.current) { canvas.current.style.opacity = "1"; renderObject(canvas.current, obj); document.body.dataset.done = "1"; } }); return; }
      const q = new URLSearchParams(location.search).get("poster");
      if (q !== null) { const v = Number(q) || 0; state.current.p = v; setCapture(v); setP(v); }
      // Phones, tablets, saved data, reduced motion and low-power devices get the still chapters, never WebGL.
      const n = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
      const weak = matchMedia("(pointer: coarse)").matches || innerWidth < 820 || !!n.connection?.saveData || matchMedia("(prefers-reduced-motion: reduce)").matches || (n.deviceMemory ?? 8) < 4 || (navigator.hardwareConcurrency ?? 8) < 4;
      if (weak && q === null) { setLite(true); return; }
      const go = async () => {
        try {
          const { mountWorld } = await import("./scene");
          if (dead || !canvas.current) return;
          undo = mountWorld(canvas.current, families, () => state.current, {
            onFrame: (info) => setLabels((prev) => (prev.length && !info.labels.some((l, i) => Math.abs(l.x - prev[i].x) > 0.5 || l.on !== prev[i].on || l.visible !== prev[i].visible) ? prev : info.labels)),
            onPick: (id) => { const f = families.find((x) => x.id === id); if (f) location.href = f.href; },
          });
          requestAnimationFrame(() => setReady(true));
        } catch { /* no WebGL: the poster and the page stay */ }
      };
      const idle = (window as unknown as { requestIdleCallback?: (f: () => void) => number }).requestIdleCallback;
      if (idle) idle(() => void go()); else setTimeout(() => void go(), 120);
    });
    return () => { dead = true; cancelAnimationFrame(frame); undo(); };
  }, [families]);

  // the pull cord: day to night
  const pull = () => {
    const to = !night;
    setNight(to);
    const start = performance.now(), from = state.current.night;
    const step = (now: number) => { const k = Math.min(1, (now - start) / 620); state.current.night = from + ((to ? 1 : 0) - from) * (1 - Math.pow(1 - k, 3)); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };

  const dark = p > 1.35 && p < 3.55 || night;
  const scan = Math.max(0, Math.min(1, (p - 0.55) / 0.8));
  const size = (18.4 - 16.3 * (1 - Math.pow(1 - scan, 3))).toFixed(1);

  return (
    <div ref={root} data-web-only={embedded || undefined} data-past={past || undefined} className={`wd ${embedded ? "wd-embed" : ""} ${dark ? "wd-dark" : ""} ${ready ? "wd-ready" : ""} ${lite ? "wd-lite" : ""} ${capture !== null ? "wd-capture" : ""}`} data-chapter={Math.min(4, Math.round(p))}>
      <div className="wd-posters" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => (
          <picture key={i} data-i={i}>
            <source media="(max-width: 760px)" srcSet={`/world/ch${i}-m.webp`} />
            <img src={`/world/ch${i}-d.webp`} alt="" decoding="async" loading={i === 0 ? "eager" : "lazy"} fetchPriority={i === 0 ? "high" : "low"} />
          </picture>
        ))}
      </div>
      <canvas ref={canvas} className="wd-canvas" aria-hidden />
      <div className="wd-grain" aria-hidden />

      {!embedded && <header className="wd-nav">
        <a href={homeHref} className="wd-brand" aria-label="AllKit home">
          <svg viewBox="0 0 24 24" aria-hidden><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2" /><rect x="13" y="3.5" width="7.5" height="7.5" rx="2" /><rect x="3.5" y="13" width="7.5" height="7.5" rx="2" /><rect x="13" y="13" width="7.5" height="7.5" rx="2" className="pe" /></svg>
          AllKit
        </a>
        <nav aria-label="Primary"><a href="#families">Tools</a><a href="#journey">How it works</a><a href="#privacy">Privacy</a></nav>
        <button type="button" className="wd-search" data-command onClick={() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }))}>
          <svg viewBox="0 0 16 16" aria-hidden><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>
          <span>Search {total} tools</span><kbd>⌘K</kbd>
        </button>
        <button type="button" className="wd-cord" onClick={pull} aria-pressed={night} aria-label={night ? "Pull for day" : "Pull for night"}>
          <svg viewBox="0 0 24 96" aria-hidden><line x1="12" y1="0" x2="12" y2="70" /><circle cx="12" cy="78" r="6" /><circle cx="12" cy="78" r="2" className="pe" /></svg>
        </button>
      </header>}

      <div className="wd-main">
        <section data-ch="0" className="wd-ch">
          <div className="wd-copy">
            <h1>Every tool you need, inside your browser.</h1>
            <p className="wd-lede">Drop a file. It’s done on your device, never uploaded.</p>
            <form className="wd-find" action="/en" role="search" onSubmit={(e) => { e.preventDefault(); const q = new FormData(e.currentTarget).get("q"); location.href = `/en?q=${encodeURIComponent(String(q || ""))}#tools`; }}>
              <label className="sr-only" htmlFor="wd-q">Search {total} tools</label>
              <svg viewBox="0 0 16 16" aria-hidden><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>
              <input id="wd-q" name="q" type="search" placeholder={`Search ${total} tools`} autoComplete="off" enterKeyHint="search" />
              <a className="wd-btn wd-primary" href="#families">Pick a tool</a>
            </form>
          </div>
        </section>

        <section data-ch="1" id="journey" className="wd-ch">
          <div className="wd-copy">
            <h2>Drop a file. Watch it get lighter.</h2>
            <p className="wd-lede">A thin light reads every page: 18.4 MB becomes <b className="wd-odo-in tabular">{size}</b> MB, right here.</p>
          </div>
        </section>

        <section data-ch="2" id="families" className="wd-ch">
          <div className="wd-copy">
            <h2>Twelve families. Pick one off the shelf.</h2>
            <p className="wd-lede">Every tool you need, sorted where you can find it.</p>
          </div>
          <div className="wd-labels" aria-hidden>
            {labels.map((l) => {
              const f = families.find((x) => x.id === l.id)!;
              return <span key={l.id} className={`wd-label ${l.on ? "on" : ""}`} style={{ transform: `translate(${l.x}px, ${l.y}px)`, opacity: l.visible ? 1 : 0 }}>{f.name}</span>;
            })}
          </div>
          <ol className="wd-famlist">
            {families.map((f) => <li key={f.id}><a href={f.href}>{f.name} ({f.n})</a></li>)}
          </ol>
        </section>

        <section data-ch="3" id="privacy" className="wd-ch">
          <div className="wd-copy">
            <h2>Never leaves your device.</h2>
            <p className="wd-lede">Files are opened and changed inside this tab. Nothing is uploaded.</p>
          </div>
        </section>

        <section data-ch="4" className="wd-ch">
          <div className="wd-copy">
            <h2>Your file, finished. Still yours.</h2>
            <p className="wd-lede">No account, no install, no upload. Just open a tool.</p>
            <a className="wd-btn wd-primary" href={toolsHref}>Open a tool</a>
          </div>
        </section>
      </div>

      {!embedded && <footer className="wd-foot">
        <p><b>AllKit</b> · {total} tools that run in your browser.</p>
        <p className="wd-eyebrow">Runs on your device</p>
      </footer>}
    </div>
  );
}
