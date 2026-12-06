"use client";

import { useEffect, useRef, useState } from "react";

// The home hero's curved streaming row (after Ruixen UI's Tilted Grid Hero, 21st.dev): tiles ride a cylinder,
// tilted toward you at the edges, flat in the middle, faded at both ends. Same maths as the original (arc,
// measure, phased columns, swap on each lap); compositor-only CSS transforms, no per-frame script.
const MF = 1.6;
const arc = (a: number) => (MF - 1 + Math.cos(a)) / (2 * MF * Math.sin(a));
const deg = (r: number) => (r * 180) / Math.PI;
type M = { columns: number; sweep: number; R: number; q: number };
function measure(w: number, h: number, tile: number, aspect: number, gap: number, curve: number): M {
  const q = Math.min((tile / 100) * h, (0.55 * w) / aspect), R = w * arc(curve);
  const p = deg(q / R), step = (aspect + gap / 100) * p, half = deg(curve) + (aspect * p) / 2;
  const columns = Math.min(60, Math.max(2, Math.ceil((2 * half) / step)));
  return { columns, sweep: +(columns * step / 2).toFixed(3), R, q };
}

const P = { s: "currentColor", w: 1.5 };
const TILES = [
  // a PDF page with lines and a figure
  <><rect x="96" y="22" width="128" height="140" rx="4" fill="#fff" stroke={P.s} strokeWidth={P.w} /><path d="M112 46h70M112 60h96M112 74h84" stroke={P.s} strokeWidth={P.w} /><rect x="112" y="90" width="96" height="44" rx="3" fill="#FFD1A8" /><path d="M112 148h52" stroke="#F26B2E" strokeWidth="2" /></>,
  // a receipt
  <><path d="M120 18h80v138l-8-6-8 6-8-6-8 6-8-6-8 6-8-6-8 6-8-6-8 6z" fill="#fff" stroke={P.s} strokeWidth={P.w} /><path d="M132 40h56M132 56h40M132 72h56M132 88h30" stroke={P.s} strokeWidth={P.w} /><path d="M132 112h56" stroke={P.s} strokeDasharray="3 4" /><text x="132" y="134" fontFamily="ui-monospace" fontSize="12" fill="#B8420F">2.1 MB</text></>,
  // a photo with the ember light
  <><defs><radialGradient id="tg-e" cx=".3" cy="1" r="1"><stop offset="0" stopColor="#F26B2E" /><stop offset=".55" stopColor="#FFB27A" /><stop offset="1" stopColor="#F5F0E8" /></radialGradient></defs><rect x="60" y="28" width="200" height="124" rx="6" fill="url(#tg-e)" /><path d="M60 152l60-54 40 34 30-22 70 42z" fill="#14120F" opacity=".82" /><circle cx="222" cy="58" r="12" fill="#fff" opacity=".9" /></>,
  // a QR code
  <>{Array.from({ length: 81 }).map((_, i) => ((i * 37 + (i >> 2) * 11) % 7 < 3 ? <rect key={i} x={124 + (i % 9) * 8} y={34 + Math.floor(i / 9) * 8} width="7" height="7" fill="#14120F" /> : null))}<rect x="124" y="34" width="22" height="22" fill="none" stroke="#14120F" strokeWidth="5" /><rect x="174" y="34" width="22" height="22" fill="none" stroke="#14120F" strokeWidth="5" /><rect x="124" y="84" width="22" height="22" fill="none" stroke="#14120F" strokeWidth="5" /><rect x="183" y="93" width="9" height="9" fill="#F26B2E" /></>,
  // a zip folder
  <><path d="M84 52a6 6 0 0 1 6-6h48l12 12h80a6 6 0 0 1 6 6v84a6 6 0 0 1-6 6H90a6 6 0 0 1-6-6z" fill="#fff" stroke={P.s} strokeWidth={P.w} /><path d="M160 58v96" stroke={P.s} strokeWidth="6" strokeDasharray="5 5" /><rect x="152" y="96" width="16" height="22" rx="3" fill="#F26B2E" /></>,
  // a spreadsheet
  <><rect x="70" y="30" width="180" height="120" rx="4" fill="#fff" stroke={P.s} strokeWidth={P.w} />{[54, 78, 102, 126].map((y) => <path key={y} d={`M70 ${y}h180`} stroke={P.s} strokeWidth="1" opacity=".5" />)}{[115, 160, 205].map((x) => <path key={x} d={`M${x} 30v120`} stroke={P.s} strokeWidth="1" opacity=".5" />)}<rect x="160" y="78" width="45" height="24" fill="#FFD1A8" /><path d="M70 30h180v24H70z" fill="#F5F0E8" /></>,
  // a photo being cropped
  <><rect x="70" y="30" width="180" height="120" rx="4" fill="#E8E1D4" /><path d="M70 150l55-46 35 28 40-34 50 52z" fill="#7C7367" /><path d="M100 44v-14M100 44H86M220 44h14M220 44V30M100 136v14M100 136H86M220 136h14M220 136v14" stroke="#F26B2E" strokeWidth="2.5" strokeLinecap="round" /><rect x="100" y="44" width="120" height="92" fill="none" stroke="#fff" strokeWidth="1.5" strokeDasharray="4 4" /></>,
  // a comic panel
  <><rect x="56" y="30" width="96" height="120" rx="8" fill="#fff" stroke={P.s} strokeWidth={P.w} /><rect x="168" y="30" width="96" height="120" rx="8" fill="#fff" stroke={P.s} strokeWidth={P.w} /><path d="M78 60h40l12 12v52H78z" fill="none" stroke={P.s} strokeWidth={P.w} /><path d="M192 66h44M192 80h44M192 94h30" stroke={P.s} strokeWidth={P.w} /><circle cx="232" cy="120" r="12" fill="none" stroke="#F26B2E" strokeWidth="2" /><path d="M226 120l5 5 8-9" stroke="#F26B2E" strokeWidth="2" fill="none" /></>,
  // JSON
  <><rect x="70" y="30" width="180" height="120" rx="6" fill="#14120F" /><text x="86" y="62" fontFamily="ui-monospace" fontSize="13" fill="#F5F0E8">{"{"}</text><text x="100" y="84" fontFamily="ui-monospace" fontSize="13" fill="#FFB27A">&quot;size&quot;</text><text x="160" y="84" fontFamily="ui-monospace" fontSize="13" fill="#F5F0E8">: 2.1,</text><text x="100" y="106" fontFamily="ui-monospace" fontSize="13" fill="#FFB27A">&quot;local&quot;</text><text x="166" y="106" fontFamily="ui-monospace" fontSize="13" fill="#F5F0E8">: true</text><text x="86" y="128" fontFamily="ui-monospace" fontSize="13" fill="#F5F0E8">{"}"}</text></>,
  // a waveform
  <><rect x="60" y="40" width="200" height="100" rx="8" fill="#fff" stroke={P.s} strokeWidth={P.w} />{Array.from({ length: 30 }).map((_, i) => { const h = 8 + Math.abs(Math.sin(i * 0.7) * 30 + Math.sin(i * 1.9) * 10); return <rect key={i} x={74 + i * 6} y={90 - h / 2} width="3" height={h} rx="1.5" fill={i === 17 ? "#F26B2E" : "#14120F"} />; })}</>,
];

