// Video tools on the WebCodecs engine (lib/vconv.ts): faster than real time,
// lossless where nothing needs re-encoding, and every format a browser can
// write. Tools here are new; `upgradeVideo` moves the older real-time
// (MediaRecorder) tools onto the engine, keeping their settings and falling
// back to the old way in a browser without WebCodecs.

import { type KitTool, type Opt, type Out, type OutFile, type Vals, type Failure, why, sel, tog, nm, rg, tx, ta, own, bytes } from "./types";
import { km } from "./msg";
import { VIDEO_FORMATS, type VideoFormatId } from "../formats";
import { bitrateFor, convert, convertToSize, encodableCodec, inspect, CODECS_FOR, lib, probeVideo, VCODECS, videoWritable, formatOf, type VCodec, type VOpts, type QualityLevel } from "./lib/vconv";
import { decodeAudio, fmtTime, parseTime, recorderMime, reencode, render, stretch } from "./lib/audio";
import { editTimestamp } from "./lib/timestamps";
import { parseSubs } from "./lib/subtitle-cues";
export { parseSubs } from "./lib/subtitle-cues";

const VIDEO = "video/*,.mp4,.webm,.mov,.m4v,.mkv,.ts,.mts,.m2ts";
const base = (n: string) => n.replace(/\.[^.]+$/, "");
const vt = (x: Omit<KitTool, "family" | "input"> & Partial<Pick<KitTool, "input">>): KitTool => ({ family: "media", input: "file", live: false, ...x });

// ── Shared settings ──────────────────────────────────────────────────────────
const VFMT_CHOICES: [string, string][] = [["mp4", "MP4"], ["mov", "MOV"], ["mkv", "MKV"], ["webm", "WebM"], ["ts", "TS"], ["avi", "AVI"]];
export const vfmt = (key = "vfmt", def = "mp4", extra: [string, string][] = [], label = "Format"): Opt => ({
  ...sel(key, label, [...VFMT_CHOICES, ...extra], def),
  check: (v: string) => (v in VIDEO_FORMATS || v === "avi" ? videoWritable(v as VideoFormatId) : true),
} as Opt);
const vcodec = (fmtKey = "vfmt"): Opt => ({
  ...sel("vcodec", "Video codec", [["auto", "Best for the format"], ...Object.entries(VCODECS).map(([k, v]) => [k, `${v.label} · ${v.note}`] as [string, string])], "auto"),
  check: async (v: string) => (v === "auto" ? true : (await videoWritable("mkv", v as VCodec)) === true ? true : km("This browser can't encode {codec}.", { codec: VCODECS[v as VCodec].label })),
  help: "Each format holds some codecs: MP4 and MOV hold H.264, H.265, VP9 and AV1; WebM holds VP9, AV1 and VP8; MKV holds all five.",
  when: { key: fmtKey, is: ["mp4", "mov", "mkv", "webm", "ts"] },
} as Opt);
const vquality = (fmtKey = "vfmt", def: QualityLevel = "high"): Opt => ({
  ...sel("vq", "Quality", [["very-high", "Very high"], ["high", "High"], ["medium", "Medium"], ["low", "Low (small)"], ["very-low", "Very low (smallest)"]], def),
  help: "Browsers set quality by bitrate, so this picks a bitrate for the size and frame rate (there's no CRF in a browser). For an exact size, use Target size.",
  when: { key: fmtKey, is: ["mp4", "mov", "mkv", "webm", "ts"] },
} as Opt);
const vtarget = (fmtKey = "vfmt"): Opt => ({ ...nm("vmb", "Target size (0 = off)", 0, 0, 100000, 0.1, "MB"), help: "Sets the bitrate so the file comes out at about this size.", when: { key: fmtKey, is: ["mp4", "mov", "mkv", "webm", "ts"] } } as Opt);
const vres = (fmtKey = "vfmt"): Opt => ({ ...own(sel("vh", "Resolution", [["0", "Keep"], ["2160", "2160p (4K)"], ["1440", "1440p"], ["1080", "1080p"], ["720", "720p"], ["480", "480p"], ["360", "360p"]], "0"), { kind: "number", min: 16, max: 4320, unit: "px tall", default: "900" }), when: { key: fmtKey, is: ["mp4", "mov", "mkv", "webm", "ts"] } } as Opt);
const vfps = (fmtKey = "vfmt"): Opt => ({ ...own(sel("vfps", "Frame rate", [["0", "Keep"], ["60", "60 fps"], ["30", "30 fps"], ["25", "25 fps"], ["24", "24 fps"], ["15", "15 fps"]], "0"), { kind: "number", min: 1, max: 240, unit: "fps", default: "50" }), when: { key: fmtKey, is: ["mp4", "mov", "mkv", "webm", "ts"] } } as Opt);
const vaudio = (fmtKey = "vfmt"): Opt[] => [
  { ...sel("vaud", "Sound", [["keep", "Keep"], ["drop", "Remove"]], "keep"), when: { key: fmtKey, is: ["mp4", "mov", "mkv", "webm", "ts"] } } as Opt,
  { ...own(sel("vab", "Sound bitrate", [["0", "Automatic"], ["64", "64 kbps"], ["96", "96 kbps"], ["128", "128 kbps"], ["192", "192 kbps"], ["256", "256 kbps"], ["320", "320 kbps"]], "0"), { kind: "number", min: 16, max: 512, unit: "kbps", default: "160" }), when: { key: "vaud", is: ["keep"] } } as Opt,
];
const vmode: Opt = { ...sel("vmode", "Speed", [["copy", "Fast: copy the original wherever nothing changes"], ["exact", "Re-encode everything"]], "copy"), help: "Copying keeps the original quality and takes seconds; cuts then land on the nearest keyframe." } as Opt;

// Settings → engine options.
function engineOpts(o: Vals, durationS: number, fmtKey = "vfmt"): Partial<VOpts> {
  const ab = +(o.vab ?? 0) * 1000, mb = +(o.vmb ?? 0);
  const fps = +(o.vfps ?? 0), h = +(o.vh ?? 0);
  return {
    format: String(o[fmtKey]) as VideoFormatId,
    codec: (String(o.vcodec ?? "auto") as VCodec | "auto"),
    quality: (o.vq as QualityLevel) ?? "high",
    ...(mb > 0 ? { bitrate: bitrateFor(mb * 1e6, durationS, o.vaud === "drop" ? 0 : ab || 128_000) } : {}),
    ...(h > 0 ? { height: h } : {}),
    ...(fps > 0 ? { fps } : {}),
    mode: o.vmode === "exact" ? "exact" : "copy",
    audio: o.vaud === "drop" ? { discard: true } : ab ? { bitrate: ab } : {},
  };
}
const extFor = (f: VideoFormatId) => VIDEO_FORMATS[f].ext;
const noWebCodecs = () => typeof VideoEncoder === "undefined";

// Without WebCodecs the converter falls back on the browser's recorder (the video played
// through once, in real time), which writes MP4 or WebM where it can. Only the format
// picked comes out, never the other one in its place, so a format it can't make is off.
const RECORD_BPS: Record<string, number> = { "very-high": 8_000_000, high: 5_000_000, medium: 2_500_000, low: 1_200_000, "very-low": 600_000 };
export function recordable(f: string): true | string {
  const label = VIDEO_FORMATS[f as VideoFormatId]?.label ?? f.toUpperCase();
  if (f !== "mp4" && f !== "webm") return km("This browser can't encode video (no WebCodecs), so it can only record MP4 or WebM, in real time. Chrome, Edge, Safari 17+ and Firefox 130+ write {format} too.", { format: label });
  if (recorderMime(f, true)) return true;
  const other = f === "mp4" ? "webm" : "mp4";
  return recorderMime(other, true)
    ? km("This browser has no WebCodecs, and its recorder can't make {format}; it can make {other}.", { format: label, other: VIDEO_FORMATS[other].label })
    : km("This browser has no WebCodecs, and its recorder can't make {format}.", { format: label });
}
// Whether the converter can write `f` here (a video format, GIF or sound only), and if not, why.
export const convertWritable = async (f: string): Promise<true | string> =>
  f === "gif" || f === "audio" ? true : f !== "avi" && noWebCodecs() ? recordable(f) : videoWritable(f as VideoFormatId);

// What the converter will make of these settings, in words, before it runs: the format,
// the codec the picture gets, the size and the sound (or why it can't).
export async function videoPlan(o: Vals, to: string): Promise<string> {
  if (to === "gif") return km("Comes out as an animated GIF (.gif): {len} s from {from}, {w} px wide, {fps} fps, no sound.", { len: String(o.glen), from: String(o.gfrom), w: String(o.gw), fps: String(o.gfps) });
  const ok = await convertWritable(to);
  if (ok !== true) return ok;
  const f = to as VideoFormatId, L = VIDEO_FORMATS[f].label, size = +o.vh > 0 ? `${o.vh}p` : km("original size"), sound = o.vaud === "drop" ? km("no sound") : km("sound kept (if any)");
  if (noWebCodecs()) return km("Comes out as {format} (.{ext}), {size}, {sound}, recorded in real time: this browser has no WebCodecs, so it takes as long as the video plays, and the codec, frame rate, sound bitrate and Speed settings don't apply.", { format: L, ext: extFor(f), size, sound });
  const want = String(o.vcodec ?? "auto") as VCodec | "auto", codec = await encodableCodec(f, want);
  if (!codec) return String(await videoWritable(f, want));
  const exact = o.vmode === "exact" || +o.vmb > 0 || +o.vh > 0 || +o.vfps > 0;
  const video = exact ? km("video encoded as {codec}", { codec: VCODECS[codec].label }) : km("video copied as it is where it already fits {format}, otherwise encoded as {codec}", { format: L, codec: VCODECS[codec].label });
  return +o.vmb > 0
    ? km("Comes out as {format} (.{ext}): {video}, {size}, {sound}, about {mb} MB.", { format: L, ext: extFor(f), video, size, sound, mb: String(o.vmb) })
    : km("Comes out as {format} (.{ext}): {video}, {size}, {sound}.", { format: L, ext: extFor(f), video, size, sound });
}

