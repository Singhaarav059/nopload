"use client";

import Link from "next/link";
import { useI18n } from "@/components/I18n";
import { Sheet } from "@/components/comic/ink";
import { GlassMark } from "@/components/ember/GlassMark";

// A missing page: the ember light, and a line-art sheet drifting away along a dashed trail.
export default function NotFound() {
  const { t, href } = useI18n();
  const popular: [string, string][] = [["/merge-pdf", t("tool.merge.name")], ["/compress-pdf", t("tool.compress.name")], ["/pdf-to-word", t("tool.pdfToWord.name")]];
  return (
    <div className="nf ember-bg nf-ember">
      <svg className="nf-drift" viewBox="0 0 640 360" aria-hidden>
        <path d="M20 330 C 160 300, 220 220, 330 210 S 500 150, 560 90" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 9" strokeLinecap="round" opacity=".55" />
        <g className="nf-sheet"><g transform="translate(470 10) scale(.42)"><Sheet r={12} /></g></g>
      </svg>
      <GlassMark size={64} once="allkit-reveal-404" />
      <p className="nf-code">404</p>
      <h1 className="nf-title">{t("nf.title")}</h1>
      <p className="nf-body">{t("nf.body")}</p>
      <div className="nf-go">
        <Link href={href("/")} className="btn btn-primary btn-lg">{t("nf.home")}</Link>
        {popular.map(([to, name]) => <Link key={to} href={href(to)} className="btn btn-ink btn-lg">{name}</Link>)}
      </div>
    </div>
  );
}
