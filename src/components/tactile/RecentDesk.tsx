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

  if (!list?.length) {
    return (
      <div className="tk-rc tk-rc-empty">
        <Paper kind="stack" seed="recent-empty" fit={[58, 72]} className="tk-rc-empty-art" />
        <p>{t("home.recentEmpty")}</p>
      </div>
    );
  }
  return (
    <>
      {list.slice(0, 3).map((r) => (
        <div key={r.id} className="tk-rc">
          <button type="button" className="tk-rc-open" onClick={() => void open(r)}>
            <span className="tk-rc-h"><i aria-hidden />{t("tool.view.name")}</span>
            <span className="tk-rc-file">{r.name}</span>
            <span className="tk-rc-body">
              <Paper kind="sheet" seed={r.id} fit={[34, 44]} />
              <span className="tk-rc-size">{size(r.size)}<br /><span>{t("recent.where", { n: r.page + 1, total: r.pages || "?" })}</span></span>
            </span>
            <span className="tk-rc-when">{ago(r.opened)}</span>
          </button>
          <button type="button" className="tk-rc-x" aria-label={t("recent.remove", { name: r.name })} onClick={() => void forget(r.id)}><X size={13} /></button>
        </div>
      ))}
      <button type="button" className="tk-rc-clear" onClick={() => void forgetAll()}>{t("recent.clear")}</button>
    </>
  );
}
