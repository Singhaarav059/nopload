"use client";

// Text to Speech: the text read aloud by a voice the visitor picks — any of
// the device's voices, by language and accent, or the studio voice made on
// the server where the site has one (which can also be saved as a WAV file).
// The voice always speaks its own language: text written in another language
// is translated first (on the device where the browser can, see
// src/lib/ai/translate-text.ts), shown, and can be edited or switched off.
// The sentence being read is shown and its word marked as it is spoken.

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileUp, Languages, Loader2, Pause, Play, RotateCcw, SkipBack, SkipForward, Square, Volume2, X } from "lucide-react";
import type { KitTool } from "@/lib/kit/types";
import { genderOf, isNatural, quality, shortName, voiceId, type Gender } from "@/lib/ai/voices";
import { studioVoice, studioVoicesFor, voiceName, type StudioVoice } from "@/lib/ai/studio-voices";
import type { DeviceEngine, Engine, StudioEngine } from "@/lib/ai/speak";
import { detectLanguage, deviceAvailability, hasDeviceTranslator, NeedsServer, NoTranslator, translateText } from "@/lib/ai/translate-text";
import { save } from "../KitWorkspace";
import { N_, useKitT } from "../words";

// The sample is shown, and read, in the page language.
const SAMPLE = N_("Hello! This is AllKit's text to speech. Pick a language and a voice, set the speed and pitch, then press Play. Pick a voice in another language and the text is translated into it first. Everything runs on your device, and your text is never uploaded unless you choose the studio voice or server translation.");
const STORE = "nopload:tts";

// translate: put the text into the voice's language; server: the visitor agreed to server translation
// where the browser can't translate; src: the text's language when the visitor sets it ("" = detect);
// studio: the named studio voice ("" = the standard one); gender: only female or male voices ("" = any).
type Prefs = { lang: string; voice: string; rate: number; pitch: number; volume: number; engine: "device" | "studio"; gap: number; translate: boolean; server: boolean; src: string; studio: string; gender: Gender };
const DEFAULTS: Prefs = { lang: "", voice: "", rate: 1, pitch: 1, volume: 1, engine: "device", gap: 0, translate: true, server: false, src: "", studio: "", gender: "" };
const GENDER: Record<Gender, string> = { "": N_("Any"), f: N_("Female"), m: N_("Male") };
// What a named studio voice says when previewed.
const HELLO: Record<string, (n: string) => string> = { en: (n) => `Hi, I'm ${n}. This is how I sound.`, es: (n) => `Hola, soy ${n}. Así suena mi voz.` };
const regionName = (lang: string, region: string, page: string) => { try { return new Intl.DisplayNames([page], { type: "language" }).of(`${lang}-${region}`) ?? region; } catch { return region; } };
type Spoken = { key: string; text: string; engine: "device" | "server" };
type TState = "" | "working" | "download" | "server" | "none" | "failed";

const load = (): Partial<Prefs> => { try { return JSON.parse(localStorage.getItem(STORE) ?? "{}"); } catch { return {}; } };
const keep = (p: Prefs) => { try { localStorage.setItem(STORE, JSON.stringify(p)); } catch { /* storage off */ } };

// A voice's name without the accent its group already names: "Eddy (English (United States))" is "Eddy".
const label = (v: SpeechSynthesisVoice) => shortName(v).replace(/\s*\((?:[^()]|\([^()]*\))*\)\s*$/, "") || v.name;
const baseOf = (l: string) => l.replace("_", "-").toLowerCase().split("-")[0];
const tagOf = (l: string) => l.replace("_", "-");

