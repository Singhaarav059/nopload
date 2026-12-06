import type { ReactNode } from "react";

type Props = { eyebrow: string; line1: string; line2: string; lede: string; actions: ReactNode; tray: ReactNode };

// The home's first screen (after Mymodz' header, in AllKit's own objects): grid paper with a ruler, a pill
// eyebrow, a two-line serif headline set staggered with a small file sticker between the lines, one line,
// the actions, and the desk's real tray (the drop card) under them. File objects lie around the edges with
// handwritten captions; they are decoration (aria-hidden) and drop out on phones. No fades: this is the LCP.
export function DeskHero({ eyebrow, line1, line2, lede, actions, tray }: Props) {
  return (
    <section className="dh home-hero" aria-labelledby="dh-title">
      <div className="ruler dh-ruler" aria-hidden>{[0, 120, 240, 360, 480, 600, 720, 840, 960, 1080, 1200].map((n) => <span key={n} style={{ left: n }}>{n}</span>)}</div>
      <div className="dh-copy">
        <p className="eyebrow">{eyebrow}</p>
        <h1 id="dh-title" className="dh-title">
          <span className="dh-l1">{line1}</span>
          <span className="dh-l2"><span className="dh-sticker" aria-hidden><Sheet /></span>{line2}</span>
        </h1>
        <p className="dh-lede">{lede}</p>
        <div className="dh-acts">{actions}</div>
      </div>
      <div className="dh-tray">{tray}</div>
      <div className="dh-objects" aria-hidden>
        <figure className="dh-obj dh-polaroid"><Photo /><figcaption className="hand">my scans</figcaption></figure>
        <figure className="dh-obj dh-pdf"><Folded /><figcaption className="hand">the contract, signed</figcaption></figure>
        <figure className="dh-obj dh-receipt"><Receipt /><figcaption className="hand">18.4 MB → 2.1 MB</figcaption></figure>
        <span className="dh-obj dh-ruler-obj" />
        <span className="dh-obj dh-clip"><Clip /></span>
      </div>
    </section>
  );
}

const ink = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function Sheet() {
  return <svg viewBox="0 0 40 30"><rect x="1" y="1" width="38" height="28" rx="6" fill="var(--butter)" /><path d="M12 7h11l5 5v11H12z" fill="#fff" stroke="#1D1B17" strokeWidth="1.4" strokeLinejoin="round" /><path d="M23 7v5h5" fill="none" stroke="#1D1B17" strokeWidth="1.4" strokeLinejoin="round" /><path d="M15 16h9M15 19h6" stroke="#C4532F" strokeWidth="1.4" strokeLinecap="round" /></svg>;
}
function Photo() {
  return (
    <svg viewBox="0 0 120 140">
      <rect x="1" y="1" width="118" height="138" rx="3" fill="#FFFDF8" stroke="rgb(29 27 23 / .12)" />
      <rect x="10" y="10" width="100" height="96" fill="#BCD6EC" />
      <circle cx="84" cy="34" r="9" fill="#FFFDF8" />
      <path d="M10 106l30-34 22 22 16-14 32 26z" fill="#1D1B17" opacity=".82" />
    </svg>
  );
}
function Folded() {
  return (
    <svg viewBox="0 0 110 140">
      <path d="M6 4h70l28 28v100a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4z" fill="#FFFDF8" stroke="rgb(29 27 23 / .18)" />
      <path d="M76 4v24a4 4 0 0 0 4 4h24" fill="#EBE4D5" stroke="rgb(29 27 23 / .18)" />
      <g {...ink} stroke="#4D4840"><path d="M16 46h66M16 58h74M16 70h60M16 82h70" /></g>
      <path d="M18 112c8-10 14 6 22-4s12 8 20-2" {...ink} stroke="#C4532F" strokeWidth="2" />
      <path d="M16 122h60" stroke="rgb(29 27 23 / .3)" strokeDasharray="3 4" />
    </svg>
  );
}
function Receipt() {
  return (
    <svg viewBox="0 0 100 150">
      <path d="M4 2h92v140l-7.7-5-7.7 5-7.7-5-7.7 5-7.7-5-7.7 5-7.7-5-7.7 5-7.7-5-7.7 5-7.7-5L4 142z" fill="#FFFDF8" stroke="rgb(29 27 23 / .14)" />
      <text x="14" y="22" fontFamily="ui-monospace,monospace" fontSize="8" fill="#1D1B17">ALLKIT · COMPRESS</text>
      <g {...ink} stroke="#6F685D" strokeWidth="1.2"><path d="M14 36h56M14 48h40M14 60h60" /></g>
      <path d="M14 76h72" stroke="#1D1B17" strokeDasharray="2 3" />
      <text x="14" y="94" fontFamily="ui-monospace,monospace" fontSize="9" fill="#1D1B17">18.4 MB</text>
      <text x="14" y="110" fontFamily="ui-monospace,monospace" fontSize="12" fontWeight="700" fill="#C4532F">2.1 MB</text>
      <text x="14" y="126" fontFamily="ui-monospace,monospace" fontSize="7" fill="#6F685D">ON YOUR DEVICE</text>
    </svg>
  );
}
function Clip() {
  return <svg viewBox="0 0 30 70"><path d="M10 60V18a6 6 0 0 1 12 0v40a9 9 0 0 1-18 0V14A10 10 0 0 1 24 14" {...ink} stroke="#6F685D" strokeWidth="2.2" /></svg>;
}
