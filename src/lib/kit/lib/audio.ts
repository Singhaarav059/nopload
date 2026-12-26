// Audio and video helpers: decode with Web Audio, render offline, write WAV,
// and re-encode video in real time through a canvas and MediaRecorder.
import { km } from "../msg";

export async function decodeAudio(file: Blob, sampleRate?: number): Promise<AudioBuffer> {
  const Ctx = (globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext);
  let ac: AudioContext;
  try { ac = sampleRate ? new Ctx({ sampleRate }) : new Ctx(); }
  catch (e) {
    if (!sampleRate) throw e;
    ac = new Ctx();
  }
  try { return await ac.decodeAudioData(await file.arrayBuffer()); }
  catch { throw new Error(km("This browser can't decode that file's audio. WAV, MP3, AAC/M4A, OGG, FLAC and WebM usually work.")); }
  finally { void ac.close(); }
}

export function makeBuffer(channels: number, length: number, rate: number): AudioBuffer {
  return new AudioBuffer({ numberOfChannels: Math.max(1, channels), length: Math.max(1, Math.round(length)), sampleRate: rate });
}

// User-facing channel numbers are one-based. Do not silently fall back to
// left audio when a requested surround channel isn't in this recording.
export function selectAudioChannel(buf: AudioBuffer, requested: unknown): AudioBuffer | null {
  const channel = typeof requested === "number" || typeof requested === "string" && requested.trim() ? Number(requested) : NaN;
  if (!Number.isSafeInteger(channel) || channel < 1 || channel > buf.numberOfChannels) return null;
  const selected = makeBuffer(1, buf.length, buf.sampleRate);
  selected.copyToChannel(buf.getChannelData(channel - 1), 0);
  return selected;
}

export function mixAudioChannels(buf: AudioBuffer): Float32Array<ArrayBuffer> {
  const output = new Float32Array(buf.length), weight = 1 / buf.numberOfChannels;
  for (let channel = 0; channel < buf.numberOfChannels; channel++) {
    const data = buf.getChannelData(channel);
    for (let i = 0; i < data.length; i++) output[i] += data[i] * weight;
  }
  return output;
}

// PCM WAV, 16-bit or 24-bit or 32-bit float.
export function wav(buf: AudioBuffer, bits: 16 | 24 | 32 = 16): Blob {
  const ch = buf.numberOfChannels, len = buf.length, rate = buf.sampleRate, bps = bits / 8, data = len * ch * bps;
  const v = new DataView(new ArrayBuffer(44 + data));
  const s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, "RIFF"); v.setUint32(4, 36 + data, true); s(8, "WAVE"); s(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, bits === 32 ? 3 : 1, true); v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * ch * bps, true); v.setUint16(32, ch * bps, true); v.setUint16(34, bits, true);
  s(36, "data"); v.setUint32(40, data, true);
  const chans = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) {
    const x = Math.max(-1, Math.min(1, chans[c][i]));
    if (bits === 16) { v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true); o += 2; }
    else if (bits === 24) { const n = Math.round(x < 0 ? x * 0x800000 : x * 0x7fffff); v.setUint8(o, n & 255); v.setUint8(o + 1, (n >> 8) & 255); v.setUint8(o + 2, (n >> 16) & 255); o += 3; }
    else { v.setFloat32(o, x, true); o += 4; }
  }
  return new Blob([v.buffer], { type: "audio/wav" });
}

// Run a buffer through a node graph built by `wire`, at an optional new rate and channel count.
export async function render(src: AudioBuffer, o: { rate?: number; channels?: number; length?: number; wire?: (ctx: OfflineAudioContext, node: AudioBufferSourceNode) => AudioNode; playbackRate?: number } = {}): Promise<AudioBuffer> {
  const rate = o.rate ?? src.sampleRate, ch = o.channels ?? src.numberOfChannels;
  const len = o.length ?? Math.ceil((src.duration / (o.playbackRate ?? 1)) * rate);
  const ctx = new OfflineAudioContext(ch, Math.max(1, len), rate);
  const node = ctx.createBufferSource(); node.buffer = src; if (o.playbackRate) node.playbackRate.value = o.playbackRate;
  const out = o.wire ? o.wire(ctx, node) : node;
  out.connect(ctx.destination); node.start();
  return ctx.startRendering();
}

export function slice(src: AudioBuffer, from: number, to: number): AudioBuffer {
  const a = Math.max(0, Math.floor(from * src.sampleRate)), b = Math.min(src.length, Math.ceil(to * src.sampleRate));
  const out = makeBuffer(src.numberOfChannels, Math.max(1, b - a), src.sampleRate);
  for (let c = 0; c < src.numberOfChannels; c++) out.copyToChannel(src.getChannelData(c).subarray(a, b), c);
  return out;
}