function langName(tag: string, page = "en") {
  try { return new Intl.DisplayNames([page], { type: "language" }).of(tag) ?? tag; } catch { return tag; }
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
  const t = useKitT();
  const [text, setText] = useState(() => t(SAMPLE));
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [studioLangs, setStudioLangs] = useState<string[]>([]);
  const [voiceLangs, setVoiceLangs] = useState<string[]>([]); // languages the named studio voices speak
  const [state, setState] = useState<"idle" | "playing" | "paused">("idle");
  const [at, setAt] = useState(0); // the sentence being read
  const [word, setWord] = useState<[number, number] | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<number | null>(null);
  const [found, setFound] = useState<string | null>(null); // the text's language, detected
  const [spoken, setSpoken] = useState<Spoken | null>(null); // the text in the voice's language
  const [tState, setTState] = useState<TState>("");
  const [tProgress, setTProgress] = useState(0);
  const tRun = useRef(0);
  const onDevice = typeof window !== "undefined" && hasDeviceTranslator();
  const engine = useRef<Engine | null>(null);
  const run = useRef(0);
  const noSynth = typeof window !== "undefined" && !("speechSynthesis" in window);

  // Saved choices, the device's voices (they arrive late in Chrome) and the studio voice's languages.
  useEffect(() => {
    const read = () => setVoices(speechSynthesis.getVoices());
    // After this render: the saved choices and the voices already known.
    queueMicrotask(() => { setPrefs((p) => ({ ...p, ...load() })); if ("speechSynthesis" in window) read(); });
    if (!("speechSynthesis" in window)) return;
    const reading = run; // a counter, not a node: the cleanup stops whatever is speaking then
    speechSynthesis.addEventListener?.("voiceschanged", read);
    import("@/lib/ai/cloud").then((c) => { void c.studioLanguages().then(setStudioLangs); void c.studioVoiceLanguages().then(setVoiceLangs); }).catch(() => {});
    return () => { speechSynthesis.removeEventListener?.("voiceschanged", read); reading.current++; speechSynthesis.cancel(); };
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
  // The text's language, a moment after typing stops.
  useEffect(() => {
    let live = true;
    const h = setTimeout(() => void detectLanguage(text).then((l) => live && setFound(l)), 300);
    return () => { live = false; clearTimeout(h); };
  }, [text]);
  const src = prefs.src || found;
  const detected = src;
  const lang = prefs.lang || src || (typeof navigator !== "undefined" ? baseOf(navigator.language) : "en");
  const studioOk = studioLangs.includes(lang);
  const useStudio = prefs.engine === "studio" && studioOk;

  // This language's voices by accent, the most natural first; only female or male ones when asked.
  const inLang = useMemo(() => voices.filter((x) => baseOf(x.lang) === lang), [voices, lang]);
  const groups = useMemo(() => {
    const by = new Map<string, SpeechSynthesisVoice[]>();
    for (const v of inLang.filter((x) => !prefs.gender || genderOf(x) === prefs.gender)) by.set(tagOf(v.lang), [...(by.get(tagOf(v.lang)) ?? []), v]);
    return [...by].map(([tag, vs]) => ({ tag, name: langName(tag, page), voices: vs.sort((a, b) => quality(b) - quality(a) || a.name.localeCompare(b.name)) }))
      .sort((a, b) => Math.max(...b.voices.map(quality)) - Math.max(...a.voices.map(quality)) || a.name.localeCompare(b.name));
  }, [inLang, prefs.gender, page]);
  const all = groups.flatMap((g) => g.voices);
  const voice = all.find((v) => voiceId(v) === prefs.voice) ?? all[0];
  // The named studio voices in this language (English and Spanish), by accent, female or male as asked.
  const named = useMemo(() => (voiceLangs.includes(lang) ? studioVoicesFor(lang) : []), [voiceLangs, lang]);
  const namedShown = named.filter((x) => !prefs.gender || x.gender === prefs.gender);
  const namedGroups = useMemo(() => {
    const by = new Map<string, StudioVoice[]>();
    for (const x of namedShown) by.set(x.region, [...(by.get(x.region) ?? []), x]);
    return [...by].map(([region, vs]) => ({ region, name: regionName(lang, region, page), voices: vs }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [named, prefs.gender, lang, page]);
  const picked = studioVoice(prefs.studio);
  const studioPick = picked && namedShown.includes(picked) ? picked : prefs.gender && namedShown.length ? namedShown[0] : undefined;

  // What the voice says: the text, or its translation into the voice's language.
  const target = useStudio ? lang : voice?.lang ?? lang;
  const targetTag = /^zh-(tw|hk|mo)/i.test(target) ? "zh-Hant" : baseOf(target);
  const needs = prefs.translate && !!src && !!text.trim() && baseOf(src) !== baseOf(target);
  const tKey = needs ? `${src}>${targetTag}|${text}` : "";
  const ready = needs && spoken?.key === tKey;
  const said = needs ? (ready ? spoken.text : "") : text;
  const sentences = useMemo(() => sentencesOf(said, lang), [said, lang]);
  const totalWords = text.trim() ? text.trim().split(/\s+/).length : 0;

  // The translation; `click`: a press, which lets the browser download a language pack.
  async function translate(click: boolean, server = prefs.server): Promise<string | null> {
    if (!needs) return text;
    if (spoken?.key === tKey) return spoken.text;
    const id = ++tRun.current, key = tKey, from = src!, to = target;
    setTState("working"); setTProgress(0);
    try {
      if (click) void detectLanguage(text, true); // lets the detector download for next time
      const a = await deviceAvailability(from, to);
      if (!click && (a === "downloadable" || a === "downloading")) { if (id === tRun.current) setTState("download"); return null; }
      const r = await translateText(text, from, to, { server, progress: (f) => id === tRun.current && setTProgress(f) });
      if (id !== tRun.current) return null;
      setSpoken({ key, text: r.text, engine: r.engine }); setTState("");
      return r.text;
    } catch (e) {
      if (id !== tRun.current) return null;
      if (!(e instanceof NeedsServer || e instanceof NoTranslator)) console.warn("Translation failed", e);
      setTState(e instanceof NeedsServer ? "server" : e instanceof NoTranslator ? "none" : "failed");
      return null;
    }
  }
  // As the text or the voice's language changes: translate again (on the device, or the server once agreed).
  useEffect(() => {
    if (!tKey || spoken?.key === tKey) return;
    const h = setTimeout(() => void translate(false), prefs.server && !onDevice ? 1200 : 500);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tKey, prefs.server]);
  const minutes = totalWords / (160 * prefs.rate);

  async function makeEngine(): Promise<Engine | null> {
    const mod = await import("@/lib/ai/speak");
    if (useStudio) return new mod.StudioEngine(lang, studioPick?.id ?? "") as StudioEngine;
    if (noSynth) return null;
    const e = new mod.DeviceEngine(speechSynthesis, voice, voice?.lang ?? lang) as DeviceEngine;
    e.pitch = prefs.pitch;
    e.volume = prefs.volume;
    return e;
  }

  async function play(from = at) {
    stop(false);
    setError("");
    // Never read the text in the wrong language: translate first, or stop here and say why.
    const words = needs && !ready ? await translate(true) : said;
    if (words === null) return;
    const list = words === said ? sentences : sentencesOf(words, lang);
    if (!list.length) return;
    const id = ++run.current;
    const e = await makeEngine();
    if (!e) { setError(t("This browser has no speech voices. Try Chrome, Edge or Safari.")); return; }
    engine.current = e;
    setState("playing");
    for (let i = Math.max(0, Math.min(from, list.length - 1)); i < list.length; i++) {
      if (id !== run.current) return;
      setAt(i);
      const s = list[i];
      e.ahead?.(list.slice(i + 1, i + 4).map((x) => x.text));
      try {
        await e.say({ passage: 0, text: s.text, at: s.at, style: "body", before: 0, after: 0 }, prefs.rate, (a, b) => id === run.current && setWord([a, b]));
      } catch (err) {
        if (id !== run.current) return;
        setError(useStudio ? ((err as Error)?.message === "429" ? (studioPick ? t("Today's allowance for the named studio voices is used up; pick Standard or a device voice.") : t("Today's studio-voice allowance is used up; try again tomorrow, or use a device voice.")) : t("The studio voice isn't answering right now; switch to a device voice.")) : String((err as Error)?.message || err));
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

  // A named studio voice introducing itself (made once on the server, then kept in its cache).
  const hello = useRef<HTMLAudioElement | null>(null);
  async function previewStudio(x: StudioVoice | undefined) {
    if (!x) return;
    stop(); setError("");
    try {
      const r = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ task: "speak", text: HELLO[x.lang](voiceName(x)), language: x.lang, voice: x.id }) });
      if (!r.ok || !(r.headers.get("Content-Type") ?? "").startsWith("audio/")) throw new Error(r.status === 429 ? t("Today's allowance for the named studio voices is used up.") : t("The studio voice isn't answering right now."));
      const url = URL.createObjectURL(await r.blob());
      hello.current?.pause();
      const a = (hello.current = new Audio(url));
      a.onended = () => URL.revokeObjectURL(url);
      await a.play();
    } catch (e) { setError((e as Error).message); }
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
        const r = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ task: "speak", text: chunks[i], language: lang, ...(studioPick ? { voice: studioPick.id } : {}) }) });
        if (r.status === 429) throw new Error(studioPick ? t("Today's allowance for the named studio voices is used up; pick Standard or a device voice.") : t("Today's studio-voice allowance is used up; try again tomorrow, or use a device voice."));
        if (!r.ok || !(r.headers.get("Content-Type") ?? "").startsWith("audio/")) throw new Error(t("The studio voice isn't answering right now."));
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
    if (f.size > 2_000_000) { setError(t("That file is over 2 MB of text; paste part of it instead.")); return; }
    setText(await f.text());
  }
  const edit = (v: string) => { if (state !== "idle") stop(); setText(v); };

  const cur = sentences[at];
  const reading = (
    <div className="field min-h-[220px] overflow-auto whitespace-pre-wrap text-[15px] leading-relaxed" lang={lang} aria-label={t("Text being read")}>
      {said.slice(0, cur?.at ?? 0)}
      <mark className="rounded bg-surface-2 text-ink">
        {cur && word && word[0] >= cur.at && word[1] <= cur.at + cur.text.length ? (
          <>{said.slice(cur.at, word[0])}<span className="rounded bg-ink px-0.5 text-surface">{said.slice(word[0], word[1])}</span>{said.slice(word[1], cur.at + cur.text.length)}</>
        ) : cur?.text}
      </mark>
      {said.slice(cur ? cur.at + cur.text.length : 0)}
    </div>
  );
  const srcName = src ? langName(src, page) : "";
  const toName = langName(targetTag === "zh-Hant" ? "zh-Hant" : baseOf(target), page);
  return (
    <div className="kw kw-split" data-kit-tool="text-to-speech">
      <div className="kw-main">
        <div className="card kw-area">
          <span className="kw-area-head">
            <label className="kw-area-label" htmlFor="tts-text">{t("Text")}</label>
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="kw-count tabular">{minutes < 1
                ? t("{c} chars · {w} words · about {n} s", { c: [...text].length.toLocaleString(), w: totalWords.toLocaleString(), n: Math.max(1, Math.round(minutes * 60)) })
                : t("{c} chars · {w} words · about {n} min", { c: [...text].length.toLocaleString(), w: totalWords.toLocaleString(), n: Math.round(minutes) })}</span>
              <label className="btn btn-quiet btn-sm cursor-pointer"><FileUp size={14} /> {t("Open .txt")}<input type="file" accept=".txt,.md,.srt,.vtt,text/plain" className="sr-only" onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
              {text ? <button type="button" className="btn btn-quiet btn-sm" onClick={() => { stop(); setText(""); }}><X size={14} /> {t("Clear")}</button> : <button type="button" className="btn btn-quiet btn-sm" onClick={() => setText(t(SAMPLE))}>{t("Sample")}</button>}
            </span>
          </span>
          {state === "idle" || needs ? (
            <textarea id="tts-text" className={`field resize-y text-[15px] leading-relaxed ${needs ? "min-h-[140px]" : "min-h-[220px]"}`} rows={needs ? 6 : 9} value={text} onChange={(e) => edit(e.target.value)} placeholder={t("Type or paste the text to read aloud, in any language")} lang={src ?? undefined} />
          ) : reading}
          <span className="kw-help">{src ? (prefs.src ? t("Written in {lang}.", { lang: srcName }) : t("Written in {lang} (detected).", { lang: srcName })) : text.trim() ? t("Couldn't tell which language this is; choose it under “Text is in”.") : ""}</span>
        </div>

        {needs && (
          <div className="card kw-area" data-tts-translation>
            <span className="kw-area-head">
              <label className="kw-area-label" htmlFor="tts-spoken"><Languages size={14} className="me-1 inline" aria-hidden />{t("Spoken in {lang}", { lang: toName })}</label>
              <span className="kw-count">{ready ? (spoken.engine === "device" ? t("Translated from {lang} on this device", { lang: srcName }) : t("Translated from {lang} by AllKit's server", { lang: srcName })) : tState === "working" ? (tProgress > 0 && tProgress < 1 ? t("Translating from {lang}… {pct}%", { lang: srcName, pct: Math.round(tProgress * 100) }) : t("Translating from {lang}…", { lang: srcName })) : ""}</span>
            </span>
            {ready && state !== "idle" ? reading : ready ? (
              <textarea id="tts-spoken" className="field min-h-[140px] resize-y text-[15px] leading-relaxed" rows={6} lang={targetTag} value={spoken.text} onChange={(e) => setSpoken({ ...spoken, text: e.target.value })} aria-describedby="tts-spoken-help" />
            ) : (
              <div className="field grid min-h-[140px] place-items-center p-4 text-center text-[14px] text-muted" aria-live="polite">
                {tState === "download" ? (
                  <span className="grid justify-items-center gap-2">
                    <span>{t("{from} to {to} needs a one-time language download. It stays on this device, and translating then works offline.", { from: srcName, to: toName })}</span>
                    <button type="button" className="btn btn-sm" onClick={() => void translate(true)}><Download size={14} /> {t("Download and translate")}</button>
                  </span>
                ) : tState === "server" ? (
                  <span className="grid justify-items-center gap-2">
                    <span>{onDevice
                      ? t("This browser can't translate {from} to {to} on the device. AllKit's server can: your text is sent there to be translated.", { from: srcName, to: toName })
                      : t("This browser can't translate {from} to {to} on the device (Chrome 138 or later on a computer can). AllKit's server can: your text is sent there to be translated.", { from: srcName, to: toName })}</span>
                    <span className="flex flex-wrap justify-center gap-2">
                      <button type="button" className="btn btn-sm" onClick={() => { set({ server: true }); void translate(true, true); }}>{t("Translate on AllKit's server")}</button>
                      <button type="button" className="btn btn-quiet btn-sm" onClick={() => set({ translate: false })}>{t("Read the text as written")}</button>
                    </span>
                  </span>
                ) : tState === "none" ? (
                  <span>{t("Neither this browser nor this copy of the site can translate {from} to {to}. Chrome 138 or later on a computer translates on the device; or turn translation off to hear the text as written.", { from: srcName, to: toName })}</span>
                ) : tState === "failed" ? (
                  <span className="grid justify-items-center gap-2"><span>{t("The translation didn't work.")}</span><button type="button" className="btn btn-sm" onClick={() => void translate(true)}>{t("Try again")}</button></span>
                ) : (
                  <span className="flex items-center gap-2"><Loader2 size={15} className="animate-spin" /> {t("Translating into {lang}…", { lang: toName })}</span>
                )}
              </div>
            )}
            <span id="tts-spoken-help" className="kw-help">
              {ready ? t("This is what the {lang} voice reads. Edit it if you like; changing the text above translates it again.", { lang: toName }) : t("The {to} voice reads this translation, not the {from} text.", { to: toName, from: srcName })}
              {ready && spoken.engine === "server" && <> <button type="button" className="underline" onClick={() => { set({ server: false }); setSpoken(null); }}>{t("Stop using the server")}</button></>}
            </span>
          </div>
        )}
        {!prefs.translate && src && text.trim() && baseOf(src) !== baseOf(target) && (
          <p className="text-[13px] text-muted">{t("Translation is off, so the {to} voice reads the {from} text as written.", { to: toName, from: srcName })}</p>
        )}

        <div className="card flex flex-wrap items-center gap-2 p-3" role="group" aria-label={t("Playback")}>
          {state === "playing" ? (
            <button type="button" className="btn btn-primary" onClick={pause}><Pause size={16} /> {t("Pause")}</button>
          ) : state === "paused" ? (
            <button type="button" className="btn btn-primary" onClick={resume}><Play size={16} /> {t("Resume")}</button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => void play(0)} disabled={!text.trim() || (!useStudio && noSynth) || tState === "working"}><Play size={16} /> {t("Play")}</button>
          )}
          <button type="button" className="btn btn-quiet" onClick={() => stop()} disabled={state === "idle"}><Square size={15} /> {t("Stop")}</button>
          <button type="button" className="icon-btn" aria-label={t("Previous sentence")} onClick={() => jump(-1)} disabled={!sentences.length}><SkipBack size={16} /></button>
          <button type="button" className="icon-btn" aria-label={t("Next sentence")} onClick={() => jump(1)} disabled={!sentences.length}><SkipForward size={16} /></button>
          <span className="ms-auto text-[13px] text-muted tabular">{t("Sentence {i} of {n}", { i: sentences.length ? at + 1 : 0, n: sentences.length })}</span>
          {studioOk && (
            <button type="button" className="btn btn-quiet" onClick={download} disabled={saving !== null || !said.trim()}>
              {saving !== null ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
              {saving !== null ? t("Making audio {pct}%", { pct: Math.round(saving * 100) }) : t("Download WAV")}
            </button>
          )}
        </div>
        {error && <p role="alert" className="card border-danger/40 p-3 text-[14px] text-danger">{error}</p>}
        {!studioOk && <p className="text-[13px] text-muted">{studioLangs.length
          ? t("Device voices play here but browsers don't let a page record them. To save the speech as a file, use a language the studio voice speaks ({langs}), or record it with Voice Recorder.", { langs: studioLangs.map((l) => langName(l, page)).join(", ") })
          : t("Device voices play here but browsers don't let a page record them. To save the speech as a file, use a language the studio voice speaks, or record it with Voice Recorder.")}</p>}
      </div>

      <aside className="kw-panel" aria-label={t("Voice settings")}>
        <div className="kw-panel-head">
          <h2 className="kw-panel-title">{t("Voice")}</h2>
          <button type="button" className="kw-reset" onClick={() => set({ ...DEFAULTS })}><RotateCcw size={13} /> {t("Reset")}</button>
        </div>
        <div className="kw-opts">
          <label className="grid gap-1.5 text-[13px] font-medium text-muted">
            {t("Voice language")}
            <select className="field" value={prefs.lang} onChange={(e) => { stop(); set({ lang: e.target.value, voice: "" }); }}>
              <option value="">{detected ? t("Same as the text ({lang})", { lang: langName(detected, page) }) : t("Same as the text")}</option>
              {langs.map((l) => <option key={l.code} value={l.code}>{l.name} · {l.n ? t("{n|one:# voice|other:# voices}", { n: l.n }) : t("studio voice")}{voiceLangs.includes(l.code) ? ` · ${t("{n|one:# studio voice|other:# studio voices}", { n: studioVoicesFor(l.code).length })}` : ""}</option>)}
            </select>
          </label>
          {studioOk && (
            <fieldset className="grid gap-1.5 text-[13px] font-medium text-muted">
              <legend className="mb-1.5">{t("Engine")}</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["device", "studio"] as const).map((k) => (
                  <label key={k} className={`pill h-9 cursor-pointer justify-center ${prefs.engine === k ? "border-ink text-ink" : ""}`}>
                    <input type="radio" name="tts-engine" className="sr-only" checked={prefs.engine === k} onChange={() => { stop(); set({ engine: k }); }} />
                    {k === "device" ? t("Device voice") : t("Studio voice")}
                  </label>
                ))}
              </div>
              <span className="kw-help">{useStudio ? t("Made on our server from the text being read; can be downloaded.") : t("Stays on your device; nothing is sent.")}</span>
            </fieldset>
          )}
          {(useStudio ? named.length > 0 : inLang.some((x) => genderOf(x))) && (
            <fieldset className="grid gap-1.5 text-[13px] font-medium text-muted" data-tts-gender>
              <legend className="mb-1.5">{t("Voices")}</legend>
              <div className="grid grid-cols-3 gap-2">
                {(["", "f", "m"] as const).map((k) => (
                  <label key={k || "any"} className={`pill h-9 cursor-pointer justify-center ${prefs.gender === k ? "border-ink text-ink" : ""}`}>
                    <input type="radio" name="tts-gender" className="sr-only" checked={prefs.gender === k} onChange={() => { stop(); set({ gender: k, voice: "", studio: "" }); }} />
                    {t(GENDER[k])}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {useStudio && named.length > 0 && (
            <div className="grid gap-1.5 text-[13px] font-medium text-muted">
              <label htmlFor="tts-studio-voice">{t("Studio voice")}</label>
              <span className="flex gap-2">
                <select id="tts-studio-voice" className="field min-w-0 flex-1" value={studioPick?.id ?? ""} onChange={(e) => { stop(); set({ studio: e.target.value }); }}>
                  {!prefs.gender && <option value="">{t("Standard")}</option>}
                  {namedGroups.map((g) => (
                    <optgroup key={g.region} label={g.name}>
                      {g.voices.map((x) => <option key={x.id} value={x.id}>{voiceName(x)} · {x.gender === "f" ? t("female") : t("male")} · {x.style.toLowerCase()}</option>)}
                    </optgroup>
                  ))}
                </select>
                <button type="button" className="icon-btn shrink-0" aria-label={t("Hear this voice")} onClick={() => void previewStudio(studioPick)} disabled={!studioPick}><Volume2 size={16} /></button>
              </span>
              <span className="kw-help">{t("{f} female and {m} male {lang} voices, in {n|one:# accent|other:# accents}. Made on our server; the text being read is sent there.", { f: named.filter((x) => x.gender === "f").length, m: named.filter((x) => x.gender === "m").length, lang: langName(lang, page), n: new Set(named.map((x) => x.region)).size })}</span>
            </div>
          )}
          {!useStudio && (
            <div className="grid gap-1.5 text-[13px] font-medium text-muted">
              <label htmlFor="tts-voice">{t("Voice")}</label>
              <span className="flex gap-2">
                <select id="tts-voice" className="field min-w-0 flex-1" value={voice ? voiceId(voice) : ""} disabled={!all.length} onChange={(e) => { stop(); set({ voice: e.target.value }); }}>
                  {!all.length && <option value="">{noSynth ? t("No voices in this browser") : inLang.length && prefs.gender ? (prefs.gender === "f" ? t("No female {lang} voice on this device", { lang: langName(lang, page) }) : t("No male {lang} voice on this device", { lang: langName(lang, page) })) : voices.length ? t("No {lang} voice on this device", { lang: langName(lang, page) }) : t("Loading voices…")}</option>}
                  {groups.map((g) => (
                    <optgroup key={g.tag} label={g.name}>
                      {g.voices.map((v) => <option key={voiceId(v)} value={voiceId(v)}>{label(v)}{genderOf(v) === "f" ? ` · ${t("female")}` : genderOf(v) === "m" ? ` · ${t("male")}` : ""}{isNatural(v) ? ` · ${t("natural")}` : ""}{v.localService ? "" : ` · ${t("online")}`}</option>)}
                    </optgroup>
                  ))}
                </select>
                <button type="button" className="icon-btn shrink-0" aria-label={t("Hear this voice")} onClick={() => preview(voice)} disabled={!voice}><Volume2 size={16} /></button>
              </span>
              <span className="kw-help">{all.length ? t("{n|one:# voice|other:# voices} in {lang} on this device. Voices marked online are streamed by your browser's maker.", { n: all.length, lang: langName(lang, page) }) : t("Your system can add voices: on Windows, Settings › Time & language › Speech; on a Mac, System Settings › Accessibility › Spoken Content; on Android, Text-to-speech settings.")}</span>
            </div>
          )}
          <fieldset className="grid gap-1.5 text-[13px] font-medium text-muted">
            <legend className="mb-1.5">{t("Translation")}</legend>
            <label className="flex items-start gap-2 text-[14px] text-ink"><input type="checkbox" className="mt-1" checked={prefs.translate} onChange={(e) => { stop(); set({ translate: e.target.checked }); }} />{t("Translate the text into the voice's language")}</label>
            <label className="grid gap-1.5">
              {t("Text is in")}
              <select className="field" value={prefs.src} onChange={(e) => { stop(); set({ src: e.target.value }); }}>
                <option value="">{found ? t("Detect automatically ({lang})", { lang: langName(found, page) }) : t("Detect automatically")}</option>
                {langs.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
              </select>
            </label>
            <span className="kw-help">{onDevice ? t("Translated on this device by your browser's built-in translator; nothing is sent.") : prefs.server ? t("This browser can't translate on the device, so AllKit's server translates (your text is sent there).") : t("This browser has no built-in translator (Chrome 138 or later on a computer has one). You'll be asked before any text is sent to translate.")}</span>
          </fieldset>
          <Slider name="speed" label={t("Speed")} value={prefs.rate} min={0.5} max={2.5} step={0.05} unit="×" onChange={(rate) => set({ rate })} />
          {!useStudio && <Slider name="pitch" label={t("Pitch")} value={prefs.pitch} min={0} max={2} step={0.05} onChange={(pitch) => set({ pitch })} />}
          {!useStudio && <Slider name="volume" label={t("Volume")} value={prefs.volume} min={0} max={1} step={0.05} unit="" onChange={(volume) => set({ volume })} />}
          <Slider name="pause-between-sentences" label={t("Pause between sentences")} value={prefs.gap} min={0} max={3} step={0.1} unit="s" onChange={(gap) => set({ gap })} />
        </div>
        <span className="kw-help">{t("Changes apply from the next sentence. Your choices are remembered on this device.")}</span>
      </aside>
    </div>
  );
}

// `name` makes the field's id (the label may be in any script).
function Slider({ name, label, value, min, max, step, unit = "", onChange }: { name: string; label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }) {
  const id = `tts-${name}`;
  return (
    <div className="grid gap-1 text-[13px] font-medium text-muted">
      <span className="flex items-center justify-between"><label htmlFor={id}>{label}</label><span className="tabular text-ink">{value.toFixed(step < 0.1 ? 2 : 1)}{unit}</span></span>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} className="h-8 accent-(--brand)" />
    </div>
  );
}