// Per-file batch runner: one bad file doesn't stop the rest; Stop keeps what's done.
async function batch(files: File[], c: { progress: (p: number) => void; signal?: AbortSignal; onFile?: (f: File, s: { state: "working" } | { state: "done"; outputs: number } | { state: "failed"; error: string }) => void }, one: (f: File, p: (x: number) => void) => Promise<OutFile[]>, zip: string): Promise<Out> {
  const out: OutFile[] = [], failed: Failure[] = [];
  let stopped = 0;
  for (let i = 0; i < files.length; i++) {
    if (c.signal?.aborted) { stopped = files.length - i; break; }
    c.onFile?.(files[i], { state: "working" });
    try {
      const made = await one(files[i], (p) => c.progress((i + p) / files.length));
      out.push(...made);
      c.onFile?.(files[i], { state: "done", outputs: made.length });
    } catch (e) {
      if (files.length === 1) throw e;
      failed.push({ name: files[i].name, original: files[i], error: why(e, km("couldn't be converted")) });
      c.onFile?.(files[i], { state: "failed", error: failed[failed.length - 1].error });
    }
  }
  if (!out.length) return { error: stopped ? km("Stopped before any file was done.") : failed[0]?.error ?? km("Nothing came out."), failed };
  const before = files.reduce((a, f) => a + f.size, 0), after = out.reduce((a, f) => a + f.blob.size, 0);
  const note = [`${bytes(before)} → ${bytes(after)}`, failed.length ? km("{n} failed", { n: failed.length }) : "", stopped ? km("Stopped: {n} not done", { n: stopped }) : ""].filter(Boolean).join(" · ");
  if (files.length === 1 && out.length === 1) { const n1 = [note, out[0].detail].filter(Boolean).join(" · "); return out[0].blob.type.startsWith("video/") ? { video: out[0].blob, name: out[0].name, note: n1 } : { files: out, note: n1 }; }
  return { files: out, zip, note, failed };
}

// ── Packet copying (lossless): loop, new sound track ────────────────────────
async function copyVideo(file: Blob, add: (m: typeof import("mediabunny"), out: import("mediabunny").Output, dur: number) => Promise<() => Promise<void>>, format: VideoFormatId, times = 1, progress: (p: number) => void = () => {}, keepAudio = true, signal?: AbortSignal) {
  const m = await lib();
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  try {
    if (signal?.aborted) throw new Error(km("Stopped."));
    const v = await input.getPrimaryVideoTrack();
    if (!v) throw new Error(km("This file has no video."));
    const vc = await v.getCodec();
    if (!vc || !CODECS_FOR[format].includes(vc as VCodec)) {
      const L = VIDEO_FORMATS[format].label;
      throw new Error(!vc ? km("{format} can't hold this video's unknown pictures without re-encoding. Pick MKV or WebM.", { format: L })
        : vc === "avc" || vc === "hevc" ? km("{format} can't hold this video's {codec} pictures without re-encoding. Pick MP4, MOV or MKV.", { format: L, codec: vc })
        : km("{format} can't hold this video's {codec} pictures without re-encoding. Pick MKV or WebM.", { format: L, codec: vc }));
    }
    const a = keepAudio ? await input.getPrimaryAudioTrack() : null;
    const ac = a ? await a.getCodec() : null;
    const output = new m.Output({ format: formatOf(m, format), target: new m.BufferTarget() });
    const vs = new m.EncodedVideoPacketSource(vc as VCodec);
    output.addVideoTrack(vs, { rotation: await v.getRotation() });
    const canA = a && ac && formatOf(m, format).getSupportedAudioCodecs().includes(ac);
    const as = canA ? new m.EncodedAudioPacketSource(ac!) : null;
    if (as) output.addAudioTrack(as);
    const dur = await input.computeDuration();
    const more = await add(m, output, dur * times);
    await output.start();
    const vcfg = await v.getDecoderConfig(), acfg = a && canA ? await a.getDecoderConfig() : null;
    const vsink = new m.EncodedPacketSink(v), asink = a && canA ? new m.EncodedPacketSink(a) : null;
    // Each pass is shifted by the length of the one before (from the earliest packet of
    // either track to the end of the latest), so both tracks stay in step and in order.
    const vf = await v.getFirstTimestamp(), af = a && canA ? await a.getFirstTimestamp() : vf, first = Math.min(vf, af);
    let span = 0;
    for (let k = 0; k < times; k++) {
      const shift = k * span - first;
      let firstV = k === 0, end = 0;
      for await (const p of vsink.packets()) {
        if (signal?.aborted) { await output.cancel(); throw new Error(km("Stopped.")); }
        await vs.add(p.clone({ timestamp: p.timestamp + shift }), firstV ? { decoderConfig: vcfg! } : undefined);
        firstV = false; end = Math.max(end, p.timestamp + p.duration);
      }
      if (asink && as) {
        let firstA = k === 0;
        for await (const p of asink.packets()) {
          if (signal?.aborted) { await output.cancel(); throw new Error(km("Stopped.")); }
          await as.add(p.clone({ timestamp: p.timestamp + shift }), firstA ? { decoderConfig: acfg! } : undefined);
          firstA = false; end = Math.max(end, p.timestamp + p.duration);
        }
      }
      if (k === 0) span = end - first;
      progress((k + 1) / times);
    }
    await more();
    await output.finalize();
    return new Blob([(output.target as InstanceType<typeof m.BufferTarget>).buffer!], { type: VIDEO_FORMATS[format].mime });
  } finally { input.dispose(); }
}

