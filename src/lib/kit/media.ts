import { type KitTool, type Opt, type Out, type Vals, type Failure, batchify, pairOf, why, fmt, sel, tog, nm, rg, wide, tx, ta, bytes, own, ratioOf } from "./types";
import { km } from "./msg";
import { AUDIO_FORMATS, type AudioFormatId } from "../formats";
import { VIDEO_TOOLS, upgradeVideo, convertWritable, videoPlan } from "./video";
import { LOUDNESS_PRESETS } from "./lib/loudness";
import { editTimestamp } from "./lib/timestamps";
import { decodeAudio, makeBuffer, mixAudioChannels, selectAudioChannel, wav, render, slice, peak, normalizeChannelPeaks, rms, db, gain, waveformSvg, fmtTime, parseTime, videoEl, reencode, recorderMime } from "./lib/audio";

// Read the track metadata without decoding or allocating a copy of the file.
async function fileRate(f: Blob): Promise<number | undefined> {
  try {
    const m = await import("mediabunny");
    // A file picker is for self-contained media. Do not interpret playlists
    // or follow references to remote segments while inspecting metadata.
    const input = new m.Input({ source: new m.BlobSource(f), formats: m.ALL_FORMATS.filter((format) => format !== m.HLS) });
    try {
      const track = await input.getPrimaryAudioTrack();
      const sampleRate = await track?.getSampleRate();
      return sampleRate && Number.isSafeInteger(sampleRate) && sampleRate > 0 ? sampleRate : undefined;
    } finally { input.dispose(); }
  } catch { return undefined; }
}

const AUDIO = "audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.webm,.mp4,.mov";
const VIDEO = "video/*,.mp4,.webm,.mov,.m4v,.mkv,.ts,.mts,.m2ts";
const me = (x: Omit<KitTool, "family" | "input"> & Partial<Pick<KitTool, "input">>): KitTool => ({ family: "media", input: "file", ...x });
const base = (n: string) => n.replace(/\.[^.]+$/, "");
// Safari records MP4 only: name the file after what was really recorded.
const extOf = (b: Blob) => (b.type.includes("mp4") ? "mp4" : "webm");
// "Save as" for every tool that makes audio: each format in the shared table, with its own choices.
const AUDIO_IDS = Object.keys(AUDIO_FORMATS) as AudioFormatId[];
const LOSSY = AUDIO_IDS.filter((f) => AUDIO_FORMATS[f].lossy);
const saveAs = async (v: string) => (await import("./lib/audioenc")).audioWritable(v as AudioFormatId);
const bitsOpt: Opt[] = [
  { ...sel("afmt", "Save as", AUDIO_IDS.map((f) => [f, AUDIO_FORMATS[f].label] as [string, string])), check: saveAs, group: "Format", help: "WAV, AIFF and FLAC keep every bit of the sound; the others are smaller." } as Opt,
  { ...own(sel("kbps", "Bitrate", [["320", "320 kbps (best)"], ["256", "256 kbps"], ["192", "192 kbps"], ["160", "160 kbps"], ["128", "128 kbps"], ["96", "96 kbps"], ["64", "64 kbps (speech)"], ["32", "32 kbps"]], "192"), { kind: "number", min: 6, max: 512, unit: "kbps", default: "112" }), when: { key: "afmt", is: LOSSY }, group: "Format" },
  { ...sel("bits", "Bit depth", [["16", "16-bit (CD)"], ["24", "24-bit"], ["32", "32-bit float"]]), when: { key: "afmt", is: ["wav"] }, group: "Format" },
  { ...sel("bits2", "Bit depth", [["16", "16-bit (CD)"], ["24", "24-bit"]]), when: { key: "afmt", is: ["aiff", "flac", "caf", "au"] }, group: "Format" },
];
const part = (b: AudioBuffer, from: unknown, to: unknown): AudioBuffer | string => {
  const start = String(from ?? "").trim(), end = String(to ?? "").trim();
  const a = start ? editTimestamp(start) : 0, z = end ? editTimestamp(end) : b.duration;
  if (a === null || z === null) return km("Write times like 1:05 or 65.");
  if (!(a < z) || a >= b.duration) return km("Pick a part inside the recording (it lasts {len}).", { len: fmtTime(b.duration) });
  return a > 0 || z < b.duration ? slice(b, a, Math.min(z, b.duration)) : b;
};
const join2 = (x: AudioBuffer, y: AudioBuffer) => { const out = makeBuffer(x.numberOfChannels, x.length + y.length, x.sampleRate); for (let c = 0; c < x.numberOfChannels; c++) { out.getChannelData(c).set(x.getChannelData(c)); out.getChannelData(c).set(y.getChannelData(Math.min(c, y.numberOfChannels - 1)), x.length); } return out; };
// Optional clean-up on the way out: silent ends cut (below −50 dB), fades, then loudness.
async function tidy(b: AudioBuffer, o: Vals): Promise<AudioBuffer> {
  if (o.trimEnds) {
    const th = 10 ** (-50 / 20), loud = (i: number) => { for (let c = 0; c < b.numberOfChannels; c++) if (Math.abs(b.getChannelData(c)[i]) > th) return true; return false; };
    let a = 0, z = b.length - 1;
    while (a < z && !loud(a)) a++;
    while (z > a && !loud(z)) z--;
    const pad = Math.round(b.sampleRate * 0.05);
    if (a > pad || z < b.length - 1 - pad) b = slice(b, Math.max(0, a - pad) / b.sampleRate, Math.min(b.length, z + pad) / b.sampleRate);
  }
  const fi = Math.min(+(o.fin ?? 0), b.duration / 2), fo = Math.min(+(o.fout ?? 0), b.duration / 2);
  if (fi > 0 || fo > 0) gain(b, (t) => Math.min(1, fi ? t / fi : 1, fo ? (b.duration - t) / fo : 1));
  if (o.norm === "peak") { const p1 = peak(b); if (p1 > 1e-6) gain(b, () => 0.891 / p1); }
  else if (o.norm && o.norm !== "none") {
    const { toLoudness } = await import("./lib/loudness");
    const want = LOUDNESS_PRESETS.find((x) => x[0] === o.norm)?.[2] ?? +o.norm, tp = LOUDNESS_PRESETS.find((x) => x[0] === o.norm)?.[3] ?? -1;
    if (Number.isFinite(want)) await toLoudness(b, want, tp);
  }
  return b;
}
// The finished sound in the format asked for (WAV by default), named after it.
const audioOut = async (buf: AudioBuffer, name: string, o: Vals = {}, note?: string): Promise<Out> => {
  const f: AudioFormatId = AUDIO_FORMATS[o.afmt as AudioFormatId] ? (o.afmt as AudioFormatId) : "wav";
  let b: Blob;
  if (f === "wav") b = wav(buf, +String(o.bits ?? 16) as 16);
  else {
    const { encodeAudio, audioWritable } = await import("./lib/audioenc");
    const ok = await audioWritable(f);
    if (ok !== true) return { error: ok };
    b = await encodeAudio(buf, f, { bitrate: +String(o.kbps ?? 192) || 192, bits: +String(o.bits2 ?? 16) as 16, tags: tagsOf(o) });
  }
  return { audio: b, name: `${name}.${AUDIO_FORMATS[f].ext}`, note: note ?? `${fmtTime(buf.duration)} · ${buf.sampleRate / 1000} kHz · ${buf.numberOfChannels === 1 ? km("mono") : km("stereo")} · ${AUDIO_FORMATS[f].label} · ${bytes(b.size)}` };
};
// Song details for the formats that carry them (MP3, M4A, OGG, Opus, FLAC, WebM).
const tagsOf = (o: Vals) => {
  const t = { title: String(o.t_title ?? "").trim(), artist: String(o.t_artist ?? "").trim(), album: String(o.t_album ?? "").trim(), year: String(o.t_year ?? "").trim(), genre: String(o.t_genre ?? "").trim(), comment: String(o.t_comment ?? "").trim(), track: +String(o.t_track ?? 0) || undefined };
  const cover = String(o.t_cover ?? "");
  const blob = cover.startsWith("data:") ? dataBlob(cover) : undefined;
  return Object.values(t).some(Boolean) || blob ? { ...t, cover: blob } : undefined;
};
const dataBlob = (u: string) => { const [h, d] = u.split(","), bin = atob(d); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: h.slice(5).split(";")[0] }); };
const tagOpts: Opt[] = [
  tx("t_title", "Title", ""), tx("t_artist", "Artist", ""), tx("t_album", "Album", ""), tx("t_year", "Year", "", "2026"), nm("t_track", "Track number (0 = none)", 0, 0, 999), tx("t_genre", "Genre", ""), tx("t_comment", "Comment", ""),
  { key: "t_cover", label: "Cover picture", type: "image", default: "", maxBytes: 4 << 20 },
].map((x) => ({ ...x, group: "Song details (tags)", when: { key: "afmt", is: ["mp3", "m4a", "ogg", "opus", "flac", "webm"] } }) as Opt);

// Tone and noise synthesis.
function synth(dur: number, rate: number, ch: number, f: (t: number, c: number) => number) {
  const b = makeBuffer(ch, dur * rate, rate);
  for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = f(i / rate, c); }
  return b;
}
const wave = (kind: string, ph: number) => { const x = ph - Math.floor(ph); return kind === "square" ? (x < 0.5 ? 1 : -1) : kind === "sawtooth" ? 2 * x - 1 : kind === "triangle" ? 1 - 4 * Math.abs(x - 0.5) : Math.sin(2 * Math.PI * x); };
const edges = (b: AudioBuffer, s = 0.01) => gain(b, (t) => Math.min(1, t / s, (b.duration - t) / s));

const DTMF: Record<string, [number, number]> = { "1": [697, 1209], "2": [697, 1336], "3": [697, 1477], A: [697, 1633], "4": [770, 1209], "5": [770, 1336], "6": [770, 1477], B: [770, 1633], "7": [852, 1209], "8": [852, 1336], "9": [852, 1477], C: [852, 1633], "*": [941, 1209], "0": [941, 1336], "#": [941, 1477], D: [941, 1633] };

function waitFrameEvent(v: HTMLVideoElement, event: string, signal?: AbortSignal, start?: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const close = () => { v.removeEventListener(event, reached); v.removeEventListener("error", failed); signal?.removeEventListener("abort", aborted); };
    const reached = () => { close(); resolve(); };
    const failed = () => { close(); reject(new Error(km("This browser can't play that video. MP4 (H.264) and WebM work everywhere."))); };
    const aborted = () => { close(); reject(signal?.reason ?? new DOMException("Aborted", "AbortError")); };
    if (signal?.aborted) { aborted(); return; }
    v.addEventListener(event, reached);
    v.addEventListener("error", failed);
    signal?.addEventListener("abort", aborted, { once: true });
    try { start?.(); } catch (e) { close(); reject(e); }
  });
}

