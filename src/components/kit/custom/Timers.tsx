"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play, Plus, RotateCcw, Flag, X, Volume2, Copy, Download, Bell, Sun, Moon } from "lucide-react";
import { useKitT, useKitLang } from "../words";

// Timers use setInterval, not requestAnimationFrame, so they keep counting in a
// background tab; the display is computed from performance.now(), never from ticks.

const pad = (n: number, w = 2) => String(Math.floor(n)).padStart(w, "0");
function clock(ms: number, cs = true) {
  const t = Math.max(0, ms), h = t / 3600000, m = (t % 3600000) / 60000, s = (t % 60000) / 1000;
  return `${h >= 1 ? `${pad(h)}:` : ""}${pad(m)}:${pad(s)}${cs ? `.${pad((t % 1000) / 10)}` : ""}`;
}

// Event handlers read the clock through this; render reads it only via useNow.
// Some devices suspend the monotonic clock while locked. Account for the
// missing interval on return, without accumulating ordinary interval drift.
let slept = 0;
const tnow = () => performance.now() + slept;
let hiddenAt: [number, number] | undefined;
function reconcile() {
  if (document.hidden) { hiddenAt ??= [Date.now(), performance.now()]; return; }
  if (!hiddenAt) return;
  const gap = Date.now() - hiddenAt[0] - (performance.now() - hiddenAt[1]);
  if (gap > 1000) slept += gap;
  hiddenAt = undefined;
}
const setTitle = (t: string) => { document.title = t; };

// The current time, refreshed every `ms` while `on`.
function useNow(on: boolean, ms = 33) {
  const [t, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const f = () => set(tnow()), first = setTimeout(f, 0), h = setInterval(f, ms);
    const wake=()=>{reconcile(); f()};
    reconcile();
    document.addEventListener("visibilitychange",wake);
    window.addEventListener("pageshow",wake);
    return () => { hiddenAt=undefined;clearTimeout(first); clearInterval(h); document.removeEventListener("visibilitychange",wake);window.removeEventListener("pageshow",wake); };
  }, [on, ms]);
  return t;
}

let actx: AudioContext | null = null;
const audio = () => (actx ??= new AudioContext());
function beep(times = 3, freq = 880) {
  const ac = audio(), t0 = ac.currentTime;
  for (let i = 0; i < times; i++) {
    const o = ac.createOscillator(), g = ac.createGain(), t = t0 + i * 0.35;
    o.frequency.value = freq; o.connect(g).connect(ac.destination);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.start(t); o.stop(t + 0.3);
  }
}

// A system notification when the tab is in the background, if the person allowed it.
const canNotify = () => typeof Notification !== "undefined";
function notify(title: string, body: string) {
  if (canNotify() && Notification.permission === "granted" && document.hidden) { try { new Notification(title, { body }); } catch { /* some mobiles only allow it from a service worker */ } }
}
function NotifyToggle() {
  const t = useKitT();
  const [p, setP] = useState(() => (canNotify() ? Notification.permission : "denied"));
  if (!canNotify()) return null;
  return p === "granted" ? <span className="flex h-10 items-center gap-2 text-[14px] text-muted"><Bell size={15} />{t("Notifications on")}</span>
    : <button type="button" className="btn" disabled={p === "denied"} title={p === "denied" ? t("Blocked in your browser's site settings") : undefined} onClick={() => void Notification.requestPermission().then(setP)}><Bell size={16} />{p === "denied" ? t("Notifications blocked") : t("Notify me in other tabs")}</button>;
}

function Face({ text, sub, ratio }: { text: string; sub?: string; ratio?: number }) {
  return (
    <div className="card grid place-items-center gap-2 p-8 text-center">
      {ratio !== undefined && (
        <div className="h-2 w-full max-w-[520px] overflow-hidden rounded-full bg-surface-2"><div className="h-full bg-brand transition-[width] duration-200" style={{ width: `${Math.min(1, Math.max(0, ratio)) * 100}%` }} /></div>
      )}
      <div className="tabular text-[clamp(48px,12vw,112px)] font-semibold leading-none tracking-tight" aria-live="off">{text}</div>
      {sub && <div className="text-[15px] text-muted">{sub}</div>}
    </div>
  );
}

