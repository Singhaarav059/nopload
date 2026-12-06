"use client";

// Small fields for the image editor's panels: a number with a slider, a choice, colours,
// a switch, buttons in a row, and a titled group.
import { useState } from "react";
import { useKitT } from "../../words";

export const SWATCHES = ["#e11d48", "#f97316", "#facc15", "#16a34a", "#2563eb", "#7c3aed", "#111111", "#ffffff"];

export function Num({ label, value, min, max, step = 1, unit, set }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; set: (v: number) => void }) {
  const t = useKitT();
  const [draft, setDraft] = useState<string | null>(null);
  const shown = Math.round(value / step) * step;
  return (
    <div className="ied-num grid gap-1 text-[12.5px] font-medium text-muted">
      <span className="flex items-center justify-between gap-2">
        <span className="truncate">{label}</span>
        <span className="flex items-center gap-1">
          <input type="number" aria-label={t("{label} value", { label })} className="field ied-mini h-7 w-[4.25rem] px-2 py-0 text-end tabular" min={min} step={step} value={draft ?? String(step < 1 ? +shown.toFixed(2) : shown)}
            onChange={(e) => { const v = e.target.value; setDraft(v); if (v.trim() !== "" && Number.isFinite(+v) && +v >= min) set(+v); }}
            onBlur={() => { if (draft !== null) { const n = +draft; if (draft.trim() === "" || !Number.isFinite(n) || n < min) set(min); setDraft(null); } }} />
          {unit && <span className="w-3 text-[12px]">{unit}</span>}
        </span>
      </span>
      <input type="range" aria-label={label} min={min} max={Math.max(max, value)} step={step} value={value} onChange={(e) => set(+e.target.value)} />
    </div>
  );
}

// A number that changes the whole picture: nothing happens while it is being dragged or typed;
// it applies when the slider is let go, on Enter or with Apply, then goes back to `neutral`.
export function ApplyNum({ label, neutral, min, max, step = 1, unit, apply, applyLabel }: { label: string; neutral: number; min: number; max: number; step?: number; unit?: string; apply: (v: number) => void; applyLabel?: string }) {
  const t = useKitT();
  const [v, setV] = useState(neutral);
  const [draft, setDraft] = useState<string | null>(null);
  const go = (n = v) => { const x = Math.max(min, Math.min(max, n)); setV(neutral); setDraft(null); if (x !== neutral) apply(x); };
  return (
    <div className="ied-num grid gap-1 text-[12.5px] font-medium text-muted">
      <span className="flex items-center justify-between gap-2">
        <span className="truncate">{label}</span>
        <span className="flex items-center gap-1">
          <input type="number" aria-label={t("{label} value", { label })} className="field ied-mini h-7 w-[4.25rem] px-2 py-0 text-end tabular" min={min} max={max} step={step} value={draft ?? String(v)}
            onChange={(e) => { setDraft(e.target.value); if (Number.isFinite(+e.target.value) && e.target.value.trim() !== "") setV(+e.target.value); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); go(); } }} />
          {unit && <span className="w-3 text-[12px]">{unit}</span>}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <input type="range" aria-label={label} className="min-w-0 flex-1" min={min} max={max} step={step} value={v} onChange={(e) => { setV(+e.target.value); setDraft(null); }}
          onPointerUp={(e) => go(+e.currentTarget.value)} onKeyUp={(e) => { if (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End" || e.key.startsWith("Page")) go(+e.currentTarget.value); }} />
        <button type="button" className="ied-mini-btn" disabled={v === neutral} onClick={() => go()}>{applyLabel ?? t("Apply")}</button>
      </span>
    </div>
  );
}

export function Choice<T extends string>({ label, value, set, options }: { label: string; value: T; set: (v: T) => void; options: [string, string][] }) {
  return <label className="grid gap-1 text-[12.5px] font-medium text-muted">{label}<select className="field ied-mini h-9 text-[13.5px]" value={value} onChange={(e) => set(e.target.value as T)}>{options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>;
}

// A row of buttons, one pressed (a segmented control).
export function Segs<T extends string>({ label, value, set, options, wide }: { label?: string; value: T; set: (v: T) => void; options: [T, React.ReactNode, string][]; wide?: boolean }) {
  return (
    <div className="grid gap-1 text-[12.5px] font-medium text-muted">
      {label && <span>{label}</span>}
      <div className={`ied-segs ${wide ? "ied-segs-wide" : "flex flex-wrap gap-1"}`} role="group" aria-label={label}>
        {options.map(([v, icon, name]) => (
          <button key={v} type="button" aria-pressed={value === v} title={name} aria-label={typeof icon === "string" ? undefined : name} onClick={() => set(v)} className={`ied-seg ${typeof icon === "string" ? "ied-seg-text" : ""} ${value === v ? "ied-on" : ""}`}>{icon}</button>
        ))}
      </div>
    </div>
  );
}

export function Colours({ value, set, label, none }: { value: string; set: (v: string) => void; label: string; none?: boolean }) {
  const t = useKitT();
  return (
    <div className="grid gap-1 text-[12.5px] font-medium text-muted">
      <span>{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {none && <button type="button" aria-label={t("{label}: none", { label })} aria-pressed={!value} onClick={() => set("")} className={`ie-swatch ie-none ${!value ? "ie-on" : ""}`} />}
        {SWATCHES.map((c) => <button key={c} type="button" aria-label={`${label}: ${c}`} aria-pressed={value === c} onClick={() => set(c)} className={`ie-swatch ${value === c ? "ie-on" : ""}`} style={{ background: c }} />)}
        <input type="color" aria-label={t("{label}: any colour", { label })} value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"} onChange={(e) => set(e.target.value)} className="ied-colour" />
      </div>
    </div>
  );
}

export function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return <label className="ied-check flex items-center gap-2 text-[13.5px]"><input type="checkbox" className="accent-[var(--accent)]" checked={on} onChange={(e) => set(e.target.checked)} />{label}</label>;
}

export function Group({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="ied-group grid gap-2.5">
      <h3 className="ied-group-title">{title}{aside}</h3>
      {children}
    </section>
  );
}

// A full-width action in a panel.
export function Act({ icon, label, onClick, title, disabled, primary }: { icon?: React.ReactNode; label: string; onClick: () => void; title?: string; disabled?: boolean; primary?: boolean }) {
  return <button type="button" className={`ied-act ${primary ? "ied-primary" : ""}`} onClick={onClick} title={title} disabled={disabled}>{icon}<span className="truncate">{label}</span></button>;
}

// A file picked from a button that looks like the actions.
export function FileAct({ icon, label, accept, pick, title }: { icon?: React.ReactNode; label: string; accept: string; pick: (f: File) => void; title?: string }) {
  return <label className="ied-act cursor-pointer" title={title}>{icon}<span className="truncate">{label}</span><input type="file" accept={accept} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); e.target.value = ""; }} /></label>;
}
