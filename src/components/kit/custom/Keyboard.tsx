"use client";

import { useEffect, useState } from "react";
import { RotateCcw } from "lucide-react";
import { N_, useKitT } from "../words";

// ANSI layout by event.code, so it reads the physical key whatever the language.
type K = [code: string, label: string, w?: number];
const ROWS: K[][] = [
  [["Escape", "Esc", 1.25], ["F1", "F1"], ["F2", "F2"], ["F3", "F3"], ["F4", "F4"], ["F5", "F5"], ["F6", "F6"], ["F7", "F7"], ["F8", "F8"], ["F9", "F9"], ["F10", "F10"], ["F11", "F11"], ["F12", "F12"]],
  [["Backquote", "`"], ["Digit1", "1"], ["Digit2", "2"], ["Digit3", "3"], ["Digit4", "4"], ["Digit5", "5"], ["Digit6", "6"], ["Digit7", "7"], ["Digit8", "8"], ["Digit9", "9"], ["Digit0", "0"], ["Minus", "-"], ["Equal", "="], ["Backspace", "⌫", 2]],
  [["Tab", "Tab", 1.5], ["KeyQ", "Q"], ["KeyW", "W"], ["KeyE", "E"], ["KeyR", "R"], ["KeyT", "T"], ["KeyY", "Y"], ["KeyU", "U"], ["KeyI", "I"], ["KeyO", "O"], ["KeyP", "P"], ["BracketLeft", "["], ["BracketRight", "]"], ["Backslash", "\\", 1.5]],
  [["CapsLock", "Caps", 1.75], ["KeyA", "A"], ["KeyS", "S"], ["KeyD", "D"], ["KeyF", "F"], ["KeyG", "G"], ["KeyH", "H"], ["KeyJ", "J"], ["KeyK", "K"], ["KeyL", "L"], ["Semicolon", ";"], ["Quote", "'"], ["Enter", "Enter", 2.25]],
  [["ShiftLeft", "Shift", 2.25], ["KeyZ", "Z"], ["KeyX", "X"], ["KeyC", "C"], ["KeyV", "V"], ["KeyB", "B"], ["KeyN", "N"], ["KeyM", "M"], ["Comma", ","], ["Period", "."], ["Slash", "/"], ["ShiftRight", "Shift", 2.75]],
  [["ControlLeft", "Ctrl", 1.25], ["MetaLeft", "Meta", 1.25], ["AltLeft", "Alt", 1.25], ["Space", "Space", 6.25], ["AltRight", "Alt", 1.25], ["MetaRight", "Meta", 1.25], ["ContextMenu", "Menu", 1.25], ["ControlRight", "Ctrl", 1.25]],
];
const SIDE: K[][] = [
  [["Insert", "Ins"], ["Home", "Home"], ["PageUp", "PgUp"]],
  [["Delete", "Del"], ["End", "End"], ["PageDown", "PgDn"]],
  [],
  [["", ""], ["ArrowUp", "↑"], ["", ""]],
  [["ArrowLeft", "←"], ["ArrowDown", "↓"], ["ArrowRight", "→"]],
];
const ALL = [...ROWS, ...SIDE].flat().filter((k) => k[0]).length;

type Press = { key: string; code: string; keyCode: number; location: number; mods: string; repeat: boolean; t: number };
const LOC = [N_("Standard"), N_("Left"), N_("Right"), N_("Numpad")];

