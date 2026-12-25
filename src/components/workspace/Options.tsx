"use client";

import { Glide } from "../Glide";
import { colorKey } from "@/lib/colors";
import { useId, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Eye, EyeOff, FileType, ImagePlus, Sparkles, X } from "lucide-react";
import { passwordStrength, suggestPassword } from "@/lib/pdf/password";
import { useI18n } from "../I18n";
import { optionVisible, type OptionDef } from "@/lib/tools";
import { LangPicker } from "./LangPicker";
import { LOCALES } from "@/lib/i18n/locales";

// `notes`: a line of text under an option, by its key.
export function Options({
  defs, values, onChange, restore = false, notes,
}: { defs: OptionDef[]; values: Record<string, unknown>; onChange: (key: string, value: unknown) => void; restore?: boolean; notes?: Record<string, string> }) {
  const { t, tOr } = useI18n();
  const uid = useId();
  // Selects whose Custom… was picked: the field stays while a value is typed,
  // even one that passes a choice on the way ("4" on the way to "48").
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const visible = defs.filter((d) => optionVisible(d, values, defs));
  if (!visible.length) return null;

  return (
    <div className="space-y-5">
      {visible.map((d) => {
        const id = `${uid}-${d.key}`;
        const label = t(`opt.${d.key}`);
        const note = notes?.[d.key] ?? (d.type === "number" && d.noteKey ? t(d.noteKey) : undefined);
        // A short choice list shows as radio buttons, named by the label above them.
        // Compress's levels and the blank-page levels keep their descriptions with a fourth (custom) choice.
        const asGroup = d.type === "select" && !d.custom && (d.choices.length <= 3 || (d.choices.length === 4 && ["level", "blankLevel"].includes(d.key))) &&
          d.choices.every((c) => (t(`choice.${d.key}.${c}`)).length < 60) &&
          !["dpi", "pdfaDpi", "redactDpi", "rotation", "screenWidth"].includes(d.key);
        const value = values[d.key];
        // A select's own value, typed in when none of its choices fits (a margin in mm, 6 pages a sheet).
        const own = d.type === "select" && d.custom && (picked[d.key] || !d.choices.includes(String(value))) ? d.custom : undefined;
        if (d.type === "toggle") {
          return (
            <label key={d.key} htmlFor={id} className="flex cursor-pointer items-center justify-between gap-4">
              <span className="text-[14px] text-ink-2">{label}</span>
              <span className="relative inline-flex shrink-0">
                <input id={id} type="checkbox" className="peer sr-only" checked={Boolean(value)} onChange={(e) => onChange(d.key, e.target.checked)} />
                <span className="h-6 w-11 rounded-full bg-line-strong transition-colors peer-checked:bg-brand peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus)]" />
                <span className="absolute start-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.2)] transition-[transform,background-color] duration-200 peer-checked:translate-x-5 peer-checked:bg-brand-ink rtl:peer-checked:-translate-x-5" />
              </span>
            </label>
          );
        }
        return (
          <div key={d.key}>
            {d.type === "range" ? (
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label id={`${id}-label`} htmlFor={id} className="text-[13px] font-medium text-ink-2">
                  {label}
                </label>
                {/* The slider covers the usual values; any value from typedMin to typedMax can be typed here. */}
                <span className="flex items-center gap-1 text-[13px] text-muted">
                  <NumberField className="h-8 w-[5.5rem] py-0 text-end" label={label} value={Number(value)} min={d.typedMin ?? d.min} max={d.typedMax ?? d.max}
                    step={d.step ?? 1} onChange={(v) => onChange(d.key, v)} />
                  {d.unit?.trim()}
                </span>
              </div>
            ) : (
              // Every other option keeps its label right before its control (tests and assistive tech find the control from it).
              <label id={`${id}-label`} htmlFor={asGroup || d.type === "position" ? undefined : id} className="mb-1.5 flex items-baseline justify-between text-[13px] font-medium text-ink-2">
                {label}
              </label>
            )}
            {d.type === "select" && (
              asGroup ? (
                <div role="radiogroup" aria-labelledby={`${id}-label`} className="m-glide-host grid gap-1.5" onKeyDown={(e) => radioKeys(e, d.choices, String(value), (c) => onChange(d.key, c))}>
                  <Glide className="m-glide-card" />
                  {d.choices.map((c, i) => {
                    const on = value === c;
                    // "Title: description". Chinese and Japanese strings use the fullwidth colon.
                    const full = tOr(`choice.${d.key}.${c}`, c);
                    const cut = full.search(/[:：]/);
                    const title = cut < 0 ? full : full.slice(0, cut);
                    const desc = cut < 0 ? "" : full.slice(cut + 1).trim();
                    return (
                      <button
                        key={c}
                        role="radio"
                        aria-checked={on}
                        data-choice={c}
                        tabIndex={on || (i === 0 && !d.choices.includes(String(value))) ? 0 : -1}
                        onClick={() => onChange(d.key, c)}
                        className={`min-h-11 rounded-lg border px-3 py-2.5 text-start text-[14px] transition-colors ${on ? "border-transparent" : "border-line hover:border-line-strong"}`}
                      >
                        <span className={on ? "font-medium text-ink" : "text-ink-2"}>{title}</span>
                        {/* On the tinted card, muted grey falls short of 4.5:1. */}
                        {desc && <span className={`block text-[13px] ${on ? "text-ink-2" : "text-muted"}`}>{desc}</span>}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <>
                  <select id={id} className="field" value={own ? CUSTOM : String(value)}
                    onChange={(e) => {
                      const mine = e.target.value === CUSTOM;
                      setPicked((p) => ({ ...p, [d.key]: mine }));
                      onChange(d.key, mine && d.custom ? d.custom.default : e.target.value);
                    }}>
                    {d.choices.map((c) => (
                      <option key={c} value={c}>
                        {d.key === "summaryLang" && c !== "same" ? LOCALES.find((l) => l.code === c)?.name ?? c : d.key === "rotation" || d.key === "angle" ? `${c}°` : tOr(`choice.${d.key}.${c}`, c)}
                      </option>
                    ))}
                    {d.custom && <option value={CUSTOM}>{t("opt.customValue")}</option>}
                  </select>
                  {own && (
                    <div className="mt-2">
                      <NumberField label={`${label} (${t("opt.customValue")})`} value={Number(value)} min={own.min} max={own.max} step={own.step ?? 1} unit={own.unit}
                        onChange={(v) => onChange(d.key, String(v))} />
                    </div>
                  )}
                </>
              )
            )}
            {d.type === "multi" && (
              <LangPicker id={id} choices={d.choices} max={d.max} value={String(value ?? d.default)} fallback={d.default} restore={restore} onChange={(v) => onChange(d.key, v)}
                accurate={visible.some((e) => e.key === "ocrEngine") && values.ocrEngine === "accurate"} />
            )}
            {d.type === "password" && d.strength && (
              <PasswordOption id={id} value={String(value ?? "")} onChange={(v, suggested) => {
                onChange(d.key, v);
                if (suggested && d.confirm) onChange(d.confirm, v);
              }} />
            )}
            {d.type === "text" && d.lines && (
              <textarea
                id={id}
                className="field font-mono text-[13px]"
                rows={d.lines}
                value={String(value ?? "")}
                placeholder={d.placeholder}
                aria-describedby={note ? `${id}-note` : undefined}
                spellCheck={false}
                onChange={(e) => onChange(d.key, e.target.value)}
              />
            )}
            {d.type === "text" && !d.lines && (
              <input
                id={id}
                type="text"
                className="field"
                value={String(value ?? "")}
                placeholder={d.placeholder}
                aria-describedby={note ? `${id}-note` : undefined}
                autoComplete="off"
                onChange={(e) => onChange(d.key, e.target.value)}
              />
            )}
            {d.type === "password" && !d.strength && (
              <SecretInput id={id} value={String(value ?? "")} describedBy={note ? `${id}-note` : undefined}
                onChange={(v) => onChange(d.key, v)} />
            )}
            {d.type === "number" && (
              <NumberField id={id} value={Number(value)} min={d.min} max={d.max} step={d.step ?? 1}
                describedBy={note ? `${id}-note` : undefined} onChange={(v) => onChange(d.key, v)} />
            )}
            {d.type === "range" && (
              <input
                id={id}
                type="range"
                className="w-full accent-[var(--brand)]"
                min={d.min}
                max={d.max}
                step={d.step ?? 1}
                value={Number(value)}
                onChange={(e) => onChange(d.key, Number(e.target.value))}
              />
            )}
            {d.type === "color" && (
              <div className="flex flex-wrap items-center gap-2 max-sm:gap-0">
                {["#1f2937", "#d33f6a", "#2f6fed", "#12a37f", "#e2662b", "#7b4fe0"].map((c) => (
                  <button
                    key={c}
                    aria-label={t(colorKey(c))}
                    aria-pressed={value === c}
                    onClick={() => onChange(d.key, c)}
                    className="group grid h-8 w-8 place-items-center rounded-full max-sm:h-11 max-sm:w-11"
                  >
                    <span className="h-8 w-8 rounded-full ring-offset-2 ring-offset-[var(--surface)] group-aria-pressed:ring-2 group-aria-pressed:ring-[var(--ink)]" style={{ background: c }} />
                  </button>
                ))}
                <input id={id} type="color" value={String(value)} onChange={(e) => onChange(d.key, e.target.value)} className="h-8 w-10 cursor-pointer rounded-md border border-line bg-transparent" />
              </div>
            )}
            {d.type === "position" && (
              <div className={`grid w-[156px] gap-1.5 ${d.grid === 9 ? "grid-cols-3" : "grid-cols-3"}`} role="radiogroup" aria-labelledby={`${id}-label`}
                onKeyDown={(e) => radioKeys(e, positions(d.grid), String(value), (p) => onChange(d.key, p))}>
                {positions(d.grid).map((p, i) => (
                  <button
                    key={p}
                    role="radio"
                    aria-checked={value === p}
                    tabIndex={value === p ? 0 : -1}
                    aria-label={t(`pos.${p}`)}
                    title={t(`pos.${p}`)}
                    onClick={() => onChange(d.key, p)}
                    className={`grid h-11 place-items-center rounded-lg border transition-colors ${value === p ? "border-brand bg-[color-mix(in_oklab,var(--brand)_12%,var(--surface))]" : "border-line hover:border-line-strong"} ${d.grid === 6 && i === 3 ? "mt-6" : ""} ${d.grid === 6 && i > 3 ? "mt-6" : ""}`}
                  >
                    <span className={`h-2 w-2 rounded-full ${value === p ? "bg-brand" : "bg-line-strong"}`} />
                  </button>
                ))}
              </div>
            )}
            {d.type === "image" && <FileOption accept="image/*" label={t("opt.markImage")} icon={<ImagePlus size={16} />} value={value as File | undefined} onChange={(f) => onChange(d.key, f)} />}
            {d.type === "font" && <FileOption accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" label={t("opt.fontFileChoose")} icon={<FileType size={16} />} value={value as File | undefined} onChange={(f) => onChange(d.key, f)} />}
            {note && <p id={`${id}-note`} className="mt-1.5 text-[13px] text-muted">{note}</p>}
          </div>
        );
      })}
    </div>
  );
}

// The select value that stands for "type your own" (never a real choice).
const CUSTOM = "__custom__";

// A number typed freely: each keystroke that makes a number in [min, max]
// counts at once; anything else is brought into range when the field is left,
// so typing "1" on the way to "12" in a field that starts at 10 isn't undone.
function NumberField({ id, label, value, min, max, step, unit, describedBy, className = "", onChange }: {
  id?: string; label?: string; value: number; min: number; max: number; step: number; unit?: string; describedBy?: string; className?: string;
  onChange: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const inRange = (n: number) => Number.isFinite(n) && n >= min && n <= max;
  return (
    <span className="relative block">
      <input
        id={id}
        type="number"
        inputMode={Number.isInteger(step) ? "numeric" : "decimal"}
        className={`field tabular ${unit ? "pe-12" : ""} ${className}`}
        min={min}
        max={max}
        step={step}
        aria-label={label}
        aria-describedby={describedBy}
        value={draft ?? (Number.isFinite(value) ? String(value) : "")}
        onChange={(e) => {
          const text = e.target.value;
          setDraft(text);
          if (text.trim() !== "" && inRange(Number(text))) onChange(Number(text));
        }}
        onBlur={() => {
          if (draft === null) return;
          const n = Number(draft);
          onChange(draft.trim() === "" || !Number.isFinite(n) ? (inRange(value) ? value : min) : Math.min(max, Math.max(min, n)));
          setDraft(null);
        }}
      />
      {unit && <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">{unit}</span>}
    </span>
  );
}

// A file the option needs (a watermark image, a font), read in the browser only.
function FileOption({ accept, label, icon, value, onChange }: { accept: string; label: string; icon: ReactNode; value?: File; onChange: (f: File | undefined) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2">
      <input ref={ref} type="file" accept={accept} hidden aria-label={label} onChange={(e) => { if (e.target.files?.[0]) onChange(e.target.files[0]); e.target.value = ""; }} />
      <button className="btn btn-quiet btn-sm min-w-0 flex-1" onClick={() => ref.current?.click()}>
        {icon}
        <span className="truncate">{value ? value.name : label}</span>
      </button>
      {value && (
        <button className="icon-btn" aria-label={t("ws.remove")} onClick={() => onChange(undefined)}>
          <X size={16} />
        </button>
      )}
    </div>
  );
}

// Any password field: typed hidden, with an eye to show what was typed.
function SecretInput({ id, value, onChange, describedBy, shown: forced }: { id: string; value: string; onChange: (v: string) => void; describedBy?: string; shown?: boolean }) {
  const { t } = useI18n();
  const [own, setShown] = useState(false);
  const shown = own || !!forced;
  return (
    <div className="relative">
      <input
        id={id}
        type={shown ? "text" : "password"}
        className="field pe-11"
        value={value}
        autoComplete="new-password"
        spellCheck={false}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
      />
      <button
        type="button"
        // The crossed-out eye already says it's shown: no filled "pressed" disc.
        className="icon-btn absolute end-1 top-1/2 -translate-y-1/2 aria-pressed:bg-transparent aria-pressed:text-ink"
        aria-label={shown ? t("pw.hide") : t("pw.show")}
        aria-pressed={shown}
        data-show-password
        onClick={() => setShown(!shown)}
      >
        {shown ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  );
}

// A new password: shown or hidden, rated as it's typed, or suggested (and
// then shown, with a button to copy it).
function PasswordOption({ id, value, onChange }: { id: string; value: string; onChange: (v: string, suggested: boolean) => void }) {
  const { t } = useI18n();
  const [suggested, setSuggested] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const level = passwordStrength(value);
  return (
    <div>
      <SecretInput id={id} value={value} describedBy={`${id}-strength`} shown={suggested !== null && suggested === value}
        onChange={(v) => {
          setSuggested(null);
          setCopied(false);
          onChange(v, false);
        }} />
      <div id={`${id}-strength`} className="mt-2 flex h-4 items-center gap-2" aria-live="polite">
        <span className="flex w-24 shrink-0 gap-1" aria-hidden="true">
          {[1, 2, 3, 4].map((n) => (
            <span key={n} className={`h-1 flex-1 rounded-full ${n <= level ? (level <= 1 ? "bg-danger" : level === 2 ? "bg-accent" : "bg-success") : "bg-line-strong"}`} />
          ))}
        </span>
        {value && <span className="text-[12px] text-muted">{t("pw.strength", { level: t(`pw.level.${level}`) })}</span>}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={() => {
            const pw = suggestPassword();
            setSuggested(pw);
            setCopied(false);
            onChange(pw, true);
          }}
        >
          <Sparkles size={14} /> {t("pw.suggest")}
        </button>
        {suggested && suggested === value && (
          <button
            type="button"
            className="btn btn-quiet btn-sm"
            data-copy-password={copied ? "done" : ""}
            onClick={() => navigator.clipboard?.writeText(value).then(() => setCopied(true), () => {})}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />} {t(copied ? "res.copied" : "res.copy")}
          </button>
        )}
      </div>
      {suggested && suggested === value && <p className="mt-2 text-[13px] text-muted">{t("pw.suggested")}</p>}
    </div>
  );
}

const positions = (grid?: number) => grid === 9
  ? ["top-left", "top-center", "top-right", "middle-left", "middle-center", "middle-right", "bottom-left", "bottom-center", "bottom-right"]
  : ["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"];

// Arrow keys move the choice within a radio group, and focus with it (one tab
// stop per group, as WAI-ARIA's radio group pattern has it). Right and Down
// go to the next choice, Left and Up to the previous; Home and End to the ends.
function radioKeys(e: React.KeyboardEvent<HTMLElement>, choices: string[], value: string, set: (c: string) => void) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  const at = Math.max(0, choices.indexOf(value));
  const next = e.key === "Home" ? 0 : e.key === "End" ? choices.length - 1 : step ? (at + step + choices.length) % choices.length : -1;
  if (next < 0) return;
  e.preventDefault();
  set(choices[next]);
  (e.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")[next])?.focus();
}
