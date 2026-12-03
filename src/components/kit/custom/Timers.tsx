"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play, Plus, RotateCcw, Flag, X, Volume2 } from "lucide-react";

// Timers use setInterval, not requestAnimationFrame, so they keep counting in a
// background tab; the display is computed from performance.now(), never from ticks.

const pad = (n: number, w = 2) => String(Math.floor(n)).padStart(w, "0");
function clock(ms: number, cs = true) {
  const t = Math.max(0, ms), h = t / 3600000, m = (t % 3600000) / 60000, s = (t % 60000) / 1000;
  return `${h >= 1 ? `${pad(h)}:` : ""}${pad(m)}:${pad(s)}${cs ? `.${pad((t % 1000) / 10)}` : ""}`;
}

// Event handlers read the clock through this; render reads it only via useNow.
const tnow = () => performance.now();
const setTitle = (t: string) => { document.title = t; };

// The current time, refreshed every `ms` while `on`.
function useNow(on: boolean, ms = 33) {
  const [t, set] = useState(0);
  useEffect(() => {
    if (!on) return;
    const f = () => set(tnow()), first = setTimeout(f, 0), h = setInterval(f, ms);
    return () => { clearTimeout(first); clearInterval(h); };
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
  const [base, setBase] = useState(0); // ms banked before the current run
  const [since, setSince] = useState<number | null>(null);
  const [laps, setLaps] = useState<number[]>([]);
  const t = useNow(since !== null);
  const now = since === null ? base : base + Math.max(0, t - since);
  const toggle = useCallback(() => {
    if (since === null) setSince(tnow());
    else { setBase((b) => b + tnow() - since); setSince(null); }
  }, [since]);
  const lap = () => since !== null && setLaps((l) => [base + tnow() - since, ...l]);
  const reset = () => { setBase(0); setSince(null); setLaps([]); };
  useKeys({ Space: toggle, l: lap, r: reset });
  const splits = laps.map((t, i) => t - (laps[i + 1] ?? 0)), best = Math.min(...splits), worst = Math.max(...splits);
  return (
    <div className="grid gap-4">
      <Face text={clock(now)} sub="Space start/stop · L lap · R reset" />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={toggle}>{since === null ? <Play size={16} /> : <Pause size={16} />}{since === null ? (now ? "Resume" : "Start") : "Pause"}</button>
        <button type="button" className="btn" onClick={lap} disabled={since === null}><Flag size={16} />Lap</button>
        <button type="button" className="btn" onClick={reset} disabled={!now}><RotateCcw size={16} />Reset</button>
      </div>
      {laps.length > 0 && (
        <section aria-live="polite" className="card overflow-x-auto p-0">
          <table className="w-full text-[15px]"><thead><tr className="text-left text-muted"><th className="p-3">Lap</th><th className="p-3">Split</th><th className="p-3">Total</th></tr></thead>
            <tbody className="tabular">{laps.map((t, i) => (
              <tr key={laps.length - i} className="border-t border-line"><td className="p-3">{laps.length - i}</td><td className={`p-3 ${laps.length > 1 && splits[i] === best ? "text-[#15803d]" : laps.length > 1 && splits[i] === worst ? "text-[#b91c1c]" : ""}`}>{clock(splits[i])}</td><td className="p-3">{clock(t)}</td></tr>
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

export function Countdown() {
  const [h, setH] = useState(0), [m, setM] = useState(5), [s, setS] = useState(0);
  const total = (h * 3600 + m * 60 + s) * 1000;
  const [left, setLeft] = useState<number | null>(null); // ms left while paused
  const [end, setEnd] = useState<number | null>(null); // performance.now() deadline while running
  const [done, setDone] = useState(false);
  const t = useNow(end !== null, 100);
  const from = left && left > 0 ? left : total;
  const remaining = end !== null ? Math.min(from, end - t) : left ?? total;
  useEffect(() => {
    if (end === null) return;
    const h0 = setInterval(() => {
      if (tnow() >= end) { setEnd(null); setLeft(0); setDone(true); beep(4); }
    }, 100);
    return () => clearInterval(h0);
  }, [end]);
  useEffect(() => { setTitle(done ? "⏰ Time's up" : end !== null ? `${clock(remaining, false)} · Timer` : "Timer"); });
  const start = () => { if (!total && left === null) return; setDone(false); audio(); setEnd(tnow() + from); };
  const pause = () => { if (end === null) return; setLeft(end - tnow()); setEnd(null); };
  const reset = () => { setEnd(null); setLeft(null); setDone(false); };
  const preset = (min: number) => { reset(); setH(Math.floor(min / 60)); setM(min % 60); setS(0); };
  useKeys({ Space: () => (end === null ? start() : pause()), r: reset });
  return (
    <div className="grid gap-4">
      <Face text={clock(Math.max(0, remaining), false)} sub={done ? "Time's up" : end ? "Running · Space to pause" : "Set a time, then Start"} ratio={total ? 1 - Math.max(0, remaining) / total : 0} />
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <NumIn label="Hours" value={h} set={(n) => { reset(); setH(n); }} max={9999} />
        <NumIn label="Minutes" value={m} set={(n) => { reset(); setM(n); }} max={9999} />
        <NumIn label="Seconds" value={s} set={(n) => { reset(); setS(n); }} max={99999} />
        <div className="flex flex-wrap gap-2">{[1, 3, 5, 10, 15, 25, 30, 60].map((x) => <button key={x} type="button" className="pill h-9 px-3" onClick={() => preset(x)}>{x < 60 ? `${x} min` : "1 hour"}</button>)}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        {end === null ? <button type="button" className="btn btn-primary" onClick={start} disabled={!total}><Play size={16} />{left !== null && left > 0 ? "Resume" : "Start"}</button>
          : <button type="button" className="btn btn-primary" onClick={pause}><Pause size={16} />Pause</button>}
        <button type="button" className="btn" onClick={reset}><RotateCcw size={16} />Reset</button>
        <button type="button" className="btn" onClick={() => beep(2)}><Volume2 size={16} />Test sound</button>
      </div>
    </div>
  );
}

type Phase = "focus" | "short" | "long";
export function Pomodoro() {
  const [len, setLen] = useState({ focus: 25, short: 5, long: 15, every: 4 });
  const [phase, setPhase] = useState<Phase>("focus");
  const [count, setCount] = useState(0); // finished focus sessions
  const [end, setEnd] = useState<number | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [auto, setAuto] = useState(true);
  const total = len[phase] * 60000;
  const t = useNow(end !== null, 250);
  const remaining = end !== null ? Math.min(left ?? total, end - t) : left ?? total;
  const next = useCallback((from: Phase, c: number) => (from === "focus" ? ((c + 1) % len.every === 0 ? "long" : "short") : "focus") as Phase, [len.every]);
  useEffect(() => {
    if (end === null) return;
    const h = setInterval(() => {
      if (tnow() < end) return;
      beep(phase === "focus" ? 3 : 2, phase === "focus" ? 660 : 990);
      const c = phase === "focus" ? count + 1 : count, n = next(phase, count);
      setCount(c); setPhase(n); setLeft(null);
      setEnd(auto ? tnow() + len[n] * 60000 : null);
    }, 250);
    return () => clearInterval(h);
  }, [end, phase, count, auto, len, next]);
  useEffect(() => { setTitle(end !== null ? `${clock(remaining, false)} · ${phase === "focus" ? "Focus" : "Break"}` : "Pomodoro"); });
  const go = (p: Phase) => { setPhase(p); setEnd(null); setLeft(null); };
  const start = () => { audio(); setEnd(tnow() + (left ?? total)); };
  const pause = () => { if (end !== null) { setLeft(end - tnow()); setEnd(null); } };
  useKeys({ Space: () => (end === null ? start() : pause()) });
  const names: Record<Phase, string> = { focus: "Focus", short: "Short break", long: "Long break" };
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2" role="tablist">{(Object.keys(names) as Phase[]).map((p) => <button key={p} role="tab" aria-selected={phase === p} type="button" className={`pill h-9 px-4 ${phase === p ? "bg-brand text-brand-ink" : ""}`} onClick={() => go(p)}>{names[p]}</button>)}</div>
      <Face text={clock(Math.max(0, remaining), false)} sub={`${names[phase]} · ${count} focus session${count === 1 ? "" : "s"} done today`} ratio={1 - Math.max(0, remaining) / total} />
      <div className="flex flex-wrap gap-2">
        {end === null ? <button type="button" className="btn btn-primary" onClick={start}><Play size={16} />{left !== null ? "Resume" : "Start"}</button> : <button type="button" className="btn btn-primary" onClick={pause}><Pause size={16} />Pause</button>}
        <button type="button" className="btn" onClick={() => go(phase)}><RotateCcw size={16} />Reset</button>
        <button type="button" className="btn" onClick={() => { const n = next(phase, count); if (phase === "focus") setCount(count + 1); go(n); }}>Skip</button>
      </div>
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <NumIn label="Focus (min)" value={len.focus} set={(n) => setLen({ ...len, focus: Math.max(1, n) })} max={1440} />
        <NumIn label="Short break" value={len.short} set={(n) => setLen({ ...len, short: Math.max(1, n) })} max={720} />
        <NumIn label="Long break" value={len.long} set={(n) => setLen({ ...len, long: Math.max(1, n) })} max={720} />
        <NumIn label="Long break every" value={len.every} set={(n) => setLen({ ...len, every: Math.max(2, n) })} max={100} />
        <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />Start the next one automatically</label>
      </div>
    </div>
  );
}

export function Metronome() {
  const [bpm, setBpm] = useState(100), [beats, setBeats] = useState(4), [sub, setSub] = useState(1), [accent, setAccent] = useState(true);
  const [on, setOn] = useState(false), [beat, setBeat] = useState(-1);
  const st = useRef({ next: 0, n: 0, bpm, beats, sub, accent });
  useEffect(() => { Object.assign(st.current, { bpm, beats, sub, accent }); }, [bpm, beats, sub, accent]);
  useEffect(() => {
    if (!on) return;
    const ac = audio(); void ac.resume();
    const s = st.current; s.next = ac.currentTime + 0.06; s.n = 0;
    const timers: number[] = [];
    // Look-ahead scheduler: precise audio timing, loose JS timing.
    const h = setInterval(() => {
      while (s.next < ac.currentTime + 0.12) {
        const per = s.sub, i = s.n, isBeat = i % per === 0, b = Math.floor(i / per) % s.beats;
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = isBeat ? (b === 0 && s.accent ? 1600 : 1000) : 700;
        g.gain.setValueAtTime(isBeat ? 0.6 : 0.25, s.next); g.gain.exponentialRampToValueAtTime(0.0001, s.next + 0.05);
        o.connect(g).connect(ac.destination); o.start(s.next); o.stop(s.next + 0.06);
        if (isBeat) timers.push(window.setTimeout(() => setBeat(b), Math.max(0, (s.next - ac.currentTime) * 1000)));
        s.next += 60 / s.bpm / per; s.n++;
      }
    }, 25);
    return () => { clearInterval(h); timers.forEach(clearTimeout); setBeat(-1); };
  }, [on]);
  const taps = useRef<number[]>([]);
  const tap = () => {
    const t = tnow(); taps.current = [...taps.current.filter((x) => t - x < 3000), t].slice(-6);
    if (taps.current.length > 1) { const d = (taps.current[taps.current.length - 1] - taps.current[0]) / (taps.current.length - 1); setBpm(Math.round(Math.min(600, Math.max(10, 60000 / d)))); }
  };
  useKeys({ Space: () => setOn((x) => !x), t: tap });
  const name = bpm < 60 ? "Largo" : bpm < 76 ? "Adagio" : bpm < 108 ? "Andante / Moderato" : bpm < 120 ? "Allegretto" : bpm < 168 ? "Allegro" : bpm < 200 ? "Presto" : "Prestissimo";
  return (
    <div className="grid gap-4">
      <div className="card grid place-items-center gap-4 p-8">
        <div className="tabular text-[clamp(56px,12vw,104px)] font-semibold leading-none">{bpm}<span className="ms-2 text-[20px] font-medium text-muted">BPM</span></div>
        <div className="text-muted">{name}</div>
        <div className="flex gap-3" aria-hidden>{Array.from({ length: beats }, (_, i) => <span key={i} className={`h-5 w-5 rounded-full transition-colors duration-75 ${beat === i ? (i === 0 && accent ? "bg-brand scale-125" : "bg-ink") : "bg-surface-2"}`} />)}</div>
        <input type="range" min={20} max={300} value={bpm} onChange={(e) => setBpm(+e.target.value)} className="w-full max-w-[520px]" aria-label="Tempo" />
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={() => setOn(!on)}>{on ? <Pause size={16} /> : <Play size={16} />}{on ? "Stop" : "Start"}</button>
        <button type="button" className="btn" onClick={() => setBpm((b) => Math.max(1, b - 1))}>−1</button>
        <button type="button" className="btn" onClick={() => setBpm((b) => Math.min(600, b + 1))}>+1</button>
        <button type="button" className="btn" onClick={tap}>Tap tempo (T)</button>
      </div>
      <div className="card flex flex-wrap items-end gap-4 p-4">
        {/* The slider covers 20–300; any tempo from 1 to 600 can be typed, and any number of beats to a bar. */}
        <NumIn label="Tempo (BPM)" value={bpm} set={(n) => setBpm(Math.max(1, n))} max={600} />
        <NumIn label="Beats per bar" value={beats} set={(n) => setBeats(Math.max(1, n))} max={32} />
        <label className="grid gap-1 text-[13px] font-medium text-muted">Subdivision<select className="field w-40" value={sub} onChange={(e) => setSub(+e.target.value)}><option value={1}>Quarter notes</option><option value={2}>Eighths</option><option value={3}>Triplets</option><option value={4}>Sixteenths</option></select></label>
        <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" checked={accent} onChange={(e) => setAccent(e.target.checked)} />Accent the first beat</label>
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
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [zones, setZones] = useState<string[]>(readZones);
  const [add, setAdd] = useState("");
  const [shift, setShift] = useState(0); // hours from now, for planning
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(h); }, []);
  const save = (z: string[]) => { setZones(z); try { localStorage.setItem(ZKEY, JSON.stringify(z)); } catch { /* private mode */ } };
  const all = (() => { try { return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf("timeZone"); } catch { return COMMON; } })();
  const at = new Date(now + shift * 3600000), hereOff = offsetMin(here, at);
  const row = (tz: string, mine = false) => {
    const off = offsetMin(tz, at), diff = (off - hereOff) / 60, hr = +new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(at);
    return (
      <li key={tz} className="card flex flex-wrap items-center gap-x-4 gap-y-1 p-4">
        <span className="text-[22px]" aria-hidden>{hr >= 7 && hr < 19 ? "☀️" : "🌙"}</span>
        <div className="min-w-[160px] flex-1"><div className="font-semibold">{tz.split("/").pop()!.replace(/_/g, " ")}{mine && <span className="ms-2 text-[13px] text-muted">you</span>}</div><div className="text-[13px] text-muted">{tz} · UTC{off >= 0 ? "+" : "−"}{pad(Math.abs(off) / 60)}:{pad(Math.abs(off) % 60)}{!mine && ` · ${diff === 0 ? "same time" : `${diff > 0 ? "+" : ""}${diff}h`}`}</div></div>
        <div className="text-right"><div className="tabular text-[28px] font-semibold leading-none">{new Intl.DateTimeFormat(undefined, { timeZone: tz, hour: "2-digit", minute: "2-digit", second: shift ? undefined : "2-digit" }).format(at)}</div><div className="text-[13px] text-muted">{new Intl.DateTimeFormat(undefined, { timeZone: tz, weekday: "short", day: "numeric", month: "short" }).format(at)}</div></div>
        {!mine && <button type="button" className="icon-btn h-8 w-8" aria-label={`Remove ${tz}`} onClick={() => save(zones.filter((z) => z !== tz))}><X size={14} /></button>}
      </li>
    );
  };
  return (
    <div className="grid gap-4">
      <div className="card grid gap-2 p-4">
        <label className="flex items-center justify-between text-[13px] font-medium text-muted"><span>Plan a meeting: move time {shift ? `${shift > 0 ? "+" : ""}${shift}h from now` : "(now)"}</span>{shift !== 0 && <button type="button" className="pill h-7 px-3" onClick={() => setShift(0)}>Back to now</button>}</label>
        <span className="flex items-center gap-3">
          <input type="range" min={-24} max={48} step={0.5} value={Math.min(48, Math.max(-24, shift))} onChange={(e) => setShift(+e.target.value)} aria-label="Hours from now" className="flex-1" />
          {/* Past the slider: any number of hours, a year either way. */}
          <NumIn label="" name="Hours from now, typed" value={shift} set={setShift} min={-8760} max={8760} step={0.25} className="field tabular h-9 w-24" />
        </span>
      </div>
      <ul className="grid gap-2">{row(here, true)}{zones.filter((z) => z !== here).map((z) => row(z))}</ul>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const z = all.find((x) => x.toLowerCase() === add.trim().toLowerCase()) ?? all.find((x) => x.toLowerCase().includes(add.trim().toLowerCase().replace(/ /g, "_"))); if (z && !zones.includes(z)) save([...zones, z]); setAdd(""); }}>
        <input list="kit-zones" value={add} onChange={(e) => setAdd(e.target.value)} placeholder="Add a city or time zone, e.g. Paris" className="field min-w-[240px] flex-1" />
        <datalist id="kit-zones">{all.map((z) => <option key={z} value={z} />)}</datalist>
        <button type="submit" className="btn btn-primary"><Plus size={16} />Add</button>
      </form>
    </div>
  );
}
