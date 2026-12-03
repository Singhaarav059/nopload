"use client";

import { useId, useState } from "react";

// A number of seconds: the usual values offered as suggestions, any whole
// number from min to max typed. A keystroke that makes a number in range
// counts at once; anything else is put right when the field is left.
export function SecondsField({ label, value, set, presets, min = 0, max, zero, className = "field w-32 tabular" }: {
  label: string; value: number; set: (n: number) => void; presets: number[]; min?: number; max: number;
  // What 0 means here ("None", "When I click"), shown with the suggestions.
  zero?: string; className?: string;
}) {
  const list = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const ok = (n: number) => Number.isInteger(n) && n >= min && n <= max;
  return (
    <label className="grid gap-1 text-[13px] font-medium text-muted">{label}
      <span className="relative">
        <input type="number" inputMode="numeric" list={list} min={min} max={max} step={1} value={draft ?? value} className={`${className} pe-8`}
          onChange={(e) => { const t = e.target.value; setDraft(t); if (t.trim() !== "" && ok(+t)) set(+t); }}
          onBlur={() => { if (draft !== null) { const n = Math.round(+draft); set(Number.isFinite(n) && draft.trim() !== "" ? Math.min(max, Math.max(min, n)) : value); setDraft(null); } }} />
        <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">s</span>
      </span>
      <datalist id={list}>
        {zero !== undefined && <option value={0} label={zero} />}
        {presets.map((s) => <option key={s} value={s} />)}
      </datalist>
      {zero !== undefined && value === 0 && <span className="text-[12px] font-normal">{zero}</span>}
    </label>
  );
}