// Keyboard shortcuts that ignore typing in fields and focused controls.
function useKeys(map: Record<string, () => void>) {
  const ref = useRef(map); useEffect(() => { ref.current = map; });
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      // Space and Enter on a focused button or link press that control (Reset, Lap…), not the shortcut.
      if (/^(A|BUTTON|SUMMARY)$/.test((e.target as HTMLElement)?.tagName) && (e.code === "Space" || e.key === "Enter")) return;
      const f = ref.current[e.code] ?? ref.current[e.key.toLowerCase()];
      if (f) { e.preventDefault(); f(); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
}

export function Stopwatch() {
  const t = useKitT();
  const [base, setBase] = useState(0); // ms banked before the current run
  const [since, setSince] = useState<number | null>(null);
  const [laps, setLaps] = useState<number[]>([]);
  const tick = useNow(since !== null);
  const now = since === null ? base : base + Math.max(0, tick - since);
  const toggle = useCallback(() => {
    if (since === null) setSince(tnow());
    else { setBase((b) => b + tnow() - since); setSince(null); }
  }, [since]);
  const lap = () => since !== null && setLaps((l) => [base + tnow() - since, ...l]);
  const reset = () => { setBase(0); setSince(null); setLaps([]); };
  useKeys({ Space: toggle, l: lap, r: reset });
  const splits = laps.map((x, i) => x - (laps[i + 1] ?? 0)), best = Math.min(...splits), worst = Math.max(...splits);
  const [copied, setCopied] = useState(false);
  const csv = () => [[t("Lap"), t("Split"), t("Total")].join(","), ...[...laps].reverse().map((x, i, a) => `${i + 1},${clock(x - (a[i - 1] ?? 0))},${clock(x)}`)].join("\n");
  const save = () => { const u = URL.createObjectURL(new Blob([csv()], { type: "text/csv" })); const a = document.createElement("a"); a.href = u; a.download = "laps.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
  return (
    <div className="grid gap-4">
      <Face text={clock(now)} sub={t("Space start/stop · L lap · R reset")} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={toggle}>{since === null ? <Play size={16} /> : <Pause size={16} />}{since === null ? (now ? t("Resume") : t("Start")) : t("Pause")}</button>
        <button type="button" className="btn" onClick={lap} disabled={since === null}><Flag size={16} />{t("Lap")}</button>
        <button type="button" className="btn" onClick={reset} disabled={!now}><RotateCcw size={16} />{t("Reset")}</button>
        {laps.length > 0 && <>
          <button type="button" className="btn" onClick={() => { void navigator.clipboard?.writeText(csv().replace(/,/g, "\t")); setCopied(true); setTimeout(() => setCopied(false), 1500); }}><Copy size={16} />{copied ? t("Copied") : t("Copy laps")}</button>
          <button type="button" className="btn" onClick={save}><Download size={16} />{t("Laps as CSV")}</button>
        </>}
      </div>
      {laps.length > 1 && <p className="text-[14px] text-muted">{t("Fastest lap {best} · slowest {worst} · average {avg}", { best: clock(best), worst: clock(worst), avg: clock(splits.reduce((a, x) => a + x, 0) / splits.length) })}</p>}
      {laps.length > 0 && (
        <section aria-live="polite" className="card overflow-x-auto p-0">
          <table className="w-full text-[15px]"><thead><tr className="text-left text-muted"><th className="p-3">{t("Lap")}</th><th className="p-3">{t("Split")}</th><th className="p-3">{t("Total")}</th></tr></thead>
            <tbody className="tabular">{laps.map((x, i) => (
              <tr key={laps.length - i} className="border-t border-line"><td className="p-3">{laps.length - i}</td><td className={`p-3 ${laps.length > 1 && splits[i] === best ? "text-[#15803d]" : laps.length > 1 && splits[i] === worst ? "text-[#b91c1c]" : ""}`}>{clock(splits[i])}</td><td className="p-3">{clock(x)}</td></tr>
            ))}</tbody></table>
        </section>
      )}
    </div>
  );
}

// A whole number typed freely: each keystroke that makes one from 0 to max
// counts; an empty or out-of-range field is put right when it is left, so
// clearing "1" to type "25" doesn't give 125.
// `label` shows above the field; with none, `name` is read out instead.
function NumIn({ label, name, value, set, max, min = 0, step = 1, className = "field tabular w-24 text-[18px]" }: {
  label: string; name?: string; value: number; set: (n: number) => void; max: number; min?: number; step?: number; className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const read = (t: string) => (step === 1 ? Math.floor(+t) : +t);
  const field = (
    <input type="number" inputMode={step === 1 && min >= 0 ? "numeric" : "decimal"} min={min} max={max} step={step} value={draft ?? value} aria-label={label ? undefined : name}
      onChange={(e) => { const t = e.target.value; setDraft(t); const n = read(t); if (t.trim() !== "" && Number.isFinite(n) && n >= min && n <= max) set(n); }}
      onBlur={() => { if (draft !== null) { set(Math.min(max, Math.max(min, read(draft) || 0))); setDraft(null); } }}
      className={className} />
  );
  return label ? <label className="grid gap-1 text-[13px] font-medium text-muted">{label}{field}</label> : field;
}

const EKEY = "kit-countdown-event";
const readEvent = () => { try { const e = JSON.parse(localStorage.getItem(EKEY) ?? "null"); if (e && typeof e.at === "string") return e as { at: string; name: string }; } catch { /* private mode */ } const d = new Date(Date.now() + 7 * 864e5); d.setHours(9, 0, 0, 0); return { at: new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16), name: "" }; };

// Counting down to a moment on the calendar: a launch, an exam, a trip.
function UntilDate() {
  const t = useKitT(), lang = useKitLang(), loc = lang === "en" ? undefined : lang;
  const [ev, setEv] = useState(readEvent);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(h); }, []);
  const save = (e: { at: string; name: string }) => { setEv(e); try { localStorage.setItem(EKEY, JSON.stringify(e)); } catch { /* private mode */ } };
  const target = new Date(ev.at).getTime(), ms = target - now, past = ms < 0, a = Math.abs(ms);
  const parts: [number, string][] = [[Math.floor(a / 864e5), t("days")], [Math.floor((a % 864e5) / 3600000), t("hours")], [Math.floor((a % 3600000) / 60000), t("minutes")], [Math.floor((a % 60000) / 1000), t("seconds")]];
  const fired = useRef(false);
  useEffect(() => { if (past && !fired.current && ms > -2000) { fired.current = true; beep(4); notify(ev.name || t("Countdown"), t("It's time.")); } if (!past) fired.current = false; }, [past, ms, ev.name, t]);
  useEffect(() => {
    if (!Number.isFinite(target)) { setTitle(t("Countdown")); return; }
    const vars = { d: parts[0][0], hms: `${pad(parts[1][0])}:${pad(parts[2][0])}:${pad(parts[3][0])}`, name: ev.name || t("Countdown") };
    setTitle(past ? t("Since {d}d {hms} · {name}", vars) : t("{d}d {hms} · {name}", vars));
  });
  return (
    <div className="grid gap-4">
      <div className="card grid place-items-center gap-3 p-8 text-center">
        <div className="text-[15px] font-medium text-muted">{Number.isFinite(target) ? (past ? t("Since {when}", { when: ev.name || new Date(target).toLocaleString(loc, { dateStyle: "full", timeStyle: "short" }) }) : t("Until {when}", { when: ev.name || new Date(target).toLocaleString(loc, { dateStyle: "full", timeStyle: "short" }) })) : t("Pick a date")}</div>
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-2">{parts.map(([v, l], i) => (
          <div key={l} className="grid min-w-[72px] gap-2"><span className="tabular text-[clamp(40px,9vw,88px)] font-semibold leading-[1.05] tracking-tight">{Number.isFinite(target) ? (i === 0 ? v : pad(v)) : "–"}</span><span className="text-[13px] text-muted">{l}</span></div>
        ))}</div>
      </div>
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Date and time")}<input type="datetime-local" className="field" value={ev.at} onChange={(e) => save({ ...ev, at: e.target.value })} /></label>
        <label className="grid min-w-[200px] flex-1 gap-1 text-[13px] font-medium text-muted">{t("Name (optional)")}<input className="field" value={ev.name} placeholder={t("Exam day, launch, holiday…")} onChange={(e) => save({ ...ev, name: e.target.value })} /></label>
        <NotifyToggle />
      </div>
    </div>
  );
}

