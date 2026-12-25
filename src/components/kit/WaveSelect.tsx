"use client";

// The first file's waveform above a cutting tool's settings: drag across it to pick a
// part (or drag its edges, or the part itself), drag the fade handles, see which
// pauses Remove Silence would cut, and listen before making the file. The settings
// fields and this stay in step both ways; a drag lands as one undo step.
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { Play, Square } from "lucide-react";
import type { Opt, Vals, WaveSpec } from "@/lib/kit/types";
import type { processSilence } from "@/lib/kit/lib/silence-cleanup";

const fmt = (t: number) => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(1).padStart(4, "0")}`; };
const parse = (v: unknown) => { const s = String(v ?? "").trim(); if (!s) return NaN; return s.split(":").reduce((a, x) => a * 60 + parseFloat(x || "0"), 0); };
const css = (el: Element, name: string, fb: string) => getComputedStyle(el).getPropertyValue(name).trim() || fb;

// What Remove Silence would do, in words: the silent ends, the pauses, the time saved.
function pauseNote(kept: [number, number][], dur: number) {
  if (!kept.length) return "All of it is below the silence level";
  const lead = kept[0][0] > 0.05, tail = dur - kept[kept.length - 1][1] > 0.05, n = kept.length - 1;
  const cut = dur - kept.reduce((x, [a, z]) => x + z - a, 0);
  const bits = [lead && tail ? "Silent start and end cut" : lead ? "Silent start cut" : tail ? "Silent end cut" : "", n ? `${n} pause${n > 1 ? "s" : ""} shortened` : ""].filter(Boolean);
  if (!bits.length) return `Nothing to cut at these settings · ${fmt(dur)}`;
  return `${bits.join(", ")} · ${cut.toFixed(1)} s cut (shaded) · ${fmt(dur)} → ${fmt(dur - cut)}`;
}

type Drag = { kind: "a" | "b" | "move" | "fin" | "fout"; from: number; a: number; b: number; fin: number; fout: number; x0: number; moved: boolean };

export function WaveSelect({ file, spec, o, setO, opts, many }: { file: File; spec: WaveSpec; o: Vals; setO: Dispatch<SetStateAction<Vals>>; opts: Opt[]; many: boolean }) {
  const [buf, setBuf] = useState<AudioBuffer | null>(null);
  const [err, setErr] = useState("");
  const [live, setLive] = useState<Partial<Drag> | null>(null); // the part while dragging, before it's committed
  const [pos, setPos] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [w, setW] = useState(0);
  const box = useRef<HTMLDivElement>(null), cv = useRef<HTMLCanvasElement>(null), drag = useRef<Drag | null>(null);
  const play = useRef<{ ctx: AudioContext; src: AudioBufferSourceNode; t0: number; from: number; map?: (t: number) => number; raf: number } | null>(null);

  useEffect(() => {
    let off = false;
    queueMicrotask(() => { if (!off) { setBuf(null); setErr(""); } });
    import("@/lib/kit/lib/audio").then(({ decodeAudio }) => decodeAudio(file)).then((b) => { if (!off) setBuf(b); }, (e: Error) => { if (!off) setErr(e.message); });
    return () => { off = true; };
  }, [file]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [buf]);

  const dur = buf?.duration ?? 0;
  const maxOf = (key?: string) => { const x = opts.find((q) => q.key === key) as { max?: number } | undefined; return x?.max ?? Infinity; };
  // The part and fades the settings describe now.
  const set = useMemo(() => {
    const a0 = spec.from ? parse(o[spec.from]) : 0, a = Number.isFinite(a0) ? Math.min(Math.max(0, a0), dur) : 0;
    let b = dur;
    if (spec.to) { const z = parse(o[spec.to]); b = Number.isFinite(z) ? Math.min(Math.max(a, z), dur) : dur; }
    else if (spec.len) b = Math.min(dur, a + Math.max(0, +o[spec.len] || 0));
    return { a, b, fin: spec.fin ? Math.max(0, +o[spec.fin] || 0) : 0, fout: spec.fout ? Math.max(0, +o[spec.fout] || 0) : 0 };
  }, [o, spec, dur]);
  const cur = { ...set, ...live };
  const { th, min, keep, edgesOnly, noise, hum, norm } = o;
  const cleanupOpts = useMemo(() => ({ th, min, keep, edgesOnly, noise, hum, norm }), [th, min, keep, edgesOnly, noise, hum, norm]);
  type CleanupResult = Awaited<ReturnType<typeof processSilence>>;
  const [cleanup, setCleanup] = useState<{ file: File; buf: AudioBuffer; opts: typeof cleanupOpts; result?: CleanupResult; error?: string } | null>(null);
  const fresh = cleanup && cleanup.file === file && cleanup.buf === buf && cleanup.opts === cleanupOpts ? cleanup : null;
  const kept = fresh?.result?.kept ?? null;
  useEffect(() => {
    if (!spec.pauses || !buf) return;
    const ctl = new AbortController();
    // Don't stack expensive analysis while the slider is moving.
    const wait = setTimeout(() => {
      const key = { file, buf, opts: cleanupOpts };
      import("@/lib/kit/lib/silence-cleanup")
        .then(({ processSilence, silenceSettings }) => processSilence(buf, silenceSettings(cleanupOpts), ctl.signal))
        .then((result) => { if (!ctl.signal.aborted) setCleanup({ ...key, result }); },
          (e: Error) => { if (!ctl.signal.aborted) setCleanup({ ...key, error: e.message || "Could not prepare the preview." }); });
    }, 150);
    return () => { clearTimeout(wait); ctl.abort(); };
  }, [spec.pauses, file, buf, cleanupOpts]);

  // Peaks per pixel column, then drawn: the chosen part in the brand colour, the rest muted.
  useEffect(() => {
    const c = cv.current;
    if (!c || !buf || !w) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1), H = 120;
    c.width = Math.round(w * dpr); c.height = Math.round(H * dpr);
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, H);
    const brand = css(c, "--color-brand", "#7c3aed"), muted = css(c, "--color-line-strong", "#bbb"), tint = css(c, "--color-tint", "#eee"), danger = css(c, "--color-danger", "#d33");
    const x = (t: number) => (t / dur) * w;
    if (!spec.pauses) { g.fillStyle = tint; g.fillRect(x(cur.a), 0, Math.max(1, x(cur.b) - x(cur.a)), H); }
    if (spec.pauses && kept) {
      g.fillStyle = danger; g.globalAlpha = 0.14;
      let t = 0;
      for (const [a, z] of [...kept, [dur, dur] as [number, number]]) { if (a > t) g.fillRect(x(t), 0, x(a) - x(t), H); t = z; }
      g.globalAlpha = 1;
    }
    const ch = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i)), per = buf.length / w;
    const inPart = (t: number) => (spec.pauses ? !kept || kept.some(([a, z]) => t >= a && t < z) : t >= cur.a && t <= cur.b);
    for (let px = 0; px < w; px++) {
      let lo = 0, hi = 0;
      const s0 = Math.floor(px * per), s1 = Math.min(buf.length, Math.floor((px + 1) * per));
      for (const d of ch) for (let i = s0; i < s1; i += Math.max(1, Math.floor((s1 - s0) / 64))) { const v = d[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
      const t = (px + 0.5) * (dur / w);
      g.fillStyle = inPart(t) ? brand : muted;
      g.fillRect(px, H / 2 - hi * (H / 2 - 4), 1, Math.max(1, (hi - lo) * (H / 2 - 4)));
    }
    // Fades: the loudness line over the part.
    if (cur.fin || cur.fout) {
      const a = spec.from || spec.to || spec.len ? cur.a : 0, b = spec.from || spec.to || spec.len ? cur.b : dur, len = b - a;
      const fi = Math.min(cur.fin, len / 2), fo = Math.min(cur.fout, len / 2);
      g.strokeStyle = css(c, "--color-ink", "#111"); g.lineWidth = 1.5; g.setLineDash([4, 3]);
      g.beginPath(); g.moveTo(x(a), H - 2); g.lineTo(x(a + fi), 2); g.lineTo(x(b - fo), 2); g.lineTo(x(b), H - 2); g.stroke(); g.setLineDash([]);
    }
  }, [buf, w, cur.a, cur.b, cur.fin, cur.fout, kept, spec, dur]);

  const hasPart = !!(spec.from || spec.to || spec.len);
  const tAt = (clientX: number) => { const r = box.current!.getBoundingClientRect(); return Math.min(dur, Math.max(0, ((clientX - r.left) / r.width) * dur)); };
  // Only what changed is written, so a setting the drag didn't touch keeps its value.
  const commit = (v: { a: number; b: number; fin: number; fout: number }) => {
    const next: Vals = {}, moved = (x: number, y: number) => Math.abs(x - y) > 0.01;
    const optional = spec.to && String(opts.find((q) => q.key === spec.to)?.default ?? "") === "";
    const optionalFrom = spec.from && String(opts.find((q) => q.key === spec.from)?.default ?? "") === "";
    if (spec.from && moved(v.a, set.a)) next[spec.from] = v.a < 0.05 && optionalFrom ? "" : fmt(v.a);
    if (spec.to && moved(v.b, set.b)) next[spec.to] = v.b > dur - 0.05 && optional ? "" : fmt(v.b);
    if (spec.len && moved(v.b - v.a, set.b - set.a)) next[spec.len] = Math.max(1, Math.round((v.b - v.a) * 10) / 10);
    if (spec.fin && moved(v.fin, set.fin)) next[spec.fin] = Math.round(v.fin * 10) / 10;
    if (spec.fout && moved(v.fout, set.fout)) next[spec.fout] = Math.round(v.fout * 10) / 10;
    if (Object.keys(next).length) setO((p) => ({ ...p, ...next }));
  };
  const near = (t: number, u: number) => Math.abs(t - u) * (w / Math.max(dur, 1e-9)) < (matchMedia("(pointer: coarse)").matches ? 18 : 8);

  const down = (e: React.PointerEvent) => {
    if (!buf || spec.pauses) return;
    const t = tAt(e.clientX), d: Drag = { kind: "b", from: t, ...set, x0: e.clientX, moved: false };
    if (hasPart) {
      if (near(t, set.a)) d.kind = "a";
      else if (near(t, set.b)) d.kind = "b";
      else if (t > set.a && t < set.b && set.b - set.a < dur - 0.05) d.kind = "move"; // a part of the whole moves; the whole is picked afresh
      else { d.a = t; d.b = t; d.kind = "b"; }
    } else {
      const fiAt = set.fin, foAt = dur - set.fout;
      d.kind = Math.abs(t - fiAt) < Math.abs(t - foAt) ? "fin" : "fout";
    }
    drag.current = d;
    (e.target as Element).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.x0) > 3) d.moved = true;
    if (!d.moved) return;
    const t = tAt(e.clientX), lenMax = spec.len ? maxOf(spec.len) : Infinity;
    let { a, b, fin, fout } = d;
    if (d.kind === "a") a = Math.min(t, b - 0.1);
    else if (d.kind === "b") { if (t < d.a) { a = t; b = d.a; } else b = Math.max(t, a + 0.1); }
    else if (d.kind === "move") { const len = d.b - d.a; a = Math.min(dur - len, Math.max(0, d.a + t - d.from)); b = a + len; }
    else if (d.kind === "fin") fin = Math.max(0, Math.min(t, dur / 2));
    else fout = Math.max(0, Math.min(dur - t, dur / 2));
    if (b - a > lenMax) { if (d.kind === "a") a = b - lenMax; else b = a + lenMax; }
    setLive({ a, b, fin, fout });
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved && live) commit({ ...set, ...live } as typeof set);
    setLive(null);
  };
  // Keyboard: the part's edges (or the fades) are sliders; arrows move 0.1 s, with Shift 1 s.
  const key = (which: "a" | "b" | "fin" | "fout") => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 1 : 0.1, dir = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const v = { ...set };
    if (which === "a") v.a = Math.min(v.b - 0.1, Math.max(0, v.a + dir * step));
    else if (which === "b") v.b = Math.min(dur, Math.max(v.a + 0.1, v.b + dir * step));
    else v[which] = Math.max(0, Math.min(dur / 2, v[which] + dir * step));
    if (spec.len && v.b - v.a > maxOf(spec.len)) v.b = v.a + maxOf(spec.len);
    commit(v);
  };

  const stopPlay = useCallback(() => {
    const p = play.current;
    play.current = null;
    if (!p) return;
    cancelAnimationFrame(p.raf);
    try { p.src.stop(); } catch { /* already ended */ }
    void p.ctx.close();
    setPos(null); setPlaying(false);
  }, []);
  useEffect(() => stopPlay, [stopPlay, file, spec.pauses, cleanupOpts]);
  // Listen before making the file: the part with its fades, or the recording without the pauses.
  function listen(all: boolean) {
    stopPlay();
    if (!buf || (spec.pauses && !all && !fresh?.result?.audio)) return;
    const ctx = new AudioContext(), src = ctx.createBufferSource(), gn = ctx.createGain();
    let from = 0, len = dur, map: ((t: number) => number) | undefined;
    if (spec.pauses && !all && fresh?.result?.audio) {
      const { kept, audio } = fresh.result;
      src.buffer = audio;
      len = src.buffer.duration;
      // Where in the original the joined sound is, for the playhead.
      map = (t: number) => { let left = t; for (const [a, z] of kept) { if (left <= z - a) return a + left; left -= z - a; } return dur; };
    } else {
      src.buffer = buf;
      if (!all && hasPart) { from = cur.a; len = cur.b - cur.a; }
    }
    const fi = all ? 0 : Math.min(cur.fin, len / 2), fo = all ? 0 : Math.min(cur.fout, len / 2), t0 = ctx.currentTime + 0.05;
    gn.gain.setValueAtTime(fi ? 0 : 1, t0);
    if (fi) gn.gain.linearRampToValueAtTime(1, t0 + fi);
    if (fo) { gn.gain.setValueAtTime(1, t0 + len - fo); gn.gain.linearRampToValueAtTime(0, t0 + len); }
    src.connect(gn).connect(ctx.destination);
    src.start(t0, from, len);
    src.onended = () => { if (play.current?.src === src) stopPlay(); };
    const tick = () => { const p = play.current; if (!p) return; const el = Math.max(0, ctx.currentTime - t0); setPos(map ? map(el) : from + el); p.raf = requestAnimationFrame(tick); };
    play.current = { ctx, src, t0, from, map, raf: requestAnimationFrame(tick) };
    setPlaying(true);
  }

  if (err) return <p className="text-[13px] text-muted" data-wave-error>Waveform: {err}</p>;
  const pct = (t: number) => `${(t / Math.max(dur, 1e-9)) * 100}%`;
  return (
    <div className="grid gap-2" data-wave>
      <div ref={box} className="relative h-[120px] select-none overflow-hidden rounded-lg border border-line bg-surface" style={{ touchAction: "pan-y" }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {!buf ? <div className="grid h-full place-items-center text-[13px] text-muted">Reading the sound…</div> : <canvas ref={cv} className="block h-[120px] w-full cursor-crosshair" aria-hidden />}
        {buf && hasPart && (["a", "b"] as const).map((k) => (
          <div key={k} role="slider" tabIndex={0} aria-label={k === "a" ? "Start of the part" : "End of the part"} aria-valuemin={0} aria-valuemax={Math.round(dur * 10) / 10} aria-valuenow={Math.round(cur[k] * 10) / 10} aria-valuetext={fmt(cur[k])} onKeyDown={key(k)} data-wave-handle={k}
            className="absolute inset-y-0 w-[3px] -translate-x-1/2 cursor-ew-resize bg-brand outline-none focus-visible:ring-2 focus-visible:ring-brand" style={{ left: pct(cur[k]) }} />
        ))}
        {buf && !hasPart && !spec.pauses && ([["fin", cur.fin], ["fout", dur - cur.fout]] as const).map(([k, t]) => (
          <div key={k} role="slider" tabIndex={0} aria-label={k === "fin" ? "Fade in length" : "Fade out length"} aria-valuemin={0} aria-valuemax={Math.round((dur / 2) * 10) / 10} aria-valuenow={Math.round(cur[k] * 10) / 10} aria-valuetext={`${cur[k].toFixed(1)} s`} onKeyDown={key(k)} data-wave-handle={k}
            className="absolute inset-y-0 w-[3px] -translate-x-1/2 cursor-ew-resize bg-ink/60 outline-none focus-visible:ring-2 focus-visible:ring-brand" style={{ left: pct(t) }} />
        ))}
        {pos !== null && <div className="pointer-events-none absolute inset-y-0 w-px bg-ink" style={{ left: pct(pos) }} data-wave-playhead />}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted tabular">
        {buf && hasPart && <span data-wave-part>{fmt(cur.a)} – {fmt(cur.b)} · {(cur.b - cur.a).toFixed(1)} s of {fmt(dur)}</span>}
        {buf && spec.pauses && <span role="status" data-wave-pauses={kept ? "" : undefined}>{fresh?.error ?? (kept ? pauseNote(kept, dur) : "Preparing preview…")}</span>}
        {buf && !hasPart && !spec.pauses && <span>Fade in {cur.fin.toFixed(1)} s · fade out {cur.fout.toFixed(1)} s · drag the lines</span>}
        <span className="ms-auto flex gap-1.5">
          {playing
            ? <button type="button" className="btn btn-sm" onClick={stopPlay} data-wave-stop><Square size={13} /> Stop</button>
            : <>
                <button type="button" className="btn btn-sm" disabled={!buf || (spec.pauses && !fresh?.result?.audio)} onClick={() => listen(false)} data-wave-play><Play size={13} /> {spec.pauses ? "Play cleaned audio" : hasPart ? "Play the part" : "Play with fades"}</button>
                {(hasPart || spec.pauses) && <button type="button" className="btn btn-sm" disabled={!buf} onClick={() => listen(true)} data-wave-play-all>{spec.pauses ? "Play original" : "Play all"}</button>}
              </>}
        </span>
      </div>
      {many && <p className="text-[12px] text-muted">The waveform shows the first file; the same settings are used for every file.</p>}
      {buf && hasPart && <p className="sr-only">Drag across the waveform to pick a part, or drag its edges.</p>}
    </div>
  );
}