export function peak(buf: AudioBuffer) { let p = 0; for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) { const x = Math.abs(d[i]); if (x > p) p = x; } } return p; }
export function rms(buf: AudioBuffer) { let s = 0, n = 0; for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) s += d[i] * d[i]; n += d.length; } return Math.sqrt(s / Math.max(1, n)); }
export const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);

export function gain(buf: AudioBuffer, g: (t: number) => number) {
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= g(i / buf.sampleRate); }
  return buf;
}

export function waveformSvg(buf: AudioBuffer, w = 1200, h = 200, color = "#7c3aed", bg = "#ffffff", bars = 0) {
  const d = buf.getChannelData(0), n = bars || w, step = d.length / n, pts: [number, number][] = [];
  for (let i = 0; i < n; i++) { let mn = 0, mx = 0; const a = Math.floor(i * step), b = Math.min(d.length, Math.floor((i + 1) * step)); for (let j = a; j < b; j++) { if (d[j] < mn) mn = d[j]; if (d[j] > mx) mx = d[j]; } pts.push([mn, mx]); }
  const mid = h / 2;
  const body = bars
    ? pts.map(([mn, mx], i) => { const bw = w / n, hh = Math.max(2, (mx - mn) * mid); return `<rect x="${(i * bw + bw * 0.15).toFixed(1)}" y="${(mid - hh / 2).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${hh.toFixed(1)}" rx="${(bw * 0.35).toFixed(1)}"/>`; }).join("")
    : `<path d="M0,${mid}${pts.map(([, mx], i) => `L${i},${(mid - mx * mid).toFixed(1)}`).join("")}${pts.map((_, i) => `L${n - 1 - i},${(mid - pts[n - 1 - i][0] * mid).toFixed(1)}`).join("")}Z" />`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${bg !== "none" ? `<rect width="100%" height="100%" fill="${bg}"/>` : ""}<g fill="${color}">${body}</g></svg>`;
}

export const fmtTime = (s: number) => { if (!Number.isFinite(s)) return "—"; const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${h ? `${h}:` : ""}${h ? String(m).padStart(2, "0") : m}:${x.toFixed(x < 10 && s >= 60 ? 1 : 1).padStart(4, "0")}`; };
export const parseTime = (t: string | number) => { const s = String(t).trim(); if (!s) return 0; return s.split(":").reduce((a, x) => a * 60 + parseFloat(x || "0"), 0); };

// ---- Time-stretch (WSOLA): change speed without changing pitch.
// Frame offsets are chosen on a 4x-decimated mono mix, then applied to every channel.
export function stretch(src: AudioBuffer, tempo: number): AudioBuffer {
  const N = 2048, Hs = N / 2, Ha = Hs * tempo, D = 4, delta = 512, L = N / 2;
  const len = src.length, chans = Array.from({ length: src.numberOfChannels }, (_, c) => src.getChannelData(c));
  const dl = Math.floor(len / D), mono = new Float32Array(dl);
  for (let i = 0; i < dl; i++) { let s = 0; for (const ch of chans) for (let k = 0; k < D; k++) s += ch[i * D + k]; mono[i] = s; }
  const outLen = Math.ceil(len / tempo) + N, out = chans.map(() => new Float32Array(outLen)), norm = new Float32Array(outLen);
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  let prev = 0;
  for (let k = 0; ; k++) {
    const op = k * Hs, nominal = Math.round(k * Ha);
    if (nominal + N + delta >= len || op + N >= outLen) break;
    let start = nominal;
    if (k > 0) {
      const nat = (prev + Hs) / D, lo = Math.max(0, (nominal - delta) / D), hi = Math.min(dl - L / D - 1, (nominal + delta) / D);
      let best = -Infinity;
      for (let s0 = Math.floor(lo); s0 <= hi; s0++) {
        let c = 0; for (let i = 0; i < L / D; i++) c += mono[s0 + i] * mono[nat + i];
        if (c > best) { best = c; start = s0 * D; }
      }
    }
    for (let c = 0; c < chans.length; c++) { const x = chans[c], y = out[c]; for (let i = 0; i < N; i++) y[op + i] += x[start + i] * win[i]; }
    for (let i = 0; i < N; i++) norm[op + i] += win[i];
    prev = start;
  }
  const n = Math.ceil(len / tempo), b = makeBuffer(chans.length, n, src.sampleRate);
  for (let c = 0; c < chans.length; c++) { const y = out[c].subarray(0, n); for (let i = 0; i < n; i++) if (norm[i] > 1e-3) y[i] /= norm[i]; b.copyToChannel(y, c); }
  return b;
}

// ---- Video

