// Audio in any of the formats in src/lib/formats.ts, in every browser that can:
// mediabunny (MPL-2.0) writes the files; the browser's own encoders (WebCodecs)
// do the compressing where it has them, and LAME (MP3) and FLAC compiled to
// WebAssembly where it hasn't. AAC is always the WebAssembly build, so the
// bitrate asked for is the one written in every browser (Safari's own AAC
// encoder ignores it). AIFF is written here. Opus has no
// WebAssembly stand-in yet, so a browser without it is told, never handed
// another format.

import { AUDIO_FORMATS, type AudioFormatId } from "../../formats";
import { km } from "../msg";

export type AudioTags = { title?: string; artist?: string; album?: string; year?: string; track?: number; genre?: string; comment?: string; cover?: Blob };
export type AudioEncOpts = {
  bitrate?: number; // kbps, lossy formats
  bits?: 16 | 24 | 32; // WAV, AIFF, FLAC (FLAC: 16 or 24)
  sampleRate?: number; // 0/undefined keeps the original (where the format allows it)
  channels?: 1 | 2; // undefined keeps the original
  tags?: AudioTags;
};

type MB = typeof import("mediabunny");
let mb: Promise<MB> | null = null;
const lib = () => (mb ??= import("mediabunny"));

const codecOf: Record<Exclude<AudioFormatId, "aiff" | "caf" | "au">, string> = { wav: "pcm-s16", mp3: "mp3", m4a: "aac", ogg: "opus", opus: "opus", flac: "flac", webm: "opus", aac: "aac", mka: "opus" };

// Our own WebAssembly encoders, registered once, only for codecs the browser lacks.
const registered = new Set<string>();
async function ensure(m: MB, codec: string, sampleRate: number, numberOfChannels: number) {
  if (registered.has(codec) || codec.startsWith("pcm")) return true;
  // AAC always uses ours: Safari's own AAC encoder ignores the bitrate it's given.
  if (codec !== "aac" && (await m.canEncodeAudio(codec as "mp3", { sampleRate, numberOfChannels }))) return true;
  if (codec === "mp3") (await import("@mediabunny/mp3-encoder")).registerMp3Encoder();
  else if (codec === "flac") (await import("@mediabunny/flac-encoder")).registerFlacEncoder();
  else if (codec === "aac") (await import("@mediabunny/aac-encoder")).registerAacEncoder();
  else return false;
  registered.add(codec);
  return true;
}

// The sample rates a format can hold; anything else is resampled to the nearest.
const RATES: Partial<Record<AudioFormatId, number[]>> = {
  mp3: [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000],
  m4a: [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000],
  aac: [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000],
  opus: [48000], ogg: [48000], webm: [48000], mka: [48000],
};
export const rateFor = (fmt: AudioFormatId, want: number) => {
  const list = RATES[fmt];
  if (!list) return want;
  return list.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
};

// Whether this browser can write `fmt`, and if not, why.
export async function audioWritable(fmt: AudioFormatId): Promise<true | string> {
  if (fmt === "aiff" || fmt === "wav" || fmt === "caf" || fmt === "au") return true;
  if (typeof WebAssembly === "undefined" && (fmt === "mp3" || fmt === "flac" || fmt === "m4a" || fmt === "aac")) return km("This browser can't run the {format} encoder (no WebAssembly).", { format: AUDIO_FORMATS[fmt].label });
  if (fmt === "mp3" || fmt === "flac" || fmt === "m4a" || fmt === "aac") return true;
  const m = await lib();
  return (await m.canEncodeAudio("opus", { sampleRate: 48000, numberOfChannels: 2 })) ? true : km("This browser has no Opus encoder, so it can't write {format}. Chrome, Edge and Firefox can.", { format: AUDIO_FORMATS[fmt].label });
}