export function Countdown({ tool }: { tool?: { slug: string } }) {
  const t = useKitT();
  const [mode, setMode] = useState<"timer" | "date">(tool?.slug === "countdown-timer" ? "date" : "timer");
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2" role="tablist">{([["timer", t("Timer")], ["date", t("Until a date")]] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={mode === k} type="button" className={`pill h-9 px-4 ${mode === k ? "bg-brand text-brand-ink" : ""}`} onClick={() => setMode(k)}>{l}</button>)}</div>
      {mode === "timer" ? <KitchenTimer /> : <UntilDate />}
    </div>
  );
}

function KitchenTimer() {
  const t = useKitT();
  const [h, setH] = useState(0), [m, setM] = useState(5), [s, setS] = useState(0);
  const [repeat, setRepeat] = useState(false), [label, setLabel] = useState("");
  const total = (h * 3600 + m * 60 + s) * 1000;
  const [left, setLeft] = useState<number | null>(null); // ms left while paused
  const [end, setEnd] = useState<number | null>(null); // performance.now() deadline while running
  const [done, setDone] = useState(false);
  const [tick, setTick] = useState(0);
  const from = left && left > 0 ? left : total;
  const remaining = end !== null ? Math.min(from, end - tick) : left ?? total;
  useEffect(() => {
    if (end === null) return;
    const timer = setInterval(() => {
      const now = tnow();
      if (now < end) { setTick(now); return; }
      // Update expiry and the display in one callback so repeat never renders
      // the old deadline with a newer display clock.
      clearInterval(timer);
      setTick(now);
      if (repeat && total) { setEnd(now + total); setLeft(null); } else { setEnd(null); setLeft(0); setDone(true); }
      beep(4); notify(label || t("Timer"), t("Time's up."));
    }, 100);
    return () => clearInterval(timer);
  }, [end, repeat, total, label, t]);
  // Show a partial remaining second until it has actually elapsed.
  const time = clock(Math.ceil(Math.max(0, remaining) / 1000) * 1000, false);
  useEffect(() => { setTitle(done ? `⏰ ${t("Time's up")}` : end !== null ? t("{time} · Timer", { time }) : t("Timer")); });
  const start = () => { if (!total && left === null) return; setDone(false); audio(); const now = tnow(); setTick(now); setEnd(now + from); };
  const pause = () => { if (end === null) return; setLeft(end - tnow()); setEnd(null); };
  const reset = () => { setEnd(null); setLeft(null); setDone(false); };
  const preset = (min: number) => { reset(); setH(Math.floor(min / 60)); setM(min % 60); setS(0); };
  useKeys({ Space: () => (end === null ? start() : pause()), r: reset });
  return (
    <div className="grid gap-4">
      <Face text={time} sub={done ? (label ? t("{label}: Time's up", { label }) : t("Time's up")) : end ? (label ? t("{label} · Running · Space to pause", { label }) : t("Running · Space to pause")) : t("Set a time, then Start")} ratio={total ? 1 - Math.max(0, remaining) / total : 0} />
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <NumIn label={t("Hours")} value={h} set={(n) => { reset(); setH(n); }} max={9999} />
        <NumIn label={t("Minutes")} value={m} set={(n) => { reset(); setM(n); }} max={9999} />
        <NumIn label={t("Seconds")} value={s} set={(n) => { reset(); setS(n); }} max={99999} />
        <div className="flex flex-wrap gap-2">{[1, 3, 5, 10, 15, 25, 30, 60].map((x) => <button key={x} type="button" className="pill h-9 px-3" onClick={() => preset(x)}>{x < 60 ? t("{n} min", { n: x }) : t("1 hour")}</button>)}</div>
      </div>
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="grid min-w-[200px] flex-1 gap-1 text-[13px] font-medium text-muted">{t("Label (optional)")}<input className="field" value={label} placeholder={t("Tea, pasta, break…")} onChange={(e) => setLabel(e.target.value)} /></label>
        <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />{t("Start again when it ends")}</label>
        <NotifyToggle />
      </div>
      <div className="flex flex-wrap gap-2">
        {end === null ? <button type="button" className="btn btn-primary" onClick={start} disabled={!total}><Play size={16} />{left !== null && left > 0 ? t("Resume") : t("Start")}</button>
          : <button type="button" className="btn btn-primary" onClick={pause}><Pause size={16} />{t("Pause")}</button>}
        <button type="button" className="btn" onClick={reset}><RotateCcw size={16} />{t("Reset")}</button>
        <button type="button" className="btn" onClick={() => beep(2)}><Volume2 size={16} />{t("Test sound")}</button>
      </div>
    </div>
  );
}