async function frames(file: File, plan: (v: HTMLVideoElement) => { times: number[]; width: number }, progress: (p: number) => void, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const v = document.createElement("video"), url = URL.createObjectURL(file);
  try {
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.tabIndex = -1;
    v.setAttribute("aria-hidden", "true"); v.inert = true;
    v.setAttribute("data-video-frame-source", "");
    // WebKit needs a viewport render surface for canvas reads. A physically
    // offscreen/detached/suppressed video yields transparent pixels even
    // after seeked. This fixed, zero-opacity pixel neither takes layout
    // space nor accepts pointer, keyboard or accessibility interaction.
    v.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none";
    document.body.append(v);
    await waitFrameEvent(v, "loadedmetadata", signal, () => { v.src = url; });
    if (!Number.isFinite(v.duration)) {
      await waitFrameEvent(v, "seeked", signal, () => { v.currentTime = 1e9; });
      await waitFrameEvent(v, "seeked", signal, () => { v.currentTime = 0; });
    }
    if (v.readyState < 2) await waitFrameEvent(v, "loadeddata", signal);
    const { times, width: w } = plan(v), h = Math.round(w * v.videoHeight / v.videoWidth);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true })!, out: ImageData[] = [];
    for (let i = 0; i < times.length; i++) {
      signal?.throwIfAborted();
      const t = Math.min(Math.max(0, times[i]), Math.max(0, v.duration - 0.001));
      if (v.seeking || v.currentTime !== t) await waitFrameEvent(v, "seeked", signal, () => { v.currentTime = t; });
      g.drawImage(v, 0, 0, w, h); out.push(g.getImageData(0, 0, w, h)); progress((i + 1) / times.length);
    }
    return { out, w, h };
  } finally {
    v.pause(); v.removeAttribute("src"); v.load(); v.remove(); URL.revokeObjectURL(url);
  }
}

