// Video in, video out, faster than real time: mediabunny (MPL-2.0) reads and
// writes MP4, MOV, MKV and WebM, and the browser's own WebCodecs decode and
// encode the pictures and sound. Where nothing needs changing, packets are
// copied as they are (lossless and quick): trimming at keyframes, muting,
// rotating by metadata, changing the container.

import { VIDEO_FORMATS, type VideoFormatId } from "../../formats";
import { km } from "../msg";

type MB = typeof import("mediabunny");
let mb: Promise<MB> | null = null;
export const lib = () => (mb ??= import("mediabunny"));

// The sound is written with our own AAC encoder (WebAssembly), as the audio tools
// do (audioenc.ts): Safari's own one ends a re-encoded track with a packet dated
// before the one ahead of it, which the MP4 writer refuses ("Timestamps cannot be
// smaller than the largest timestamp of the previous GOP"), so every video tool
// that re-encoded the sound failed there.
let ownAac: Promise<void> | null = null;
const registerOwnAac = () => (ownAac ??= import("@mediabunny/aac-encoder").then((x) => x.registerAacEncoder()));

export type VCodec = "avc" | "hevc" | "vp9" | "av1" | "vp8";
export type QualityLevel = "very-low" | "low" | "medium" | "high" | "very-high";
export const VCODECS: Record<VCodec, { label: string; note: string }> = {
  avc: { label: "H.264", note: "Plays on everything" },
  hevc: { label: "H.265 (HEVC)", note: "Half the size of H.264; newer devices" },
  vp9: { label: "VP9", note: "Open; browsers and Android" },
  av1: { label: "AV1", note: "Smallest; newest devices" },
  vp8: { label: "VP8", note: "Older open codec" },
};
// What each container can hold, in the order to try them.
export const CODECS_FOR: Record<VideoFormatId, VCodec[]> = {
  mp4: ["avc", "hevc", "vp9", "av1"],
  mov: ["avc", "hevc", "vp9", "av1"],
  mkv: ["avc", "hevc", "vp9", "av1", "vp8"],
  webm: ["vp9", "av1", "vp8"],
  ts: ["avc", "hevc"],
};

export type VOpts = {
  format: VideoFormatId;
  codec?: VCodec | "auto";
  quality?: QualityLevel;
  bitrate?: number; // bits per second; wins over quality
  width?: number;
  height?: number;
  fit?: "fill" | "contain" | "cover";
  rotate?: 0 | 90 | 180 | 270;
  flip?: boolean; // left-right; up-down is rotate 180 + flip
  crop?: { left: number; top: number; width: number; height: number };
  fps?: number;
  keyFrameInterval?: number;
  start?: number;
  end?: number;
  // "copy": keep the original packets wherever possible (cuts land on keyframes); "exact": re-encode for frame-exact cuts.
  mode?: "copy" | "exact";
  forceTranscode?: boolean;
  audio?: { discard?: boolean; codec?: string; bitrate?: number; channels?: 1 | 2; sampleRate?: number };
  process?: (frame: VideoFrameLike, time: number) => CanvasImageSource | null | Promise<CanvasImageSource | null>;
  processedWidth?: number;
  processedHeight?: number;
};
export type VideoFrameLike = { canvas: OffscreenCanvas; width: number; height: number };

export const formatOf = (m: MB, f: VideoFormatId) =>
  f === "mp4" ? new m.Mp4OutputFormat({ fastStart: "in-memory" }) : f === "mov" ? new m.MovOutputFormat({ fastStart: "in-memory" }) : f === "webm" ? new m.WebMOutputFormat() : f === "ts" ? new m.MpegTsOutputFormat() : new m.MkvOutputFormat();

// The codec `format` gets when the picture is encoded: `codec` if this browser can encode
// it, else (auto) the first the format holds that it can, in the order the engine tries
// them; null when there's none (or no WebCodecs).
export async function encodableCodec(format: VideoFormatId, codec: VCodec | "auto" = "auto"): Promise<VCodec | null> {
  if (typeof VideoEncoder === "undefined") return null;
  const m = await lib();
  const list = codec === "auto" ? CODECS_FOR[format] : [codec];
  for (const c of list) if (CODECS_FOR[format].includes(c) && (await m.canEncodeVideo(c, { width: 1280, height: 720 }))) return c;
  return null;
}

// Whether this browser can write `format` with `codec` (or any codec it holds), and if not, why.
export async function videoWritable(format: VideoFormatId | "avi", codec: VCodec | "auto" = "auto"): Promise<true | string> {
  if (format === "avi") return km("Browsers can't write AVI. MP4 or MKV play everywhere AVI did.");
  if (typeof VideoEncoder === "undefined") return km("This browser can't encode video (no WebCodecs). Chrome, Edge, Safari 17+ and Firefox 130+ can.");
  if (await encodableCodec(format, codec)) return true;
  return codec === "auto" ? km("This browser can't encode any video codec that {format} holds.", { format: VIDEO_FORMATS[format].label }) : CODECS_FOR[format].includes(codec) ? km("This browser can't encode {codec}.", { codec: VCODECS[codec].label }) : km("This browser can't encode {codec} (and {format} can't hold it).", { codec: VCODECS[codec].label, format: VIDEO_FORMATS[format].label });
}

