"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { useI18n } from "../I18n";
import { forget, forgetAll, openRecent, recentFiles, subscribeLibrary, type Recent } from "@/lib/library";
import { handOffTo } from "@/lib/handoff";
import { toolById } from "@/lib/tools";
import { Paper } from "./Paper";

// "Recent on this device": the PDFs read lately (src/lib/library.ts) as paper
// cards on the desk, one tap from opening again. Before any, one note says
// what will gather here.
export function RecentDesk() {
  const { t, href, locale } = useI18n();
  const router = useRouter();
  const [list, setList] = useState<Recent[] | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    let live = true;
    const load = () => void recentFiles().then((l) => {
      if (!live) return;
      setList(l);
      setNow(Date.now());
    });
    load();
    const off = subscribeLibrary(load);
    return () => {
      live = false;
      off();
    };
  }, []);

  const open = async (r: Recent) => {
    const file = await openRecent(r.id);
    if (!file) return void forget(r.id);
    void handOffTo("view", [file]);
    router.push(href(`/${toolById("view").slug}`));
  };
  const when = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const ago = (ms: number) => {
    const m = Math.round((ms - now) / 60000);
    if (Math.abs(m) < 60) return when.format(m, "minute");
    const h = Math.round(m / 60);
    if (Math.abs(h) < 24) return when.format(h, "hour");
    return when.format(Math.round(h / 24), "day");
  };
  const size = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

  // The rail (Mechanisms, 12-08): the files hang from a ticket rail like orders in a kitchen, each slip
  // folded at its crease; pointing at or focusing one unfolds its lower half (the size and the page
  // you were on). On touch screens and with reduced motion the slips hang open (src/app/mech.css, .mc-rail).
  if (!list?.length) {
    return (
      <div className="mc-rail mc-rail-empty">
        <span className="mc-rail-bar" aria-hidden />
        <div className="mc-slip mc-slip-blank">
          <span className="mc-slip-top"><span className="mc-slip-note">{t("home.recentEmpty")}</span></span>
        </div>
      </div>
    );
  }
  return (
    <div className="mc-rail">
      <span className="mc-rail-bar" aria-hidden />
      <ul className="mc-slips">
        {list.slice(0, 3).map((r, i) => (
          <li key={r.id} className="mc-slip" style={{ "--i": i } as React.CSSProperties}>
            <button type="button" className="mc-slip-open" onClick={() => void open(r)}>
              <span className="mc-slip-top">
                <span className="mc-slip-h">{t("tool.view.name")}<span className="mc-slip-when">{ago(r.opened)}</span></span>
                <span className="mc-slip-file">{r.name}</span>
              </span>
              <span className="mc-slip-fold">
                <Paper kind="sheet" fit={[26, 34]} />
                <span className="mc-slip-size">{size(r.size)}<br /><span>{t("recent.where", { n: r.page + 1, total: r.pages || "?" })}</span></span>
              </span>
            </button>
            <button type="button" className="mc-slip-x" aria-label={t("recent.remove", { name: r.name })} onClick={() => void forget(r.id)}><X size={13} /></button>
          </li>
        ))}
      </ul>
      <button type="button" className="tk-rc-clear" onClick={() => void forgetAll()}>{t("recent.clear")}</button>
    </div>
  );
}