// ---- Time-stretch (WSOLA): change speed without changing pitch.
// Frame offsets are chosen on a 4x-decimated mono mix, then applied to every channel.
function stretch(src: AudioBuffer, tempo: number): AudioBuffer {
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

// In-place radix-2 FFT.
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let size = 2; size <= n; size <<= 1) {
    const a = (-2 * Math.PI) / size, wr = Math.cos(a), wi = Math.sin(a);
    for (let s = 0; s < n; s += size) { let cr = 1, ci = 0; for (let k = 0; k < size / 2; k++) { const i = s + k, j = i + size / 2, tr = re[j] * cr - im[j] * ci, ti = re[j] * ci + im[j] * cr; re[j] = re[i] - tr; im[j] = im[i] - ti; re[i] += tr; im[i] += ti; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
}
// Perceptual dark-to-bright colour map (approximates "magma").
const MAGMA = [[0, 0, 4], [28, 16, 68], [79, 18, 123], [129, 37, 129], [181, 54, 122], [229, 80, 100], [251, 135, 97], [254, 194, 135], [252, 253, 191]];
const cmap = (t: number) => { const x = Math.min(1, Math.max(0, t)) * (MAGMA.length - 1), i = Math.min(MAGMA.length - 2, Math.floor(x)), f = x - i; return MAGMA[i].map((v, k) => v + (MAGMA[i + 1][k] - v) * f); };

// Quality and format for tools that re-encode a whole video (4 Mbps WebM unless chosen).
const vidOut = [own(sel("q", "Quality", [["4000000", "High"], ["2500000", "Medium"], ["1000000", "Small"]], "4000000"), { kind: "number", min: 50000, max: 100000000, unit: "bps", default: "6000000" }), sel("fmt", "Format", [["webm", "WebM"], ["mp4", "MP4 (where supported)"]])];

export const MEDIA_TOOLS: KitTool[] = [
  // ---- Record
  me({ slug: "voice-recorder", name: "Voice Recorder", desc: "Record your voice in the browser and save it; nothing is uploaded", featured: true, input: "none", custom: "recorder" }),
  me({ slug: "screen-recorder", name: "Screen Recorder", desc: "Record your screen, a window or a tab, with optional microphone", featured: true, input: "none", custom: "recorder" }),
  me({ slug: "webcam-photo", name: "Webcam Photo", desc: "Take photos with your camera, with a timer and mirror; they stay on your device", keywords: "selfie camera snapshot photo booth", input: "none", custom: "camera" }),
  me({ slug: "webcam-recorder", name: "Webcam Recorder", desc: "Record video from your camera, with a mirror preview", input: "none", custom: "recorder" }),
  me({ slug: "metronome", name: "Metronome", desc: "Accurate metronome with accents and tap tempo", input: "none", custom: "metronome" }),
  // ---- Audio edit
  me({ slug: "audio-trimmer", name: "Audio Trimmer", desc: "Cut the start and end of a song or recording, with fades", featured: true, keywords: "audio cutter ringtone", accept: AUDIO, opts: [tx("from", "Start (m:ss)", "0:00"), tx("to", "End (m:ss, empty = end)", ""), rg("fin", "Fade in", 0, 0, 10, 0.1, "s"), rg("fout", "Fade out", 0, 0, 10, 0.1, "s"), ...bitsOpt], run: async ({ files, o }) => {
    const start = String(o.from ?? "").trim(), end = String(o.to ?? "").trim();
    const a = start ? editTimestamp(start) : 0, atEnd = end ? editTimestamp(end) : null;
    if (a === null) return { error: km("Enter a valid start time, such as 12.5 or 0:12.5.") };
    if (end && atEnd === null) return { error: km("Enter a valid end time, such as 12.5 or 0:12.5.") };
    const src = await decodeAudio(files[0]), b = atEnd ?? src.duration;
    if (b <= a) return { error: km("The end must come after the start.") };
    if (a >= src.duration) return { error: km("The start is past the end of the recording (it lasts {s} s).", { s: src.duration.toFixed(1) }) };
    const cut = slice(src, a, b), fi = +o.fin, fo = +o.fout;
    gain(cut, (t) => Math.min(fi ? t / fi : 1, fo ? (cut.duration - t) / fo : 1, 1));
    const out = await audioOut(cut, `${base(files[0].name)}-trimmed`, o);
    return { parts: [{ svg: waveformSvg(cut, 1200, 140, "#7c3aed", "#ffffff"), name: "waveform.svg" }, b > src.duration && typeof out === "object" && "audio" in out ? {
      ...out, note: km("End adjusted to the recording length ({time}).", { time: fmtTime(src.duration) }),
    } : out] };
  } }),
  me({ slug: "audio-joiner", name: "Audio Joiner", desc: "Join songs or clips directly, with a crossfade, or with silence between them", input: "files", accept: AUDIO, live: false,
    opts: [
      sel("transition", "Between clips", [["cut", "Join directly"], ["crossfade", "Crossfade"], ["gap", "Insert silence"]]),
      { ...rg("xf", "Crossfade", 1, 0.1, 10, 0.1, "s"), when: { key: "transition", is: ["crossfade"] } } as Opt,
      { ...sel("curve", "Crossfade curve", [["linear", "Linear"], ["power", "Equal power"]]), when: { key: "transition", is: ["crossfade"] } } as Opt,
      { ...rg("gap", "Silence between", 1, 0.1, 10, 0.1, "s"), when: { key: "transition", is: ["gap"] } } as Opt,
      ...bitsOpt,
    ],
    run: async ({ files, o, progress, signal }) => {
      if (files.length < 2) return { error: km("Add two or more audio files.") };
      const stopped = () => ({ error: km("Stopped.") });
      const bufs: AudioBuffer[] = [];
      for (const [i, f] of files.entries()) {
        if (signal?.aborted) return stopped();
        try { bufs.push(await decodeAudio(f)); }
        catch { return { error: km("Could not read {name} as audio. Remove or replace it, then join again.", { name: f.name }) }; }
        progress((i + 1) / files.length / 2);
      }
      const rate = bufs[0].sampleRate, ch = Math.max(...bufs.map((b) => b.numberOfChannels));
      const samples = (seconds: number) => Math.round(rate * Math.max(0, Math.min(10, Number.isFinite(seconds) ? seconds : 0)));
      const transition = o.transition || (+o.gap ? "gap" : +o.xf ? "crossfade" : "cut");
      const gap = transition === "gap" ? samples(+o.gap) : 0;
      const xf = transition === "crossfade" ? samples(+o.xf) : 0;
      const same: AudioBuffer[] = [];
      for (const b of bufs) {
        if (signal?.aborted) return stopped();
        same.push(b.sampleRate === rate ? b : await render(b, { rate }));
      }
      const overlaps = same.slice(1).map((b, i) => Math.min(xf, Math.floor(Math.min(same[i].length, b.length) / 2)));
      const total = same.reduce((n, b) => n + b.length, 0) + gap * (same.length - 1) - overlaps.reduce((a, b) => a + b, 0);
      const out = makeBuffer(ch, total, rate);
      const equalPower = xf > 0 && o.curve === "power";
      let at = 0;
      for (const [k, b] of same.entries()) {
        if (signal?.aborted) return stopped();
        const fadeIn = overlaps[k - 1] ?? 0, fadeOut = overlaps[k] ?? 0;
        for (let c = 0; c < ch; c++) {
          const dst = out.getChannelData(c), src = b.getChannelData(Math.min(c, b.numberOfChannels - 1));
          for (let i = 0; i < src.length; i++) {
            const weight = i < fadeIn ? i / fadeIn : fadeOut && i >= src.length - fadeOut ? (src.length - i) / fadeOut : 1;
            dst[at + i] += src[i] * (equalPower && weight < 1 ? Math.sin(weight * Math.PI / 2) : weight);
          }
        }
        at += b.length + gap - fadeOut;
      }
      const notes = overlaps.some((n) => n < xf) ? [km("Crossfade shortened where a clip was too short for the selected duration.")] : [];
      const p = equalPower ? peak(out) : 0;
      if (p > 1) {
        // Apply the same gain to all channels and keep the chosen curve intact.
        const scale = 0.999 / p;
        for (let c = 0; c < ch; c++) {
          const dst = out.getChannelData(c);
          for (let n = 0; n < dst.length; n++) dst[n] *= scale;
        }
        notes.push(km("Reduced the output level to prevent clipping."));
      }
      return audioOut(out, "joined", o, notes.join(" · ") || undefined);
    },
  }),
  me({ slug: "change-audio-volume", name: "Change Volume / Normalize Audio", desc: "Make audio louder or quieter: to a loudness target in LUFS (Spotify, Apple, broadcast), to a peak level, or by dB, with a true-peak limiter", keywords: "volume booster normalize louder lufs loudness normalization ebu r128 -14 lufs", accept: AUDIO, opts: [sel("mode", "Mode", [["lufs", "Loudness target (LUFS)"], ["normalize", "Normalise peak"], ["gain", "Change by dB"]], "lufs"), { ...own(sel("preset", "Target", LOUDNESS_PRESETS.map(([id, l]) => [id, l] as [string, string]), "spotify"), { kind: "number", min: -40, max: -5, step: 0.5, unit: "LUFS", default: "-18" }), when: { key: "mode", is: ["lufs"] } } as Opt, { ...rg("tp", "Peak ceiling", -1, -6, 0, 0.1, "dBTP"), when: { key: "mode", is: ["lufs"] }, help: "Peaks that would pass this are held down by a limiter, measured between samples (true peak) as streaming services do." } as Opt, { ...rg("target", "Peak level", -1, -20, 0, 0.5, "dBFS"), when: { key: "mode", is: ["normalize"] } }, { ...tog("channelPeaks", "Normalize channels independently"), when: { key: "mode", is: ["normalize"] } }, { ...rg("db", "Change", 6, -30, 30, 0.5, "dB"), when: { key: "mode", is: ["gain"] } }, { ...tog("limit", "Prevent clipping", true), when: { key: "mode", is: ["normalize", "gain"] } } as Opt, ...bitsOpt], run: async ({ files, o }) => {
    const b = await decodeAudio(files[0]), p0 = peak(b);
    if (o.mode === "lufs") {
      const { toLoudness } = await import("./lib/loudness");
      const want = LOUDNESS_PRESETS.find((x) => x[0] === o.preset)?.[2] ?? +o.preset;
      if (!Number.isFinite(want)) return { error: km("Write the target like −16.") };
      const { before, after, limited } = await toLoudness(b, want, +o.tp);
      if (!Number.isFinite(before.integrated)) return { error: km("This recording is silent (below −70 LUFS), so there's no loudness to set.") };
      const missed = Math.abs(after.integrated - want) > 0.5 ? km("{want} LUFS can't be reached with peaks under {tp} dBTP without distorting: raise the ceiling or pick a quieter target", { want: fmt(want, 1), tp: fmt(+o.tp, 1) }) : "";
      return audioOut(b, `${base(files[0].name)}-${fmt(want, 1)}LUFS`, o, [km("Loudness {a} → {b} LUFS", { a: fmt(before.integrated, 1), b: fmt(after.integrated, 1) }), km("true peak {a} → {b} dBTP", { a: fmt(db(before.truePeak), 1), b: fmt(db(after.truePeak), 1) }), limited ? km("limiter worked on {n}% of the sound", { n: fmt(limited * 100, 1) }) : "", missed].filter(Boolean).join(" · "));
    }
    if (o.mode === "normalize" && o.channelPeaks) {
      normalizeChannelPeaks(b, 10 ** (+o.target / 20), !!o.limit);
      return audioOut(b, `${base(files[0].name)}-volume`, o);
    }
    let k = o.mode === "normalize" ? 10 ** (+o.target / 20) / Math.max(1e-6, p0) : 10 ** (+o.db / 20);
    if (o.limit && p0 * k > 0.999) k = 0.999 / p0;
    gain(b, () => k);
    return audioOut(b, `${base(files[0].name)}-volume`, o, km("Peak {a} → {b} dBFS (×{k})", { a: fmt(db(p0), 1), b: fmt(db(p0 * k), 1), k: fmt(k, 2) }));
  } }),
  me({ slug: "audio-speed-changer", name: "Audio Speed Changer", desc: "Speed up or slow down audio, tape-style (the pitch moves with it), all of it or one part", accept: AUDIO, opts: [rg("s", "Speed", 1.25, 0.25, 4, 0.05, "×"), tx("from", "Only from (m:ss, optional)", ""), tx("to", "Only to (m:ss, optional)", ""), ...bitsOpt], run: async ({ files, o }) => { const b = part(await decodeAudio(files[0]), o.from, o.to); if (typeof b === "string") return { error: b }; const out = await render(b, { playbackRate: +o.s }); return audioOut(out, `${base(files[0].name)}-${o.s}x`, o, `${fmtTime(b.duration)} → ${fmtTime(out.duration)} · ${+o.s >= 1 ? km("pitch up {n} semitones. For the same pitch, use Change Tempo.", { n: fmt(Math.abs(12 * Math.log2(+o.s)), 1) }) : km("pitch down {n} semitones. For the same pitch, use Change Tempo.", { n: fmt(Math.abs(12 * Math.log2(+o.s)), 1) })}`); } }),
  me({ slug: "reverse-audio", name: "Reverse Audio", desc: "Play a sound or song backwards, all of it or one part, or make a there-and-back loop", accept: AUDIO, opts: [sel("mode", "Make", [["rev", "Backwards"], ["pal", "Forwards, then backwards"], ["revpal", "Backwards, then forwards"]]), tx("from", "Only from (m:ss, optional)", ""), tx("to", "Only to (m:ss, optional)", ""), ...bitsOpt], run: async ({ files, o }) => {
    const p0 = part(await decodeAudio(files[0]), o.from, o.to); if (typeof p0 === "string") return { error: p0 };
    const fwd = slice(p0, 0, p0.duration), back = slice(p0, 0, p0.duration);
    for (let c = 0; c < back.numberOfChannels; c++) back.getChannelData(c).reverse();
    return audioOut(o.mode === "pal" ? join2(fwd, back) : o.mode === "revpal" ? join2(back, fwd) : back, `${base(files[0].name)}-reversed`, o);
  } }),
  me({ slug: "audio-converter", name: "Audio Converter", desc: "Any audio or video to MP3, WAV, M4A (AAC), OGG, Opus, FLAC, AIFF or WebM, in bulk, with bitrate, sample rate, channels and song details", featured: true, keywords: "mp3 converter wav to mp3 m4a to mp3 flac", input: "files", perFile: true, accept: AUDIO, opts: [own(sel("rate", "Sample rate", [["keep", "Keep"], ["48000", "48 kHz"], ["44100", "44.1 kHz"], ["22050", "22.05 kHz"], ["16000", "16 kHz (speech)"], ["8000", "8 kHz (phone)"]]), { kind: "number", min: 3000, max: 768000, unit: "Hz", default: "32000" }), sel("ch", "Channels", [["keep", "Keep"], ["1", "Mono"], ["2", "Stereo"]]), ...bitsOpt], run: async ({ files, o, progress, signal, onFile }) => {
    if (!files.length) return { error: km("Add a sound or video file.") };
    // One file that won't open doesn't stop the rest: it's named in the note.
    const done: { name: string; blob: Blob; original: Blob }[] = [], failed: Failure[] = [];
    const fallbackRates: string[] = [];
    let stopped = 0;
    for (let i = 0; i < files.length; i++) {
      if (signal?.aborted) { stopped = files.length - i; break; }
      onFile?.(files[i], { state: "working" });
      try {
        const keep = o.rate === "keep";
        const rate = keep ? await fileRate(files[i]) : undefined;
        const b = await decodeAudio(files[i], rate);
        const r = await tidy(await render(b, { rate: keep ? undefined : +o.rate, channels: o.ch === "keep" ? undefined : +o.ch }), o);
        const asDecoded = keep && rate !== b.sampleRate ? km("{n} Hz (as decoded)", { n: fmt(b.sampleRate, 0) }) : undefined;
        const out = await audioOut(r, base(files[i].name), o);
        if (asDecoded && typeof out === "object" && "audio" in out) {
          out.note = [out.note, asDecoded].filter(Boolean).join(" · ");
          fallbackRates.push(`${files[i].name}: ${asDecoded}`);
        }
        if (files.length === 1) return out;
        if (typeof out === "object" && "error" in out) return out;
        if (typeof out === "object" && "audio" in out) { done.push({ name: out.name, blob: out.audio, original: files[i] }); onFile?.(files[i], { state: "done", outputs: 1 }); }
      } catch (e) { if (files.length === 1) throw e; failed.push({ name: files[i].name, original: files[i], error: why(e, km("couldn't be read as sound")) }); onFile?.(files[i], { state: "failed", error: failed[failed.length - 1].error }); }
      progress((i + 1) / files.length);
    }
    if (!done.length) return { error: stopped ? km("Stopped before any file was done.") : km("None of the {n} files could be read as sound.", { n: files.length }), failed };
    return { files: done, zip: "converted-audio.zip", failed, note: [km("{n} converted", { n: done.length }), failed.length ? km("skipped {n} that couldn't be read: {names}", { n: failed.length, names: failed.slice(0, 5).map((x) => x.name).join(", ") }) : "", stopped ? km("Stopped: {n} not done", { n: stopped }) : "", fallbackRates.slice(0, 5).join(", ")].filter(Boolean).join(" · ") };
  } }),
  me({ slug: "extract-audio-from-video", name: "Extract Audio from Video", desc: "Save the soundtrack of an MP4, MOV or WebM as MP3, WAV, M4A, FLAC and more, whole or one part", featured: true, keywords: "video to audio mp4 to mp3 mp4 to wav", accept: VIDEO, opts: [sel("ch", "Channels", [["keep", "Keep"], ["1", "Mono"], ["channel", "Keep one numbered channel"]]), { ...nm("channelNumber", "Channel number", 1, 1, 32), when: { key: "ch", is: ["channel"] } }, tx("from", "Only from (m:ss, optional)", ""), tx("to", "Only to (m:ss, optional)", ""), tog("norm", "Normalise the loudness (peak −1 dB)"), ...bitsOpt], run: async ({ files, o }) => {
    let b: AudioBuffer; try { b = await decodeAudio(files[0]); } catch { return { error: km("This video has no sound track I can read (or it's silent).") }; }
    const p0 = part(b, o.from, o.to); if (typeof p0 === "string") return { error: p0 };
    const out = o.ch === "channel" ? selectAudioChannel(p0, o.channelNumber) : o.ch === "1" ? await render(p0, { channels: 1 }) : p0;
    if (!out) return { error: km("Choose a whole channel number from 1 to {n}.", { n: p0.numberOfChannels }) };
    if (o.norm) { const p1 = peak(out); if (p1 > 1e-6) gain(out, () => 0.891 / p1); }
    return audioOut(out, `${base(files[0].name)}${o.ch === "channel" ? `-channel-${Number(o.channelNumber)}` : ""}`, o,
      o.ch === "channel" ? km("Channel {n} of {total}", { n: Number(o.channelNumber), total: p0.numberOfChannels }) : undefined);
  } }),
  me({ slug: "remove-silence", name: "Remove Silence", desc: "Voice clean-up on your device: cut silences, hum and noise, even out the loudness", keywords: "podcast trim pauses noise gate hum voice clean up normalise", accept: AUDIO, opts: [rg("th", "Silence below", -45, -80, -10, 1, "dB"), rg("min", "Shorten pauses longer than", 0.6, 0.1, 5, 0.1, "s"), rg("keep", "Leave this much pause", 0.25, 0, 2, 0.05, "s"), tog("edgesOnly", "Only trim start and end"),
    { ...sel("noise", "Background noise", [["off", "Leave it"], ["light", "Turn down a little"], ["medium", "Turn down"], ["strong", "Turn down a lot"]], "off"), group: "Voice clean-up", help: "Learns the hiss of this recording from its quietest parts and turns it down between words." } as Opt,
    { ...sel("hum", "Mains hum", [["off", "Leave it"], ["50", "Remove 50 Hz (Europe, India)"], ["60", "Remove 60 Hz (Americas)"]], "off"), group: "Voice clean-up" } as Opt,
    { ...sel("norm", "Loudness", [["none", "Leave it"], ["peak", "Peak to −1 dB"], ["voice", "Even voice level (−16 LUFS)"]], "none"), group: "Voice clean-up" } as Opt], run: async ({ files, o, signal }) => {
    const [b, { processSilence, silenceSettings }] = await Promise.all([decodeAudio(files[0]), import("./lib/silence-cleanup")]);
    const { kept, audio: out, did } = await processSilence(b, silenceSettings(o), signal);
    if (!kept.length || !out) return { error: km("The whole file is below the silence level.") };
    return audioOut(out, `${base(files[0].name)}-tight`, o, [km("{a} → {b} ({n}% shorter)", { a: fmtTime(b.duration), b: fmtTime(out.duration), n: fmt((1 - out.duration / b.duration) * 100, 0) }), ...did].join(" · "));
  } }),
  me({ slug: "audio-info", name: "Audio Info and Loudness", desc: "Duration, sample rate, channels, loudness in LUFS, true peak, loudness range, clipping and a waveform", keywords: "lufs meter loudness meter true peak lra", accept: AUDIO, run: async ({ files }) => {
    const b = await decodeAudio(files[0]), p = peak(b), r = rms(b), own = await fileRate(files[0]);
    const { measure } = await import("./lib/loudness"), L = await measure(b);
    const lu = (x: number) => (Number.isFinite(x) ? `${fmt(x, 1)} LUFS` : km("Silent"));
    const tp = fmt(db(L.truePeak), 1), sp = fmt(db(p), 1);
    return { parts: [{ stats: [[km("Duration"), fmtTime(b.duration)], [km("Sample rate"), own ? `${fmt(own, 0)} Hz` : km("{n} Hz (as decoded)", { n: fmt(b.sampleRate, 0) })], [km("Channels"), b.numberOfChannels === 1 ? km("Mono") : b.numberOfChannels === 2 ? km("Stereo") : b.numberOfChannels], [km("File size"), bytes(files[0].size)], [km("Average bitrate"), `${fmt((files[0].size * 8) / b.duration / 1000, 0)} kbps`],
      [km("Integrated loudness"), lu(L.integrated)], [km("Loudness range (LRA)"), `${fmt(L.range, 1)} LU`], [km("Short-term max"), lu(L.shortMax)], [km("Momentary max"), lu(L.momentaryMax)], [km("True peak"), L.truePeak > 10 ** (-1 / 20) ? km("{n} dBTP (over −1: streaming services may turn it down or it may distort)", { n: tp }) : `${tp} dBTP`],
      [km("Sample peak"), p >= 0.999 ? km("{n} dBFS (clipping)", { n: sp }) : `${sp} dBFS`], [km("Clipped samples"), L.clipped ? fmt(L.clipped, 0) : km("None")], [km("RMS level"), `${fmt(db(r), 1)} dBFS`], [km("Crest factor"), `${fmt(db(p) - db(r), 1)} dB`], [km("Peak to loudness (PLR)"), Number.isFinite(L.integrated) ? `${fmt(db(L.truePeak) - L.integrated, 1)} LU` : "—"],
      [km("Spotify / YouTube (−14)"), Number.isFinite(L.integrated) ? (L.integrated > -14 ? km("Turned down {n} dB", { n: fmt(L.integrated + 14, 1) }) : km("{n} dB quieter than their target", { n: fmt(-14 - L.integrated, 1) })) : "—"]] }, { svg: waveformSvg(b, 1200, 180), name: "waveform.svg" }] };
  } }),
  me({ slug: "waveform-generator", name: "Waveform Image Generator", desc: "A clean waveform image of any audio, for podcasts and posts", accept: AUDIO, opts: [sel("style", "Style", [["bars", "Rounded bars"], ["wave", "Solid wave"]]), nm("bars", "Bars", 90, 10, 400), nm("w", "Width", 1200, 200, 4000, 1, "px"), nm("h", "Height", 300, 40, 2000, 1, "px"), { key: "c", label: "Colour", type: "color", default: "#7c3aed" }, { key: "bg", label: "Background", type: "color", default: "#ffffff" }, tog("trans", "Transparent background")], run: async ({ files, o }) => { const b = await decodeAudio(files[0]); return { svg: waveformSvg(b, +o.w, +o.h, String(o.c), o.trans ? "none" : String(o.bg), o.style === "bars" ? +o.bars : 0), name: `${base(files[0].name)}-waveform.svg` }; } }),
  me({ slug: "ringtone-maker", name: "Ringtone Maker", desc: "Cut a ringtone or alert sound with fades and even loudness, ready for any phone", accept: AUDIO, opts: [tx("from", "Start (m:ss)", "0:00"), wide(rg("len", "Length", 30, 1, 40, 1, "s"), 1, 120), rg("fin", "Fade in", 1, 0, 10, 0.5, "s"), rg("fout", "Fade out", 2, 0, 10, 0.5, "s"), tog("norm", "Make it loud and even (normalise to −1 dB)", true), sel("ch", "Channels", [["keep", "Keep"], ["1", "Mono (smaller file)"]]), ...bitsOpt], run: async ({ files, o }) => {
    const start = String(o.from ?? "").trim(), a = start ? editTimestamp(start) : 0;
    if (a === null) return { error: km("Write the start like 0:30.") };
    const src = await decodeAudio(files[0]);
    if (!(a < src.duration)) return { error: km("The start is past the end of the recording (it lasts {len}).", { len: fmtTime(src.duration) }) };
    let cut = slice(src, a, a + +o.len); if (o.ch === "1") cut = await render(cut, { channels: 1 });
    const fi = Math.min(+o.fin, cut.duration / 2), fo = Math.min(+o.fout, cut.duration / 2);
    gain(cut, (t) => Math.min(1, fi ? t / fi : 1, fo ? (cut.duration - t) / fo : 1));
    if (o.norm) { const p1 = peak(cut); if (p1 > 1e-6) gain(cut, () => 0.891 / p1); }
    // An iPhone ringtone is an AAC file named .m4r.
    const r = await audioOut(cut, `${base(files[0].name)}-ringtone`, o, o.afmt === "m4a" ? km("{len}. iPhone: drag the .m4r onto your iPhone in Finder (or iTunes), then Settings → Sounds → Ringtone. Android: Settings → Sound → Ringtone → add.", { len: fmtTime(cut.duration) }) : km("{len}. For iPhone, save as AAC (M4A): it's named .m4r, ready to add in Finder. Android: Settings → Sound → Ringtone → add.", { len: fmtTime(cut.duration) }));
    return typeof r === "object" && "audio" in r && o.afmt === "m4a" ? { ...r, name: r.name.replace(/\.m4a$/, ".m4r") } : r;
  } }),
  // ---- Generate
  me({ slug: "tone-generator", name: "Tone Generator", desc: "Sine, square, sawtooth and triangle tones at any frequency", featured: true, keywords: "frequency hz test tone 440", input: "none", opts: [nm("f", "Frequency", 440, 1, 22000, 1, "Hz"), sel("w", "Wave", ["sine", "square", "sawtooth", "triangle"]), rg("dur", "Length", 3, 0.1, 60, 0.1, "s"), rg("vol", "Volume", 0.5, 0, 1, 0.01)], run: ({ o }) => { const f = +o.f; return audioOut(edges(synth(+o.dur, 48000, 1, (t) => wave(String(o.w), f * t) * +o.vol)), `tone-${f}hz`, o); } }),
  me({ slug: "noise-generator", name: "White, Pink and Brown Noise", desc: "Noise for focus, sleep, masking or testing", input: "none", opts: [sel("k", "Colour", [["white", "White"], ["pink", "Pink"], ["brown", "Brown"]]), { ...rg("dur", "Length", 30, 1, 600, 1, "s"), help: "Up to 10 minutes. For longer, set your player to loop it: the ends fade, so the loop is seamless." }, rg("vol", "Volume", 0.4, 0, 1, 0.01)], run: ({ o }) => {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    const g = +o.vol, k = String(o.k);
    return audioOut(edges(synth(+o.dur, 44100, 2, () => { const w = Math.random() * 2 - 1; if (k === "white") return w * g * 0.6; if (k === "brown") { last = (last + 0.02 * w) / 1.02; return last * 3.5 * g; } b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898; const p = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926; return p * 0.11 * g; }), 0.5), `${k}-noise`, o);
  } }),
  me({ slug: "frequency-sweep", name: "Frequency Sweep Generator", desc: "A tone that glides between two frequencies, for testing speakers and hearing", input: "none", opts: [nm("a", "From", 20, 1, 22000, 1, "Hz"), nm("b", "To", 20000, 1, 22000, 1, "Hz"), rg("dur", "Length", 10, 1, 120, 1, "s"), sel("curve", "Sweep", [["log", "Logarithmic"], ["lin", "Linear"]]), rg("vol", "Volume", 0.4, 0, 1, 0.01)], run: ({ o }) => { const a = +o.a, bb = +o.b, T = +o.dur, log = o.curve === "log" && bb !== a; /* equal ends: a steady tone (the log formula divides by ln 1 = 0) */ return audioOut(edges(synth(T, 48000, 1, (t) => { const ph = log ? (a * T / Math.log(bb / a)) * ((bb / a) ** (t / T) - 1) : a * t + ((bb - a) * t * t) / (2 * T); return Math.sin(2 * Math.PI * ph) * +o.vol; })), `sweep-${a}-${bb}`, o); } }),
  me({ slug: "binaural-beats", name: "Binaural Beats Generator", desc: "Two slightly different tones, one per ear (use headphones)", input: "none", opts: [nm("carrier", "Base tone", 200, 40, 1000, 1, "Hz"), sel("beat", "Beat", [["2", "2 Hz (delta)"], ["6", "6 Hz (theta)"], ["10", "10 Hz (alpha)"], ["18", "18 Hz (beta)"], ["40", "40 Hz (gamma)"]], "10"), rg("dur", "Length", 60, 5, 1800, 5, "s"), rg("vol", "Volume", 0.3, 0, 1, 0.01)], run: ({ o }) => { const c0 = +o.carrier, bt = +o.beat; return audioOut(edges(synth(+o.dur, 44100, 2, (t, ch) => Math.sin(2 * Math.PI * (ch ? c0 + bt : c0) * t) * +o.vol), 2), `binaural-${c0}-${bt}hz`, o, km("Claims about binaural beats' effects are mixed; enjoy it as sound.")); } }),
  me({ slug: "dtmf-generator", name: "DTMF Tone Generator", desc: "Telephone keypad tones for any number", input: "none", opts: [tx("num", "Digits", "1800 123 4567"), rg("tone", "Tone length", 0.15, 0.05, 1, 0.01, "s"), rg("gap", "Gap", 0.08, 0.02, 1, 0.01, "s")], run: ({ o }) => {
    const keys = [...String(o.num).toUpperCase()].filter((k) => DTMF[k] || k === ","), T = +o.tone, G = +o.gap, total = keys.reduce((a, k) => a + (k === "," ? 0.5 : T + G), 0);
    if (!keys.length) return { error: km("Enter digits 0–9, *, #, A–D (comma = pause).") };
    const b = makeBuffer(1, total * 8000, 8000), d = b.getChannelData(0); let at = 0;
    for (const k of keys) { if (k === ",") { at += 0.5; continue; } const [lo, hi] = DTMF[k], s = Math.round(at * 8000); for (let i = 0; i < T * 8000; i++) { const t = i / 8000; d[s + i] = (Math.sin(2 * Math.PI * lo * t) + Math.sin(2 * Math.PI * hi * t)) * 0.35 * Math.min(1, t / 0.005, (T - t) / 0.005); } at += T + G; }
    return audioOut(b, "dtmf", o);
  } }),
  me({ slug: "text-to-speech", name: "Text to Speech", desc: "Read text aloud in any language your device speaks, translated into the voice's language first: pick the voice, speed, pitch and volume, follow along word by word", keywords: "tts read aloud voice speak narrator translate", custom: "tts", featured: true, input: "text", live: false, sample: "Hello! Everything on this page runs on your device. Your text is never uploaded.", opts: [wide(rg("rate", "Speed", 1, 0.5, 2, 0.05, "×"), 0.1, 10), rg("pitch", "Pitch", 1, 0, 2, 0.05), tx("lang", "Language (e.g. en-IN, hi-IN; empty = auto)", "")], run: async ({ text, o }) => {
    if (!("speechSynthesis" in globalThis)) return { error: km("This browser has no speech voices.") };
    speechSynthesis.cancel();
    // The voice speaks its own language: text written in another one is translated first, on this device.
    let say = text, note = "";
    const want0 = String(o.lang).trim().replace(/_/g, "-");
    if (want0) {
      const { detectLanguage, translateText } = await import("@/lib/ai/translate-text");
      const from = await detectLanguage(text, true);
      if (from && from.toLowerCase().split("-")[0] !== want0.toLowerCase().split("-")[0]) {
        try { say = (await translateText(text, from, want0, { server: false })).text; note = km("Translated from {from} to {to} on this device", { from, to: want0 }); }
        catch { return { error: km("This browser can't translate {from} into {to} on the device (Chrome 138 or later on a computer can). Open Text to Speech for more choices, or leave Language empty to read the text as written.", { from, to: want0 }) }; }
      }
    }
    const u = new SpeechSynthesisUtterance(say); u.rate = +o.rate; u.pitch = +o.pitch;
    // Chrome lists no voices until "voiceschanged" fires, so the chosen language fell back to the default voice.
    let voices = speechSynthesis.getVoices();
    if (!voices.length) voices = await new Promise<SpeechSynthesisVoice[]>((ok) => { const t = setTimeout(() => ok(speechSynthesis.getVoices()), 1500); speechSynthesis.addEventListener("voiceschanged", () => { clearTimeout(t); ok(speechSynthesis.getVoices()); }, { once: true }); });
    const want = String(o.lang).trim().replace(/_/g, "-"), tag = (l: string) => l.toLowerCase().replace(/_/g, "-");
    const v = want ? voices.find((x) => tag(x.lang) === tag(want)) ?? voices.find((x) => tag(x.lang).startsWith(tag(want).split("-")[0])) : voices.find((x) => x.default);
    if (want) u.lang = want; // also lets the browser pick a voice for it when none is listed
    if (v) u.voice = v;
    speechSynthesis.speak(u);
    return { parts: [{ stats: [[km("Voice"), v?.name ?? km("Default")], [km("Voices on this device"), voices.length], ...(note ? [[km("Translation"), note] as [string, string]] : []), [km("Saving"), km("Browsers can't save speech to a file; use Voice Recorder or Read PDF Aloud.")]] }, ...(note ? [say] : [])] };
  } }),
  // ---- Video
  me({ slug: "video-to-gif", name: "Video to GIF", desc: "Turn a clip into a GIF: pick the part, size and frame rate", featured: true, accept: VIDEO, live: false, opts: [tx("from", "Start (m:ss)", "0:00"), rg("len", "Length", 3, 0.5, 20, 0.5, "s"), nm("w", "Width", 480, 64, 1280, 1, "px"), own(sel("fps", "Frame rate", [["10", "10 fps"], ["15", "15 fps"], ["20", "20 fps"], ["8", "8 fps (smaller)"]]), { kind: "number", min: 1, max: 60, unit: "fps", default: "12" }), tog("dither", "Dither", true), rg("speed", "Speed", 1, 0.25, 4, 0.25, "×")], run: async ({ files, o, progress, signal }) => {
    const a = parseTime(String(o.from)), fps = +o.fps;
    // Browsers play GIF delays under 20 ms at 100 ms, so at high speed keep every k-th frame instead.
    const d0 = 1000 / fps / +o.speed, k = Math.max(1, Math.ceil(20 / d0 - 1e-9)), d = d0 * k;
    const { out, w, h } = await frames(files[0], (v) => {
      const dur = v.duration;
      if (a >= dur) throw new Error(km("The video is only {len} long.", { len: fmtTime(dur) }));
      // Stop at the end of the video rather than repeating its last frame.
      const n = Math.max(1, Math.min(Math.round((+o.len * fps) / k), Math.ceil(((dur - a) * fps) / k - 1e-9)));
      return { times: Array.from({ length: n }, (_, i) => a + (i * k) / fps), width: +o.w };
    }, (p) => progress(p * 0.7), signal);
    const { encodeGif } = await import("./lib/gif");
    // GIF delays are whole centiseconds: round the running total, so 15 fps doesn't drift to 70 ms a frame.
    const blob = encodeGif(out.map((x, i) => ({ data: x.data, w, h, delay: (Math.round(((i + 1) * d) / 10) - Math.round((i * d) / 10)) * 10 })), { dither: !!o.dither });
    progress(1);
    return { image: blob, name: `${base(files[0].name)}.gif`, note: [km("{n|one:# frame|other:# frames}", { n: out.length }), `${w}×${h}`, bytes(blob.size)].join(" · ") };
  } }),
  me({ slug: "video-frame-extractor", name: "Video to Images", desc: "Save frames from a video as JPG, PNG, WebP, AVIF and more: scrub and grab, every N seconds or frames, keyframes, scene changes or chosen times, then pick which to keep", keywords: "video screenshots frames extract stills", accept: VIDEO, custom: "vframes" }),
  me({ slug: "video-thumbnail", name: "Video Thumbnail Grabber", desc: "A full-size still from any moment of a video, as JPG, PNG or WebP", accept: VIDEO, opts: [tx("at", "Time (m:ss, or 50% for the middle)", "0:01"), own(sel("w", "Width", [["0", "Full size"], ["1920", "1920 px"], ["1280", "1280 px (YouTube thumbnail)"], ["640", "640 px"]]), { kind: "number", min: 16, max: 7680, unit: "px", default: "1080" }), sel("fmt", "Format", [["jpeg", "JPG"], ["png", "PNG (lossless)"], ["webp", "WebP"]]), { ...rg("q", "Quality", 92, 40, 100, 1, "%"), when: { key: "fmt", is: ["jpeg", "webp"] } }], run: async ({ files, o, progress, signal }) => {
    let at = 0;
    const { out, w: ow, h } = await frames(files[0], (v) => {
      const vw = v.videoWidth, dur = v.duration;
      at = /%$/.test(String(o.at).trim()) ? (parseFloat(String(o.at)) / 100) * dur : parseTime(String(o.at));
      if (!Number.isFinite(at) || at < 0) throw new Error(km("Write the time like 1:05, 65 or 50%."));
      if (Number.isFinite(dur) && at > dur) throw new Error(km("The video is only {len} long.", { len: fmtTime(dur) }));
      return { times: [Math.min(at, Math.max(0, dur - 0.05))], width: +o.w && +o.w < vw ? +o.w : vw };
    }, progress, signal);
    const c = new OffscreenCanvas(ow, h); c.getContext("2d")!.putImageData(out[0], 0, 0);
    const ext = o.fmt === "jpeg" ? "jpg" : String(o.fmt);
    return { image: await c.convertToBlob({ type: `image/${o.fmt}`, quality: +o.q / 100 }), name: `${base(files[0].name)}-${fmtTime(at).replace(/:/g, "-")}.${ext}`, note: km("{w} × {h} at {time}", { w: ow, h, time: fmtTime(at) }) };
  } }),
  me({ slug: "video-info", name: "Video Info", desc: "Duration, resolution, aspect ratio, frame size and bitrate of a video", accept: VIDEO, run: async ({ files }) => {
    const { v, url } = await videoEl(files[0]); URL.revokeObjectURL(url);
    const g = (a: number, b: number): number => (b ? g(b, a % b) : a), k = g(v.videoWidth, v.videoHeight) || 1;
    const hasAudio = (v as HTMLVideoElement & { mozHasAudio?: boolean; audioTracks?: { length: number } }).audioTracks?.length;
    return { stats: [[km("Duration"), fmtTime(v.duration)], [km("Resolution"), `${v.videoWidth} × ${v.videoHeight}`], [km("Aspect"), `${v.videoWidth / k}:${v.videoHeight / k}`], [km("Quality class"), v.videoHeight >= 2160 ? "4K" : v.videoHeight >= 1440 ? "1440p" : v.videoHeight >= 1080 ? "1080p" : v.videoHeight >= 720 ? "720p" : `${v.videoHeight}p`], [km("File size"), bytes(files[0].size)], [km("Average bitrate"), `${fmt((files[0].size * 8) / v.duration / 1e6, 2)} Mbps`], [km("Audio"), hasAudio === undefined ? "—" : hasAudio ? km("Yes") : km("No")], [km("Type"), files[0].type || "—"]] };
  } }),
  me({ slug: "video-trimmer", name: "Video Trimmer", desc: "Cut a clip from a video (records in real time; keep the tab open)", featured: true, keywords: "video cutter clip", accept: VIDEO, live: false, opts: [tx("from", "Start (m:ss)", "0:00"), tx("to", "End (m:ss)", "0:10"), own(sel("q", "Quality", [["4000000", "High"], ["2500000", "Medium"], ["1000000", "Small"]], "2500000"), { kind: "number", min: 50000, max: 100000000, unit: "bps", default: "6000000" }), sel("fmt", "Format", [["webm", "WebM"], ["mp4", "MP4 (where supported)"]])], run: async ({ files, o, progress }) => { if (!(parseTime(String(o.to)) > parseTime(String(o.from)))) return { error: km("The end must come after the start.") }; const b = await reencode(files[0], { start: parseTime(String(o.from)), end: parseTime(String(o.to)), bitrate: +o.q, format: o.fmt as "mp4" }, progress); return { video: b, name: `${base(files[0].name)}-clip.${b.type.includes("mp4") ? "mp4" : "webm"}`, note: bytes(b.size) }; } }),
  me({ slug: "video-compressor", name: "Video Compressor", desc: "Smaller videos: lower resolution and bitrate (real-time; keep the tab open)", accept: VIDEO, live: false, opts: [own(sel("w", "Width", [["0", "Keep"], ["1920", "1080p"], ["1280", "720p"], ["854", "480p"], ["640", "360p"]], "1280"), { kind: "number", min: 16, max: 7680, unit: "px", default: "1080" }), own(sel("q", "Bitrate", [["2500000", "2.5 Mbps"], ["1500000", "1.5 Mbps"], ["800000", "0.8 Mbps"], ["400000", "0.4 Mbps"]], "1500000"), { kind: "number", min: 50000, max: 100000000, unit: "bps", default: "3000000" }), sel("fmt", "Format", [["webm", "WebM"], ["mp4", "MP4 (where supported)"]])], run: async ({ files, o, progress }) => { const b = await reencode(files[0], { width: +o.w || undefined, bitrate: +o.q, format: o.fmt as "mp4" }, progress); return { video: b, name: `${base(files[0].name)}-small.${b.type.includes("mp4") ? "mp4" : "webm"}`, note: `${bytes(files[0].size)} → ${bytes(b.size)}` }; } }),
  me({ slug: "mute-video", name: "Mute Video", desc: "Remove the sound from a video", accept: VIDEO, live: false, opts: vidOut, run: async ({ files, o, progress }) => { const b = await reencode(files[0], { mute: true, bitrate: +o.q || 4_000_000, format: o.fmt as "mp4" }, progress); return { video: b, name: `${base(files[0].name)}-muted.${extOf(b)}`, note: bytes(b.size) }; } }),
  me({ slug: "rotate-video", name: "Rotate Video", desc: "Turn sideways phone videos the right way up", accept: VIDEO, live: false, opts: [sel("r", "Rotate", [["90", "90° right"], ["270", "90° left"], ["180", "180°"]]), ...vidOut], run: async ({ files, o, progress }) => { const b = await reencode(files[0], { rotate: +o.r as 90, bitrate: +o.q || 4_000_000, format: o.fmt as "mp4" }, progress); return { video: b, name: `${base(files[0].name)}-rotated.${extOf(b)}` }; } }),
  me({ slug: "video-speed-changer", name: "Video Speed Changer", desc: "Speed up or slow down a video (time-lapse, slow motion), keeping or dropping the sound", accept: VIDEO, live: false, opts: [own(sel("s", "Speed", [["0.25", "0.25× (very slow)"], ["0.5", "0.5× (slow motion)"], ["0.75", "0.75×"], ["1.25", "1.25×"], ["1.5", "1.5×"], ["2", "2×"], ["4", "4× (time-lapse)"]], "2"), { kind: "number", min: 0.1, max: 16, step: 0.05, unit: "×", default: "3" }), tog("mute", "Drop the sound", false), { ...tog("pitch", "Preserve audio pitch", true), when: { key: "mute", is: [false] } }, ...vidOut], run: async ({ files, o, progress }) => { const b = await reencode(files[0], { speed: +o.s, mute: !!o.mute, preservePitch: o.pitch !== false, bitrate: +o.q || 3_000_000, format: o.fmt as "mp4" }, progress); return { video: b, name: `${base(files[0].name)}-${o.s}x.${extOf(b)}`, note: bytes(b.size) }; } }),
  me({ slug: "add-text-to-video", name: "Add Text to Video", desc: "Captions or a watermark burned into a video", accept: VIDEO, live: false, opts: [ta("t", "Text", "allkit.site", 2), sel("pos", "Position", [["b", "Bottom"], ["t", "Top"], ["br", "Bottom right"], ["c", "Centre"]]), rg("size", "Size", 5, 2, 15, 0.5, "%"), { key: "c", label: "Colour", type: "color", default: "#ffffff" }, tog("box", "Dark box behind", true), ...vidOut], run: async ({ files, o, progress }) => {
    const b = await reencode(files[0], { bitrate: +o.q || 4_000_000, format: o.fmt as "mp4", paint: (g, _v, w, h) => {
      const fs = (Math.min(w, h) * +o.size) / 100 * 1.6; g.font = `700 ${fs}px system-ui, sans-serif`; const ls = String(o.t).split("\n"), tw = Math.max(...ls.map((l) => g.measureText(l).width)), th = ls.length * fs * 1.2, m = fs * 0.8;
      const x = o.pos === "br" ? w - tw - m : (w - tw) / 2, y = o.pos === "t" ? m : o.pos === "c" ? (h - th) / 2 : h - th - m;
      if (o.box) { g.fillStyle = "rgb(0 0 0 / .55)"; g.fillRect(x - fs * 0.4, y - fs * 0.2, tw + fs * 0.8, th + fs * 0.3); }
      g.fillStyle = String(o.c); g.textBaseline = "top"; ls.forEach((l, i) => g.fillText(l, x + (o.pos === "br" ? 0 : (tw - g.measureText(l).width) / 2), y + i * fs * 1.2));
    } }, progress);
    return { video: b, name: `${base(files[0].name)}-text.${extOf(b)}` };
  } }),
  me({ slug: "video-recorder-check", name: "Can This Browser Record Video?", desc: "Which video and audio formats your browser can record and play", input: "none", run: () => {
    const rec = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm;codecs=av1,opus", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].map((m) => [m, typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m) ? km("Yes") : km("No")]);
    const v = document.createElement("video"), play = ["video/mp4; codecs=avc1.42E01E", "video/mp4; codecs=hvc1", "video/webm; codecs=vp9", "video/webm; codecs=av01.0.05M.08", "video/quicktime"].map((m) => [m, v.canPlayType(m) || km("no")]);
    return { parts: [{ stats: [[km("Best recording format"), recorderMime("mp4") || km("None")]] }, { table: { head: [km("Record"), km("Supported")], rows: rec } }, { table: { head: [km("Play"), km("Supported")], rows: play } }] };
  } }),
  // ---- More audio
  me({ slug: "audio-tempo-changer", name: "Change Tempo (Keep Pitch)", desc: "Speed up or slow down music or speech without the chipmunk effect", featured: true, keywords: "time stretch slow down practice speed pitch", accept: AUDIO, live: false, opts: [rg("t", "Tempo", 100, 50, 200, 1, "%"), ...bitsOpt], run: async ({ files, o, progress }) => {
    const src = await decodeAudio(files[0]); progress(0.2); await new Promise((r) => setTimeout(r, 0));
    const t = +o.t / 100, out = t === 1 ? src : stretch(src, t);
    return audioOut(out, `${base(files[0].name)}-${o.t}pct`, o, km("{a} → {b}, pitch unchanged", { a: fmtTime(src.duration), b: fmtTime(out.duration) }));
  } }),
  me({ slug: "audio-pitch-changer", name: "Change Pitch (Keep Speed)", desc: "Raise or lower the key of a song or voice by semitones", keywords: "pitch shifter transpose key change", accept: AUDIO, live: false, opts: [rg("st", "Semitones", 2, -12, 12, 1), rg("cents", "Fine tune", 0, -100, 100, 1, "cents"), ...bitsOpt], run: async ({ files, o, progress }) => {
    const src = await decodeAudio(files[0]), p = 2 ** ((+o.st + +o.cents / 100) / 12);
    if (p === 1) return audioOut(src, base(files[0].name), o);
    progress(0.2); await new Promise((r) => setTimeout(r, 0));
    const long = stretch(src, 1 / p); progress(0.7);
    const out = await render(long, { playbackRate: p, length: src.length });
    const n = Math.abs(+o.st), c = String(o.cents);
    const said = +o.st > 0
      ? (+o.cents ? km("Shifted up {n|one:# semitone|other:# semitones} {c} cents, same length", { n, c }) : km("Shifted up {n|one:# semitone|other:# semitones}, same length", { n }))
      : (+o.cents ? km("Shifted down {n|one:# semitone|other:# semitones} {c} cents, same length", { n, c }) : km("Shifted down {n|one:# semitone|other:# semitones}, same length", { n }));
    return audioOut(out, `${base(files[0].name)}-${+o.st > 0 ? "+" : ""}${o.st}st`, o, said);
  } }),
  me({ slug: "audio-fade", name: "Fade In and Fade Out", desc: "Smooth fade-in and fade-out on any audio, with curve shapes", keywords: "fade in fade out audio", accept: AUDIO, opts: [rg("fin", "Fade in", 2, 0, 30, 0.1, "s"), rg("fout", "Fade out", 3, 0, 30, 0.1, "s"), sel("curve", "Curve", [["lin", "Linear"], ["exp", "Exponential (natural)"], ["s", "S-curve"], ["log", "Logarithmic (fast start)"]], "exp"), ...bitsOpt], run: async ({ files, o }) => {
    const b = await decodeAudio(files[0]), fi = +o.fin, fo = +o.fout;
    const shape = (x: number) => (o.curve === "exp" ? x * x : o.curve === "s" ? 0.5 - 0.5 * Math.cos(Math.PI * x) : o.curve === "log" ? Math.sqrt(x) : x);
    gain(b, (t) => shape(Math.min(1, fi ? t / fi : 1)) * shape(Math.min(1, fo ? Math.max(0, b.duration - t) / fo : 1)));
    return { parts: [{ svg: waveformSvg(b, 1200, 140, "#7c3aed", "#ffffff"), name: "waveform.svg" }, await audioOut(b, `${base(files[0].name)}-faded`, o)] };
  } }),
  me({ slug: "stereo-to-mono", name: "Stereo to Mono and Channel Tools", desc: "Mix all channels to mono, keep a numbered channel, swap left and right or fix phase", keywords: "mono converter left right channel swap", accept: AUDIO, opts: [sel("op", "Do", [["mono", "Mix to mono"], ["left", "Keep left channel only"], ["right", "Keep right channel only"], ["channel", "Keep one numbered channel"], ["swap", "Swap left and right"], ["dual", "Mono to stereo (both sides)"], ["phase", "Invert right channel phase"], ["karaoke", "Remove centred vocals (karaoke)"]]), { ...nm("channelNumber", "Channel number", 1, 1, 32), when: { key: "op", is: ["channel"] } }, ...bitsOpt], run: async ({ files, o }) => {
    const src = await decodeAudio(files[0]), L = src.getChannelData(0), R = src.numberOfChannels > 1 ? src.getChannelData(1) : L, n = src.length, rate = src.sampleRate;
    if (o.op === "channel") {
      const selected = selectAudioChannel(src, o.channelNumber);
      if (!selected) return { error: km("Choose a whole channel number from 1 to {n}.", { n: src.numberOfChannels }) };
      return audioOut(selected, `${base(files[0].name)}-channel-${Number(o.channelNumber)}`, o,
        km("Channel {n} of {total}", { n: Number(o.channelNumber), total: src.numberOfChannels }));
    }
    if (src.numberOfChannels > 2 && ["swap", "phase", "karaoke"].includes(String(o.op))) {
      return { error: km("This operation needs a mono or stereo file. Mix all channels to mono, or keep one numbered channel.") };
    }
    const mix = o.op === "mono" || o.op === "dual" ? mixAudioChannels(src) : null;
    const mk = (chs: Float32Array[]) => { const b = makeBuffer(chs.length, n, rate); chs.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i)); return b; };
    const map = (f: (l: number, r: number) => number) => { const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = f(L[i], R[i]); return y; };
    const out = o.op === "mono" ? mk([mix!]) : o.op === "left" ? mk([L.slice()]) : o.op === "right" ? mk([R.slice()]) : o.op === "swap" ? mk([R.slice(), L.slice()]) : o.op === "dual" ? mk([mix!, mix!]) : o.op === "phase" ? mk([L.slice(), map((_, r) => -r)]) : mk([map((l, r) => l - r), map((l, r) => r - l)]);
    return audioOut(out, `${base(files[0].name)}-${o.op}`, o, src.numberOfChannels === 1 && o.op !== "dual" && o.op !== "mono" ? km("The file was already mono, so both sides are the same.") : undefined);
  } }),
  me({ slug: "audio-spectrogram", name: "Audio Spectrogram", desc: "See the frequencies in a sound over time, as a picture", keywords: "spectrum frequency analyzer fft", accept: AUDIO, opts: [sel("scale", "Frequency scale", [["log", "Logarithmic (music, speech)"], ["lin", "Linear"]]), sel("size", "Detail", [["1024", "Fast"], ["2048", "Balanced"], ["4096", "Fine frequency"]], "2048"), rg("range", "Dynamic range", 90, 40, 120, 5, "dB"), nm("w", "Width", 1600, 400, 4000, 100, "px"), nm("h", "Height", 600, 200, 1600, 50, "px")], run: async ({ files, o, progress }) => {
    const src = await decodeAudio(files[0]), N = +o.size, W = +o.w, H = +o.h, rate = src.sampleRate, nyq = rate / 2, chs = Array.from({ length: src.numberOfChannels }, (_, c) => src.getChannelData(c));
    const hop = Math.max(1, (src.length - N) / W), win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    const ax = 56, c = new OffscreenCanvas(W + ax, H + 28), g = c.getContext("2d")!, img = g.createImageData(W, H), re = new Float32Array(N), im = new Float32Array(N), range = +o.range;
    const fmin = 20, binOf = (y: number) => { const t = 1 - y / (H - 1); const f = o.scale === "log" ? fmin * (nyq / fmin) ** t : t * nyq; return Math.min(N / 2 - 1, Math.max(0, Math.round((f / nyq) * (N / 2)))); };
    const rows = Array.from({ length: H }, (_, y) => binOf(y));
    for (let x = 0; x < W; x++) {
      const s0 = Math.floor(x * hop); im.fill(0);
      for (let i = 0; i < N; i++) { let v = 0; for (const ch of chs) v += ch[s0 + i] ?? 0; re[i] = (v / chs.length) * win[i]; }
      fft(re, im);
      for (let y = 0; y < H; y++) { const k = rows[y], m = Math.hypot(re[k], im[k]) / (N / 4), d = 20 * Math.log10(m + 1e-12), [r, gg, b] = cmap(1 + d / range), p = (y * W + x) * 4; img.data[p] = r; img.data[p + 1] = gg; img.data[p + 2] = b; img.data[p + 3] = 255; }
      if (x % 64 === 0) progress(x / W);
    }
    g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height); g.putImageData(img, ax, 0);
    g.fillStyle = "#334155"; g.font = "12px system-ui, sans-serif"; g.textAlign = "right"; g.textBaseline = "middle";
    const ticks = o.scale === "log" ? [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000] : Array.from({ length: 6 }, (_, i) => Math.round((nyq * i) / 5));
    for (const f of ticks) { if (f > nyq) continue; const t = o.scale === "log" ? Math.log(Math.max(f, fmin) / fmin) / Math.log(nyq / fmin) : f / nyq, y = (1 - t) * (H - 1); g.fillText(f >= 1000 ? `${f / 1000}k` : String(f), ax - 6, Math.min(H - 6, Math.max(6, y))); }
    g.textAlign = "center"; g.textBaseline = "top";
    for (let i = 0; i <= 8; i++) g.fillText(fmtTime((src.duration * i) / 8), ax + (W * i) / 8 - (i === 8 ? 16 : i === 0 ? -14 : 0), H + 8);
    return { image: await c.convertToBlob({ type: "image/png" }), name: `${base(files[0].name)}-spectrogram.png`, note: [fmtTime(src.duration), `${rate / 1000} kHz`, km("up to {n} kHz shown", { n: Math.round(nyq / 1000) })].join(" · ") };
  } }),
  // ---- More video
  me({ slug: "video-crop", name: "Crop Video", desc: "Crop a video to 9:16 for Reels and Shorts, 1:1, 4:5 or a custom area", featured: true, keywords: "crop video vertical reels shorts tiktok square", accept: VIDEO, live: false, opts: [own(sel("ar", "Shape", [["9:16", "9:16 vertical (Reels, Shorts, TikTok)"], ["1:1", "1:1 square"], ["4:5", "4:5 portrait (Instagram)"], ["16:9", "16:9 landscape"], ["custom", "Custom area (percent)"]]), { kind: "text", placeholder: "W:H, like 3:2", default: "3:2" }), { ...sel("pos", "Keep", [["center", "Centre"], ["start", "Left / top"], ["end", "Right / bottom"]]), when: { key: "ar", is: ["9:16", "1:1", "4:5", "16:9"] } }, { ...rg("x", "Left", 0, 0, 95, 1, "%"), when: { key: "ar", is: ["custom"] } }, { ...rg("y", "Top", 0, 0, 95, 1, "%"), when: { key: "ar", is: ["custom"] } }, { ...rg("cw", "Width", 100, 5, 100, 1, "%"), when: { key: "ar", is: ["custom"] } }, { ...rg("ch", "Height", 100, 5, 100, 1, "%"), when: { key: "ar", is: ["custom"] } }, sel("fmt", "Format", [["webm", "WebM"], ["mp4", "MP4 (where supported)"]])], run: async ({ files, o, progress }) => {
    const { v, url } = await videoEl(files[0]); const W = v.videoWidth, H = v.videoHeight; URL.revokeObjectURL(url);
    let sx = 0, sy = 0, sw = W, sh = H;
    if (o.ar === "custom") { sx = (W * +o.x) / 100; sy = (H * +o.y) / 100; sw = Math.min(W - sx, (W * +o.cw) / 100); sh = Math.min(H - sy, (H * +o.ch) / 100); }
    else { const r = ratioOf(o.ar); if (W / H > r) { sw = H * r; sx = o.pos === "start" ? 0 : o.pos === "end" ? W - sw : (W - sw) / 2; } else { sh = W / r; sy = o.pos === "start" ? 0 : o.pos === "end" ? H - sh : (H - sh) / 2; } }
    const ow = Math.round(sw) & ~1, oh = Math.round(sh) & ~1;
    const b = await reencode(files[0], { width: ow, height: oh, bitrate: Math.min(8_000_000, Math.max(1_500_000, ow * oh * 4)), format: o.fmt as "mp4", paint: (g, vid, w, h) => g.drawImage(vid, sx, sy, sw, sh, 0, 0, w, h) }, progress);
    return { video: b, name: `${base(files[0].name)}-${String(o.ar).replace(":", "x")}.${b.type.includes("mp4") ? "mp4" : "webm"}`, note: `${W}×${H} → ${ow}×${oh}` };
  } }),
  me({ slug: "video-converter", name: "Video Converter", desc: "Convert MOV, MKV, MP4 or WebM to WebM or MP4 in the browser (real-time)", keywords: "mov to mp4 mkv to mp4 webm convert", accept: VIDEO, live: false, opts: [sel("fmt", "Convert to", [["mp4", "MP4 (where supported)"], ["webm", "WebM"]]), own(sel("w", "Resolution", [["0", "Keep"], ["1920", "1080p"], ["1280", "720p"], ["854", "480p"]]), { kind: "number", min: 16, max: 7680, unit: "px", default: "1080" }), own(sel("q", "Quality", [["8000000", "High (8 Mbps)"], ["4000000", "Good (4 Mbps)"], ["2000000", "Small (2 Mbps)"]], "4000000"), { kind: "number", min: 50000, max: 100000000, unit: "bps", default: "12000000" })], run: async ({ files, o, progress }) => {
    const b = await reencode(files[0], { width: +o.w || undefined, bitrate: +o.q, format: o.fmt as "mp4" }, progress);
    const ext = b.type.includes("mp4") ? "mp4" : "webm";
    return { video: b, name: `${base(files[0].name)}.${ext}`, note: `${bytes(files[0].size)} → ${bytes(b.size)}${o.fmt === "mp4" && ext !== "mp4" ? ` · ${km("this browser can only record WebM")}` : ""}` };
  } }),
  me({ slug: "video-contact-sheet", name: "Video Thumbnails Sheet", desc: "A grid of evenly spaced stills from a video, with timestamps", keywords: "contact sheet storyboard video thumbnails preview", accept: VIDEO, opts: [nm("cols", "Columns", 4, 1, 10), nm("rows", "Rows", 4, 1, 12), nm("w", "Thumbnail width", 320, 80, 960, 10, "px"), tog("time", "Show timestamps", true), tog("head", "Title and details on top", true)], run: async ({ files, o, progress, signal }) => {
    let dur = 0, vw = 0, vh = 0, times: number[] = [];
    const n = +o.cols * +o.rows;
    const { out, w, h } = await frames(files[0], (v) => {
      dur = v.duration; vw = v.videoWidth; vh = v.videoHeight;
      times = Array.from({ length: n }, (_, i) => (dur * (i + 0.5)) / n);
      return { times, width: +o.w };
    }, progress, signal);
    const gap = 8, top = o.head ? 56 : gap, c = new OffscreenCanvas(+o.cols * (w + gap) + gap, top + +o.rows * (h + gap)), g = c.getContext("2d")!;
    g.fillStyle = "#111827"; g.fillRect(0, 0, c.width, c.height);
    if (o.head) { g.fillStyle = "#f9fafb"; g.font = "600 18px system-ui, sans-serif"; g.fillText(files[0].name.slice(0, 80), gap + 4, 26); g.fillStyle = "#9ca3af"; g.font = "13px system-ui, sans-serif"; g.fillText(`${fmtTime(dur)} · ${vw}×${vh} · ${bytes(files[0].size)}`, gap + 4, 46); }
    out.forEach((d, i) => { const x = gap + (i % +o.cols) * (w + gap), y = top + Math.floor(i / +o.cols) * (h + gap), t = new OffscreenCanvas(w, h); t.getContext("2d")!.putImageData(d, 0, 0); g.drawImage(t, x, y); if (o.time) { const s = fmtTime(times[i]); g.font = "600 12px system-ui, sans-serif"; const tw = g.measureText(s).width; g.fillStyle = "rgb(0 0 0 / .65)"; g.fillRect(x + w - tw - 12, y + h - 22, tw + 8, 18); g.fillStyle = "#fff"; g.fillText(s, x + w - tw - 8, y + h - 9); } });
    return { image: await c.convertToBlob({ type: "image/jpeg", quality: 0.9 }), name: `${base(files[0].name)}-sheet.jpg`, note: km("{n|one:# frame|other:# frames}", { n }) };
  } }),
];

