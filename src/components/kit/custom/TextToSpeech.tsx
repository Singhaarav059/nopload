"use client";

// Text to Speech: the text read aloud by a voice the visitor picks — any of
// the device's voices, by language and accent, or the studio voice made on
// the server where the site has one (which can also be saved as a WAV file).
// The sentence being read is shown and its word marked as it is spoken.

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileUp, Loader2, Pause, Play, RotateCcw, SkipBack, SkipForward, Square, Volume2, X } from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { isNatural, quality, shortName, voiceId } from "@/lib/ai/voices";
import type { DeviceEngine, Engine, StudioEngine } from "@/lib/ai/speak";
import { save } from "../KitWorkspace";

const SAMPLE = "Hello! This is Nopload's text to speech. Pick a language and a voice, set the speed and pitch, then press Play. Everything runs on your device, and your text is never uploaded unless you choose the studio voice.";
const STORE = "nopload:tts";

type Prefs = { lang: string; voice: string; rate: number; pitch: number; volume: number; engine: "device" | "studio"; gap: number };
const DEFAULTS: Prefs = { lang: "", voice: "", rate: 1, pitch: 1, volume: 1, engine: "device", gap: 0 };

const load = (): Partial<Prefs> => { try { return JSON.parse(localStorage.getItem(STORE) ?? "{}"); } catch { return {}; } };
const keep = (p: Prefs) => { try { localStorage.setItem(STORE, JSON.stringify(p)); } catch { /* storage off */ } };

// A voice's name without the accent its group already names: "Eddy (English (United States))" is "Eddy".
const label = (v: SpeechSynthesisVoice) => shortName(v).replace(/\s*\((?:[^()]|\([^()]*\))*\)\s*$/, "") || v.name;
const baseOf = (l: string) => l.replace("_", "-").toLowerCase().split("-")[0];
const tagOf = (l: string) => l.replace("_", "-");

function langName(tag: string, page = "en") {
  try { return new Intl.DisplayNames([page], { type: "language" }).of(tag) ?? tag; } catch { return tag; }
}

// The language a text is written in, by its script (Latin text stays with the chosen language).
function scriptLang(text: string): string | null {
  const t = text.slice(0, 2000);
  const tests: [RegExp, string][] = [[/[ऀ-ॿ]/, "hi"], [/[ঀ-৿]/, "bn"], [/[஀-௿]/, "ta"], [/[ఀ-౿]/, "te"], [/[઀-૿]/, "gu"], [/[਀-੿]/, "pa"], [/[ಀ-೿]/, "kn"], [/[ഀ-ൿ]/, "ml"],
    [/[؀-ۿ]/, "ar"], [/[֐-׿]/, "he"], [/[฀-๿]/, "th"], [/[぀-ヿ]/, "ja"], [/[가-힯]/, "ko"], [/[一-鿿]/, "zh"], [/[Ѐ-ӿ]/, "ru"], [/[Ͱ-Ͽ]/, "el"]];
  let best: [string, number] | null = null;
  for (const [re, l] of tests) { const n = (t.match(new RegExp(re.source, "g")) ?? []).length; if (n > 3 && (!best || n > best[1])) best = [l, n]; }
  return best?.[0] ?? null;
}

// Sentences with where each starts, so the word being spoken can be found in the text.
function sentencesOf(text: string, lang: string): { text: string; at: number }[] {
  const out: { text: string; at: number }[] = [];
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: string }) => { segment(t: string): Iterable<{ segment: string; index: number }> } }).Segmenter;
  const parts = Seg ? [...new Seg(lang || "en", { granularity: "sentence" }).segment(text)].map((p) => ({ text: p.segment, at: p.index })) : [...text.matchAll(/[^.!?\n]+[.!?]*\s*/g)].map((m) => ({ text: m[0], at: m.index ?? 0 }));
  for (const p of parts) {
    // Long sentences are cut at commas so a voice never stalls on a wall of text.
    if (p.text.length <= 320) { if (p.text.trim()) out.push(p); continue; }
    let start = 0;
    while (start < p.text.length) {
      let end = Math.min(p.text.length, start + 300);
      if (end < p.text.length) { const cut = p.text.lastIndexOf(",", end); const sp = p.text.lastIndexOf(" ", end); end = cut > start + 80 ? cut + 1 : sp > start + 80 ? sp + 1 : end; }
      const piece = p.text.slice(start, end);
      if (piece.trim()) out.push({ text: piece, at: p.at + start });
      start = end;
    }
  }
  return out;
}

