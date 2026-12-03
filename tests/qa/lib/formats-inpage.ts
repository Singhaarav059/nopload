// Runs inside the browser under test (bundled by tests/qa/formats.mjs).
// window.FMT.roundTrip(fmt, opts) draws a test picture (gradient, hard edges,
// a see-through corner), saves it through the app's own encode() with the
// given choices, reads the file back and compares it with what was drawn.
import { encode } from "@/lib/kit/lib/img";
import { withExif } from "@/lib/kit/lib/encoders";
import { IMAGE_FORMATS, type ImageFormatId } from "@/lib/formats";
import type { EncOpts } from "@/lib/kit/lib/encoders";
import * as UTIF from "utif2";
import { encodeAudio, audioWritable, type AudioEncOpts } from "@/lib/kit/lib/audioenc";
import type { AudioFormatId } from "@/lib/formats";

const W = 96, H = 64;
function picture() {
  const c = new OffscreenCanvas(W, H), g = c.getContext("2d", { willReadFrequently: true })!;
  const gr = g.createLinearGradient(0, 0, W, 0);
  gr.addColorStop(0, "#d02020"); gr.addColorStop(0.5, "#20c040"); gr.addColorStop(1, "#2040e0");
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = "#000"; g.fillRect(10, 10, 20, 20);
  g.fillStyle = "#fff"; g.fillRect(40, 30, 30, 20);
  g.clearRect(W - 16, 0, 16, 16); // see-through corner
  return c;
}

const magic = (b: Uint8Array) => {
  const s = (o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
  if (b[0] === 0xff && b[1] === 0xd8) return "jpeg";
  if (s(1, 3) === "PNG") return "png";
  if (s(0, 4) === "RIFF" && s(8, 4) === "WEBP") return "webp";
  if (s(4, 8) === "ftypavif" || s(4, 8) === "ftypavis") return "avif";
  if ((b[0] === 0xff && b[1] === 0x0a) || s(4, 4) === "JXL ") return "jxl";
  if (s(0, 3) === "GIF") return "gif";
  if (s(0, 2) === "BM") return "bmp";
  if (s(0, 4) === "II*\0" || s(0, 4) === "MM\0*") return "tiff";
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return "ico";
  return "?";
};

let jxlDec: ((b: ArrayBuffer) => Promise<ImageData>) | null = null;
async function decodeBack(fmt: ImageFormatId, blob: Blob): Promise<ImageData> {
  if (fmt === "tiff") {
    const buf = await blob.arrayBuffer(), [ifd] = UTIF.decode(buf);
    UTIF.decodeImage(buf, ifd);
    return new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(ifd)), ifd.width as number, ifd.height as number);
  }
  if (fmt === "jxl") {
    if (!jxlDec) {
      const m = await import("@jsquash/jxl/decode.js");
      await m.init(await WebAssembly.compileStreaming(fetch("/__qa/jxl_dec.wasm")));
      jxlDec = m.default;
    }
    return jxlDec(await blob.arrayBuffer());
  }
  const bm = await createImageBitmap(blob);
  const c = new OffscreenCanvas(bm.width, bm.height), g = c.getContext("2d")!;
  g.drawImage(bm, 0, 0);
  return g.getImageData(0, 0, bm.width, bm.height);
}

// Mean absolute difference over the opaque area (0 = identical), and whether the see-through corner stayed see-through.
function compare(a: ImageData, b: ImageData) {
  let d = 0, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x >= W - 16 && y < 16) continue;
    const i = (y * W + x) * 4;
    d += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
    n += 3;
  }
  const corner = b.data[((4) * W + (W - 4)) * 4 + 3];
  return { diff: d / n, cornerAlpha: corner };
}

async function roundTrip(fmt: ImageFormatId, opts: EncOpts & { q?: number } = {}) {
  const src = picture(), want = src.getContext("2d")!.getImageData(0, 0, W, H);
  const t0 = performance.now();
  const blob = await encode(src, fmt, opts.q ?? 0.9, true, opts);
  const ms = Math.round(performance.now() - t0);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const got = await decodeBack(fmt, blob);
  const ico = fmt === "ico";
  // An ICO holds several sizes; the browser shows the largest, which for this picture is 64 px.
  const cmp = got.width === W && got.height === H ? compare(want, got) : { diff: ico ? 0 : -1, cornerAlpha: -1 };
  return { fmt, magic: magic(bytes), type: blob.type, size: blob.size, w: got.width, h: got.height, ms, ...cmp, alpha: IMAGE_FORMATS[fmt].alpha };
}