// Tools that make sound from nothing (or cut it without their own format choice) get the same "Save as".
for (const t of MEDIA_TOOLS) if (["tone-generator", "noise-generator", "frequency-sweep", "binaural-beats", "dtmf-generator", "remove-silence"].includes(t.slug) && !t.opts?.some((x) => x.key === "afmt")) t.opts = [...(t.opts ?? []), ...bitsOpt];
// Every tool that saves sound can write song details into the formats that carry them.
for (const t of MEDIA_TOOLS) if (t.opts?.some((x) => x.key === "afmt") && !t.opts.some((x) => x.key === "t_title")) t.opts = [...t.opts, ...tagOpts];
// The converter can also tidy as it converts: even loudness, silent ends cut, fades.
const conv = MEDIA_TOOLS.find((t) => t.slug === "audio-converter");
if (conv) {
  const at = (conv.opts ?? []).findIndex((x) => x.key === "afmt");
  const extra: Opt[] = [
    { ...own(sel("norm", "Even out loudness", [["none", "No"], ["peak", "Peak to −1 dB"], ...LOUDNESS_PRESETS.map(([id, l]) => [id, l] as [string, string])], "none"), { kind: "number", min: -40, max: -5, step: 0.5, unit: "LUFS", default: "-18" }), group: "Tidy" } as Opt,
    { ...tog("trimEnds", "Cut silence at the start and end", false), group: "Tidy" } as Opt,
    { ...rg("fin", "Fade in", 0, 0, 10, 0.1, "s"), group: "Tidy" } as Opt,
    { ...rg("fout", "Fade out", 0, 0, 10, 0.1, "s"), group: "Tidy" } as Opt,
  ];
  conv.opts = [...(conv.opts ?? []).slice(0, at), ...extra, ...(conv.opts ?? []).slice(at)];
}