// ── New tools ────────────────────────────────────────────────────────────────
export const VIDEO_TOOLS: KitTool[] = [
  vt({ slug: "video-joiner", name: "Video Joiner", desc: "Join clips into one video, in the order you set: different sizes are fitted, sound kept", keywords: "merge videos combine clips concatenate join mp4", input: "files", accept: VIDEO,
    opts: [vfmt(), { ...sel("size", "Size", [["first", "Like the first clip"], ["1080", "1080p"], ["720", "720p"]], "first") } as Opt, { ...sel("fit", "Clips of another shape", [["contain", "Fit inside (bars)"], ["cover", "Fill (crop edges)"]], "contain") } as Opt, vcodec(), vquality(), vfps(), sel("sounds", "Sound", [["keep", "Keep clip sound"], ["mute", "Mute all clips"]], "keep")],
    run: async ({ files, o, progress, signal }) => {
      if (files.length < 2) return { error: km("Add two or more videos, in the order to join them.") };
      if (noWebCodecs()) return { error: km("This browser can't encode video (no WebCodecs). Chrome, Edge, Safari 17+ and Firefox 130+ can.") };
      const fmt = String(o.vfmt) as VideoFormatId, m = await lib();
      const info = await Promise.all(files.map((f) => probeVideo(f)));
      const h0 = o.size === "first" ? info[0].height : +o.size, w0 = o.size === "first" ? info[0].width : Math.round((+o.size * 16) / 9);
      const W = Math.round(w0 / 2) * 2, H = Math.round(h0 / 2) * 2, fps = +o.vfps || Math.round(info[0].fps) || 30;
      const output = new m.Output({ format: formatOf(m, fmt), target: new m.BufferTarget() });
      const cv = new OffscreenCanvas(W, H), g = cv.getContext("2d")!;
      const codec = o.vcodec && o.vcodec !== "auto" ? (o.vcodec as VCodec) : CODECS_FOR[fmt].find((c) => c !== "hevc")!;
      const vs = new m.CanvasSource(cv, { codec, ...(+(o.vmb ?? 0) > 0 ? {} : { bitrate: new m.Quality(String(o.vq) as QualityLevel) }) });
      output.addVideoTrack(vs, { frameRate: fps });
      const acodec = fmt === "webm" ? "opus" : "aac";
      const sound = o.sounds !== "mute" && info.some((x) => x.hasAudio);
      const as = sound ? new m.AudioBufferSource({ codec: acodec, bitrate: 160_000 }) : null;
      if (as) output.addAudioTrack(as);
      if (as && acodec === "aac") (await import("@mediabunny/aac-encoder")).registerAacEncoder();
      await output.start();
      let t = 0;
      const total = info.reduce((a, x) => a + x.duration, 0);
      for (let i = 0; i < files.length; i++) {
        if (signal?.aborted) break;
        const input = new m.Input({ source: new m.BlobSource(files[i]), formats: m.ALL_FORMATS });
        try {
          const v = await input.getPrimaryVideoTrack();
          if (!v) throw new Error(km("{name} has no video.", { name: files[i].name }));
          const sink = new m.CanvasSink(v, { width: W, height: H, fit: o.fit === "cover" ? "cover" : "contain", poolSize: 2 });
          const start = await v.getFirstTimestamp();
          for await (const fr of sink.canvases()) {
            if (signal?.aborted) break;
            g.fillStyle = "#000"; g.fillRect(0, 0, W, H); g.drawImage(fr.canvas, 0, 0);
            await vs.add(t + fr.timestamp - start, fr.duration);
            progress(Math.min(0.99, (t + fr.timestamp - start) / total));
          }
          if (as) {
            const len = info[i].duration;
            let buf: AudioBuffer;
            if (info[i].hasAudio) {
              try { buf = await stereo48(await decodeAudio(files[i])); }
              catch {
                await output.cancel().catch(() => {});
                return { error: km("Could not read the sound in {name}. Try another copy, or choose Mute all clips.", { name: files[i].name }) };
              }
            } else {
              // AudioBufferSource appends buffers in order. Skipping a silent
              // clip moves the next clip's sound under the wrong picture.
              buf = new AudioBuffer({ length: Math.max(1, Math.round(len * 48000)), numberOfChannels: 2, sampleRate: 48000 });
            }
            await as.add(await fitLength(buf, len));
          }
        } finally { input.dispose(); }
        t += info[i].duration;
      }
      await output.finalize();
      const blob = new Blob([(output.target as InstanceType<typeof m.BufferTarget>).buffer!], { type: VIDEO_FORMATS[fmt].mime });
      progress(1);
      return { video: blob, name: `joined.${extFor(fmt)}`, note: [km("{n|one:# clip|other:# clips}", { n: files.length }), fmtTime(t), `${W} × ${H}`, bytes(blob.size), signal?.aborted ? km("Stopped early: the clips so far") : ""].filter(Boolean).join(" · ") };
    } }),

  vt({ slug: "video-splitter", name: "Video Splitter", desc: "Cut a video into parts: every N seconds, into N equal parts, or at the times you list; lossless by default", keywords: "split video cut into parts segments chunks", accept: VIDEO,
    opts: [sel("how", "Split", [["every", "Every few seconds"], ["parts", "Into equal parts"], ["at", "At these times"]], "every"), { ...nm("every", "Every", 60, 1, 86400, 1, "s"), when: { key: "how", is: ["every"] } } as Opt, { ...nm("parts", "Parts", 3, 2, 500), when: { key: "how", is: ["parts"] } } as Opt, { ...ta("at", "Cut at (m:ss, one per line or comma)", "0:30, 1:00", 2), when: { key: "how", is: ["at"] } } as Opt, vfmt("vfmt", "mp4", [["same", "Same as the original"]]), vmode],
    run: async ({ files, o, progress, signal }) => {
      const info = await probeVideo(files[0]), d = info.duration;
      let cuts: number[];
      if (o.how === "every") { const s = Math.max(1, +o.every); cuts = Array.from({ length: Math.ceil(d / s) - 1 }, (_, i) => (i + 1) * s); }
      else if (o.how === "parts") cuts = Array.from({ length: Math.max(1, +o.parts) - 1 }, (_, i) => ((i + 1) * d) / +o.parts);
      else {
        cuts = String(o.at).split(/[\s,;]+/).filter(Boolean).map(parseTime);
        if (cuts.some((x) => !Number.isFinite(x))) return { error: km("Write the times like 0:30, 1:15.5 or 90.") };
      }
      cuts = [...new Set(cuts.filter((x) => x > 0.05 && x < d - 0.05))].sort((a, b) => a - b);
      if (!cuts.length) return { error: o.how === "every" ? km("Nothing to cut: the video is {len} long, shorter than {every}. Pick a shorter time, or Into equal parts.", { len: fmtTime(d), every: fmtTime(+o.every) }) : o.how === "at" ? km("Nothing to cut: the video is {len} long, and none of the times falls inside it.", { len: fmtTime(d) }) : km("Nothing to cut: the video is {len} long.", { len: fmtTime(d) }) };
      const edges = [0, ...cuts, d], fmt = (o.vfmt === "same" ? sameFormat(files[0]) : String(o.vfmt)) as VideoFormatId;
      const out: OutFile[] = [];
      for (let i = 0; i < edges.length - 1; i++) {
        if (signal?.aborted) break;
        const r = await convert(files[0], { format: fmt, start: edges[i], end: edges[i + 1], mode: o.vmode === "exact" ? "exact" : "copy" }, (p) => progress((i + p) / (edges.length - 1)), signal);
        out.push({ name: `${base(files[0].name)}-part${String(i + 1).padStart(String(edges.length - 1).length, "0")}.${extFor(fmt)}`, blob: r.blob, time: edges[i], detail: `${fmtTime(edges[i])}–${fmtTime(edges[i + 1])}` });
      }
      return { files: out, zip: `${base(files[0].name)}-parts.zip`, note: [km("{n|one:# part|other:# parts}", { n: out.length }), o.vmode === "exact" ? "" : km("copied, so each cut lands on the nearest keyframe"), signal?.aborted ? km("Stopped early") : ""].filter(Boolean).join(" · ") };
    } }),

  vt({ slug: "add-audio-to-video", name: "Add Audio to Video", desc: "Put music or a voice-over on a video: replace its sound or mix with it, loop or fade; the picture is copied untouched", keywords: "add music to video replace audio background music voice over soundtrack", input: "files", accept: `${VIDEO},audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac`,
    emptyHint: "Add the video and the sound file (in any order).",
    opts: [sel("mix", "With the video's own sound", [["replace", "Replace it"], ["mix", "Mix both"]], "replace"), { ...rg("orig", "Video's own sound", 40, 0, 200, 5, "%"), when: { key: "mix", is: ["mix"] } } as Opt, rg("vol", "New sound volume", 100, 0, 200, 5, "%"), tx("off", "New sound starts at (m:ss)", "0:00"), tog("loop", "Loop the new sound if it's shorter", true), rg("fade", "Fade out at the end", 2, 0, 10, 0.5, "s"), vfmt("vfmt", "same", [["same", "Same as the video"]])],
    run: async ({ files, o, progress }) => {
      const isVideo = (f: File) => f.type.startsWith("video/") || !f.type.startsWith("audio/") && /\.(mp4|mov|m4v|mkv|webm|ts|mts|m2ts)$/i.test(f.name);
      const vid = files.find(isVideo), aud = files.find((f) => !isVideo(f));
      if (files.length !== 2 || !vid || !aud) return { error: km("Add one video and one sound file.") };
      const offset = String(o.off ?? "").trim(), at = offset ? editTimestamp(offset) : 0;
      if (at === null) return { error: km("Enter a valid start time, such as 12.5 or 0:12.5.") };
      const info = await probeVideo(vid, { relativeToPicture: true }), dur = info.duration, fmt = (o.vfmt === "same" ? sameFormat(vid) : String(o.vfmt)) as VideoFormatId;
      if (at >= dur) return { error: km("The new sound must start before the video ends ({time}).", { time: fmtTime(dur) }) };
      const add = await decodeAudio(aud);
      let orig: AudioBuffer | null = null;
      if (o.mix === "mix" && info.hasAudio) {
        try { orig = await decodeAudio(vid); }
        catch { return { error: km("Could not read the video's original sound. Choose Replace it to use only the new sound.") }; }
      }
      const rate = 48000;
      const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(dur * rate)), rate);
      const play = (b: AudioBuffer, gain: number, when: number, loop: boolean) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = loop; const gn = ctx.createGain(); gn.gain.value = gain; s.connect(gn).connect(master); s.start(when); };
      const master = ctx.createGain();
      master.connect(ctx.destination);
      if (+o.fade > 0) { master.gain.setValueAtTime(1, Math.max(0, dur - +o.fade)); master.gain.linearRampToValueAtTime(0, dur); }
      play(add, +o.vol / 100, at, !!o.loop);
      if (orig) play(orig, +o.orig / 100, 0, false);
      const mixed = await ctx.startRendering();
      progress(0.3);
      const blob = await copyVideo(vid, async (m, output) => {
        const acodec = fmt === "webm" ? "opus" : "aac";
        if (acodec === "aac") (await import("@mediabunny/aac-encoder")).registerAacEncoder();
        const src = new m.AudioBufferSource({ codec: acodec, bitrate: 192_000 });
        output.addAudioTrack(src);
        return async () => { await src.add(mixed); };
      }, fmt, 1, (p) => progress(0.3 + p * 0.6), false);
      progress(1);
      return { video: blob, name: `${base(vid.name)}-with-sound.${extFor(fmt)}`, note: [o.mix === "mix" ? km("Mixed") : km("New sound"), km("picture copied untouched"), bytes(blob.size)].join(" · ") };
    } }),

  vt({ slug: "reverse-video", name: "Reverse Video", desc: "Play a video backwards, sound and all", keywords: "reverse video backwards rewind", accept: VIDEO,
    opts: [vfmt(), tog("sound", "Reverse the sound too (off: no sound)", true), vquality(), { ...sel("max", "Size while reversing", [["1080", "Up to 1080p"], ["720", "Up to 720p (faster)"], ["0", "Original"]], "1080"), help: "Reversing holds a couple of seconds of pictures at a time in memory." } as Opt],
    run: async ({ files, o, progress, signal }) => {
      if (noWebCodecs()) return { error: km("This browser can't encode video (no WebCodecs).") };
      const m = await lib(), fmt = String(o.vfmt) as VideoFormatId, info = await probeVideo(files[0]);
      const cap = +o.max, k = cap && info.height > cap ? cap / info.height : 1;
      const W = Math.round((info.width * k) / 2) * 2, H = Math.round((info.height * k) / 2) * 2;
      const input = new m.Input({ source: new m.BlobSource(files[0]), formats: m.ALL_FORMATS });
      try {
        const v = (await input.getPrimaryVideoTrack())!;
        const output = new m.Output({ format: formatOf(m, fmt), target: new m.BufferTarget() });
        const cv = new OffscreenCanvas(W, H), g = cv.getContext("2d")!;
        const vs = new m.CanvasSource(cv, { codec: CODECS_FOR[fmt][0], bitrate: new m.Quality(String(o.vq) as QualityLevel) });
        output.addVideoTrack(vs, { frameRate: info.fps || 30 });
        let rev: AudioBuffer | null = null;
        if (o.sound && info.hasAudio) { try { rev = reverseBuffer(await stereo48(await decodeAudio(files[0]))); } catch { rev = null; } }
        const acodec = fmt === "webm" ? "opus" : "aac";
        const as = rev ? new m.AudioBufferSource({ codec: acodec, bitrate: 160_000 }) : null;
        if (as) { if (acodec === "aac") (await import("@mediabunny/aac-encoder")).registerAacEncoder(); output.addAudioTrack(as); }
        await output.start();
        const sink = new m.CanvasSink(v, { width: W, height: H, fit: "fill", poolSize: 0 });
        const start = await v.getFirstTimestamp(), end = start + info.duration, step = 2;
        // Two seconds at a time from the end: decode them, then add them last-first.
        let t = 0;
        for (let a = Math.max(start, end - step), b = end; b > start + 1e-6; b = a, a = Math.max(start, a - step)) {
          if (signal?.aborted) break;
          const chunk: { bmp: ImageBitmap; d: number }[] = [];
          for await (const fr of sink.canvases(a, b)) chunk.push({ bmp: await createImageBitmap(fr.canvas), d: fr.duration });
          for (const c of chunk.reverse()) { g.drawImage(c.bmp, 0, 0); c.bmp.close(); await vs.add(t, c.d); t += c.d; }
          progress(Math.min(0.99, t / info.duration));
        }
        if (as && rev) await as.add(rev);
        await output.finalize();
        const blob = new Blob([(output.target as InstanceType<typeof m.BufferTarget>).buffer!], { type: VIDEO_FORMATS[fmt].mime });
        return { video: blob, name: `${base(files[0].name)}-reversed.${extFor(fmt)}`, note: [fmtTime(t), `${W} × ${H}`, bytes(blob.size), signal?.aborted ? km("Stopped early: the part done so far") : ""].filter(Boolean).join(" · ") };
      } finally { input.dispose(); }
    } }),

  vt({ slug: "loop-video", name: "Loop Video", desc: "Repeat a video to a target length or keep whole repeats without re-encoding", keywords: "loop video repeat seamless exact duration", accept: VIDEO,
    opts: [
      sel("by", "Repeat", [["times", "A number of times"], ["len", "To a target length"]], "times"),
      { ...nm("times", "Times", 3, 1, 1000), when: { key: "by", is: ["times"] } } as Opt,
      { ...tx("len", "Length (m:ss)", "1:00"), when: { key: "by", is: ["len"] } } as Opt,
      { ...sel("ending", "End of the last repeat", [["exact", "Trim to target (re-encode if needed)"], ["whole", "Keep the whole repeat (no re-encoding)"]], "exact"), when: { key: "by", is: ["len"] } } as Opt,
      sel("vsound", "Sound", [["keep", "Keep"], ["drop", "Remove"]], "keep"),
      vfmt("vfmt", "same", [["same", "Same as the original"]]),
    ],
    run: async ({ files, o, progress, signal }) => {
      const file = files[0], byLength = o.by === "len";
      const target = byLength ? editTimestamp(String(o.len)) : null;
      if (byLength && (target === null || target <= 0)) return { error: km("Write a positive length like 1:30 or 90.") };
      const fmt = (o.vfmt === "same" ? sameFormat(file) : String(o.vfmt)) as VideoFormatId;
      const info = await probeVideo(file);
      if (!info.hasVideo || !Number.isFinite(info.duration) || info.duration <= 0) return { error: km("This file has no video.") };
      const n = target === null ? +o.times : Math.max(1, Math.ceil(target / info.duration - 1e-6));
      if (!Number.isSafeInteger(n) || n < 1 || n > 1000) return { error: km("Choose between 1 and 1,000 repeats, or enter a shorter length.") };
      if (n > 1 && file.size * n > 768 * 1024 * 1024) return { error: km("These repeats would make a very large file. Choose fewer repeats or compress the source video first.") };
      const keepSound = o.vsound !== "drop";
      const exact = target !== null && o.ending !== "whole";
      const m = await lib();
      const compatibleVideo = !!info.vcodec && CODECS_FOR[fmt].includes(info.vcodec as VCodec);
      const compatible = compatibleVideo && (!keepSound || !info.hasAudio || !!info.acodec && formatOf(m, fmt).getSupportedAudioCodecs().includes(info.acodec));
      const encode = exact && (!compatible || Math.abs(n * info.duration - target) > 0.002);
      if (encode && noWebCodecs()) return { error: km("This browser can't trim precisely. Choose Keep the whole repeat, or use a browser with WebCodecs.") };
      if (!encode && compatibleVideo && keepSound && info.hasAudio && (!info.acodec || !formatOf(m, fmt).getSupportedAudioCodecs().includes(info.acodec))) {
        return { error: km("This format can't keep the original sound without re-encoding. Choose another format, remove sound, or trim to the target.") };
      }
      const staged = encode && n === 1 ? file
        : await copyVideo(file, async () => async () => {}, encode ? "mkv" : fmt, n, encode ? (p) => progress(p * 0.25) : progress, keepSound, signal);
      if (signal?.aborted) return { error: km("Stopped.") };
      const converted = encode ? await convert(staged, { format: fmt, start: 0, end: target, mode: "exact", quality: "very-high", audio: { discard: !keepSound } }, (p) => progress(0.25 + p * 0.75), signal) : null;
      const blob = converted?.blob ?? staged;
      const actual = await probeVideo(blob);
      if (!actual.hasVideo || keepSound && info.hasAudio && !actual.hasAudio) return { error: km("The selected format could not keep both picture and sound. Pick another format or explicitly remove sound.") };
      const precise = (s: number) => `${Number(s.toFixed(3))} s`;
      const note = [target !== null ? km("Target {target}; exported {actual}", { target: precise(target), actual: precise(actual.duration) }) : fmtTime(actual.duration),
        !encode ? km("copied, no quality lost") : km("re-encoded for this export"), converted?.note ?? "", bytes(blob.size)].filter(Boolean).join(" · ");
      return { video: blob, name: `${base(file.name)}-${exact ? `${Number(target.toFixed(3))}s` : `x${n}`}.${extFor(fmt)}`, note };
    } }),

  vt({ slug: "flip-video", name: "Flip Video", desc: "Mirror a video left to right or upside down", keywords: "mirror video flip horizontal vertical", input: "files", perFile: true, accept: VIDEO,
    opts: [sel("dir", "Flip", [["h", "Left ↔ right (mirror)"], ["v", "Upside down"], ["both", "Both"]], "h"), vfmt("vfmt", "same", [["same", "Same as the original"]]), vquality("vfmt", "very-high")],
    run: (c) => batch(c.files, c, async (f, p) => {
      const fmt = (c.o.vfmt === "same" ? sameFormat(f) : String(c.o.vfmt)) as VideoFormatId;
      // The encoder's flip is horizontal. Combine it with a half-turn for
      // vertical; a half-turn alone flips both axes.
      const r = await convert(f, { format: fmt, quality: c.o.vq as QualityLevel, flip: c.o.dir !== "both", rotate: c.o.dir === "h" ? 0 : 180, forceTranscode: true }, p, c.signal);
      return [{ name: `${base(f.name)}-flipped.${extFor(fmt)}`, blob: r.blob, original: f }];
    }, "flipped-videos.zip") }),

  vt({ slug: "resize-video", name: "Resize Video", desc: "Video to 1080p, 720p, square, 9:16 for Reels or any size: fit with bars, fill or stretch", keywords: "resize video scale change resolution 1080p 720p square vertical", input: "files", perFile: true, accept: VIDEO,
    opts: [own(sel("to", "Size", [["1920x1080", "1080p · 1920 × 1080"], ["1280x720", "720p · 1280 × 720"], ["854x480", "480p · 854 × 480"], ["1080x1920", "9:16 · 1080 × 1920 (Reels, Shorts)"], ["1080x1080", "1:1 · 1080 × 1080"], ["1080x1350", "4:5 · 1080 × 1350"], ["3840x2160", "4K · 3840 × 2160"]], "1280x720"), { kind: "text", placeholder: "W×H, like 1600x900", default: "1600x900" }),
      sel("fit", "Other shapes", [["contain", "Fit inside (black bars)"], ["cover", "Fill (crop the edges)"], ["fill", "Stretch"]], "contain"), vfmt(), vcodec(), vquality(), vfps(), ...vaudio()],
    run: (c) => batch(c.files, c, async (f, p) => {
      const mm = String(c.o.to).match(/^(\d+)\s*[x×*]\s*(\d+)$/i);
      if (!mm) throw new Error(km("Write the size like 1600x900."));
      const info = await probeVideo(f), e = engineOpts(c.o, info.duration);
      const r = await convert(f, { ...e, format: e.format!, width: +mm[1], height: +mm[2], fit: c.o.fit as "contain", mode: "exact" }, p, c.signal);
      return [{ name: `${base(f.name)}-${mm[1]}x${mm[2]}.${extFor(e.format!)}`, blob: r.blob, original: f }];
    }, "resized-videos.zip") }),

  vt({ slug: "stabilize-video", name: "Stabilize Video", desc: "Steady shaky handheld video: follows the up-down and side-to-side shake and evens it out, cropping the edges slightly", keywords: "stabilise stabilize shaky video steady deshake", accept: VIDEO,
    opts: [rg("smooth", "Smoothing", 15, 2, 60, 1, "frames"), rg("crop", "Crop to hide the moving edges", 8, 0, 25, 1, "%"), vfmt(), vquality("vfmt", "very-high")],
    run: async ({ files, o, progress, signal }) => {
      if (noWebCodecs()) return { error: km("This browser can't encode video (no WebCodecs).") };
      const m = await lib(), info = await probeVideo(files[0]), fmt = String(o.vfmt) as VideoFormatId;
      // Pass 1: how far each frame moved from the one before (block matching on small grey pictures).
      const input = new m.Input({ source: new m.BlobSource(files[0]), formats: m.ALL_FORMATS });
      const SW = 160, SH = Math.max(8, Math.round((160 * info.height) / info.width));
      const path: { t: number; x: number; y: number }[] = [];
      try {
        const v = (await input.getPrimaryVideoTrack())!;
        const sink = new m.CanvasSink(v, { width: SW, height: SH, fit: "fill", poolSize: 2 });
        let prev: Float32Array | null = null, x = 0, y = 0;
        for await (const fr of sink.canvases()) {
          if (signal?.aborted) return { error: km("Stopped.") };
          const g = (fr.canvas as OffscreenCanvas).getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
          const d = g.getImageData(0, 0, SW, SH).data, grey = new Float32Array(SW * SH);
          for (let i = 0, j = 0; i < d.length; i += 4, j++) grey[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          if (prev) { const [dx, dy] = shift(prev, grey, SW, SH, 8); x += dx; y += dy; }
          path.push({ t: fr.timestamp, x, y });
          prev = grey;
          progress(Math.min(0.4, (fr.timestamp / info.duration) * 0.4));
        }
      } finally { input.dispose(); }
      // The camera's intended path: a moving average; the shake is the difference.
      const r = Math.max(1, Math.round(+o.smooth)), k = info.width / SW;
      const fix = path.map((p, i) => {
        let sx = 0, sy = 0, n = 0;
        for (let j = Math.max(0, i - r); j <= Math.min(path.length - 1, i + r); j++) { sx += path[j].x; sy += path[j].y; n++; }
        return { t: p.t, dx: (sx / n - p.x) * k, dy: (sy / n - p.y) * k };
      });
      const zoom = 1 / (1 - (2 * +o.crop) / 100);
      let i = 0;
      const W = info.width, H = info.height;
      const res = await convert(files[0], {
        format: fmt, quality: o.vq as QualityLevel, mode: "exact",
        process: ({ canvas }, t) => {
          while (i < fix.length - 1 && fix[i + 1].t <= t + 1e-4) i++;
          const f = fix[i] ?? { dx: 0, dy: 0 }, out = new OffscreenCanvas(W, H), g = out.getContext("2d")!;
          g.translate(W / 2, H / 2); g.scale(zoom, zoom); g.translate(-W / 2 + f.dx, -H / 2 + f.dy);
          g.drawImage(canvas, 0, 0, W, H);
          return out;
        },
        processedWidth: W, processedHeight: H,
      }, (p) => progress(0.4 + p * 0.6), signal);
      return { video: res.blob, name: `${base(files[0].name)}-stable.${extFor(fmt)}`, note: [km("Steadied side-to-side and up-down shake (not rotation)"), km("edges cropped {n}%", { n: String(o.crop) }), bytes(res.blob.size)].join(" · ") };
    } }),

  vt({ slug: "burn-subtitles", name: "Add Subtitles to Video", desc: "Burn SRT or VTT subtitles into a video, or type them in: font size, colour, position and a box behind", keywords: "hardcode subtitles burn captions srt vtt into video", input: "files", accept: `${VIDEO},.srt,.vtt`,
    emptyHint: "Add the video and its .srt or .vtt file, or type the subtitles in the settings.",
    opts: [{ ...ta("subs", "Or type them (SRT: 00:00:01,000 --> 00:00:03,000, then the text)", "", 4) } as Opt, rg("size", "Text size", 5, 2, 12, 0.5, "% of height"), sel("pos", "Position", [["bottom", "Bottom"], ["top", "Top"], ["middle", "Middle"]], "bottom"), { key: "c", label: "Colour", type: "color", default: "#ffffff" } as Opt, tog("box", "Dark box behind", true), tog("outline", "Outline", true), vfmt("vfmt", "same", [["same", "Same as the video"]]), vquality("vfmt", "very-high")],
    run: async ({ files, o, progress, signal }) => {
      const vid = files.find((f) => !/\.(srt|vtt)$/i.test(f.name)), subFile = files.find((f) => /\.(srt|vtt)$/i.test(f.name));
      if (!vid) return { error: km("Add the video.") };
      const text = subFile ? await subFile.text() : String(o.subs ?? "");
      const cues = parseSubs(text);
      if (!cues.length) return { error: km("No subtitles found: add an .srt or .vtt file, or type them with their times.") };
      const fmt = (o.vfmt === "same" ? sameFormat(vid) : String(o.vfmt)) as VideoFormatId;
      const res = await convert(vid, {
        format: fmt, quality: o.vq as QualityLevel, mode: "exact",
        process: ({ canvas, width: W, height: H }, t) => {
          const cue = cues.find((c) => t >= c.a && t < c.b);
          if (!cue) return canvas;
          const g = canvas.getContext("2d")!, px = Math.round((H * +o.size) / 100), lines = wrap(g, cue.text, W * 0.9, px);
          g.font = `600 ${px}px system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
          const lh = px * 1.25, block = lines.length * lh, y0 = o.pos === "top" ? H * 0.06 : o.pos === "middle" ? (H - block) / 2 : H * 0.94 - block;
          lines.forEach((ln, k) => {
            const y = y0 + k * lh + lh / 2, w = g.measureText(ln).width;
            if (o.box) { g.fillStyle = "rgb(0 0 0 / .6)"; g.fillRect(W / 2 - w / 2 - px * 0.3, y - lh / 2, w + px * 0.6, lh); }
            if (o.outline) { g.lineWidth = Math.max(2, px / 8); g.strokeStyle = "#000"; g.strokeText(ln, W / 2, y); }
            g.fillStyle = String(o.c); g.fillText(ln, W / 2, y);
          });
          return canvas;
        },
      }, progress, signal);
      return { video: res.blob, name: `${base(vid.name)}-subtitled.${extFor(fmt)}`, note: [km("{n|one:# subtitle burned in|other:# subtitles burned in}", { n: cues.length }), bytes(res.blob.size)].join(" · ") };
    } }),

  vt({ slug: "images-to-video", name: "Images to Video", desc: "Make a slideshow video from photos: seconds per photo, fades, size, and music if you add a sound file", keywords: "slideshow maker photos to video pictures to mp4", input: "files", accept: "image/*,.heic,.heif,audio/*,.mp3,.wav,.m4a,.ogg,.flac",
    emptyHint: "Add photos in the order to show them, and a sound file for music if you like.",
    opts: [rg("each", "Seconds per photo", 3, 0.2, 30, 0.1, "s"), rg("fade", "Fade between photos", 0.5, 0, 3, 0.1, "s"), own(sel("size", "Size", [["1920x1080", "1080p · 1920 × 1080"], ["1280x720", "720p"], ["1080x1920", "9:16 · 1080 × 1920"], ["1080x1080", "1:1 · 1080 × 1080"]], "1920x1080"), { kind: "text", placeholder: "W×H", default: "1600x900" }), sel("fit", "Photos of another shape", [["contain", "Fit inside"], ["cover", "Fill (crop)"]], "contain"), { key: "bg", label: "Background", type: "color", default: "#000000" } as Opt, own(sel("fps", "Frame rate", [["30", "30 fps"], ["25", "25 fps"], ["24", "24 fps"]], "30"), { kind: "number", min: 1, max: 60, unit: "fps", default: "15" }), vfmt(), vquality()],
    run: async ({ files, o, progress, signal }) => {
      if (noWebCodecs()) return { error: km("This browser can't encode video (no WebCodecs).") };
      const pics = files.filter((f) => !f.type.startsWith("audio/") && !/\.(mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(f.name)), music = files.find((f) => !pics.includes(f));
      if (!pics.length) return { error: km("Add some photos.") };
      const mm = String(o.size).match(/^(\d+)\s*[x×*]\s*(\d+)$/i);
      if (!mm) return { error: km("Write the size like 1600x900.") };
      const W = Math.round(+mm[1] / 2) * 2, H = Math.round(+mm[2] / 2) * 2, fps = +o.fps, each = +o.each, fade = Math.min(+o.fade, each / 2);
      const m = await lib(), fmt = String(o.vfmt) as VideoFormatId;
      const output = new m.Output({ format: formatOf(m, fmt), target: new m.BufferTarget() });
      const cv = new OffscreenCanvas(W, H), g = cv.getContext("2d")!;
      const vs = new m.CanvasSource(cv, { codec: CODECS_FOR[fmt][0], bitrate: new m.Quality(String(o.vq) as QualityLevel) });
      output.addVideoTrack(vs, { frameRate: fps });
      const frames = Math.max(1, Math.round(each * fps));
      let song: AudioBuffer | null = null;
      if (music) {
        try { song = await stereo48(await decodeAudio(music)); }
        catch (e) { return { error: `${music.name}: ${why(e, km("couldn't be converted"))}` }; }
      }
      const acodec = fmt === "webm" ? "opus" : "aac";
      const as = song ? new m.AudioBufferSource({ codec: acodec, bitrate: 192_000 }) : null;
      if (as) { if (acodec === "aac") (await import("@mediabunny/aac-encoder")).registerAacEncoder(); output.addAudioTrack(as); }
      await output.start();
      const { decode } = await import("./lib/img");
      // Crossfade complete slides. Fading only the incoming image leaves the
      // previous image at full strength wherever the incoming slide has bars.
      let slide = new OffscreenCanvas(W, H), prev: OffscreenCanvas | null = null, n = 0, done = 0;
      try {
        for (const pic of pics) {
          if (signal?.aborted) break;
          const im = await decode(pic);
          const sg = slide.getContext("2d")!;
          const iw = im.width, ih = im.height, scale = o.fit === "cover" ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
          sg.fillStyle = String(o.bg); sg.fillRect(0, 0, W, H);
          sg.drawImage(im, (W - iw * scale) / 2, (H - ih * scale) / 2, iw * scale, ih * scale);
          if (im instanceof ImageBitmap) im.close();
          for (let k = 0; k < frames; k++) {
            const t = k / fps;
            if (prev && fade > 0 && t < fade) {
              g.drawImage(prev, 0, 0);
              g.globalAlpha = t / fade;
              g.drawImage(slide, 0, 0);
              g.globalAlpha = 1;
            } else g.drawImage(slide, 0, 0);
            await vs.add(n / fps, 1 / fps);
            n++;
          }
          const next = prev ?? new OffscreenCanvas(W, H);
          prev = slide; slide = next;
          progress(++done / pics.length);
        }
        if (!n) {
          await output.cancel();
          return { error: km("Stopped before any file was done.") };
        }
        // At low custom frame rates, rounding each slide to whole frames can
        // change the total duration. Match the sound to the frames we wrote.
        if (as && song) await as.add(await fitLength(song, n / fps));
        await output.finalize();
      } catch (e) {
        await output.cancel().catch(() => {});
        throw e;
      }
      const blob = new Blob([(output.target as InstanceType<typeof m.BufferTarget>).buffer!], { type: VIDEO_FORMATS[fmt].mime });
      return { video: blob, name: `slideshow.${extFor(fmt)}`, note: [km("{n|one:# photo|other:# photos}", { n: done }), fmtTime(n / fps), `${W} × ${H}`, song ? km("with music") : "", bytes(blob.size), signal?.aborted ? km("Stopped early") : ""].filter(Boolean).join(" · ") };
    } }),
];

// The original's container, where the engine can write it.
function sameFormat(f: File): VideoFormatId {
  const e = f.name.split(".").pop()?.toLowerCase() ?? "";
  return e === "mov" ? "mov" : e === "mkv" ? "mkv" : e === "webm" ? "webm" : e === "ts" || e === "mts" || e === "m2ts" ? "ts" : "mp4";
}

// Sound cut or padded with silence to `seconds`.
async function fitLength(b: AudioBuffer, seconds: number) {
  const len = Math.max(1, Math.round(seconds * b.sampleRate));
  if (b.length === len) return b;
  const out = new AudioBuffer({ length: len, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
  for (let c = 0; c < b.numberOfChannels; c++) out.copyToChannel(b.getChannelData(c).subarray(0, len), c);
  return out;
}
// Every clip's sound as stereo at 48 kHz: an encoder takes one shape throughout.
async function stereo48(b: AudioBuffer) {
  if (b.numberOfChannels === 2 && b.sampleRate === 48000) return b;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(b.duration * 48000)), 48000), s = ctx.createBufferSource();
  s.buffer = b; s.channelCountMode = "explicit"; s.connect(ctx.destination); s.start();
  return ctx.startRendering();
}
function reverseBuffer(b: AudioBuffer) {
  const out = new AudioBuffer({ length: b.length, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate });
  for (let c = 0; c < b.numberOfChannels; c++) out.copyToChannel(b.getChannelData(c).slice().reverse(), c);
  return out;
}

// The best whole-pixel shift (within ±r) taking picture a onto b: least mean difference, centre area only.
function shift(a: Float32Array, b: Float32Array, w: number, h: number, r: number): [number, number] {
  let best = Infinity, bx = 0, by = 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    let s = 0, n = 0;
    for (let y = r; y < h - r; y += 2) for (let x = r; x < w - r; x += 2) { s += Math.abs(a[(y + dy) * w + x + dx] - b[y * w + x]); n++; }
    if (s / n < best) { best = s / n; bx = dx; by = dy; }
  }
  return [bx, by];
}

function wrap(g: OffscreenCanvasRenderingContext2D, text: string, max: number, px: number) {
  g.font = `600 ${px}px system-ui, sans-serif`;
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const w of para.split(/\s+/)) { const next = line ? `${line} ${w}` : w; if (g.measureText(next).width > max && line) { out.push(line); line = w; } else line = next; }
    if (line) out.push(line);
  }
  return out;
}

// ── The older tools, moved onto the engine (same settings, more of them) ─────
// A video at another speed, or null when this browser can't encode it (or the sound is too long to hold).
async function changeSpeed(file: File, o: Vals, progress: (p: number) => void, signal?: AbortSignal): Promise<Out | null> {
  const fmt: VideoFormatId = o.fmt === "mp4" ? "mp4" : "webm", codec = await encodableCodec(fmt), k = +o.s;
  if (!codec || !(k > 0)) return null;
  const info = await probeVideo(file).catch(() => null);
  if (!info?.width || !(info.duration > 0)) return null;
  const m = await lib(), sound = !o.mute && info.hasAudio, acodec = fmt === "webm" ? "opus" : "aac";
  if (sound) {
    if (info.duration > 30 * 60) return null;
    if (acodec === "aac") (await import("@mediabunny/aac-encoder")).registerAacEncoder();
    if (!(await m.canEncodeAudio(acodec))) return null;
  }
  const W = Math.max(2, info.width - (info.width % 2)), H = Math.max(2, info.height - (info.height % 2));
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  try {
    const v = await input.getPrimaryVideoTrack();
    if (!v || !(await v.canDecode())) return null;
    const start = await v.getFirstTimestamp(), length = info.duration / k;
    let track: AudioBuffer | null = null;
    if (sound) {
      const src = await stereo48(await decodeAudio(file));
      track = o.pitch === false ? await render(src, { playbackRate: k }) : stretch(src, k);
    }
    const output = new m.Output({ format: formatOf(m, fmt), target: new m.BufferTarget() });
    const cv = new OffscreenCanvas(W, H), g = cv.getContext("2d")!;
    // Sped up, the frame rate stays the original's (at most 60): the pictures in between are left out.
    const fps = Math.min(60, info.fps || 30);
    const vs = new m.CanvasSource(cv, { codec, bitrate: +o.q || 3_000_000 });
    output.addVideoTrack(vs, { frameRate: fps });
    const as = track ? new m.AudioBufferSource({ codec: acodec, bitrate: 160_000 }) : null;
    if (as) output.addAudioTrack(as);
    await output.start();
    if (as && track) await as.add(track);
    let n = 0;
    for await (const fr of new m.CanvasSink(v, { width: W, height: H, fit: "fill", poolSize: 2 }).canvases()) {
      if (signal?.aborted) throw new Error(km("Stopped."));
      const at = Math.max(0, (fr.timestamp - start) / k), until = at + fr.duration / k;
      if (k <= 1) { g.drawImage(fr.canvas, 0, 0); await vs.add(at, fr.duration / k); }
      else for (; n / fps < until - 1e-6; n++) { g.drawImage(fr.canvas, 0, 0); await vs.add(n / fps, 1 / fps); }
      progress(Math.min(0.99, until / length));
    }
    await output.finalize();
    progress(1);
    const blob = new Blob([(output.target as InstanceType<typeof m.BufferTarget>).buffer!], { type: VIDEO_FORMATS[fmt].mime });
    return { video: blob, name: `${base(file.name)}-${o.s}x.${extFor(fmt)}`, note: bytes(blob.size) };
  } finally { input.dispose(); }
}

export function upgradeVideo(tools: KitTool[]) {
  const find = (s: string) => tools.find((t) => t.slug === s);
  const conv = find("video-converter"), gif = find("video-to-gif"), audio = find("extract-audio-from-video");
  if (conv) {
    conv.desc = "Convert videos to MP4, MOV, MKV, WebM, GIF or sound only, in bulk: codec, quality or target size, resolution, frame rate, sound";
    conv.input = "files"; conv.perFile = true;
    conv.opts = [vfmt("fmt", "mp4", [["gif", "GIF (animation)"], ["audio", "Sound only"]], "Convert to"), vcodec("fmt"), vquality("fmt"), vtarget("fmt"), vres("fmt"), vfps("fmt"), ...vaudio("fmt"), { ...vmode, when: { key: "fmt", is: ["mp4", "mov", "mkv", "webm", "ts"] } } as Opt,
      { ...rg("gfps", "GIF frame rate", 12, 1, 30, 1, "fps"), when: { key: "fmt", is: ["gif"] } } as Opt, { ...nm("gw", "GIF width", 480, 64, 1280, 1, "px"), when: { key: "fmt", is: ["gif"] } } as Opt, { ...tx("gfrom", "GIF start (m:ss)", "0:00"), when: { key: "fmt", is: ["gif"] } } as Opt, { ...rg("glen", "GIF length", 10, 0.5, 60, 0.5, "s"), when: { key: "fmt", is: ["gif"] } } as Opt,
      ...(audio?.opts ?? []).filter((x) => ["afmt", "kbps", "bits", "bits2"].includes(x.key)).map((x) => ({ ...x, when: x.when ?? { key: "fmt", is: ["audio"] } }) as Opt)];
    conv.run = async (c) => {
      const f0 = String(c.o.fmt);
      if (f0 === "avi") return { error: String(await videoWritable("avi")) };
      if (noWebCodecs() && f0 !== "gif" && f0 !== "audio") {
        const ok = recordable(f0);
        if (ok !== true) return { error: ok };
        return batch(c.files, c, async (f, p) => {
          let bitrate = RECORD_BPS[String(c.o.vq)] ?? 4_000_000;
          if (+c.o.vmb > 0) { try { bitrate = bitrateFor(+c.o.vmb * 1e6, (await probeVideo(f)).duration, c.o.vaud === "drop" ? 0 : 128_000); } catch { /* the quality's bitrate */ } }
          const b = await reencode(f, { height: +c.o.vh || undefined, bitrate, mute: c.o.vaud === "drop", format: f0 as "mp4", strict: true }, p);
          return [{ name: `${base(f.name)}.${f0}`, blob: b, original: f, detail: km("recorded in real time (no WebCodecs here)") }];
        }, "converted-videos.zip");
      }
      return batch(c.files, c, async (f, p) => {
        if (f0 === "gif" && gif?.run) {
          const r = await gif.run({ ...c, files: [f], progress: p, o: { from: c.o.gfrom, len: c.o.glen, w: c.o.gw, fps: String(c.o.gfps), dither: true, speed: 1 } });
          if (typeof r === "object" && "image" in r) return [{ name: `${base(f.name)}.gif`, blob: r.image, detail: r.note }];
          throw new Error(typeof r === "object" && "error" in r ? r.error : km("GIF failed."));
        }
        if (f0 === "audio" && audio?.run) {
          const r = await audio.run({ ...c, files: [f], progress: p, o: { ...Object.fromEntries((audio.opts ?? []).map((x) => [x.key, x.default])), ...c.o } });
          if (typeof r === "object" && "audio" in r) return [{ name: r.name, blob: r.audio }];
          throw new Error(typeof r === "object" && "error" in r ? r.error : km("Sound failed."));
        }
        const info = await probeVideo(f), e = engineOpts(c.o, info.duration, "fmt");
        const r = +c.o.vmb > 0 ? await convertToSize(f, { ...e, format: e.format! }, +c.o.vmb * 1e6, p, c.signal) : await convert(f, { ...e, format: e.format! }, p, c.signal);
        return [{ name: `${base(f.name)}.${extFor(e.format!)}`, blob: r.blob, original: f, detail: r.note || undefined }];
      }, "converted-videos.zip");
    };
  }
  const speed = find("video-speed-changer");
  if (speed) {
    const old = speed.run!;
    // The recorder plays the video through and records it: in Safari the sound came out longer than
    // the picture. Here each picture gets its new time and the sound is made to the exact length.
    speed.run = async (c) => (await changeSpeed(c.files[0], c.o, c.progress, c.signal)) ?? old(c);
  }
  const trim = find("video-trimmer");
  if (trim) {
    const old = trim.run!;
    trim.desc = "Cut a clip from a video.";
    trim.opts = [...(trim.opts ?? []).map((x) => (x.key === "fmt" ? ({ ...vfmt("fmt", "same", [["same", "Same as the original"]]), } as Opt) : x.key === "q" ? ({ ...x, when: { key: "vmode", is: ["exact"] } } as Opt) : x)), { ...vmode, help: "Fast can leave extra frames in the file even when they are not visible. For sensitive clips, re-encode and check the export before sharing." }];
    trim.run = async (c) => {
      const a = parseTime(String(c.o.from)), b = parseTime(String(c.o.to));
      if (!(b > a)) return { error: km("The end must come after the start.") };
      if (noWebCodecs()) return old({ ...c, o: { ...c.o, fmt: c.o.fmt === "webm" ? "webm" : "mp4" } });
      const f = c.files[0], fmt = (c.o.fmt === "same" ? sameFormat(f) : String(c.o.fmt)) as VideoFormatId;
      const exact = c.o.vmode === "exact";
      const r = await convert(f, { format: fmt, start: a, end: b, mode: exact ? "exact" : "copy", ...(exact ? { bitrate: +c.o.q || undefined } : {}) }, c.progress, c.signal);
      // The requested interval and the source keyframe tell us nothing certain
      // about the downloaded clip's duration, first frame or whether it copied.
      return { video: r.blob, name: `${base(f.name)}-clip.${extFor(fmt)}`, note: [bytes(r.blob.size), r.note, exact ? "" : km("Fast can leave extra frames in the file even when they are not visible. For sensitive clips, re-encode and check the export before sharing.")].filter(Boolean).join(" · ") };
    };
  }
  const comp = find("video-compressor");
  if (comp) {
    const old = comp.run!;
    comp.desc = "Smaller videos, faster than real time: quality or a maximum target size, resolution, codec (H.264, H.265, VP9, AV1), frame rate";
    comp.input = "files"; comp.perFile = true;
    comp.opts = [...(comp.opts ?? []).map((x) => (x.key === "fmt" ? vfmt("fmt", "mp4") : x.key === "q" ? ({ ...x, label: "Bitrate", when: { key: "by", is: ["bitrate"] } } as Opt) : x)),
      sel("by", "Make it smaller by", [["quality", "Quality"], ["size", "Target size"], ["bitrate", "Bitrate"]], "quality"), { ...vquality("fmt", "medium"), when: { key: "by", is: ["quality"] } } as Opt, { ...sel("vpre", "Fit for", [["custom", "My own size"], ["16", "WhatsApp (16 MB)"], ["10", "Discord (10 MB)"], ["25", "Email (25 MB)"]], "custom"), when: { key: "by", is: ["size"] } } as Opt, { ...nm("vmb", "Target size", 10, 0.1, 100000, 0.1, "MB"), when: { key: "vpre", is: ["custom"] } } as Opt, vcodec("fmt"), vfps("fmt"), ...vaudio("fmt")];
    comp.run = async (c) => {
      if (noWebCodecs()) {
        if (c.o.by === "size") return { error: km("This browser can't target a maximum video file size. Choose Bitrate or use a browser with WebCodecs.") };
        return old(c);
      }
      return batch(c.files, c, async (f, p) => {
        const info = await probeVideo(f), w = +c.o.w;
        const mb = c.o.by === "size" ? (+c.o.vpre > 0 ? +c.o.vpre : +c.o.vmb) : 0, e = engineOpts({ ...c.o, vmb: mb, vmode: "exact" }, info.duration, "fmt");
        const vo: VOpts = { ...e, format: e.format!, ...(c.o.by === "bitrate" ? { bitrate: +c.o.q } : {}), ...(w && w < info.width ? { width: w } : {}), mode: "exact" };
        const r = c.o.by === "size" ? await convertToSize(f, vo, mb * 1e6, p, c.signal, true) : await convert(f, vo, p, c.signal);
        return [{ name: `${base(f.name)}-small.${extFor(e.format!)}`, blob: r.blob, original: f, detail: r.note || undefined }];
      }, "compressed-videos.zip");
    };
  }
  const mute = find("mute-video");
  if (mute) {
    const old = mute.run!;
    mute.desc = "Remove the sound from a video, in seconds and without touching the picture";
    // The picture is copied as it is, so the old bitrate setting has nothing left to set.
    mute.opts = [...(mute.opts ?? []).filter((x) => x.key !== "q").map((x) => (x.key === "fmt" ? vfmt("fmt", "same", [["same", "Same as the original"]]) : x))];
    mute.run = async (c) => {
      if (noWebCodecs()) return old({ ...c, o: { ...c.o, q: "4000000", fmt: c.o.fmt === "webm" ? "webm" : "mp4" } });
      const f = c.files[0], fmt = (c.o.fmt === "same" ? sameFormat(f) : String(c.o.fmt)) as VideoFormatId;
      const r = await convert(f, { format: fmt, audio: { discard: true } }, c.progress, c.signal);
      return { video: r.blob, name: `${base(f.name)}-muted.${extFor(fmt)}`, note: `${bytes(r.blob.size)} · ${km("picture copied untouched")}` };
    };
  }
  const rot = find("rotate-video");
  if (rot) {
    const old = rot.run!;
    rot.desc = "Turn sideways phone videos the right way up: in seconds by the file's rotation setting, or turned in the pictures";
    rot.opts = [...(rot.opts ?? []).map((x) => (x.key === "fmt" ? vfmt("fmt", "same", [["same", "Same as the original"]]) : x.key === "q" ? ({ ...x, when: { key: "bake", is: [true] } } as Opt) : x)), { ...tog("bake", "Turn the pictures themselves (slower; for players that ignore the rotation setting)", false) } as Opt];
    rot.run = async (c) => {
      if (noWebCodecs()) return old({ ...c, o: { ...c.o, fmt: c.o.fmt === "webm" ? "webm" : "mp4" } });
      const f = c.files[0], fmt = (c.o.fmt === "same" ? sameFormat(f) : String(c.o.fmt)) as VideoFormatId;
      const r = await convert(f, { format: fmt, rotate: +c.o.r as 90, ...(c.o.bake ? { forceTranscode: true, bitrate: +c.o.q || undefined } : {}) }, c.progress, c.signal);
      return { video: r.blob, name: `${base(f.name)}-rotated.${extFor(fmt)}`, note: `${bytes(r.blob.size)}${c.o.bake ? "" : ` · ${km("rotation set in the file, picture untouched")}`}` };
    };
  }
  const crop = find("video-crop");
  if (crop) {
    const old = crop.run!;
    crop.desc = "Crop a video to 9:16 for Reels and Shorts, 1:1, 4:5 or a custom area, faster than real time, sound kept";
    crop.opts = [...(crop.opts ?? []).map((x) => (x.key === "fmt" ? vfmt("fmt", "same", [["same", "Same as the original"]]) : x)), vquality("fmt", "very-high")];
    crop.run = async (c) => {
      if (noWebCodecs()) return old({ ...c, o: { ...c.o, fmt: c.o.fmt === "webm" ? "webm" : "mp4" } });
      const f = c.files[0], info = await probeVideo(f), W = info.width, H = info.height, o = c.o;
      let sx = 0, sy = 0, sw = W, sh = H;
      if (o.ar === "custom") { sx = (W * +o.x) / 100; sy = (H * +o.y) / 100; sw = Math.min(W - sx, (W * +o.cw) / 100); sh = Math.min(H - sy, (H * +o.ch) / 100); }
      else {
        const m = String(o.ar).match(/^(\d+(?:\.\d+)?)\s*[:x×/]\s*(\d+(?:\.\d+)?)$/);
        if (!m) return { error: km("Write the shape like 3:2.") };
        const r = +m[1] / +m[2];
        if (W / H > r) { sw = H * r; sx = o.pos === "start" ? 0 : o.pos === "end" ? W - sw : (W - sw) / 2; } else { sh = W / r; sy = o.pos === "start" ? 0 : o.pos === "end" ? H - sh : (H - sh) / 2; }
      }
      const e2 = (n: number) => Math.max(2, Math.floor(n / 2) * 2), fmt = (o.fmt === "same" ? sameFormat(f) : String(o.fmt)) as VideoFormatId;
      const box = { left: e2(sx), top: e2(sy), width: e2(sw), height: e2(sh) };
      const r = await convert(f, { format: fmt, crop: box, quality: o.vq as QualityLevel, mode: "exact" }, c.progress, c.signal);
      const made = await probeVideo(r.blob);
      return { video: r.blob, name: `${base(f.name)}-${String(o.ar).replace(":", "x")}.${extFor(fmt)}`, note: `${W}×${H} → ${made.width}×${made.height} · ${bytes(r.blob.size)}` };
    };
  }
  const text = find("add-text-to-video");
  if (text) {
    const old = text.run!;
    text.desc = "Captions or a watermark burned into a video, faster than real time, sound kept";
    text.opts = [...(text.opts ?? []).map((x) => (x.key === "fmt" ? vfmt("fmt", "same", [["same", "Same as the original"]]) : x.key === "q" ? ({ ...vquality("fmt", "very-high") } as Opt) : x)), tx("from", "Show from (m:ss, optional)", ""), tx("until", "Until (m:ss, optional)", "")];
    text.run = async (c) => {
      if (noWebCodecs()) return old({ ...c, o: { ...c.o, q: "4000000", fmt: c.o.fmt === "webm" ? "webm" : "mp4" } });
      const f = c.files[0], o = c.o, fmt = (o.fmt === "same" ? sameFormat(f) : String(o.fmt)) as VideoFormatId;
      const a = String(o.from ?? "").trim() ? parseTime(String(o.from)) : 0, b = String(o.until ?? "").trim() ? parseTime(String(o.until)) : Infinity;
      const r = await convert(f, { format: fmt, quality: o.vq as QualityLevel, mode: "exact", process: ({ canvas, width: w, height: h }, t) => {
        if (t < a || t >= b) return canvas;
        const g = canvas.getContext("2d")!;
        const fs = ((Math.min(w, h) * +o.size) / 100) * 1.6; g.font = `700 ${fs}px system-ui, sans-serif`; const ls = String(o.t).split("\n"), tw = Math.max(...ls.map((l) => g.measureText(l).width)), th = ls.length * fs * 1.2, m = fs * 0.8;
        const x = o.pos === "br" ? w - tw - m : (w - tw) / 2, y = o.pos === "t" ? m : o.pos === "c" ? (h - th) / 2 : h - th - m;
        if (o.box) { g.fillStyle = "rgb(0 0 0 / .55)"; g.fillRect(x - fs * 0.4, y - fs * 0.2, tw + fs * 0.8, th + fs * 0.3); }
        g.fillStyle = String(o.c); g.textBaseline = "top"; ls.forEach((l, i) => g.fillText(l, x + (o.pos === "br" ? 0 : (tw - g.measureText(l).width) / 2), y + i * fs * 1.2));
        return canvas;
      } }, c.progress, c.signal);
      return { video: r.blob, name: `${base(f.name)}-text.${extFor(fmt)}`, note: bytes(r.blob.size) };
    };
  }
  const info = find("video-info");
  if (info) {
    const old = info.run!;
    info.desc = "Everything about a video: container, codecs, resolution, frame rate, bitrate, rotation, colour, HDR, sound channels and sample rate, tags, as a table or JSON";
    info.run = async (c) => {
      let d: Awaited<ReturnType<typeof inspect>>;
      try { d = await inspect(c.files[0]); } catch { return old(c); }
      const k = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(2)} Mbps` : `${Math.round(b / 1000)} kbps`);
      const g = (a: number, b: number): number => (b ? g(b, a % b) : a), v = d.video, a = d.audio;
      const rows: [string, string | number][] = [[km("Container"), `${d.container} (${d.mime})`], [km("Duration"), fmtTime(d.duration)], [km("File size"), bytes(c.files[0].size)], [km("Overall bitrate"), k((c.files[0].size * 8) / Math.max(0.001, d.duration))], [km("Tracks"), d.tracks]];
      if (v) {
        const q = g(v.width, v.height) || 1;
        rows.push([km("Video codec"), `${VCODECS[v.codec as VCodec]?.label ?? v.codec ?? km("unknown")} (${v.full})`], [km("Resolution"), v.rotation ? km("{w} × {h} (stored {coded}, turned {deg}°)", { w: v.width, h: v.height, coded: v.coded, deg: v.rotation }) : `${v.width} × ${v.height}`], [km("Aspect"), `${v.width / q}:${v.height / q}`], [km("Frame rate"), `${v.fps.toFixed(3).replace(/\.?0+$/, "")} fps`], [km("Frames"), v.frames], [km("Video bitrate"), k(v.bitrate)], [km("Colour"), [v.color.primaries, v.color.transfer, v.color.matrix].filter(Boolean).join(" · ") || km("Not stated")], ["HDR", v.hdr ? km("Yes") : km("No")]);
      } else rows.push([km("Video"), km("None (sound only)")]);
      if (a) rows.push([km("Sound codec"), `${a.codec ?? km("unknown")} (${a.full})`], [km("Channels"), a.channels === 1 ? km("Mono") : a.channels === 2 ? km("Stereo") : a.channels], [km("Sample rate"), `${a.rate} Hz`], [km("Sound bitrate"), k(a.bitrate)]);
      else rows.push([km("Sound"), km("None")]);
      for (const [key, val] of Object.entries(d.tags ?? {})) if (["string", "number"].includes(typeof val) && String(val).trim()) rows.push([km("Tag: {key}", { key }), String(val).slice(0, 200)]);
      const json = JSON.stringify({ file: c.files[0].name, size: c.files[0].size, ...d, tags: Object.fromEntries(Object.entries(d.tags ?? {}).filter(([, x]) => ["string", "number"].includes(typeof x))) }, null, 2);
      return { parts: [{ stats: rows }, { text: json, lang: "json", name: `${base(c.files[0].name)}-info.json` }] };
    };
  }
  // AVI is listed so it can say why it's off; picked anyway, every tool says so instead of failing.
  for (const t of tools) {
    const keys = (t.opts ?? []).filter((x) => "choices" in x && x.choices.some((c) => (Array.isArray(c) ? c[0] : c) === "avi")).map((x) => x.key);
    if (!keys.length || !t.run) continue;
    const run = t.run;
    t.run = async (c) => (keys.some((k) => c.o[k] === "avi") ? { error: String(await videoWritable("avi")) } : run(c));
  }
  // Video to MP3: Extract Audio set up for MP3.
  if (audio && !find("video-to-mp3")) {
    tools.push({ ...audio, slug: "video-to-mp3", name: "Video to MP3", desc: "The sound of a video as an MP3 (or WAV, M4A, FLAC…), whole or one part, with song details", keywords: "mp4 to mp3 video to mp3 convert video to audio", featured: false,
      opts: (audio.opts ?? []).map((x) => (x.key === "afmt" ? ({ ...x, default: "mp3" } as Opt) : x)) });
  }
}

