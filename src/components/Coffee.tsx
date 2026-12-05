"use client";

// "Buy me a coffee": a quiet support link in the footer, the sidebar and,
// once a tool has finished, a one-line note under the result that can be
// hidden for good. Always a plain link to the owner's Buy Me a Coffee page,
// opened in a new tab without a referrer: nothing of theirs loads here, and
// nothing of ours sits between the visitor and the payment.

import { useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { useI18n } from "./I18n";
import { BRAND, SUPPORT_URL } from "@/lib/brand";

const HIDDEN = "nopload:coffee-hidden";

/** a hand-drawn coffee cup, pen line over the orange print like the tool icons */
export function CoffeeCup({ size = 18, className = "" }: { size?: number; className?: string }) {
  return (
    <span aria-hidden className={`gl ${className}`} style={{ width: size, height: size, "--gl": "var(--brand)" } as React.CSSProperties}>
      <svg viewBox="0 0 48 48">
        <path className="gl-fill" d="M10.6 20.4c8.8-1 17.8-.8 26.4.2-.2 7.4-1.7 14.8-6 18.9-4.7 1.2-10.2 1.2-14.7 0-4.3-4.3-5.7-11.9-5.7-19.1z" />
        <path className="gl-ink" pathLength={1} d="M10.6 20.4c8.8-1 17.8-.8 26.4.2-.2 7.4-1.7 14.8-6 18.9-4.7 1.2-10.2 1.2-14.7 0-4.3-4.3-5.7-11.9-5.7-19.1zM36.8 24.2c4.7-1.4 7.6 1.8 5.5 5.3-1.4 2.3-4.1 3-6.8 2.7M8.4 43.6c10.4 1 21 1 31.4-.1" />
        <g className="gl-mod">
          <path className="gl-ink" pathLength={1} d="M18.4 15.6c-1.9-2.5 1.7-4.2-.2-7.1M24.6 15.2c-1.9-2.7 1.9-4.6 0-7.5M30.8 15.6c-1.7-2.3 1.5-4-.2-6.7" />
        </g>
      </svg>
    </span>
  );
}

/** the link itself; `where` names the place for tests (footer, sidebar, result) */
export function CoffeeLink({ where, className = "", children }: { where: string; className?: string; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" data-coffee={where} className={className}>
      {children}
      <span className="sr-only"> ({t("support.newTab")})</span>
    </a>
  );
}

// Whether the note was closed before, kept in this browser only. Other tabs
// follow through the storage event; this one through its own.
const CHANGED = "coffee-hidden";
const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  window.addEventListener(CHANGED, cb);
  return () => { window.removeEventListener("storage", cb); window.removeEventListener(CHANGED, cb); };
};
const wasHidden = () => { try { return localStorage.getItem(HIDDEN) === "1"; } catch { return false; } };

/** under a finished tool's result: one quiet line, hidden for good once closed */
export function CoffeeNudge() {
  const { t } = useI18n();
  // Not drawn on the server: the stored choice is only known in the browser.
  const hidden = useSyncExternalStore(subscribe, wasHidden, () => true);
  const [closed, setClosed] = useState(false);
  if (hidden || closed) return null;
  const hide = () => {
    setClosed(true);
    try { localStorage.setItem(HIDDEN, "1"); } catch { /* storage blocked: hidden on this page only */ }
    window.dispatchEvent(new Event(CHANGED));
  };
  return (
    <p data-coffee-nudge className="mx-auto mt-6 flex w-fit max-w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-[13px] text-muted">
      <span>{t("support.enjoying", { brand: BRAND.name })}</span>
      <CoffeeLink where="result" className="group inline-flex items-center gap-1 rounded-md font-medium pointer-coarse:min-h-11 text-ink-2 underline decoration-line underline-offset-4 transition-colors hover:text-ink hover:decoration-current">
        <CoffeeCup size={18} />
        {t("support.coffee")}
      </CoffeeLink>
      <button type="button" onClick={hide} data-coffee-hide aria-label={t("support.hide")} title={t("support.hide")} className="icon-btn ms-0.5 h-8 w-8 text-muted hover:text-ink">
        <X size={14} strokeWidth={2} aria-hidden />
      </button>
    </p>
  );
}