type Phase = "focus" | "short" | "long";
export function Pomodoro() {
  const t = useKitT();
  const [len, setLen] = useState({ focus: 25, short: 5, long: 15, every: 4 });
  const [phase, setPhase] = useState<Phase>("focus");
  const [count, setCount] = useState(0); // finished focus sessions
  const [end, setEnd] = useState<number | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [auto, setAuto] = useState(true), [sound, setSound] = useState(true);
  const total = len[phase] * 60000;
  const tick = useNow(end !== null, 250);
  const remaining = end !== null ? Math.min(left ?? total, end - tick) : left ?? total;
  const next = useCallback((from: Phase, c: number) => (from === "focus" ? ((c + 1) % len.every === 0 ? "long" : "short") : "focus") as Phase, [len.every]);
  useEffect(() => {
    if (end === null) return;
    const h = setInterval(() => {
      if (tnow() < end) return;
      if (sound) beep(phase === "focus" ? 3 : 2, phase === "focus" ? 660 : 990);
      const c = phase === "focus" ? count + 1 : count, n = next(phase, count);
      notify(phase === "focus" ? t("Focus done") : t("Break over"), n === "focus" ? t("Back to focus.") : n === "long" ? t("Time for a long break.") : t("Time for a short break."));
      setCount(c); setPhase(n); setLeft(null);
      setEnd(auto ? tnow() + len[n] * 60000 : null);
    }, 250);
    return () => clearInterval(h);
  }, [end, phase, count, auto, len, next, sound, t]);
  const time = clock(Math.ceil(Math.max(0, remaining) / 1000) * 1000, false);
  useEffect(() => { setTitle(end !== null ? (phase === "focus" ? t("{time} · Focus", { time }) : t("{time} · Break", { time })) : t("Pomodoro")); });
  const go = (p: Phase) => { setPhase(p); setEnd(null); setLeft(null); };
  const start = () => { audio(); setEnd(tnow() + (left ?? total)); };
  const pause = () => { if (end !== null) { setLeft(end - tnow()); setEnd(null); } };
  useKeys({ Space: () => (end === null ? start() : pause()) });
  const names: Record<Phase, string> = { focus: t("Focus"), short: t("Short break"), long: t("Long break") };
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2" role="tablist">{(Object.keys(names) as Phase[]).map((p) => <button key={p} role="tab" aria-selected={phase === p} type="button" className={`pill h-9 px-4 ${phase === p ? "bg-brand text-brand-ink" : ""}`} onClick={() => go(p)}>{names[p]}</button>)}</div>
      <Face text={time} sub={t("{phase} · {n|one:# focus session|other:# focus sessions} done today", { phase: names[phase], n: count })} ratio={1 - Math.max(0, remaining) / total} />
      <div className="flex flex-wrap gap-2">
        {end === null ? <button type="button" className="btn btn-primary" onClick={start}><Play size={16} />{left !== null ? t("Resume") : t("Start")}</button> : <button type="button" className="btn btn-primary" onClick={pause}><Pause size={16} />{t("Pause")}</button>}
        <button type="button" className="btn" onClick={() => go(phase)}><RotateCcw size={16} />{t("Reset")}</button>
        <button type="button" className="btn" onClick={() => { const n = next(phase, count); if (phase === "focus") setCount(count + 1); go(n); }}>{t("Skip")}</button>
      </div>
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <NumIn label={t("Focus (min)")} value={len.focus} set={(n) => setLen({ ...len, focus: Math.max(1, n) })} max={1440} />
        <NumIn label={t("Short break")} value={len.short} set={(n) => setLen({ ...len, short: Math.max(1, n) })} max={720} />
        <NumIn label={t("Long break")} value={len.long} set={(n) => setLen({ ...len, long: Math.max(1, n) })} max={720} />
        <NumIn label={t("Long break every")} value={len.every} set={(n) => setLen({ ...len, every: Math.max(2, n) })} max={100} />
        <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />{t("Start the next one automatically")}</label>
        <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} />{t("Chime")}</label>
        <NotifyToggle />
      </div>
    </div>
  );
}

