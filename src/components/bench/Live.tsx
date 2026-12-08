"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { ArrowRight } from "lucide-react";
import { useI18n } from "../I18n";
import { serverSnapshot, snapshot, subscribe } from "@/lib/egress";
import { humanSize } from "@/lib/pdf/common";
import { HueStack } from "@/components/HueStack";

// The home's live demo: a real word counter, counted in this tab as you type.
// The same counts the Word Counter tool gives (words, characters, sentences,
// minutes to read at 230 words a minute); its full page is one click away.
export function LiveDemo({ href, title }: { href: string; title: string }) {
  const { t } = useI18n();
  const [text, setText] = useState(() => t("home.demoSample"));
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const chars = [...text].length;
  const sentences = text.trim() ? (text.match(/[.!?…。！？]+(?=\s|$)/g)?.length || 1) : 0;
  const minutes = Math.ceil(words / 230);
  const nf = new Intl.NumberFormat();
  const stats: [string, number][] = [[t("home.demoWords"), words], [t("home.demoChars"), chars], [t("home.demoSentences"), sentences], [t("home.demoMinutes"), minutes]];
  return (
    <section className="b-tile b-demo" data-ramp="gold" aria-labelledby="b-demo-h">
      <div className="b-tile-h">
        <h3 id="b-demo-h">{title}</h3>
        <Link href={href} className="b-link">{t("home.demoOpen")} <ArrowRight size={14} aria-hidden className="rtl:rotate-180" /></Link>
      </div>
      <label htmlFor="b-demo-t" className="sr-only">{title}</label>
      <textarea id="b-demo-t" className="b-demo-area" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={4} />
      <div className="b-stats" aria-live="polite">
        {stats.map(([label, n]) => <p key={label} className="b-stat"><b>{nf.format(n)}</b><span>{label}</span></p>)}
      </div>
    </section>
  );
}

// Privacy proof: what this page has sent off the device since it opened,
// counted by the browser itself (src/lib/egress.ts), not by a claim.
export function PrivacyProof() {
  const { t, href } = useI18n();
  const e = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const [n, unit] = (e.sent === 0 ? "0 B" : humanSize(e.sent)).split(" ");
  return (
    <section className="b-tile b-proof" data-ramp="teal" aria-labelledby="b-proof-h" data-privacy-proof data-sent={e.sent} data-offsite={e.offsite} data-blocked={e.blocked}>
      <HueStack />
      <div className="b-tile-h"><h3 id="b-proof-h">{t("home.cloudTitle")}</h3></div>
      <p className="b-proof-n" aria-live="polite"><b>{n}</b><span>{unit}</span></p>
      <p className="b-note">{t("home.proofSent")}</p>
      <div className="b-proof-rows">
        <div><span>{t("home.proofOffsite")}</span><b>{e.offsite}</b></div>
        <div><span>{t("home.proofBlocked")}</span><b>{e.blocked}</b></div>
      </div>
      <p className="b-note mt-3">{t(e.worker ? "privacy.how" : "privacy.howPage")}</p>
      <Link href={`${href("/security")}#check`} className="b-link">{t("privacy.check")} <ArrowRight size={14} aria-hidden className="rtl:rotate-180" /></Link>
    </section>
  );
}
