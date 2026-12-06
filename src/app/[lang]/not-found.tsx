"use client";

import Link from "next/link";
import { useI18n } from "@/components/I18n";

// A missing page on the desk: a sheet slipping off the edge along a dashed trail, a pinned note with the way
// back and three tools people usually came for.
export default function NotFound() {
  const { t, href } = useI18n();
  const popular: [string, string][] = [["/merge-pdf", t("tool.merge.name")], ["/compress-pdf", t("tool.compress.name")], ["/pdf-to-word", t("tool.pdfToWord.name")]];
  return (
    <div className="nf nf-desk">
      <div className="ruler" aria-hidden>{[0, 120, 240, 360, 480, 600, 720, 840, 960].map((n) => <span key={n} style={{ left: n }}>{n}</span>)}</div>
      <div className="nf-desk-body">
        <div className="nf-desk-copy">
          <p className="eyebrow">404</p>
          <h1 className="nf-title">{t("nf.title")}</h1>
          <p className="nf-body">{t("nf.body")}</p>
          <p className="nf-go"><Link href={href("/")} className="btn btn-primary btn-lg">{t("nf.home")}</Link></p>
        </div>
        <svg className="nf-drift" viewBox="0 0 420 300" aria-hidden>
          <path d="M20 280 C 120 270, 170 200, 240 186 S 340 120, 360 60" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 8" strokeLinecap="round" opacity=".5" />
          <g className="nf-sheet">
            <path d="M318 8h46l20 20v66h-66z" fill="#FFFDF8" stroke="#1D1B17" strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M364 8v20h20" fill="none" stroke="#1D1B17" strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M328 42h40M328 54h46M328 66h30" stroke="#C4532F" strokeWidth="1.5" strokeLinecap="round" />
          </g>
        </svg>
      </div>
      <ul className="nf-notes">
        {popular.map(([to, name], i) => (
          <li key={to} className="note" data-c={["butter", "rose", "sky"][i]} style={{ "--tilt": `${[-2, 1.4, -0.8][i]}deg` } as React.CSSProperties}>
            <Link href={href(to)}>{name} →</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