// Video on the WebCodecs engine: new tools, and the older ones moved onto it.
MEDIA_TOOLS.push(...VIDEO_TOOLS);
upgradeVideo(MEDIA_TOOLS);
// A waveform with a draggable part, fades and pauses, for the tools that cut sound.
const WAVES: Record<string, KitTool["wave"]> = {
  "audio-trimmer": { from: "from", to: "to", fin: "fin", fout: "fout" }, "ringtone-maker": { from: "from", len: "len", fin: "fin", fout: "fout" },
  "audio-fade": { fin: "fin", fout: "fout" }, "remove-silence": { pauses: true }, "extract-audio-from-video": { from: "from", to: "to" }, "video-to-mp3": { from: "from", to: "to" },
  "reverse-audio": { from: "from", to: "to" }, "audio-speed-changer": { from: "from", to: "to" },
};
for (const t of MEDIA_TOOLS) if (WAVES[t.slug]) t.wave = WAVES[t.slug];
// One-file tools take many files: each is done on its own with the same settings.
const BATCH = new Set(["audio-trimmer", "change-audio-volume", "audio-speed-changer", "reverse-audio", "remove-silence", "ringtone-maker", "audio-tempo-changer", "audio-pitch-changer", "audio-fade", "stereo-to-mono", "extract-audio-from-video", "video-to-mp3", "waveform-generator", "audio-spectrogram",
  "video-to-gif", "video-thumbnail", "video-trimmer", "mute-video", "rotate-video", "video-speed-changer", "add-text-to-video", "video-crop", "video-contact-sheet", "reverse-video", "loop-video", "stabilize-video", "video-splitter"]);