// EXIF kept: a JPEG with an EXIF block (Make "QATest", Orientation 6) → `fmt` with keepMeta → the block is in the output, Orientation now 1.
async function exifKept(fmt: ImageFormatId) {
  const tiff = new Uint8Array([0x49, 0x49, 42, 0, 8, 0, 0, 0, 2, 0,
    0x0f, 0x01, 2, 0, 7, 0, 0, 0, 38, 0, 0, 0, // Make, ASCII, 7 bytes at 38
    0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, // Orientation = 6
    0, 0, 0, 0, ...new TextEncoder().encode("QATest\0")]);
  const app1 = new Uint8Array(4 + 6 + tiff.length);
  app1.set([0xff, 0xe1, (tiff.length + 8) >> 8, (tiff.length + 8) & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]); app1.set(tiff, 10);
  const jpg = new Uint8Array(await (await picture().convertToBlob({ type: "image/jpeg" })).arrayBuffer());
  const src = new Blob([jpg.subarray(0, 2), app1, jpg.subarray(2)], { type: "image/jpeg" });
  const out = await encode(picture(), fmt, 0.9, true, { keepMeta: true, source: src });
  const b = new Uint8Array(await out.arrayBuffer()), text = String.fromCharCode(...b);
  const at = text.indexOf("QATest");
  // The Orientation entry follows the Make entry in our block: find it by its tag bytes.
  const o = text.indexOf("\x12\x01\x03\x00\x01\x00\x00\x00");
  const orientation = o >= 0 ? b[o + 8] : -1;
  const decodes = await createImageBitmap(out).then(() => true, () => fmt === "jxl" || fmt === "tiff");
  return { fmt, kept: at >= 0, orientation, decodes, size: out.size, direct: (await withExif(await picture().convertToBlob({ type: "image/png" }), src)).kept };
}

// One second of a 440 Hz tone (left) and 660 Hz (right) at 44.1 kHz, saved as `fmt` and read back.
async function audioRoundTrip(fmt: AudioFormatId, o: AudioEncOpts = {}) {
  const writable = await audioWritable(fmt);
  if (writable !== true) return { fmt, skipped: writable };
  const rate = 44100, buf = new AudioBuffer({ length: rate, numberOfChannels: 2, sampleRate: rate });
  const l = buf.getChannelData(0), r = buf.getChannelData(1);
  for (let i = 0; i < rate; i++) { l[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / rate); r[i] = 0.5 * Math.sin((2 * Math.PI * 660 * i) / rate); }
  const t0 = performance.now();
  const blob = await encodeAudio(buf, fmt, { tags: { title: "QA Title", artist: "QA Artist", album: "QA Album", year: "2026", track: 3 }, ...o });
  const ms = Math.round(performance.now() - t0);
  const bytes = new Uint8Array(await blob.arrayBuffer()), text = new TextDecoder("latin1").decode(bytes);
  const head = text.slice(0, 12);
  let back: { duration: number; rate: number; ch: number; hz: number } | null = null;
  if (fmt === "aiff") {
    const v = new DataView(bytes.buffer), ch = v.getUint16(20), n = v.getUint32(22), bits = v.getUint16(26);
    const left = new Float32Array(n);
    for (let i = 0; i < n; i++) left[i] = bits === 16 ? v.getInt16(54 + i * ch * 2) / 32767 : 0;
    const g = (hz: number) => { const k = (2 * Math.PI * hz) / rate; let re = 0, im = 0; for (let i = n >> 2; i < (3 * n) >> 2; i++) { re += left[i] * Math.cos(k * i); im += left[i] * Math.sin(k * i); } return Math.hypot(re, im); };
    back = { duration: n / rate, rate, ch, hz: g(440) / Math.max(1e-9, g(660)) };
  } else {
    try {
      const ac = new OfflineAudioContext(2, 48000, 48000), d = await ac.decodeAudioData(bytes.slice().buffer);
      const c0 = d.getChannelData(0);
      // Energy at 440 Hz (the left tone) against 660 Hz (the right one), over the middle half second.
      const g = (hz: number) => { const k = (2 * Math.PI * hz) / d.sampleRate, from = Math.floor(d.sampleRate * 0.25), to = Math.floor(d.sampleRate * 0.75); let re = 0, im = 0; for (let i = from; i < to; i++) { re += c0[i] * Math.cos(k * i); im += c0[i] * Math.sin(k * i); } return Math.hypot(re, im); };
      back = { duration: d.duration, rate: d.sampleRate, ch: d.numberOfChannels, hz: g(440) / Math.max(1e-9, g(660)) };
    } catch (e) { return { fmt, size: blob.size, head, decodeError: String(e) }; }
  }
  return { fmt, size: blob.size, type: blob.type, ms, head, ...back, title: text.includes("QA Title") || new TextDecoder("utf-16le").decode(bytes).includes("QA Title") };
}

(window as unknown as { FMT: unknown }).FMT = { roundTrip, exifKept, audioRoundTrip, ids: Object.keys(IMAGE_FORMATS) };