export async function videoEl(file: Blob): Promise<{ v: HTMLVideoElement; url: string }> {
  const url = URL.createObjectURL(file), v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
  await new Promise<void>((ok, bad) => { v.onloadedmetadata = () => ok(); v.onerror = () => bad(new Error(km("This browser can't play that video. MP4 (H.264) and WebM work everywhere."))); });
  // Some files report Infinity until seeked to the end.
  if (!Number.isFinite(v.duration)) { v.currentTime = 1e9; await new Promise((r) => (v.onseeked = r)); v.currentTime = 0; await new Promise((r) => (v.onseeked = r)); }
  return { v, url };
}
export const seek = (v: HTMLVideoElement, t: number) => new Promise<void>((ok) => { const done = () => { v.removeEventListener("seeked", done); ok(); }; v.addEventListener("seeked", done); v.currentTime = Math.min(Math.max(0, t), Math.max(0, v.duration - 0.001)); });

// The recorder's best type, preferring `prefer`; `strict`: only that container, or "" (no swapping MP4 for WebM behind the visitor's back).
export function recorderMime(prefer: "mp4" | "webm" = "webm", strict = false) {
  const list = prefer === "mp4" ? ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"] : ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
  return list.filter((m) => !strict || m.startsWith(`video/${prefer}`)).find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";
}

// Play the clip into a canvas (drawing each frame through `paint`) and record it, with its audio.
export async function reencode(file: Blob, o: { start?: number; end?: number; width?: number; height?: number; rotate?: 0 | 90 | 180 | 270; mute?: boolean; speed?: number; preservePitch?: boolean; bitrate?: number; volume?: number; fps?: number; format?: "mp4" | "webm"; strict?: boolean; paint?: (g: CanvasRenderingContext2D, v: HTMLVideoElement, w: number, h: number) => void }, progress: (p: number) => void): Promise<Blob> {
  const { v, url } = await videoEl(file);
  try {
    const start = o.start ?? 0, end = Math.min(o.end ?? v.duration, v.duration), rot = o.rotate ?? 0;
    const sw = v.videoWidth, sh = v.videoHeight, tw = o.width ?? (o.height ? Math.round((o.height * sw) / sh) : sw), th = o.height ?? Math.round((tw * sh) / sw);
    const [cw, ch] = rot % 180 ? [th, tw] : [tw, th];
    const c = document.createElement("canvas"); c.width = cw - (cw % 2); c.height = ch - (ch % 2);
    const g = c.getContext("2d")!;
    const stream = c.captureStream(o.fps ?? 30);
    let ac: AudioContext | null = null;
    if (!o.mute) {
      try {
        ac = new AudioContext(); const srcN = ac.createMediaElementSource(v), dest = ac.createMediaStreamDestination(), gn = ac.createGain(); gn.gain.value = o.volume ?? 1; srcN.connect(gn).connect(dest);
        dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t)); v.muted = false;
      } catch { /* no audio track */ }
    }
    const mime = recorderMime(o.format ?? "webm", o.strict);
    if (!mime) throw new Error(o.strict ? km("This browser's recorder can't make {format}.", { format: o.format === "mp4" ? "MP4" : "WebM" }) : km("This browser can't record video (MediaRecorder)."));
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: o.bitrate ?? 2_500_000 });
    const chunks: Blob[] = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    await seek(v, start);
    if (!o.mute && o.preservePitch !== undefined && "preservesPitch" in v) v.preservesPitch = o.preservePitch;
    v.playbackRate = o.speed ?? 1;
    const stopped = new Promise<void>((r) => (rec.onstop = () => r()));
    let raf = 0;
    const frame = () => {
      g.save(); g.translate(c.width / 2, c.height / 2); g.rotate((rot * Math.PI) / 180);
      const [dw, dh] = rot % 180 ? [c.height, c.width] : [c.width, c.height];
      g.drawImage(v, -dw / 2, -dh / 2, dw, dh); g.restore();
      o.paint?.(g, v, c.width, c.height);
      progress(Math.min(0.99, (v.currentTime - start) / Math.max(0.01, end - start)));
      if (v.currentTime >= end || v.ended) { v.pause(); if (rec.state === "recording") rec.stop(); return; }
      raf = requestAnimationFrame(frame);
    };
    rec.start(250);
    await v.play();
    frame();
    await stopped;
    cancelAnimationFrame(raf);
    void ac?.close();
    progress(1);
    return new Blob(chunks, { type: mime.split(";")[0] });
  } finally { URL.revokeObjectURL(url); }
}

/** Peak-normalize channels separately; do not amplify silence or sub-−120 dBFS residue. */
export function normalizeChannelPeaks(buf: Pick<AudioBuffer, "numberOfChannels" | "getChannelData">, target: number, limit: boolean) {
  const ceiling = Math.min(1, limit ? 0.999 : 1, target);
  if (!Number.isFinite(ceiling) || ceiling < 0) return;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const channel = buf.getChannelData(c);
    let peak = 0;
    for (let i = 0; i < channel.length; i++) peak = Math.max(peak, Math.abs(channel[i]));
    if (peak <= 1e-6) continue;
    const scale = ceiling / peak;
    for (let i = 0; i < channel.length; i++) channel[i] *= scale;
  }
}
