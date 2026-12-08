"use client";

import Link from "next/link";
import { useI18n } from "@/components/I18n";

// A missing page (Bench, 12-08): one solid card. On its left the home page's
// folder with nothing filed in it (no sheets, a neutral tab). Then the way home
// and three tools people usually came for.
export default function NotFound() {
  const { t, href } = useI18n();
  const popular: [string, string][] = [["/merge-pdf", t("tool.merge.name")], ["/compress-pdf", t("tool.compress.name")], ["/pdf-to-word", t("tool.pdfToWord.name")]];
  return (
    <div className="tk-page tk-nf" data-ramp="steel">
      <div className="tk-paper tk-nf-card">
        <div className="nf-scene" aria-hidden>
          <span className="tk-fd" style={{ "--c": "var(--b-line-2)" } as React.CSSProperties}>
            <span className="tk-fd-bk" />
            <span className="tk-fd-fr" />
          </span>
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