export default function Keyboard() {
  const t = useKitT();
  const [down, setDown] = useState<Set<string>>(new Set());
  const [seen, setSeen] = useState<Set<string>>(new Set());
  const [log, setLog] = useState<Press[]>([]);
  useEffect(() => {
    const kd = (e: KeyboardEvent) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName)) return;
      // Keep the page still while testing; leave browser shortcuts with a modifier alone.
      // Tab still moves focus, and Enter/Space still press a focused link or
      // button, so keyboard users can always leave or use the page (WCAG 2.1.2).
      const control = /^(A|BUTTON|SUMMARY)$/.test((e.target as HTMLElement)?.tagName) && (e.key === "Enter" || e.key === " ");
      if (!e.metaKey && !e.ctrlKey && e.key !== "Tab" && !control) e.preventDefault();
      const code = e.code || e.key;
      setDown((d) => new Set(d).add(code));
      setSeen((s) => (s.has(code) ? s : new Set(s).add(code)));
      const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Meta"].filter(Boolean).join("+");
      setLog((l) => [{ key: e.key === " " ? "Space" : e.key, code, keyCode: e.keyCode, location: e.location, mods, repeat: e.repeat, t: e.timeStamp }, ...l].slice(0, 30));
    };
    const ku = (e: KeyboardEvent) => setDown((d) => { const n = new Set(d); n.delete(e.code || e.key); return n; });
    // Releasing keys while the window is in the background never fires keyup.
    const blur = () => setDown(new Set());
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", kd); window.removeEventListener("keyup", ku); window.removeEventListener("blur", blur); };
  }, []);
  const last = log[0];
  const cap = ([code, label, w = 1]: K, i: number) => code
    ? <span key={code} title={code} style={{ flex: `${w} ${w} 0` }} className={`grid h-11 min-w-0 place-items-center truncate rounded-[10px] border px-1 text-[12px] font-medium transition-colors duration-75 sm:text-[13px] ${down.has(code) ? "border-brand bg-brand text-brand-ink" : seen.has(code) ? "border-line bg-surface-2" : "border-line bg-surface"}`}>{label}</span>
    : <span key={`gap${i}`} style={{ flex: "1 1 0" }} />;
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 md:grid-cols-[1fr_auto]">
        <div className="card grid place-items-center gap-1 p-6 text-center" aria-live="polite">
          {last ? (
            <>
              <div className="text-[clamp(40px,9vw,72px)] font-semibold leading-none">{last.key.length === 1 ? last.key : last.key}</div>
              <div className="text-[14px] text-muted">{last.mods ? `${last.mods} + ` : ""}{last.code}</div>
            </>
          ) : <div className="text-[18px] text-muted">{t("Press any key")}</div>}
        </div>
        <dl className="card grid grid-cols-2 gap-x-6 gap-y-2 p-4 text-[14px] md:min-w-[280px]">
          {[["event.key", last?.key], ["event.code", last?.code], ["keyCode (legacy)", last?.keyCode], [t("Location"), last ? t(LOC[last.location]) : undefined], [t("Modifiers"), last?.mods || (last ? t("None") : undefined)], [t("Repeat"), last ? (last.repeat ? t("Yes") : t("No")) : undefined], [t("Keys tested"), `${[...seen].filter((c) => [...ROWS, ...SIDE].flat().some((k) => k[0] === c)).length} / ${ALL}`]].map(([k, v]) => (
            <div key={k as string} className="contents"><dt className="text-muted">{k}</dt><dd className="tabular font-medium">{v ?? "—"}</dd></div>
          ))}
        </dl>
      </div>
      <div className="card overflow-x-auto p-3">
        <div className="flex min-w-[720px] gap-4">
          <div className="grid flex-1 gap-1.5">{ROWS.map((r, i) => <div key={i} className="flex gap-1.5">{r.map(cap)}</div>)}</div>
          <div className="grid w-[150px] shrink-0 gap-1.5">{[[], ...SIDE].map((r, i) => <div key={i} className="flex h-11 gap-1.5">{r.map(cap)}</div>)}</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn" onClick={() => { setSeen(new Set()); setLog([]); setDown(new Set()); }}><RotateCcw size={16} />{t("Reset")}</button>
        <span className="text-[14px] text-muted">{t("Keys turn grey once they work. Some keys (Fn, Print Screen, media keys) never reach web pages.")}</span>
      </div>
      {log.length > 0 && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-[14px]"><thead><tr className="text-left text-muted"><th className="p-2 ps-4">key</th><th className="p-2">code</th><th className="p-2">keyCode</th><th className="p-2">{t("Modifiers")}</th><th className="p-2 pe-4">{t("Gap")}</th></tr></thead>
            <tbody className="tabular">{log.map((p, i) => <tr key={p.t + p.code} className="border-t border-line"><td className="p-2 ps-4 font-medium">{p.key}</td><td className="p-2">{p.code}</td><td className="p-2">{p.keyCode}</td><td className="p-2">{p.mods || "—"}</td><td className="p-2 pe-4 text-muted">{log[i + 1] ? `${Math.round(p.t - log[i + 1].t)} ms` : ""}</td></tr>)}</tbody></table>
        </div>
      )}
    </div>
  );
}
