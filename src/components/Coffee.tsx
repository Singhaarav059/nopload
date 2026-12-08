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

/** a coffee mug: cream china with a navy rim line, dark coffee and rising steam (steam moves only on hover, never under reduced motion) */
export function CoffeeCup({ size = 18, className = "" }: { size?: number; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} className={`coffee-cup ${className}`}>
      <g className="coffee-steam" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" opacity=".7">
        <path d="M9 2.5c-1 1.1 1 2-.1 3.2" />
        <path d="M12.5 2c-1 1.1 1 2-.1 3.2" />
      </g>
      <path d="M17.6 10.2h1.1a2.6 2.6 0 0 1 0 5.2h-1.6" fill="none" stroke="#1F2B4D" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M4.2 8.6h13.6v6.2a5.6 5.6 0 0 1-5.6 5.6H9.8a5.6 5.6 0 0 1-5.6-5.6z" fill="#FFF8EC" stroke="#1F2B4D" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M5.1 9.5h11.8v1.3H5.1z" fill="#6A2E14" />
      <path d="M6.3 12.2v2.6a3.4 3.4 0 0 0 2.4 3.3" fill="none" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" opacity=".9" />
      <path d="M3 21.6h17" stroke="#1F2B4D" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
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