export function Metronome() {
  const t = useKitT();
  const [bpm, setBpm] = useState(100), [beats, setBeats] = useState(4), [sub, setSub] = useState(1), [accent, setAccent] = useState(true);
  const [on, setOn] = useState(false), [beat, setBeat] = useState(-1);
  const st = useRef({ next: 0, n: 0, bpm, beats, sub, accent });
  useEffect(() => { Object.assign(st.current, { bpm, beats, sub, accent }); }, [bpm, beats, sub, accent]);
  useEffect(() => {
    if (!on) return;
    const ac = audio(); void ac.resume();
    const s = st.current; s.next = ac.currentTime + 0.06; s.n = 0;
    const output = ac.createGain();
    output.connect(ac.destination);
    const timers = new Set<number>();
    // Look-ahead scheduler: precise audio timing, loose JS timing.
    const h = setInterval(() => {
      while (s.next < ac.currentTime + 0.12) {
        const per = s.sub, i = s.n, isBeat = i % per === 0, b = Math.floor(i / per) % s.beats;
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = isBeat ? (b === 0 && s.accent ? 1600 : 1000) : 700;
        g.gain.setValueAtTime(isBeat ? 0.6 : 0.25, s.next); g.gain.exponentialRampToValueAtTime(0.0001, s.next + 0.05);
        o.connect(g).connect(output); o.start(s.next); o.stop(s.next + 0.06);
        if (isBeat) {
          const id = window.setTimeout(() => { timers.delete(id); setBeat(b); }, Math.max(0, (s.next - ac.currentTime) * 1000));
          timers.add(id);
        }
        s.next += 60 / s.bpm / per; s.n++;
      }
    }, 25);
    return () => { clearInterval(h); timers.forEach(clearTimeout); output.disconnect(); setBeat(-1); };
  }, [on]);
  const taps = useRef<number[]>([]);
  const tap = () => {
    const at = tnow(); taps.current = [...taps.current.filter((x) => at - x < 3000), at].slice(-6);
    if (taps.current.length > 1) { const d = (taps.current[taps.current.length - 1] - taps.current[0]) / (taps.current.length - 1); setBpm(Math.round(Math.min(600, Math.max(10, 60000 / d)))); }
  };
  useKeys({ Space: () => setOn((x) => !x), t: tap });
  // Tempo markings are Italian in every language.
  const name = bpm < 60 ? "Largo" : bpm < 76 ? "Adagio" : bpm < 108 ? "Andante / Moderato" : bpm < 120 ? "Allegretto" : bpm < 168 ? "Allegro" : bpm < 200 ? "Presto" : "Prestissimo";
  return (
    <div className="grid min-w-0 gap-4">
      <div className="card grid min-w-0 place-items-center gap-4 p-4 sm:p-8">
        <div className="tabular text-[clamp(56px,12vw,104px)] font-semibold leading-none">{bpm}<span className="ms-2 text-[20px] font-medium text-muted">BPM</span></div>
        <div className="text-muted">{name}</div>
        <div className="flex max-w-full flex-wrap justify-center gap-3" aria-hidden>{Array.from({ length: beats }, (_, i) => <span key={i} className={`h-5 w-5 rounded-full transition-colors duration-75 ${beat === i ? (i === 0 && accent ? "bg-brand scale-125" : "bg-ink") : "bg-surface-2"}`} />)}</div>
        <input type="range" min={20} max={300} value={bpm} onChange={(e) => setBpm(+e.target.value)} className="w-full max-w-[520px]" aria-label={t("Tempo")} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={() => setOn(!on)}>{on ? <Pause size={16} /> : <Play size={16} />}{on ? t("Stop") : t("Start")}</button>
        <button type="button" className="btn" onClick={() => setBpm((b) => Math.max(1, b - 1))}>−1</button>
        <button type="button" className="btn" onClick={() => setBpm((b) => Math.min(600, b + 1))}>+1</button>
        <button type="button" className="btn" onClick={tap}>{t("Tap tempo (T)")}</button>
      </div>
      <div className="card flex flex-wrap items-end gap-4 p-4">
        {/* The slider covers 20–300; any tempo from 1 to 600 can be typed, and any number of beats to a bar. */}
        <NumIn label={t("Tempo (BPM)")} value={bpm} set={(n) => setBpm(Math.max(1, n))} max={600} />
        <NumIn label={t("Beats per bar")} value={beats} set={(n) => setBeats(Math.max(1, n))} max={32} />
        <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Subdivision")}<select className="field w-40" value={sub} onChange={(e) => setSub(+e.target.value)}><option value={1}>{t("Quarter notes")}</option><option value={2}>{t("Eighths")}</option><option value={3}>{t("Triplets")}</option><option value={4}>{t("Sixteenths")}</option></select></label>
        <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" checked={accent} onChange={(e) => setAccent(e.target.checked)} />{t("Accent the first beat")}</label>
      </div>
    </div>
  );
}