export async function encodeAudio(buf: AudioBuffer, fmt: AudioFormatId, o: AudioEncOpts = {}, progress?: (f: number) => void): Promise<Blob> {
  const rate = rateFor(fmt, o.sampleRate || buf.sampleRate), ch = o.channels ?? Math.min(2, buf.numberOfChannels);
  if (fmt === "aiff") return aiff(await reshape(buf, rate, ch), o.bits ?? 16);
  if (fmt === "caf" || fmt === "au") return pcmFile(await reshape(buf, rate, ch), fmt, o.bits ?? 16);
  const m = await lib();
  const codec = fmt === "wav" ? (o.bits === 24 ? "pcm-s24" : o.bits === 32 ? "pcm-f32" : "pcm-s16") : codecOf[fmt];
  if (!(await ensure(m, codec, rate, ch))) throw new Error((await audioWritable(fmt)) as string);
  const format = fmt === "wav" ? new m.WavOutputFormat() : fmt === "mp3" ? new m.Mp3OutputFormat() : fmt === "m4a" ? new m.Mp4OutputFormat({ fastStart: "in-memory" }) : fmt === "aac" ? new m.AdtsOutputFormat() : fmt === "flac" ? new m.FlacOutputFormat() : fmt === "webm" ? new m.WebMOutputFormat() : fmt === "mka" ? new m.MkvOutputFormat() : new m.OggOutputFormat();
  const output = new m.Output({ format, target: new m.BufferTarget() });
  const lossy = AUDIO_FORMATS[fmt].lossy;
  const source = new m.AudioBufferSource({
    codec: codec as "mp3",
    ...(lossy ? { bitrate: Math.max(6, Math.min(512, o.bitrate ?? 192)) * 1000 } : {}),
    transform: { sampleRate: rate, numberOfChannels: ch, ...(fmt === "flac" && o.bits === 24 ? { sampleFormat: "s32" as const } : {}) },
  });
  output.addAudioTrack(source);
  if (o.tags && fmt !== "wav") output.setMetadataTags(await tagsFor(o.tags));
  // An encoder that stops answering ends in a message, not a page that works forever.
  const stalled = <T>(p: Promise<T>) => new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => { void output.cancel().catch(() => {}); reject(new Error(km("The {format} encoder stopped responding on this recording. Try another format, such as MP3.", { format: AUDIO_FORMATS[fmt].label }))); }, STALL_MS);
    p.then(resolve, reject).finally(() => clearTimeout(t));
  });
  await output.start();
  // In slices, so a long file shows progress and the page stays responsive.
  const step = Math.max(1, Math.round(buf.sampleRate * 10));
  // The AAC encoder (FFmpeg's, in WebAssembly) can stall for good where a sound
  // starts out of digital silence; a noise floor at −120 dBFS, below what 16 bits
  // can even hold, keeps it going and can't be heard.
  const floor = codec === "aac" ? 1e-6 : 0;
  for (let at = 0; at < buf.length; at += step) {
    await stalled(source.add(slice(buf, at, Math.min(buf.length, at + step), floor)));
    progress?.(Math.min(1, (at + step) / buf.length));
  }
  await stalled(output.finalize());
  const data = (output.target as InstanceType<MB["BufferTarget"]>).buffer!;
  return new Blob([data], { type: AUDIO_FORMATS[fmt].mime });
}

async function tagsFor(t: AudioTags) {
  const year = /^\d{4}$/.test(t.year ?? "") ? new Date(Date.UTC(+t.year!, 0, 1)) : undefined;
  return {
    ...(t.title ? { title: t.title } : {}), ...(t.artist ? { artist: t.artist } : {}), ...(t.album ? { album: t.album } : {}),
    ...(year ? { date: year } : {}), ...(t.track ? { trackNumber: t.track } : {}), ...(t.genre ? { genre: t.genre } : {}), ...(t.comment ? { comment: t.comment } : {}),
    ...(t.cover ? { images: [{ data: new Uint8Array(await t.cover.arrayBuffer()), mimeType: t.cover.type || "image/jpeg", kind: "coverFront" as const }] } : {}),
  };
}

// Long enough for a 10-second slice on a slow phone; an encoder that takes longer has stopped.
const STALL_MS = 60_000;

// Samples from..to; with `floor`, plus noise that small (the same each time, so a result is repeatable).
function slice(buf: AudioBuffer, from: number, to: number, floor = 0) {
  const out = new AudioBuffer({ length: Math.max(1, to - from), numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c).slice(from, to);
    if (floor) { let x = (from * 2654435761 + c * 40503) >>> 0; for (let i = 0; i < d.length; i++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; d[i] += (x / 4294967296 - 0.5) * floor; } }
    out.copyToChannel(d, c);
  }
  return out;
}

