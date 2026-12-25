"use client";

import { pm } from "@/lib/panels/words";
import { useEffect, useRef, useState } from "react";
import { Circle, Mic, Monitor, Pause, Play, Square, Video } from "lucide-react";
import type { KitTool, Out } from "@/lib/kit/types";
import { Result } from "../KitWorkspace";
import { useKitT } from "../words";
import { recorderMime, fmtTime } from "@/lib/kit/lib/audio";

type Kind = "voice" | "screen" | "webcam";
const kindOf = (slug: string): Kind => (slug.startsWith("screen") ? "screen" : slug.startsWith("webcam") ? "webcam" : "voice");
// Video height → bits a second (720p and 1080p as before; the screen or camera gives what it can).
const BITRATE: Record<number, number> = { 480: 1_200_000, 720: 2_500_000, 1080: 5_000_000, 1440: 8_000_000, 2160: 16_000_000 };

function audioMime() {
  return ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/webm"].find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";
}

export default function Recorder({ tool }: { tool: KitTool }) {
  const t = useKitT();
  const kind = kindOf(tool.slug);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [mic, setMic] = useState(""), [cam, setCam] = useState("");
  const [withMic, setWithMic] = useState(kind !== "screen"), [sysAudio, setSysAudio] = useState(true);
  const [quality, setQuality] = useState("720");
  // Voice memos keep the raw sound by default (music, instruments); calls and screen talk-overs get cleaned.
  const [clean, setClean] = useState(kind !== "voice"), [countIn, setCountIn] = useState(false), [limit, setLimit] = useState(0), [counting, setCounting] = useState(0);
  const [state, setState] = useState<"idle" | "live" | "paused">("idle");
  const [elapsed, setElapsed] = useState(0), [level, setLevel] = useState(0);
  const [out, setOut] = useState<Out | null>(null);
  const [err, setErr] = useState("");
  const rec = useRef<MediaRecorder | null>(null), stream = useRef<MediaStream | null>(null), preview = useRef<HTMLVideoElement>(null);
  const clock = useRef({ start: 0, banked: 0 });
  const ac = useRef<AudioContext | null>(null);
  const extras = useRef<MediaStream[]>([]); // source streams behind a mixed one

  const listDevices = async () => { try { setDevices(await navigator.mediaDevices.enumerateDevices()); } catch { /* not allowed yet */ } };
  useEffect(() => { navigator.mediaDevices?.enumerateDevices().then(setDevices, () => {}); }, []);
  useEffect(() => () => { [stream.current, ...extras.current].forEach((x) => x?.getTracks().forEach((k) => k.stop())); void ac.current?.close(); }, []);

  useEffect(() => {
    if (state !== "live") return;
    const h = setInterval(() => { const e = clock.current.banked + performance.now() - clock.current.start; setElapsed(e); if (limit && e >= limit * 60000) stop(); }, 200);
    return () => clearInterval(h);
  }, [state, limit]);

  async function start() {
    setErr(""); setOut(null);
    if (!navigator.mediaDevices) { setErr(t("Recording needs a secure (https) page and a modern browser.")); return; }
    try {
      const h = Number(quality) in BITRATE ? Number(quality) : 720;
      let s: MediaStream;
      if (kind === "screen") {
        if (!navigator.mediaDevices.getDisplayMedia) throw new Error(t("This browser can't record the screen. Desktop Chrome, Edge, Firefox and Safari can."));
        s = await navigator.mediaDevices.getDisplayMedia({ video: { height: { ideal: h }, frameRate: { ideal: 30 } }, audio: sysAudio });
        // Tracked at once, so a refused microphone below still ends the screen share.
        extras.current = [s];
        if (withMic) {
          const m = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: mic ? { exact: mic } : undefined, echoCancellation: clean, noiseSuppression: clean, autoGainControl: clean } });
          // Mix the microphone with system audio into one track.
          const ctx = (ac.current = new AudioContext()), dest = ctx.createMediaStreamDestination();
          [s, m].forEach((x) => x.getAudioTracks().length && ctx.createMediaStreamSource(x).connect(dest));
          extras.current = [s, m];
          s = new MediaStream([...s.getVideoTracks(), ...dest.stream.getAudioTracks()]);
        }
      } else {
        s = await navigator.mediaDevices.getUserMedia({
          audio: kind === "voice" || withMic ? { deviceId: mic ? { exact: mic } : undefined, echoCancellation: clean, noiseSuppression: clean, autoGainControl: clean } : false,
          video: kind === "webcam" ? { deviceId: cam ? { exact: cam } : undefined, height: { ideal: h } } : false,
        });
      }
      stream.current = s;
      void listDevices(); // labels appear after permission
      if (preview.current && kind !== "voice") { preview.current.srcObject = s; preview.current.muted = true; void preview.current.play().catch(() => {}); }
      // Level meter for any audio.
      if (s.getAudioTracks().length) {
        const ctx = (ac.current ??= new AudioContext()), an = ctx.createAnalyser(); an.fftSize = 1024;
        ctx.createMediaStreamSource(s).connect(an);
        const buf = new Float32Array(an.fftSize);
        const meter = setInterval(() => { if (!stream.current) return clearInterval(meter); an.getFloatTimeDomainData(buf); let p = 0; for (const x of buf) p = Math.max(p, Math.abs(x)); setLevel(p); }, 80);
      }
      const mime = kind === "voice" ? audioMime() : recorderMime("webm");
      const r = new MediaRecorder(s, { mimeType: mime || undefined, videoBitsPerSecond: kind === "voice" ? undefined : BITRATE[h], audioBitsPerSecond: 128_000 });
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = () => {
        const type = (r.mimeType || mime || (kind === "voice" ? "audio/webm" : "video/webm")).split(";")[0], ext = type.includes("mp4") ? (kind === "voice" ? "m4a" : "mp4") : type.includes("ogg") ? "ogg" : "webm";
        const blob = new Blob(chunks, { type }), stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-");
        const name = `${kind === "voice" ? "voice" : kind === "screen" ? "screen" : "webcam"}-${stamp}.${ext}`, note = `${fmtTime(clock.current.banked / 1000)} · ${(blob.size / 1048576).toFixed(1)} MB`;
        if(!blob.size){ setErr(pm("Recording ended before any data was captured.")); cleanup(); return; }
        setOut(kind === "voice" ? { audio: blob, name, note } : { video: blob, name, note });
        cleanup();
      };
      // A camera or microphone permission can disappear independently.
      const interrupted = () => {
        if (stream.current !== s) return;
        setErr(pm("Recording interrupted. Check the partial recording before saving."));
        if (rec.current === r) stop(); else cleanup();
      };
      r.onerror = interrupted;
      for(const track of s.getTracks()) track.addEventListener("ended", interrupted, {once:true});
      if (countIn) { for (let k = 3; k > 0; k--) { setCounting(k); await new Promise((res) => setTimeout(res, 1000)); if (!stream.current) { setCounting(0); return; } } setCounting(0); }
      r.start(1000); rec.current = r;
      clock.current = { start: performance.now(), banked: 0 }; setElapsed(0); setState("live");
    } catch (e) {
      const n = (e as DOMException)?.name;
      setErr(n === "NotAllowedError" ? t("Permission was denied. Allow access in the address bar and try again.") : n === "NotFoundError" || n === "NotSupportedError" || n === "OverconstrainedError" ? (kind === "screen" ? t("No screen capture is available in this browser.") : kind === "webcam" ? t("No camera was found.") : t("No microphone was found.")) : n === "NotReadableError" ? t("Another app is using the device. Close it and try again.") : (e as Error).message);
      cleanup();
    }
  }
  function cleanup() {
    [stream.current, ...extras.current].forEach((x) => x?.getTracks().forEach((k) => k.stop()));
    extras.current = [];
    stream.current = null; if (preview.current) preview.current.srcObject = null;
    void ac.current?.close(); ac.current = null; setLevel(0); setState("idle");
  }
  function stop() { if (rec.current && rec.current.state !== "inactive") { if (rec.current.state === "recording") clock.current.banked += performance.now() - clock.current.start; rec.current.stop(); } }
  function pause() {
    const r = rec.current; if (!r) return;
    if (r.state === "recording") { r.pause(); clock.current.banked += performance.now() - clock.current.start; setState("paused"); }
    else if (r.state === "paused") { r.resume(); clock.current.start = performance.now(); setState("live"); }
  }

  const mics = devices.filter((d) => d.kind === "audioinput"), cams = devices.filter((d) => d.kind === "videoinput");
  const Icon = kind === "screen" ? Monitor : kind === "webcam" ? Video : Mic;
  const busy = state !== "idle";
  return (
    <div className="grid gap-4">
      {kind !== "voice" && (
        <div className={`card overflow-hidden p-0 ${busy ? "" : "hidden"}`}><video ref={preview} playsInline className="aspect-video w-full bg-black object-contain" /></div>
      )}
      <div className="card grid place-items-center gap-3 p-6 text-center">
        <Icon size={28} className={state === "live" ? "text-[#dc2626]" : "text-muted"} aria-hidden />
        <div className="tabular text-[48px] font-semibold leading-none">{fmtTime(elapsed / 1000)}</div>
        <div className="h-2 w-full max-w-[360px] overflow-hidden rounded-full bg-surface-2" aria-hidden><div className="h-full bg-brand transition-[width] duration-75" style={{ width: `${Math.min(1, level * 1.4) * 100}%` }} /></div>
        <div className="text-[14px] text-muted">{counting ? t("Starting in {n}…", { n: counting }) : state === "live" ? (limit ? t("Recording · stops at {n} min", { n: limit }) : t("Recording")) : state === "paused" ? t("Paused") : t("Ready. Recordings stay on this device.")}</div>
      </div>
      {!busy && (
        <div className="card flex flex-wrap items-end gap-4 p-4">
          {(kind === "voice" || withMic) && mics.length > 0 && <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Microphone")}<select className="field min-w-[200px]" value={mic} onChange={(e) => setMic(e.target.value)}><option value="">{t("Default")}</option>{mics.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || t("Microphone {n}", { n: i + 1 })}</option>)}</select></label>}
          {kind === "webcam" && cams.length > 0 && <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Camera")}<select className="field min-w-[200px]" value={cam} onChange={(e) => setCam(e.target.value)}><option value="">{t("Default")}</option>{cams.map((d, i) => <option key={d.deviceId || i} value={d.deviceId}>{d.label || t("Camera {n}", { n: i + 1 })}</option>)}</select></label>}
          {kind !== "voice" && <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Quality")}<select className="field w-32" value={quality} onChange={(e) => setQuality(e.target.value)}>{Object.keys(BITRATE).map((q) => <option key={q} value={q}>{q === "2160" ? "4K (2160p)" : `${q}p`}</option>)}</select></label>}
          {kind !== "voice" && <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" checked={withMic} onChange={(e) => setWithMic(e.target.checked)} />{t("Record my microphone")}</label>}
          {kind === "screen" && <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" checked={sysAudio} onChange={(e) => setSysAudio(e.target.checked)} />{t("Tab or system audio")}</label>}
          {(kind === "voice" || withMic) && <label className="flex h-10 items-center gap-2 text-[15px]" title={t("Echo cancellation, noise suppression and automatic level. Turn off for music.")}><input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} />{t("Clean up the sound (noise, echo, level)")}</label>}
          <label className="flex h-10 items-center gap-2 text-[15px]"><input type="checkbox" checked={countIn} onChange={(e) => setCountIn(e.target.checked)} />{t("3-second count-in")}</label>
          <label className="grid gap-1 text-[13px] font-medium text-muted">{t("Stop after")}<select className="field w-36" value={limit} onChange={(e) => setLimit(+e.target.value)}>{[0, 1, 5, 10, 15, 30, 60, 120].map((m) => <option key={m} value={m}>{m ? t("{n} min", { n: m }) : t("No limit")}</option>)}</select></label>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {!busy ? <button type="button" className="btn btn-primary" onClick={start}><Circle size={16} className="fill-current" />{t("Start recording")}</button> : (
          <>
            <button type="button" className="btn btn-primary" onClick={stop}><Square size={16} />{t("Stop")}</button>
            <button type="button" className="btn" onClick={pause}>{state === "paused" ? <Play size={16} /> : <Pause size={16} />}{state === "paused" ? t("Resume") : t("Pause")}</button>
          </>
        )}
      </div>
      <section aria-live="polite" aria-busy={busy} className="min-w-0">
        {err && <Result out={{ error: err }} tool={tool} />}
        {out && <Result out={out} tool={tool} />}
      </section>
    </div>
  );
}
