"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { ArrowRight } from "lucide-react";
import { useI18n } from "../I18n";
import { serverSnapshot, snapshot, subscribe } from "@/lib/egress";
import { humanSize } from "@/lib/pdf/common";

// A mechanical counter (Mechanisms, 12-08): one number wheel per digit, each turned to its digit with a
// spring (src/app/mech.css, .mc-odo). Keyed by place value from the right, so a wheel keeps turning as the
// number changes; unused leading places show a dimmed 0, as a tally counter does. The wheels are
// decoration for the eye; the number itself is in the text for screen readers.
function Wheels({ n, places = 3 }: { n: number; places?: number }) {
  const s = String(Math.max(0, Math.floor(n)));
  const digits = s.padStart(places, "0").split("");
  const lead = digits.length - s.length;
  return (
    <span className="mc-odo" aria-hidden>
      {digits.map((d, i) => (
        <span key={digits.length - i} className="mc-odo-d" data-lead={i < lead || undefined}>
          <span className="mc-odo-strip" style={{ "--d": d } as React.CSSProperties}>
            {"0123456789".split("").map((x) => <span key={x}>{x}</span>)}
          </span>
        </span>
      ))}
    </span>
  );
}

// The home's live demo: a real word counter, counted in this tab as you type, read off a row of
// tally counters under a sheet of paper. The same counts the Word Counter tool gives (words,
// characters, sentences, minutes to read at 230 words a minute); its full page is one click away.
export function LiveDemo({ href, title }: { href: string; title: string }) {
  const { t } = useI18n();
  const [text, setText] = useState(() => t("home.demoSample"));
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const chars = [...text].length;
  const sentences = text.trim() ? (text.match(/[.!?…。！？]+(?=\s|$)/g)?.length || 1) : 0;
  const minutes = Math.ceil(words / 230);
  const nf = new Intl.NumberFormat();
  const stats: [string, number, number][] = [[t("home.demoWords"), words, 3], [t("home.demoChars"), chars, 4], [t("home.demoSentences"), sentences, 2], [t("home.demoMinutes"), minutes, 2]];
  return (
    <section className="b-tile b-demo" data-ramp="gold" aria-labelledby="b-demo-h">
      <div className="b-tile-h">
        <h3 id="b-demo-h">{title}</h3>
        <Link href={href} className="b-link">{t("home.demoOpen")} <ArrowRight size={14} aria-hidden className="rtl:rotate-180" /></Link>
      </div>
      <label htmlFor="b-demo-t" className="sr-only">{title}</label>
      <textarea id="b-demo-t" className="b-demo-area mc-sheet" value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={4} />
      <div className="mc-counters">
        {stats.map(([label, n, places]) => (
          <p key={label} className="mc-counter">
            <Wheels n={n} places={places} />
            <span className="sr-only">{nf.format(n)} </span>
            <span className="mc-counter-l">{label}</span>
          </p>
        ))}
      </div>
    </section>
  );
}

// The needle's angle for a byte count: a log dial from 0 to 1 GB over half a turn, -90° (resting on
// the zero peg) to +90°.
const angleFor = (bytes: number) => -90 + 180 * Math.min(1, Math.log10(bytes + 1) / 9);
const TICKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

// Privacy proof: a network tap. A meter wired to this page's uploads, whose needle rests on its zero
// peg for as long as nothing has left the device, and a receipt printed under it with the same
// counts, made by the browser itself (src/lib/egress.ts), not by a claim.
export function PrivacyProof() {
  const { t, href } = useI18n();
  const e = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const [n, unit] = (e.sent === 0 ? "0 B" : humanSize(e.sent)).split(" ");
  const a = angleFor(e.sent);
  return (
    <section className="b-tile b-proof" data-ramp="teal" aria-labelledby="b-proof-h" data-privacy-proof data-sent={e.worker ? e.sent : undefined} data-offsite={e.offsite} data-blocked={e.blocked}>
      <div className="b-tile-h"><h3 id="b-proof-h">{t("home.cloudTitle")}</h3></div>
      <div className="mc-meter" data-zero={e.worker && e.sent === 0 || undefined}>
        <svg viewBox="0 0 200 108" aria-hidden className="mc-dial">
          <path d="M20 100 A80 80 0 0 1 180 100" className="mc-dial-arc" />
          {TICKS.map((i) => {
            const r = (Math.PI * (180 - i * 20)) / 180;
            const big = i % 3 === 0;
            return <line key={i} x1={100 + Math.cos(r) * (big ? 64 : 69)} y1={100 - Math.sin(r) * (big ? 64 : 69)} x2={100 + Math.cos(r) * 76} y2={100 - Math.sin(r) * 76} className={big ? "mc-tick mc-tick-b" : "mc-tick"} />;
          })}
          {[["0", 0], ["KB", 3], ["MB", 6], ["GB", 9]].map(([l, i]) => {
            const r = (Math.PI * (180 - (i as number) * 20)) / 180;
            return <text key={l} x={100 + Math.cos(r) * 88} y={103 - Math.sin(r) * 88} className="mc-dial-t">{l}</text>;
          })}
          {e.worker && <g className="mc-needle" style={{ "--a": `${a}deg` } as React.CSSProperties}>
            <path d="M98.6 100 L100 30 L101.4 100 Z" />
          </g>}
          <circle cx="100" cy="100" r="7" className="mc-hub" />
          <circle cx="100" cy="100" r="2" className="mc-hub-pin" />
        </svg>
        <p className="b-proof-n" aria-live="polite">{e.worker ? <><b>{n}</b><span>{unit}</span></> : <b aria-hidden>—</b>}</p>
        {e.worker && <p className="b-note mc-meter-note">{t("home.proofSent")}</p>}
      </div>
      <div className="mc-rcpt">
        <div><span>{t("home.proofOffsite")}</span><b>{e.offsite}</b></div>
        <div><span>{t("home.proofBlocked")}</span><b>{e.blocked}</b></div>
      </div>
      <p className="b-note mt-3">{t(e.worker ? "privacy.how" : "privacy.howPage")}</p>
      <Link href={`${href("/security")}#check`} className="b-link">{t("privacy.check")} <ArrowRight size={14} aria-hidden className="rtl:rotate-180" /></Link>
    </section>
  );
}
