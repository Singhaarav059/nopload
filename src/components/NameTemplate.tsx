"use client";

// The naming controls for tools that save several files: a template with
// tokens, a prefix, a suffix, the first number, and the first names it makes.
// Remembered per tool.
import { useEffect, useState } from "react";
import { DEFAULT_NAMING, TOKENS, loadNaming, makeName, saveNaming, type NameParts, type Naming } from "@/lib/naming";

export function useNaming(tool: string, fallback: Naming = DEFAULT_NAMING) {
  const [nm, setNm] = useState<Naming>(fallback);
  // Read after mounting: the server has no saved names, so the first render matches it.
  useEffect(() => { queueMicrotask(() => setNm(loadNaming(tool, fallback))); }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps -- fallback is a constant per tool
  const set = (v: Naming) => { setNm(v); saveNaming(tool, v); };
  return [nm, set] as const;
}

export function NameTemplate({ value, onChange, samples, tokens = TOKENS }: { value: Naming; onChange: (v: Naming) => void; samples: NameParts[]; tokens?: readonly string[] }) {
  const set = (k: keyof Naming, v: string | number) => onChange({ ...value, [k]: v });
  return (
    <fieldset className="grid gap-2 text-[13px]" data-naming>
      <legend className="mb-1 font-medium text-muted">File names</legend>
      <label className="grid gap-1">
        <span className="text-muted">Template</span>
        <input className="field font-mono" value={value.template} onChange={(e) => set("template", e.target.value)} spellCheck={false} aria-describedby="naming-tokens" />
      </label>
      <div id="naming-tokens" className="flex flex-wrap gap-1" role="group" aria-label="Insert a token">
        {tokens.map((t) => (
          <button key={t} type="button" className="pill h-8 px-2 font-mono text-[12px]" onClick={() => set("template", value.template + t)}>{t}</button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="grid gap-1"><span className="text-muted">Prefix</span><input className="field" value={value.prefix} onChange={(e) => set("prefix", e.target.value)} /></label>
        <label className="grid gap-1"><span className="text-muted">Suffix</span><input className="field" value={value.suffix} onChange={(e) => set("suffix", e.target.value)} /></label>
        <label className="grid gap-1"><span className="text-muted">First number</span><input className="field tabular" type="number" min={0} value={value.start} onChange={(e) => set("start", Math.max(0, Math.floor(+e.target.value) || 0))} /></label>
      </div>
      {samples.length > 0 && (
        <p className="text-muted" aria-live="polite" data-naming-preview>
          {samples.slice(0, 3).map((s) => makeName(value, s)).join(", ")}{samples.length > 3 ? ", …" : ""}
        </p>
      )}
      <button type="button" className="justify-self-start text-[12px] text-muted underline" onClick={() => onChange(DEFAULT_NAMING)}>Reset names</button>
    </fieldset>
  );
}