export async function probeVideo(file: Blob, { relativeToPicture = false } = {}) {
  const m = await lib();
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  try {
    const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack();
    // A TS clip can start at a non-zero timestamp. The soundtrack is mixed
    // against the rebased picture track, not the original absolute end time.
    const duration = relativeToPicture && v
      ? (await v.computeDuration()) - (await v.getFirstTimestamp())
      : await input.computeDuration();
    return {
      duration, hasAudio: !!a, hasVideo: !!v,
      width: v ? await v.getDisplayWidth() : 0, height: v ? await v.getDisplayHeight() : 0,
      fps: v ? (await v.computePacketStats(120)).averagePacketRate : 0,
      vcodec: v ? await v.getCodec() : null, acodec: a ? await a.getCodec() : null,
    };
  } finally { input.dispose(); }
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

// One file through the engine. Throws with a plain reason when the browser can't.
export async function convert(file: Blob, o: VOpts, progress: (p: number) => void = () => {}, signal?: AbortSignal): Promise<{ blob: Blob; note: string }> {
  const m = await lib();
  if (!o.audio?.discard) await registerOwnAac().catch(() => {});
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  const output = new m.Output({ format: formatOf(m, o.format), target: new m.BufferTarget() });
  let codec = o.codec && o.codec !== "auto" ? o.codec : undefined;
  // Some muxers can put VP8, PCM and Opus in MP4, but WebKit cannot
  // play those files. Keep AVC/HEVC packets and explicit codec choices.
  const mp4 = o.format === "mp4";
  if (mp4 && !codec) {
    const video = await input.getPrimaryVideoTrack();
    const source = await video?.getCodec();
    if (video && source !== "avc" && source !== "hevc" && await encodableCodec("mp4", "avc")) codec = "avc";
  }
  const audioCodec = o.audio?.codec ?? (mp4 ? "aac" : undefined);
  if (codec && !CODECS_FOR[o.format].includes(codec)) throw new Error(km("{format} can't hold {codec}. Pick another format or codec.", { format: VIDEO_FORMATS[o.format].label, codec: VCODECS[codec].label }));
  const q = o.quality ? new m.Quality(o.quality) : undefined;
  const process = o.process;
  const conv = await m.Conversion.init({
    input, output,
    trim: o.start !== undefined || o.end !== undefined ? { start: o.start, end: o.end } : undefined,
    copy: o.mode === "exact" ? false : {},
    video: {
      ...(o.width ? { width: even(o.width) } : {}), ...(o.height ? { height: even(o.height) } : {}), fit: o.fit ?? (o.width && o.height ? "contain" : undefined),
      ...(o.rotate ? { rotate: o.rotate } : {}), ...(o.flip ? { flip: true } : {}), ...(o.crop ? { crop: o.crop } : {}),
      ...(o.fps ? { frameRate: o.fps } : {}), ...(o.keyFrameInterval ? { keyFrameInterval: o.keyFrameInterval } : {}),
      ...(codec ? { codec } : {}), ...(o.bitrate ? { bitrate: o.bitrate } : q ? { quality: q } : {}),
      ...(o.forceTranscode || process ? { forceTranscode: true, allowTransformationMetadata: false } : {}),
      ...(process ? {
        process: async (s: import("mediabunny").VideoSample) => {
          const c = new OffscreenCanvas(s.displayWidth, s.displayHeight);
          s.draw(c.getContext("2d")!, 0, 0);
          return process({ canvas: c, width: c.width, height: c.height }, s.timestamp);
        },
        ...(o.processedWidth ? { processedWidth: even(o.processedWidth), processedHeight: even(o.processedHeight ?? o.processedWidth) } : {}),
      } : {}),
    },
    audio: o.audio?.discard ? { discard: true } : async (track) => {
      const codec = audioCodec as import("mediabunny").AudioCodec | undefined;
      let sampleRate = o.audio?.sampleRate;
      // Opus has five valid encoder input rates. WebKit accepts 44.1 kHz but
      // can flush an out-of-order final audio packet, which breaks WebM muxing.
      // Leave existing Opus/Vorbis packets alone when they can be copied.
      if (o.format === "webm" && (!codec || codec === "opus")) {
        const sourceCodec = await track.getCodec();
        if (codec === "opus" || sourceCodec !== "opus" && sourceCodec !== "vorbis") {
          const rate = sampleRate ?? await track.getSampleRate();
          if (![8000, 12000, 16000, 24000, 48000].includes(rate)) sampleRate = 48000;
        }
      }
      return {
        ...(codec ? { codec } : {}), ...(o.audio?.bitrate ? { bitrate: o.audio.bitrate } : {}),
        ...(o.audio?.channels ? { numberOfChannels: o.audio.channels } : {}), ...(sampleRate ? { sampleRate } : {}),
      };
    },
    showWarnings: false,
  });
  if (!conv.isValid) {
    input.dispose();
    const why = conv.discardedTracks.map((d) => `${d.track.type}: ${d.reason.replace(/_/g, " ")}`).join("; ");
    throw new Error(why ? km("This browser can't make that file ({why}). Try another format or codec.", { why }) : km("This browser can't make that file (no track it can write). Try another format or codec."));
  }
  const dropped = conv.discardedTracks.filter((d) => d.reason !== "discarded_by_user").map((d) => d.track.type);
  conv.onProgress = (p) => progress(p);
  const stop = () => { void conv.cancel(); };
  signal?.addEventListener("abort", stop, { once: true });
  try {
    await conv.execute();
  } catch (e) {
    if (signal?.aborted) throw new Error(km("Stopped."));
    throw e;
  } finally { signal?.removeEventListener("abort", stop); input.dispose(); }
  const buf = (output.target as InstanceType<MB["BufferTarget"]>).buffer!;
  const note = dropped.length ? km("the {tracks} couldn't be kept in {format}", { tracks: dropped.map((t) => ({ video: km("video"), audio: km("audio"), subtitle: km("subtitle") } as Record<string, string>)[t] ?? t).join(km(" and ")), format: VIDEO_FORMATS[o.format].label }) : "";
  return { blob: new Blob([buf], { type: VIDEO_FORMATS[o.format].mime }), note };
}

// Bitrate for a target file size: what's left after the sound, over the length.
export function bitrateFor(targetBytes: number, seconds: number, audioBps = 128_000) {
  return Math.max(50_000, Math.floor((targetBytes * 8 * 0.97) / Math.max(0.1, seconds) - audioBps));
}

// Encoders miss a bitrate on hard or short clips, so a target size is checked and
// tried again (up to twice) with the bitrate scaled by how far off it came out.
export async function convertToSize(file: Blob, o: VOpts, targetBytes: number, progress: (p: number) => void = () => {}, signal?: AbortSignal, fit = false) {
  let bitrate = o.bitrate ?? 1_000_000, r = await convert(file, { ...o, bitrate, mode: "exact" }, (p) => progress(p / 3), signal);
  let best = r;
  for (let k = 1; k < 3; k++) {
    const off = r.blob.size / targetBytes;
    if (off <= (fit ? 1 : 1.03) && off >= 0.75) break;
    bitrate = Math.max(20_000, Math.floor(bitrate / off * 0.97));
    r = await convert(file, { ...o, bitrate, mode: "exact" }, (p) => progress((k + p) / 3), signal);
    if (fit) {
      const n = r.blob.size, previous = best.blob.size;
      if (n <= targetBytes ? previous > targetBytes || n > previous : previous > targetBytes && n < previous) best = r;
    }
  }
  if (fit) r = best;
  progress(1);
  const off = r.blob.size / targetBytes;
  return { ...r, note: [r.note, fit && off > 1 ? km("{pct}% over the target: no attempt fit; try a lower resolution", { pct: Math.ceil((r.blob.size - targetBytes) * 100 / targetBytes) }) : off > 1.05 ? km("{pct}% over the target: this clip can't get smaller at this resolution; try a lower one", { pct: Math.round((off - 1) * 100) }) : ""].filter(Boolean).join(" · ") };
}

// Everything a file says about itself, for Video Info.
export async function inspect(file: Blob) {
  const m = await lib();
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  try {
    const fmt = await input.getFormat(), mime = await input.getMimeType(), duration = await input.computeDuration(), tags = await input.getMetadataTags();
    const v = await input.getPrimaryVideoTrack(), a = await input.getPrimaryAudioTrack();
    const vs = v ? await v.computePacketStats() : null, as = a ? await a.computePacketStats() : null;
    return {
      container: fmt.name, mime, duration, tags,
      video: v && { codec: await v.getCodec(), full: await v.getCodecParameterString(), width: await v.getDisplayWidth(), height: await v.getDisplayHeight(), coded: `${await v.getCodedWidth()} × ${await v.getCodedHeight()}`, rotation: await v.getRotation(), fps: vs!.averagePacketRate, bitrate: vs!.averageBitrate, frames: vs!.packetCount, color: await v.getColorSpace(), hdr: await v.hasHighDynamicRange() },
      audio: a && { codec: await a.getCodec(), full: await a.getCodecParameterString(), channels: await a.getNumberOfChannels(), rate: await a.getSampleRate(), bitrate: as!.averageBitrate },
      tracks: (await input.getTracks()).length,
    };
  } finally { input.dispose(); }
}

// Where a copy-mode cut really starts: the keyframe at or before `at`, in seconds (the
// picture can't start between keyframes without re-encoding). null if it can't be read.
export async function keyframeBefore(file: Blob, at: number): Promise<number | null> {
  const m = await lib();
  const input = new m.Input({ source: new m.BlobSource(file), formats: m.ALL_FORMATS });
  try {
    const v = await input.getPrimaryVideoTrack();
    if (!v) return null;
    const p = await new m.EncodedPacketSink(v).getKeyPacket(at);
    return p ? p.timestamp : null;
  } catch { return null; } finally { input.dispose(); }
}