MEDIA_TOOLS.forEach((t, i) => { if (BATCH.has(t.slug)) MEDIA_TOOLS[i] = batchify(t, `${t.slug}.zip`); });

// ── Convert Audio & Video: any sound or video file to a video format, a GIF or a sound
// format, from one place. The video and sound converters do the work, each with all its
// settings (shown for the formats they apply to); their pages are this tool set to a pair.
const vconv = MEDIA_TOOLS.find((t) => t.slug === "video-converter")!, aconv = MEDIA_TOOLS.find((t) => t.slug === "audio-converter")!;
const V_TO = ["mp4", "mov", "mkv", "webm", "ts", "avi"], A_TO: string[] = AUDIO_IDS.map((f) => (f === "webm" ? "awebm" : f));
const aId = (v: string) => (v === "awebm" ? "webm" : v);
const vTo = (vconv.opts ?? []).find((x) => x.key === "fmt") as Extract<Opt, { type: "select" }>;
const aTo = (aconv.opts ?? []).find((x) => x.key === "afmt") as Extract<Opt, { type: "select" }>;
const MFROM: [string, string, string][] = [
  ["any", "Any audio or video", `${VIDEO},${AUDIO}`], ["mp4", "MP4", ".mp4,.m4v,video/mp4"], ["mov", "MOV", ".mov,video/quicktime"], ["mkv", "MKV", ".mkv,video/x-matroska"], ["ts", "TS", ".ts,.mts,.m2ts,video/mp2t"], ["webm", "WebM", ".webm,video/webm,audio/webm"],
  ["mp3", "MP3", ".mp3,audio/mpeg"], ["wav", "WAV", ".wav,audio/wav,audio/x-wav"], ["m4a", "M4A / AAC", ".m4a,.aac,audio/mp4,audio/aac"], ["ogg", "OGG", ".ogg,.oga,audio/ogg"], ["opus", "Opus", ".opus,audio/opus"], ["flac", "FLAC", ".flac,audio/flac"], ["aiff", "AIFF", ".aif,.aiff,audio/aiff"],
];
// A setting tied to the video format, or to the sound format, now follows "Convert to".
const follow = (x: Opt, mine: string[], key: string, map = (v: string) => v): Opt =>
  !x.when ? ({ ...x, when: { key: "to", is: mine } } as Opt) : x.when.key === key ? ({ ...x, when: { key: "to", is: x.when.is.map((v) => map(String(v))) } } as Opt) : x;
