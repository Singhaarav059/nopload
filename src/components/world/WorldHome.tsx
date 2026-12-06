"use client";

import { useEffect, useRef, useState } from "react";
import type { FamilyItem } from "./scene";

type Fam = FamilyItem & { n: number; href: string; tagline: string };
type Props = { families: Fam[]; total: number; homeHref: string; privacyHref: string; toolsHref: string };

// The home page as one file's journey. A fixed WebGL canvas behind semantic chapters; native scroll is the
// conductor (exact progress from section anchors, smoothed inside the scene). The poster shows first; the scene
// loads after it. Every 3D object has a real link mirrored in the page, in reading order.
export function WorldHome({ families, total, homeHref, privacyHref, toolsHref }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const state = useRef({ p: 0, night: 0 });
  const [ready, setReady] = useState(false);
  const [labels, setLabels] = useState<{ id: string; x: number; y: number; on: boolean; visible: boolean }[]>([]);
  const [p, setP] = useState(0);
  const [night, setNight] = useState(false);

  // exact progress from the chapter anchors
  useEffect(() => {
    const secs = Array.from(root.current!.querySelectorAll<HTMLElement>("[data-ch]"));
    let anchors: number[] = [];
    const measure = () => {
      const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      anchors = secs.map((s, i) => (i === 0 ? 0 : i === secs.length - 1 ? max : Math.min(max, s.offsetTop + s.offsetHeight / 2 - innerHeight / 2)));
      for (let i = 1; i < anchors.length; i++) anchors[i] = Math.max(anchors[i], anchors[i - 1] + 1);
    };
    const read = () => {
      const y = scrollY;
      let v = 0;
      for (let i = 0; i < anchors.length - 1; i++) if (y >= anchors[i]) v = i + Math.min(1, (y - anchors[i]) / (anchors[i + 1] - anchors[i]));
      state.current.p = v;
      setP(v);
    };
    measure(); read();
    addEventListener("scroll", read, { passive: true });
    addEventListener("resize", () => { measure(); read(); });
    const ro = new ResizeObserver(() => { measure(); read(); });
    ro.observe(document.body);
    return () => { removeEventListener("scroll", read); ro.disconnect(); };
  }, []);

  // the scene, after the poster has painted
  useEffect(() => {
    let undo = () => {};
    let dead = false;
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
    return () => { dead = true; undo(); };
  }, [families]);

  // the pull cord: day to night
  const pull = () => {
    const to = !night;
    setNight(to);
    const start = performance.now(), from = state.current.night;
    const step = (now: number) => { const k = Math.min(1, (now - start) / 620); state.current.night = from + ((to ? 1 : 0) - from) * (1 - Math.pow(1 - k, 3)); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };

  const ch1 = Math.max(0, Math.min(1, (p - 0.55) / 0.8));
  const size = (18.4 - (18.4 - 2.1) * (1 - Math.pow(1 - ch1, 3))).toFixed(1);
  const printed = Math.max(0, Math.min(1, (p - 2.7) / 0.6));
  const dark = p > 1.35 && p < 3.55 || night;
  const word = (s: string) => s;

  return (
    <div ref={root} className={`wd ${dark ? "wd-dark" : ""} ${ready ? "wd-ready" : ""}`} data-chapter={Math.round(p)}>
      <div className="wd-poster" aria-hidden />
      <canvas ref={canvas} className="wd-canvas" aria-hidden />
      <div className="wd-grain" aria-hidden />

      <header className="wd-nav">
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
      </header>

      <main>
        <section data-ch="0" className="wd-ch wd-hero">
          <div className="wd-copy">
            <p className="wd-eyebrow">{total} tools · runs in your browser</p>
            <h1>{word("Every tool you need.")} <span>All inside your browser.</span></h1>
            <p className="wd-lede">PDFs, images, data, code and media. Drop a file and it’s done on your own device. Nothing to install, nothing uploaded.</p>
            <div className="wd-acts">
              <a className="wd-btn wd-primary" href="#families">Browse the tools<svg viewBox="0 0 16 16" aria-hidden><path d="M3 8h10M9 4l4 4-4 4" /></svg></a>
              <a className="wd-btn wd-ghost" href="#privacy">How it stays private</a>
            </div>
          </div>
          <ul className="wd-chips" aria-hidden>
            <li className="c1"><b>2.1</b><span>MB</span><i>Compress PDF</i></li>
            <li className="c2"><b>1200</b><span>×800</span><i>Resize image</i></li>
            <li className="c3"><b>−89</b><span>%</span><i>Smaller, same pages</i></li>
            <li className="c4"><b>0</b><span>bytes</span><i>Uploaded</i></li>
          </ul>
        </section>

        <section data-ch="1" id="journey" className="wd-ch wd-drop">
          <div className="wd-copy">
            <p className="wd-eyebrow">01 · Drop</p>
            <h2>Drop a file. <span>Watch it get lighter.</span></h2>
            <p className="wd-lede">A thin light reads every page, right here in this tab. Your device does the work.</p>
          </div>
          <div className="wd-odo" aria-live="off"><b className="tabular">{size}</b><span>MB</span><i>Scanning on your device</i></div>
        </section>

        <section data-ch="2" id="families" className="wd-ch wd-fams">
          <div className="wd-copy wd-center">
            <p className="wd-eyebrow">02 · Tools</p>
            <h2>Twelve families. <span>Pick one off the shelf.</span></h2>
          </div>
          <div className="wd-labels" aria-hidden>
            {labels.map((l) => {
              const f = families.find((x) => x.id === l.id)!;
              return <span key={l.id} className={`wd-label ${l.on ? "on" : ""}`} style={{ transform: `translate(${l.x}px, ${l.y}px)`, opacity: l.visible ? 1 : 0 }}>{f.name}<b>{f.n}</b></span>;
            })}
          </div>
          <ol className="wd-famlist">
            {families.map((f) => <li key={f.id}><a href={f.href}><span>{f.name}</span><b className="tabular">{f.n}</b><i>{f.tagline}</i></a></li>)}
          </ol>
        </section>

        <section data-ch="3" id="privacy" className="wd-ch wd-vault">
          <div className="wd-copy">
            <p className="wd-eyebrow">03 · Privacy</p>
            <h2>Never leaves <span>your device.</span></h2>
            <ul className="wd-checks">
              <li>No upload step for everyday tools</li>
              <li>No tracking scripts on the pages</li>
              <li>Where a tool needs a server, it says so first</li>
            </ul>
            <a className="wd-btn wd-ghost" href={privacyHref}>Read how it works</a>
          </div>
          <div className="wd-receipt" style={{ transform: `translateY(${(1 - printed) * -100}%)` }} aria-label="Receipt">
            <p className="rh"><b>AllKit</b><span>Compress PDF · receipt</span></p>
            <p><span>File</span><span>Q3-report.pdf</span></p>
            <p><span>Before</span><span>18.4 MB</span></p>
            <p><span>After</span><span>2.1 MB</span></p>
            <p><span>Uploaded</span><span>0 bytes</span></p>
            <p className="t"><span>Saved</span><b>89%</b></p>
            <p className="note">Processed on your device</p>
          </div>
        </section>

        <section data-ch="4" className="wd-ch wd-finale">
          <div className="wd-copy wd-center">
            <p className="wd-eyebrow">04 · Done</p>
            <h2>Your file, finished. <span>Still yours.</span></h2>
            <div className="wd-acts wd-center-acts"><a className="wd-btn wd-primary" href={toolsHref}>Open a tool</a></div>
          </div>
        </section>
      </main>

      <footer className="wd-foot">
        <p><b>AllKit</b> · {total} tools that run in your browser.</p>
        <p className="wd-eyebrow">Runs on your device</p>
      </footer>
    </div>
  );
}