const ZKEY = "nopload:kit:zones";
const COMMON = ["UTC", "America/Los_Angeles", "America/New_York", "Europe/London", "Europe/Berlin", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney"];
const readZones = () => { try { const z = JSON.parse(localStorage.getItem(ZKEY) ?? "null"); return Array.isArray(z) && z.length ? (z as string[]) : ["UTC", "America/New_York", "Europe/London", "Asia/Kolkata", "Asia/Tokyo"]; } catch { return ["UTC", "Europe/London", "Asia/Kolkata"]; } };
// A zone's offset from UTC in minutes at a moment. Read at the start of that
// minute: the formatted wall time has no seconds, so comparing it with the
// exact moment would come out a minute short in the second half of each minute.
const offsetMin = (tz: string, at: Date) => { const whole = new Date(Math.floor(at.getTime() / 60000) * 60000); const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(whole); const g = (t: string) => +(p.find((x) => x.type === t)?.value ?? 0); return Math.round((Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute")) - whole.getTime()) / 60000); };

export function WorldClock() {
  const t = useKitT(), lang = useKitLang(), loc = lang === "en" ? undefined : lang;
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [zones, setZones] = useState<string[]>(readZones);
  const [add, setAdd] = useState("");
  const [shift, setShift] = useState(0); // hours from now, for planning
  const [h12, setH12] = useState<boolean | undefined>(undefined); // undefined: the browser's habit
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(h); }, []);
  const save = (z: string[]) => { setZones(z); try { localStorage.setItem(ZKEY, JSON.stringify(z)); } catch { /* private mode */ } };
  const all = (() => { try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"); } catch { return COMMON; } })();
  const at = new Date(now + shift * 3600000), hereOff = offsetMin(here, at);
  const row = (tz: string, mine = false) => {
    const off = offsetMin(tz, at), diff = (off - hereOff) / 60, hr = +new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(at);
    return (
      <li key={tz} className="card flex flex-wrap items-center gap-x-4 gap-y-1 p-4">
        <span className="text-muted" aria-hidden>{hr >= 7 && hr < 19 ? <Sun size={20} strokeWidth={1.5} /> : <Moon size={20} strokeWidth={1.5} />}</span>
        <div className="min-w-[160px] flex-1"><div className="font-semibold">{tz.split("/").pop()!.replace(/_/g, " ")}{mine && <span className="ms-2 text-[13px] text-muted">{t("you")}</span>}</div><div className="text-[13px] text-muted">{tz} · UTC{off >= 0 ? "+" : "−"}{pad(Math.abs(off) / 60)}:{pad(Math.abs(off) % 60)}{!mine && ` · ${diff === 0 ? t("same time") : `${diff > 0 ? "+" : ""}${diff}h`}`}</div></div>
        <div className="text-right"><div className="tabular text-[28px] font-semibold leading-none">{new Intl.DateTimeFormat(loc, { timeZone: tz, hour: "2-digit", minute: "2-digit", second: shift ? undefined : "2-digit", hour12: h12 }).format(at)}</div><div className="text-[13px] text-muted">{new Intl.DateTimeFormat(loc, { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(at)}</div></div>
        {!mine && <button type="button" className="icon-btn h-8 w-8" aria-label={t("Remove {zone}", { zone: tz })} onClick={() => save(zones.filter((z) => z !== tz))}><X size={14} /></button>}
      </li>
    );
  };
  return (
    <div className="grid gap-4">
      <div className="card grid gap-2 p-4">
        <label className="flex items-center justify-between text-[13px] font-medium text-muted"><span>{shift ? t("Plan a meeting: move time {h}h from now", { h: `${shift > 0 ? "+" : ""}${shift}` }) : t("Plan a meeting: move time (now)")}</span>{shift !== 0 && <button type="button" className="pill h-7 px-3" onClick={() => setShift(0)}>{t("Back to now")}</button>}</label>
        <span className="flex items-center gap-3">
          <input type="range" min={-24} max={48} step={0.5} value={Math.min(48, Math.max(-24, shift))} onChange={(e) => setShift(+e.target.value)} aria-label={t("Hours from now")} className="flex-1" />
          {/* Past the slider: any number of hours, a year either way. */}
          <NumIn label="" name={t("Hours from now, typed")} value={shift} set={setShift} min={-8760} max={8760} step={0.25} className="field tabular h-9 w-24" />
        </span>
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("Clock style")}>{([[undefined, t("Browser default")], [false, t("24-hour")], [true, t("12-hour")]] as const).map(([v, l]) => <button key={String(v)} type="button" role="radio" aria-checked={h12 === v} className={`pill h-9 px-4 ${h12 === v ? "bg-brand text-brand-ink" : ""}`} onClick={() => setH12(v)}>{l}</button>)}</div>
      <ul className="grid gap-2">{row(here, true)}{zones.filter((z) => z !== here).map((z) => row(z))}</ul>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const z = all.find((x) => x.toLowerCase() === add.trim().toLowerCase()) ?? all.find((x) => x.toLowerCase().includes(add.trim().toLowerCase().replace(/ /g, "_"))); if (z && !zones.includes(z)) save([...zones, z]); setAdd(""); }}>
        <input list="kit-zones" value={add} onChange={(e) => setAdd(e.target.value)} placeholder={t("Add a city or time zone, e.g. Paris")} className="field min-w-[240px] flex-1" />
        <datalist id="kit-zones">{all.map((z) => <option key={z} value={z} />)}</datalist>
        <button type="submit" className="btn btn-primary"><Plus size={16} />{t("Add")}</button>
      </form>
    </div>
  );
}