// A buffer at `rate` with `ch` channels (stereo to mono averages; mono to stereo copies).
async function reshape(buf: AudioBuffer, rate: number, ch: number): Promise<AudioBuffer> {
  if (buf.sampleRate === rate && buf.numberOfChannels === ch) return buf;
  const ctx = new OfflineAudioContext(ch, Math.max(1, Math.ceil((buf.length * rate) / buf.sampleRate)), rate);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  return ctx.startRendering();
}

// AIFF: big-endian PCM with the sample rate as an 80-bit float.
function aiff(buf: AudioBuffer, bits: 16 | 24 | 32): Blob {
  const ch = buf.numberOfChannels, n = buf.length, bps = bits / 8, dataLen = n * ch * bps;
  const out = new Uint8Array(54 + dataLen), v = new DataView(out.buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  str(0, "FORM"); v.setUint32(4, out.length - 8); str(8, "AIFF");
  str(12, "COMM"); v.setUint32(16, 18); v.setUint16(20, ch); v.setUint32(22, n); v.setUint16(26, bits);
  // 80-bit extended: exponent and a 64-bit mantissa with the leading 1.
  const r = buf.sampleRate, e = Math.floor(Math.log2(r));
  v.setUint16(28, 16383 + e); v.setUint32(30, Math.floor((r / 2 ** e) * 2 ** 31) >>> 0); v.setUint32(34, 0);
  str(38, "SSND"); v.setUint32(42, 8 + dataLen); v.setUint32(46, 0); v.setUint32(50, 0);
  const chans = Array.from({ length: ch }, (_, c) => buf.getChannelData(c)), max = 2 ** (bits - 1) - 1;
  let p = 54;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const s = Math.round(Math.max(-1, Math.min(1, chans[c][i])) * max);
    if (bits === 16) v.setInt16(p, s); else if (bits === 24) { v.setUint8(p, (s >> 16) & 255); v.setUint8(p + 1, (s >> 8) & 255); v.setUint8(p + 2, s & 255); } else v.setInt32(p, s);
    p += bps;
  }
  return new Blob([out], { type: "audio/aiff" });
}

// CAF (Apple's Core Audio Format) and AU (Sun audio): big-endian integer PCM after a short header.
function pcmFile(buf: AudioBuffer, fmt: "caf" | "au", bits: 16 | 24 | 32): Blob {
  const ch = buf.numberOfChannels, n = buf.length, bps = bits / 8, dataLen = n * ch * bps;
  const head = fmt === "au" ? 24 : 8 + 12 + 32 + 12 + 4;
  const out = new Uint8Array(head + dataLen), v = new DataView(out.buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  if (fmt === "au") {
    str(0, ".snd"); v.setUint32(4, 24); v.setUint32(8, dataLen); v.setUint32(12, bits === 16 ? 3 : bits === 24 ? 4 : 5); v.setUint32(16, buf.sampleRate); v.setUint32(20, ch);
  } else {
    str(0, "caff"); v.setUint16(4, 1); v.setUint16(6, 0);
    str(8, "desc"); v.setBigInt64(12, BigInt(32)); v.setFloat64(20, buf.sampleRate); str(28, "lpcm"); v.setUint32(32, 0); // flags 0: big-endian integers
    v.setUint32(36, bps * ch); v.setUint32(40, 1); v.setUint32(44, ch); v.setUint32(48, bits);
    str(52, "data"); v.setBigInt64(56, BigInt(dataLen + 4)); v.setUint32(64, 0); // edit count
  }
  const chans = Array.from({ length: ch }, (_, c) => buf.getChannelData(c)), max = 2 ** (bits - 1) - 1;
  let p = head;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) {
    const s = Math.round(Math.max(-1, Math.min(1, chans[c][i])) * max);
    if (bits === 16) v.setInt16(p, s); else if (bits === 24) { v.setUint8(p, (s >> 16) & 255); v.setUint8(p + 1, (s >> 8) & 255); v.setUint8(p + 2, s & 255); } else v.setInt32(p, s);
    p += bps;
  }
  return new Blob([out], { type: fmt === "au" ? "audio/basic" : "audio/x-caf" });
}
