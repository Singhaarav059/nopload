"use client";

import Link from "next/link";
import { useI18n } from "@/components/I18n";
import { Sticker, MarkCircle, MarkArrow, Note } from "@/components/home2/Stickers";

// A missing page in the home system: the title with a marker circle, a lost PDF sticker, a note, the way back
// and three tools people usually came for, on the tray.
export default function NotFound() {
  const { t, href } = useI18n();
  const popular: [string, string][] = [["/merge-pdf", t("tool.merge.name")], ["/compress-pdf", t("tool.compress.name")], ["/pdf-to-word", t("tool.pdfToWord.name")]];
  return (
    <div className="nf2">
      <div className="nf2-copy">
        <p className="nf2-code">404</p>
        <h1 className="nf2-title"><span className="mk-wrap">{t("nf.title")}<MarkCircle /></span></h1>
        <p className="nf2-body">{t("nf.body")}</p>
        <p><Link href={href("/")} className="btn btn-primary btn-lg">{t("nf.home")}</Link></p>
      </div>
      <div className="nf2-art" aria-hidden>
        <Sticker k="pdf" size={150} rot={-14} className="nf2-stk-a" />
        <Sticker k="star" size={70} rot={18} className="nf2-stk-b" />
        <Note>this file wandered off</Note>
        <MarkArrow />
      </div>
      <ul className="nf2-tray">
        {popular.map(([to, name]) => <li key={to}><Link href={href(to)} className="home-goal">{name} →</Link></li>)}
      </ul>
    </div>
  );
}