export default function TextToSpeech({ tool }: { tool: KitTool }) {
  void tool;
  const [text, setText] = useState(SAMPLE);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [studioLangs, setStudioLangs] = useState<string[]>([]);
  const [state, setState] = useState<"idle" | "playing" | "paused">("idle");
  const [at, setAt] = useState(0); // the sentence being read
  const [word, setWord] = useState<[number, number] | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<number | null>(null);
  const engine = useRef<Engine | null>(null);
  const run = useRef(0);
  const noSynth = typeof window !== "undefined" && !("speechSynthesis" in window);

  // Saved choices, the device's voices (they arrive late in Chrome) and the studio voice's languages.
  useEffect(() => {
    const read = () => setVoices(speechSynthesis.getVoices());
    // After this render: the saved choices and the voices already known.
    queueMicrotask(() => { setPrefs((p) => ({ ...p, ...load() })); if ("speechSynthesis" in window) read(); });
    if (!("speechSynthesis" in window)) return;
    speechSynthesis.addEventListener?.("voiceschanged", read);
    import("@/lib/ai/cloud").then((c) => c.studioLanguages()).then(setStudioLangs).catch(() => {});
    return () => { speechSynthesis.removeEventListener?.("voiceschanged", read); run.current++; speechSynthesis.cancel(); };
  }, []);
  const set = (p: Partial<Prefs>) => setPrefs((old) => { const n = { ...old, ...p }; keep(n); return n; });

  // Languages the device has voices for, named in the page's language, the visitor's own first.
  const page = typeof document !== "undefined" ? document.documentElement.lang || "en" : "en";
  const langs = useMemo(() => {
    const by = new Map<string, number>();
    for (const v of voices) by.set(baseOf(v.lang), (by.get(baseOf(v.lang)) ?? 0) + 1);
    for (const l of studioLangs) if (!by.has(l)) by.set(l, 0);
    const mine = typeof navigator !== "undefined" ? navigator.languages.map(baseOf) : [];
    return [...by].map(([code, n]) => ({ code, n, name: langName(code, page) }))
      .sort((a, b) => Number(mine.includes(b.code)) - Number(mine.includes(a.code)) || a.name.localeCompare(b.name));
  }, [voices, studioLangs, page]);
  const detected = scriptLang(text);
  const lang = prefs.lang || detected || (typeof navigator !== "undefined" ? baseOf(navigator.language) : "en");
  const studioOk = studioLangs.includes(lang);
  const useStudio = prefs.engine === "studio" && studioOk;

  // This language's voices by accent, the most natural first.
  const groups = useMemo(() => {
    const by = new Map<string, SpeechSynthesisVoice[]>();
    for (const v of voices.filter((x) => baseOf(x.lang) === lang)) by.set(tagOf(v.lang), [...(by.get(tagOf(v.lang)) ?? []), v]);
    return [...by].map(([tag, vs]) => ({ tag, name: langName(tag, page), voices: vs.sort((a, b) => quality(b) - quality(a) || a.name.localeCompare(b.name)) }))
      .sort((a, b) => Math.max(...b.voices.map(quality)) - Math.max(...a.voices.map(quality)) || a.name.localeCompare(b.name));
  }, [voices, lang, page]);
  const all = groups.flatMap((g) => g.voices);
  const voice = all.find((v) => voiceId(v) === prefs.voice) ?? all[0];

  const sentences = useMemo(() => sentencesOf(text, lang), [text, lang]);
  const totalWords = text.trim() ? text.trim().split(/\s+/).length : 0;
  const minutes = totalWords / (160 * prefs.rate);

  async function makeEngine(): Promise<Engine | null> {
    const mod = await import("@/lib/ai/speak");
    if (useStudio) return new mod.StudioEngine(lang) as StudioEngine;
    if (noSynth) return null;
    const e = new mod.DeviceEngine(speechSynthesis, voice, voice?.lang ?? lang) as DeviceEngine;
    e.pitch = prefs.pitch;
    e.volume = prefs.volume;
    return e;
  }

  async function play(from = at) {
    stop(false);
    setError("");
    if (!sentences.length) return;
    const id = ++run.current;
    const e = await makeEngine();
    if (!e) { setError("This browser has no speech voices. Try Chrome, Edge or Safari."); return; }
    engine.current = e;
    setState("playing");
    for (let i = Math.max(0, Math.min(from, sentences.length - 1)); i < sentences.length; i++) {
      if (id !== run.current) return;
      setAt(i);
      const s = sentences[i];
      e.ahead?.(sentences.slice(i + 1, i + 4).map((x) => x.text));
      try {
        await e.say({ passage: 0, text: s.text, at: s.at, style: "body", before: 0, after: 0 }, prefs.rate, (a, b) => id === run.current && setWord([a, b]));
      } catch (err) {
        if (id !== run.current) return;
        setError(useStudio ? "The studio voice isn't answering right now; switch to a device voice." : String((err as Error)?.message || err));
        break;
      }
      if (prefs.gap > 0 && id === run.current) await new Promise((ok) => setTimeout(ok, prefs.gap * 1000));
    }
    if (id === run.current) { setState("idle"); setWord(null); setAt(0); engine.current = null; }
  }
  function pause() { engine.current?.pause(); setState("paused"); }
  function resume() { engine.current?.resume(); setState("playing"); }
  function stop(reset = true) {
    run.current++;
    engine.current?.stop();
    engine.current = null;
    if (reset) { setState("idle"); setWord(null); }
  }
  const jump = (d: number) => { const n = Math.max(0, Math.min(sentences.length - 1, at + d)); setAt(n); if (state !== "idle") void play(n); };

  // A voice's sample, in its own language where we can.
  async function preview(v: SpeechSynthesisVoice | undefined) {
    if (!v || noSynth) return;
    stop();
    const u = new SpeechSynthesisUtterance(baseOf(v.lang) === "en" ? `Hi, I'm ${label(v)}.` : (sentences[0]?.text ?? label(v)).slice(0, 120));
    u.voice = v; u.lang = v.lang; u.rate = prefs.rate; u.pitch = prefs.pitch; u.volume = prefs.volume;
    speechSynthesis.speak(u);
  }

  // The studio voice, sentence group by group, joined into one WAV.
  async function download() {
    setError("");
    const chunks: string[] = [];
    let cur = "";
    for (const s of sentences) { if ((cur + s.text).length > 600 && cur) { chunks.push(cur); cur = ""; } cur += s.text; }
    if (cur.trim()) chunks.push(cur);
    if (!chunks.length) return;
    setSaving(0);
    try {
      const { decodeAudio, makeBuffer, wav } = await import("@/lib/kit/lib/audio");
      const parts: AudioBuffer[] = [];
      for (let i = 0; i < chunks.length; i++) {
        const r = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ task: "speak", text: chunks[i], language: lang }) });
        if (r.status === 429) throw new Error("Today's studio-voice allowance is used up; try again tomorrow, or use a device voice.");
        if (!r.ok || !(r.headers.get("Content-Type") ?? "").startsWith("audio/")) throw new Error("The studio voice isn't answering right now.");
        parts.push(await decodeAudio(await r.blob()));
        setSaving((i + 1) / chunks.length);
      }
      const rate = parts[0].sampleRate;
      const gap = Math.round(rate * Math.max(0.15, prefs.gap));
      const out = makeBuffer(1, parts.reduce((n, b) => n + b.length + gap, 0), rate);
      let o = 0;
      const d = out.getChannelData(0);
      for (const b of parts) { d.set(b.getChannelData(0), o); o += b.length + gap; }
      save(wav(out), "speech.wav");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(null);
    }
  }

  async function openFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 2_000_000) { setError("That file is over 2 MB of text; paste part of it instead."); return; }
    setText(await f.text());
  }

  const cur = sentences[at];
  return (
    <div className="kw kw-split" data-kit-tool="text-to-speech">
      <div className="kw-main">
        <div className="card kw-area">
          <span className="kw-area-head">
            <label className="kw-area-label" htmlFor="tts-text">Text</label>
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="kw-count tabular">{[...text].length.toLocaleString()} chars · {totalWords.toLocaleString()} words · about {minutes < 1 ? `${Math.max(1, Math.round(minutes * 60))} s` : `${Math.round(minutes)} min`}</span>
              <label className="btn btn-quiet btn-sm cursor-pointer"><FileUp size={14} /> Open .txt<input type="file" accept=".txt,.md,.srt,.vtt,text/plain" className="sr-only" onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
              {text ? <button type="button" className="btn btn-quiet btn-sm" onClick={() => { stop(); setText(""); }}><X size={14} /> Clear</button> : <button type="button" className="btn btn-quiet btn-sm" onClick={() => setText(SAMPLE)}>Sample</button>}
            </span>
          </span>
          {state === "idle" ? (
            <textarea id="tts-text" className="field min-h-[220px] resize-y text-[15px] leading-relaxed" rows={9} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type or paste the text to read aloud" lang={lang} />
          ) : (
            <div className="field min-h-[220px] overflow-auto whitespace-pre-wrap text-[15px] leading-relaxed" lang={lang} aria-label="Text being read">
              {text.slice(0, cur?.at ?? 0)}
              <mark className="rounded bg-surface-2 text-ink">
                {cur && word && word[0] >= cur.at && word[1] <= cur.at + cur.text.length ? (
                  <>{text.slice(cur.at, word[0])}<span className="rounded bg-ink px-0.5 text-surface">{text.slice(word[0], word[1])}</span>{text.slice(word[1], cur.at + cur.text.length)}</>
                ) : cur?.text}
              </mark>
              {text.slice(cur ? cur.at + cur.text.length : 0)}
            </div>
          )}
        </div>

        <div className="card flex flex-wrap items-center gap-2 p-3" role="group" aria-label="Playback">
          {state === "playing" ? (
            <button type="button" className="btn btn-primary" onClick={pause}><Pause size={16} /> Pause</button>
          ) : state === "paused" ? (
            <button type="button" className="btn btn-primary" onClick={resume}><Play size={16} /> Resume</button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => void play(0)} disabled={!text.trim() || (!useStudio && noSynth)}><Play size={16} /> Play</button>
          )}
          <button type="button" className="btn btn-quiet" onClick={() => stop()} disabled={state === "idle"}><Square size={15} /> Stop</button>
          <button type="button" className="icon-btn" aria-label="Previous sentence" onClick={() => jump(-1)} disabled={!sentences.length}><SkipBack size={16} /></button>
          <button type="button" className="icon-btn" aria-label="Next sentence" onClick={() => jump(1)} disabled={!sentences.length}><SkipForward size={16} /></button>
          <span className="ms-auto text-[13px] text-muted tabular">Sentence {sentences.length ? at + 1 : 0} of {sentences.length}</span>
          {studioOk && (
            <button type="button" className="btn btn-quiet" onClick={download} disabled={saving !== null || !text.trim()}>
              {saving !== null ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
              {saving !== null ? `Making audio ${Math.round(saving * 100)}%` : "Download WAV"}
            </button>
          )}
        </div>
        {error && <p role="alert" className="card border-danger/40 p-3 text-[14px] text-danger">{error}</p>}
        {!studioOk && <p className="text-[13px] text-muted">Device voices play here but browsers don&apos;t let a page record them. To save the speech as a file, use a language the studio voice speaks{studioLangs.length ? ` (${studioLangs.map((l) => langName(l, page)).join(", ")})` : ""}, or record it with Voice Recorder.</p>}
      </div>

      <aside className="kw-panel" aria-label="Voice settings">
        <div className="kw-panel-head">
          <h2 className="kw-panel-title">Voice</h2>
          <button type="button" className="kw-reset" onClick={() => set({ ...DEFAULTS })}><RotateCcw size={13} /> Reset</button>
        </div>
        <div className="kw-opts">
          <label className="grid gap-1.5 text-[13px] font-medium text-muted">
            Language
            <select className="field" value={prefs.lang} onChange={(e) => { stop(); set({ lang: e.target.value, voice: "" }); }}>
              <option value="">Detect from the text{detected ? ` (${langName(detected, page)})` : ""}</option>
              {langs.map((l) => <option key={l.code} value={l.code}>{l.name}{l.n ? ` · ${l.n} voice${l.n === 1 ? "" : "s"}` : " · studio voice"}</option>)}
            </select>
          </label>
          {studioOk && (
            <fieldset className="grid gap-1.5 text-[13px] font-medium text-muted">
              <legend className="mb-1.5">Engine</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["device", "studio"] as const).map((k) => (
                  <label key={k} className={`pill h-9 cursor-pointer justify-center ${prefs.engine === k ? "border-ink text-ink" : ""}`}>
                    <input type="radio" name="tts-engine" className="sr-only" checked={prefs.engine === k} onChange={() => { stop(); set({ engine: k }); }} />
                    {k === "device" ? "Device voice" : "Studio voice"}
                  </label>
                ))}
              </div>
              <span className="kw-help">{useStudio ? "Made on our server from the text being read; can be downloaded." : "Stays on your device; nothing is sent."}</span>
            </fieldset>
          )}
          {!useStudio && (
            <div className="grid gap-1.5 text-[13px] font-medium text-muted">
              <label htmlFor="tts-voice">Voice</label>
              <span className="flex gap-2">
                <select id="tts-voice" className="field min-w-0 flex-1" value={voice ? voiceId(voice) : ""} disabled={!all.length} onChange={(e) => { stop(); set({ voice: e.target.value }); }}>
                  {!all.length && <option value="">{noSynth ? "No voices in this browser" : voices.length ? `No ${langName(lang, page)} voice on this device` : "Loading voices…"}</option>}
                  {groups.map((g) => (
                    <optgroup key={g.tag} label={g.name}>
                      {g.voices.map((v) => <option key={voiceId(v)} value={voiceId(v)}>{label(v)}{isNatural(v) ? " · natural" : ""}{v.localService ? "" : " · online"}</option>)}
                    </optgroup>
                  ))}
                </select>
                <button type="button" className="icon-btn shrink-0" aria-label="Hear this voice" onClick={() => preview(voice)} disabled={!voice}><Volume2 size={16} /></button>
              </span>
              <span className="kw-help">{all.length ? `${all.length} ${langName(lang, page)} voice${all.length === 1 ? "" : "s"} on this device. Voices marked online are streamed by your browser's maker.` : "Your system can add voices: on Windows, Settings › Time & language › Speech; on a Mac, System Settings › Accessibility › Spoken Content; on Android, Text-to-speech settings."}</span>
            </div>
          )}
          <Slider label="Speed" value={prefs.rate} min={0.5} max={2.5} step={0.05} unit="×" onChange={(rate) => set({ rate })} />
          {!useStudio && <Slider label="Pitch" value={prefs.pitch} min={0} max={2} step={0.05} onChange={(pitch) => set({ pitch })} />}
          {!useStudio && <Slider label="Volume" value={prefs.volume} min={0} max={1} step={0.05} unit="" onChange={(volume) => set({ volume })} />}
          <Slider label="Pause between sentences" value={prefs.gap} min={0} max={3} step={0.1} unit="s" onChange={(gap) => set({ gap })} />
        </div>
        <span className="kw-help">Changes apply from the next sentence. Your choices are remembered on this device.</span>
      </aside>
    </div>
  );
}

function Slider({ label, value, min, max, step, unit = "", onChange }: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }) {
  const id = `tts-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span className="flex items-center justify-between"><label htmlFor={id}>{label}</label><span className="tabular text-ink">{value.toFixed(step < 0.1 ? 2 : 1)}{unit}</span></span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} className="h-8 accent-(--brand)" />
    </div>
  );
}