// What "Convert to" will make, in words, under the bar before the run: the format and its
// settings as they stand (or why this browser can't write it).
const toCheck = async (v: string) => (A_TO.includes(v) ? (aTo.check ? aTo.check(aId(v)) : true) : convertWritable(v));
const toNote = async (o: Vals): Promise<string> => {
  const to = String(o.to);
  if (!A_TO.includes(to)) return videoPlan(o, to);
  const f = aId(to) as AudioFormatId, ok = await toCheck(to);
  if (ok !== true) return ok;
  const bits = (v: unknown) => (String(v) === "32" ? km("32-bit float") : `${String(v ?? 16)}-bit`);
  const detail = AUDIO_FORMATS[f].lossy ? `${String(o.kbps ?? 192)} kbps` : bits(f === "wav" ? o.bits : o.bits2);
  const rate = o.rate && o.rate !== "keep" ? `, ${+String(o.rate) / 1000} kHz` : "", ch = o.ch === "1" ? `, ${km("mono")}` : o.ch === "2" ? `, ${km("stereo")}` : "";
  return km("Comes out as {format} (.{ext}), {detail}: the sound only.", { format: AUDIO_FORMATS[f].label, ext: AUDIO_FORMATS[f].ext, detail: `${detail}${rate}${ch}` });
};
const mediaConv: KitTool = {
  slug: "media-converter", family: "media", name: "Convert Audio & Video", featured: true, input: "files", perFile: true, live: false, accept: `${VIDEO},${AUDIO}`,
  desc: "Any video or sound file to MP4, MOV, MKV, WebM, GIF, MP3, WAV, M4A, AAC, OGG, Opus, FLAC, AIFF, CAF, AU or MKA, in bulk, with every setting for the format you pick",
  keywords: "mov to mp4 mkv to mp4 webm to mp4 mp4 to mp3 wav to mp3 m4a to mp3 flac aac caf au mka video audio converter",
  opts: [
    sel("from", "From", MFROM.map(([k, l]) => [k, l] as [string, string]), "any"),
    // Only what a browser can really write: AVI (offered elsewhere to say why it's off) isn't listed.
    { ...sel("to", "Convert to", [...vTo.choices.filter((c) => !["audio", "avi"].includes(Array.isArray(c) ? c[0] : c)), ...AUDIO_IDS.map((f) => [f === "webm" ? "awebm" : f, AUDIO_FORMATS[f].label] as [string, string])], "mp4"),
      check: toCheck, note: toNote } as Opt,
    ...(vconv.opts ?? []).filter((x) => x.key !== "fmt" && x.when?.key !== "afmt" && !(aconv.opts ?? []).some((a) => a.key === x.key) && !(x.when?.key === "fmt" && x.when.is.length === 1 && x.when.is[0] === "audio")).map((x) => follow(x, [...V_TO, "gif"], "fmt")),
    ...(aconv.opts ?? []).filter((x) => x.key !== "afmt").map((x) => follow(x, A_TO, "afmt", (v) => (v === "webm" ? "awebm" : v))),
  ],
  run: async (c) => {
    const to = String(c.o.to);
    if (A_TO.includes(to)) return aconv.run!({ ...c, o: { ...Object.fromEntries((aconv.opts ?? []).map((x) => [x.key, x.default])), ...c.o, afmt: aId(to) } });
    return vconv.run!({ ...c, o: { ...Object.fromEntries((vconv.opts ?? []).map((x) => [x.key, x.default])), ...c.o, fmt: to } });
  },
  convert: { from: "from", to: "to", accept: Object.fromEntries(MFROM.map(([k, , a]) => [k, a])) },
};
MEDIA_TOOLS.splice(MEDIA_TOOLS.indexOf(aconv), 1);
MEDIA_TOOLS.splice(MEDIA_TOOLS.indexOf(vconv), 1, mediaConv);
// The old converters' pages, and the pairs people look for.
const mpair = (slug: string, name: string, desc: string, set: Vals, keywords?: string) => pairOf(mediaConv, slug, name, desc, set, keywords);
MEDIA_TOOLS.push(
  mpair("video-converter", vconv.name, vconv.desc, { from: "any", to: "mp4" }, vconv.keywords),
  mpair("audio-converter", aconv.name, aconv.desc, { from: "any", to: "mp3" }, aconv.keywords),
  ...([["mov", "mp4"], ["mkv", "mp4"], ["webm", "mp4"], ["mp4", "webm"], ["wav", "mp3"], ["m4a", "mp3"], ["flac", "mp3"], ["mp3", "wav"]] as const).map(([f, t]) =>
    mpair(`${f}-to-${t}`, `${f.toUpperCase()} to ${t.toUpperCase()}`.replace("WEBM", "WebM"), `Convert ${f.toUpperCase()} files to ${t.toUpperCase()} (or any other format) in your browser, in bulk`.replace("WEBM", "WebM"), { from: f, to: t })),
);
