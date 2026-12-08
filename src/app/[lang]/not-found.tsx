"use client";

import Link from "next/link";
import { useI18n } from "@/components/I18n";

// A missing page (premium pass, 12-08): a paper card on the desk. On its left a
// small scene drawn in CSS: a neat stack at the desk's edge and one sheet
// sliding off it, lit from above with real shadows. Then the way home and three
// tools people usually came for.
export default function NotFound() {
  const { t, href } = useI18n();
  const popular: [string, string][] = [["/merge-pdf", t("tool.merge.name")], ["/compress-pdf", t("tool.compress.name")], ["/pdf-to-word", t("tool.pdfToWord.name")]];
  return (
    <div className="tk-page tk-nf">
      <div className="tk-paper tk-nf-card">
        <div className="nf-scene" aria-hidden>
          <span className="nf-desk" />
          <span className="nf-stack"><i /><i /><i /></span>
          <span className="nf-slip"><i /></span>
        </div>
        <div className="tk-nf-copy">
          <p className="tk-nf-code">404</p>
          <h1 className="tk-display tk-nf-title">{t("nf.title")}</h1>
          <p className="tk-nf-body">{t("nf.body")}</p>
          <p className="mt-6"><Link href={href("/")} className="btn btn-primary btn-lg">{t("nf.home")}</Link></p>
          <ul className="tk-nf-tray">
            {popular.map(([to, name]) => <li key={to}><Link href={href(to)} className="tk-pair">{name} →</Link></li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}
