"use client";

import Link from "next/link";
import { useI18n } from "@/components/I18n";
import { Paper } from "@/components/tactile/Paper";

// A missing page (Tactile, 12-07): a note card on the desk with a page that
// slipped off the pile, the way home, and three tools people usually came for.
export default function NotFound() {
  const { t, href } = useI18n();
  const popular: [string, string][] = [["/merge-pdf", t("tool.merge.name")], ["/compress-pdf", t("tool.compress.name")], ["/pdf-to-word", t("tool.pdfToWord.name")]];
  return (
    <div className="tk-page tk-nf">
      <div className="tk-note-card tk-nf-card">
        <div className="tk-nf-art" aria-hidden>
          <Paper kind="stack" seed="nf-stack" fit={[110, 136]} className="tk-nf-stack" />
          <Paper kind="sheet" seed="nf-lost" fit={[84, 108]} className="tk-nf-lost" />
        </div>
        <div className="tk-nf-copy">
          <p className="tk-nf-code">404</p>
          <h1 className="tk-display tk-nf-title">{t("nf.title")}</h1>
          <p className="tk-nf-body">{t("nf.body")}</p>
          <p className="tk-hand tk-nf-note">{t("nf.note")}</p>
          <p className="mt-5"><Link href={href("/")} className="btn btn-primary btn-lg">{t("nf.home")}</Link></p>
          <ul className="tk-nf-tray">
            {popular.map(([to, name]) => <li key={to}><Link href={href(to)} className="tk-pair">{name} →</Link></li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}
