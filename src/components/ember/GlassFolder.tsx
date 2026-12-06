"use client";

import { useEffect, useRef } from "react";
import { FamilyIcon } from "./FamilyIcon";

type Props = { fam: string; href: string; title: string; meta: string; art: string; sheets: string[]; label: string };

const BACK = "M0 56A22 22 0 0 1 22 34L146 34C170 34 172 0 198 0L318 0A22 22 0 0 1 340 22L340 250A22 22 0 0 1 318 272L22 272A22 22 0 0 1 0 250Z";
const FRONT = "M0 22A22 22 0 0 1 22 0L118 0C144 0 146 32 172 32L318 32A22 22 0 0 1 340 54L340 176A22 22 0 0 1 318 198L22 198A22 22 0 0 1 0 176Z";
// a fixed jitter per sheet from its name, so the stack looks handled but never changes between renders
const jit = (s: string, k: number) => { let h = k * 977; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return ((h % 1000) / 1000); };

// A frosted-glass folder (after kedhareswer's Glassmorphism Folder Cards, 21st.dev): marble back, file sheets in
// the pocket, a blurred front pocket that tips open on hover and a pointer tilt. CSS does the motion
// (bench.css .gf-*); this only feeds the pointer and marks the entrance.
export function GlassFolder({ fam, href, title, meta, art, sheets, label }: Props) {
  const el = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { node.setAttribute("data-entered", ""); io.disconnect(); } }, { threshold: 0.25 });
    io.observe(node);
    if (!matchMedia("(pointer: fine) and (prefers-reduced-motion: no-preference)").matches) return () => io.disconnect();
    let raf = 0;
    const move = (ev: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = node.getBoundingClientRect();
        node.style.setProperty("--gf-px", (((ev.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
        node.style.setProperty("--gf-py", (((ev.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
      });
    };
    const leave = () => { cancelAnimationFrame(raf); node.style.setProperty("--gf-px", "0"); node.style.setProperty("--gf-py", "0"); };
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerleave", leave);
    return () => { io.disconnect(); node.removeEventListener("pointermove", move); node.removeEventListener("pointerleave", leave); cancelAnimationFrame(raf); };
  }, []);
  return (
    <a ref={el} href={href} className="gf-root" aria-label={label}>
      <span className="gf-stage">
        <span className="gf-tilt">
          <span className="gf-shadow" />
          <span className="gf-back" style={{ clipPath: `path('${BACK}')` }}>
            <img className="gf-art" src={`/world/folder-${art}.webp`} alt="" width={364} height={296} loading="lazy" decoding="async" />
            <span className="gf-back-sheen" />
          </span>
          <svg className="gf-rim gf-back-rim" width="340" height="272" viewBox="0 0 340 272" aria-hidden><path d={BACK} /></svg>
          <span className="gf-files">
            {sheets.slice(0, 3).map((s, i, a) => (
              <span key={s} className="gf-sheet" style={{ "--gf-slot": a.length > 1 ? (i / (a.length - 1)) * 2 - 1 : 0, "--gf-depth": a.length - 1 - i, "--gf-jx": `${(jit(s, 1) - 0.5) * 10}px`, "--gf-jr": `${(jit(s, 2) - 0.5) * 3.2}deg` } as React.CSSProperties}>
                <span className="gf-sheet-name">{s}</span>
                <span className="gf-sheet-lines" />
              </span>
            ))}
          </span>
          <span className="gf-front" style={{ clipPath: `path('${FRONT}')` }}>
            <span className="gf-tint" />
            <span className="gf-spec" />
            <svg className="gf-rim gf-front-rim" width="340" height="198" viewBox="0 0 340 198" aria-hidden>
              <defs><linearGradient id="gf-rim-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".95" /><stop offset=".35" stopColor="#fff" stopOpacity=".35" /><stop offset="1" stopColor="#fff" stopOpacity=".12" /></linearGradient></defs>
              <path d={FRONT} stroke="url(#gf-rim-g)" />
            </svg>
            <span className="gf-label"><FamilyIcon id={fam} size={30} className="gf-icon" /><span className="gf-title">{title}</span><span className="gf-meta">{meta}</span></span>
          </span>
          <span className="gf-key" aria-hidden>
            <svg viewBox="0 0 24 24" width="22" height="22"><path d="M7 17L17 7M9 7h8v8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
        </span>
      </span>
    </a>
  );
}
