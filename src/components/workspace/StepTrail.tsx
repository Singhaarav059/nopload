"use client";

import { useSyncExternalStore } from "react";
import { ArrowLeft, Check, Lightbulb, X } from "lucide-react";
import { useI18n } from "../I18n";
import { deviceForm, subscribeDevice } from "@/lib/device";
import type { ToolMode } from "@/lib/tools";

// Where the visitor is in a tool: add files, set it up, download. The
// current step is announced to screen readers; done steps get a tick.
const STEPS = ["select", "work", "done"] as const;
const LABELS = ["ws.stepAdd", "ws.stepSet", "ws.stepGet"] as const;

// Tips can be switched off once, for every tool; the choice is kept on this
// device. Without storage they simply show.
const TIPS_KEY = "tips";
const tipListeners = new Set<() => void>();
const readTips = () => {
  try {
    return localStorage.getItem(TIPS_KEY) !== "off";
  } catch {
    return true;
  }
};
const setTips = (on: boolean) => {
  try {
    if (on) localStorage.removeItem(TIPS_KEY);
    else localStorage.setItem(TIPS_KEY, "off");
  } catch {
    /* storage blocked: the choice lasts for this page */
  }
  tipListeners.forEach((fn) => fn());
};
const subscribeTips = (fn: () => void) => {
  tipListeners.add(fn);
  return () => tipListeners.delete(fn);
};

// One line of help for the step on show, never more.
// `edit`: Edit PDF, which starts on Edit content.
// Phones get no tip for adding files (it's about dropping and pasting), nor the
// plain "check the options, press the button" one: the steps and the button say
// it, and a small screen is for the tool (Aarav 12-05).
function tipFor(view: string, mode: ToolMode, edit: boolean, phone: boolean) {
  // the drop zone already says files can be dropped; no tip on the first step
  if (view === "select") return null;
  if (view === "done") return phone ? null : "coach.done";
  if (view !== "work") return null;
  // Edit PDF says how it works in its own panel, and owns the screen while open
  if (edit) return null;
  if (phone && mode !== "pages" && mode !== "editor" && !edit) return null;
  return mode === "pages" ? "coach.workPages" : edit ? "coach.workEdit" : mode === "editor" ? "coach.workEditor" : "coach.work";
}

export function StepTrail({ view, mode, cat, edit = false, onBack }: { view: "select" | "work" | "busy" | "done"; mode: ToolMode; cat: string; edit?: boolean; onBack?: () => void }) {
  const { t } = useI18n();
  const tips = useSyncExternalStore(subscribeTips, readTips, () => true);
  const current = view === "busy" ? 1 : STEPS.indexOf(view);
  const phone = useSyncExternalStore(subscribeDevice, deviceForm, () => null) === "phone";
  const tip = tipFor(view, mode, edit, phone);
  // A tip phones never get is hidden by CSS from the first paint, so it doesn't vanish (and pull the page up) once the device is known.
  const noPhoneTip = tipFor(view, mode, edit, true) === null ? "max-sm:hidden " : "";
  return (
    <div data-cat={cat} className="steps-bar mx-auto mb-5 flex max-w-[1040px] flex-col items-center gap-x-4 gap-y-2 lg:flex-row lg:justify-center">
      {onBack && (view === "work" || view === "done") && (
        <button type="button" data-ws-back className="steps-back btn btn-quiet btn-sm self-start lg:me-auto" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden className="rtl:rotate-180" />{t("ws.back")}
        </button>
      )}
      <ol aria-label={t("ws.steps")} className="steps-tabs flex items-center justify-center gap-2 sm:gap-3">
        {LABELS.map((label, i) => {
          const state = i < current ? "done" : i === current ? "now" : "next";
          return (
            <li key={label} aria-current={state === "now" ? "step" : undefined} className="flex min-w-0 items-center gap-1.5 sm:gap-2">
              {i > 0 && (
                <span aria-hidden className="relative h-px w-4 overflow-hidden bg-line-strong sm:w-8">
                  <span className={`absolute inset-0 origin-left rounded-full bg-ink transition-transform duration-700 ease-(--ease-out) rtl:origin-right ${i <= current ? "scale-x-100" : "scale-x-0"}`} />
                </span>
              )}
              <span
                className={`flex h-8 min-w-0 items-center gap-2 transition-colors duration-300 ${
                  state === "now" ? "text-ink" : state === "done" ? "text-ink-2" : "text-muted"
                }`}
              >
                <span
                  className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[12px] font-semibold tabular-nums transition-[background-color,color,box-shadow] duration-300 ${
                    state === "now" ? "bg-ink text-bg" : state === "done" ? "bg-surface-2 text-ink" : "text-muted shadow-[inset_0_0_0_1px_var(--line-strong)]"
                  }`}
                >
                  {state === "done" ? <Check size={13} strokeWidth={3} aria-hidden /> : i + 1}
                </span>
                <span className={`truncate text-[13px] sm:text-[14px] ${state === "now" ? "font-semibold" : "font-medium"}`}>{t(label)}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {tip && tips && (
        <p key={tip} role="note" className={`${noPhoneTip}rise flex max-w-full items-center gap-2 rounded-xl bg-surface-2 py-1 pe-1 ps-3 text-start text-[13px] leading-snug text-ink-2 lg:min-h-11 lg:max-w-[460px]`}>
          <Lightbulb size={15} aria-hidden className="shrink-0 text-muted" />
          <span className="sr-only">{t("coach.label")}: </span>
          <span className="min-w-0 text-pretty">{t(tip)}</span>
          <button type="button" className="icon-btn h-7 w-7 shrink-0 text-muted" aria-label={t("coach.hide")} title={t("coach.hide")} onClick={() => setTips(false)}>
            <X size={14} />
          </button>
        </p>
      )}
      {tip && !tips && (
        <button type="button" className={`${noPhoneTip}inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] text-muted transition-colors hover:bg-surface-2 hover:text-ink`} onClick={() => setTips(true)}>
          <Lightbulb size={13} aria-hidden /> {t("coach.show")}
        </button>
      )}
    </div>
  );
}
