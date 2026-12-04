"use client";

import Link from "next/link";
import { useI18n } from "@/components/I18n";
import { Glyph } from "@/components/Glyph";
import { Arrow, Burst, Underline } from "@/components/Doodles";
import { BRAND } from "@/lib/palette";

// A missing page: a lost page drawn by hand, a pen arrow to the way home.
export default function NotFound() {
  const { t, href } = useI18n();
  return (
    <div className="nf">
      <div className="nf-art">
        <Glyph of={{ icon: { s: "page", m: "search" }, colour: BRAND, seed: "404" }} size={0} live className="nf-glyph" />
        <Burst className="nf-burst" />
      </div>
      <p className="hand nf-code">404</p>
      <h1 className="nf-title">{t("nf.title")}<Underline /></h1>
      <p className="nf-body">{t("nf.body")}</p>
      <div className="nf-go">
        <Arrow className="nf-arrow" />
        <Link href={href("/")} className="btn btn-primary btn-lg">{t("nf.home")}</Link>
      </div>
    </div>
  );
}
