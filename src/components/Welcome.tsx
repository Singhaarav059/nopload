"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { BrandMark } from "./Logo";
import { useI18n } from "./I18n";
import { haptic } from "@/lib/device";

const KEY = "nopload:welcomed";

// Whether to welcome: in the app, until Get started. Storage blocked: no
// welcome, rather than one at every start.
let dismissed = false;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
function due() {
  if (dismissed || !document.documentElement.dataset.app) return false;
  try {
    return localStorage.getItem(KEY) !== "1";
  } catch {
    return false;
  }
}
const done = () => {
  dismissed = true;
  listeners.forEach((fn) => fn());
};

// The app's first screen, once: what it is, in two stickers and a line of
// handwriting, over the mascot rising from the bottom, and Get started.
// Only in the installed app (data-app on <html>), never on the website.
export function Welcome() {
  const { t, locale } = useI18n();
  const show = useSyncExternalStore(subscribe, due, () => false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!show) return;
    document.documentElement.dataset.welcome = "";
    return () => {
      delete document.documentElement.dataset.welcome;
    };
  }, [show]);

  if (!show) return null;
  const start = () => {
    haptic();
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      // Shown again next time; nothing lost.
    }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
    setLeaving(true);
    setTimeout(done, 720);
  };

  return (
    <div role="dialog" aria-modal aria-labelledby="welcome-title" className="welcome" data-leaving={leaving || undefined}>
      <span className="welcome-lang">{locale === "zh-cn" ? "简" : locale === "zh-tw" ? "繁" : locale.toUpperCase()}</span>
      <span className="welcome-mark" aria-hidden><BrandMark size={56} /></span>
      <h1 id="welcome-title" className="welcome-title">
        <span>{t("welcome.line1")}</span>
        <span className="welcome-title-2">{t("welcome.line2")}</span>
      </h1>
      <p className="welcome-sub">{t("welcome.sub")}</p>
      <div aria-hidden className="welcome-stack"><i /><i /><i /></div>
      <button type="button" className="welcome-start" onClick={start} autoFocus>{t("welcome.start")}</button>
    </div>
  );
}