export function TiltedShowcase() {
  const box = useRef<HTMLDivElement>(null);
  const [m, setM] = useState<M | null>(null);
  const [idx, setIdx] = useState<number[]>([]);
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      const small = width < 640;
      const next = measure(width, height, 40, 16 / 9, 6, (70 * Math.PI) / 180);
      if (small) next.columns = Math.min(next.columns, 7);
      setM((prev) => (prev && prev.columns === next.columns && Math.abs(prev.R - next.R) < 1 ? prev : next));
    });
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => el.toggleAttribute("data-paused", !e.isIntersecting));
    io.observe(el);
    return () => { ro.disconnect(); io.disconnect(); };
  }, []);
  useEffect(() => { if (m) setIdx(Array.from({ length: m.columns }, (_, i) => i % TILES.length)); }, [m]);
  const speed = 6;
  const turn = (a: number) => (m ? `translateZ(${m.R.toFixed(1)}px) rotateY(${a}deg) translateZ(-${m.R.toFixed(1)}px)` : "none");
  return (
    <div ref={box} className="tg" aria-hidden>
      {m && <style>{`@keyframes tg-move{from{transform:${turn(-m.sweep)}}to{transform:${turn(m.sweep)}}}`}</style>}
      <div className="tg-layer" style={m ? { perspective: `${(m.R * 1.6).toFixed(0)}px`, opacity: 1 } : undefined}>
        {m && idx.map((t, i) => (
          <div key={i} className="tg-col" style={{ width: m.q * (16 / 9), height: m.q, animationDuration: `${speed * m.columns}s`, animationDelay: `${-i * speed}s` }}
            onAnimationIteration={() => setIdx((a) => a.map((v, k) => (k === i ? (v + m.columns) % TILES.length : v)))}>
            <svg viewBox="0 0 320 180" className="tg-tile">{TILES[t]}</svg>
          </div>
        ))}
      </div>
    </div>
  );
}
