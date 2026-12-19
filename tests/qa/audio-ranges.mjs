// Decoded audio contracts. Run against a local AllKit build, as in audio.mjs.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundleKit } from "./lib/bundle.mjs";
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const RATE = 48000, DURATION = 3;
const pcm = Buffer.alloc(RATE * DURATION * 4);
for (let i = 0; i < RATE * DURATION; i++) {
  const t = i / RATE, f = [220, 440, 880][Math.floor(t)];
  pcm.writeInt16LE(Math.round(11000 * Math.sin(2 * Math.PI * f * t)), i * 4);
  pcm.writeInt16LE(Math.round(5500 * Math.sin(2 * Math.PI * f * t)), i * 4 + 2);
}
const wave = (data, rate) => {
  const wav = Buffer.alloc(44);
  wav.write("RIFF"); wav.writeUInt32LE(36 + data.length, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 4, 28);
  wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(data.length, 40);
  return Buffer.concat([wav, data]);
};
const fixture = wave(pcm, RATE);
const pcm441 = execFileSync("ffmpeg", ["-v", "error", "-f", "s16le", "-ar", String(RATE), "-ac", "2", "-i", "pipe:0", "-ar", "44100", "-f", "s16le", "pipe:1"], { input: pcm });
const wav441 = wave(pcm441, 44100);
const video = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=black:s=32x32:r=4:d=3", "-f", "s16le", "-ar", String(RATE), "-ac", "2", "-i", "pipe:0", "-c:v", "libvpx", "-c:a", "libopus", "-shortest", "-f", "webm", "pipe:1"], { input: pcm });
const near = (actual, expected, tolerance, name) => must(Math.abs(actual - expected) <= tolerance, name + ": expected " + expected + " ± " + tolerance + ", got " + actual);
const bytesOf = (result) => {
  const files = (result.files ?? []).filter((f) => /\.wav$/i.test(f.name));
  must(files.length === 1, result.error ?? "one WAV output expected");
  return Buffer.from(files[0].b64, "base64");
};
const decode = (result) => {
  const bytes = bytesOf(result);
  // ffprobe may exit after obtaining the stream header instead of draining a
  // large stdin buffer. Both tools get the same complete, private fixture.
  const dir = mkdtempSync(join(tmpdir(), "allkit-audio-oracle-")), file = join(dir, "output.wav");
  try {
    writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
    const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,channels,sample_rate", "-of", "json", "-i", file])).streams[0];
    const raw = execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-xerror", "-i", file, "-f", "f32le", "pipe:1"], { maxBuffer: 4 * 1024 * 1024 });
    const ch = info.channels, rate = Number(info.sample_rate), frames = raw.length / (ch * 4);
    const sample = (index, channel = 0) => raw.readFloatLE((index * ch + channel) * 4);
    must(info.codec_name === "pcm_s16le" && Number.isInteger(frames), "decodable WAV PCM expected");
    return { ch, rate, seconds: frames / rate, sample, frames };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const framesAround = ({ frames, rate }, sec, span) => {
  const a = Math.max(0, Math.round((sec - span / 2) * rate));
  return [a, Math.min(frames, a + Math.round(span * rate))];
};
const rms = (audio, sec, ch = 0, span = 0.025) => {
  const [a, b] = framesAround(audio, sec, span);
  let q = 0;
  for (let i = a; i < b; i++) q += audio.sample(i, ch) ** 2;
  return Math.sqrt(q / (b - a));
};
const hz = (audio, sec) => {
  const [a, b] = framesAround(audio, sec, 0.075);
  let crossings = 0;
  for (let i = a + 1; i < b; i++) if (audio.sample(i - 1) <= 0 && audio.sample(i) > 0) crossings++;
  return crossings * audio.rate / (b - a);
};

const cases = [
  ...[["keeps 48 kHz", "controlled.wav", "keep", 48000], ["keeps 44.1 kHz", "rate441.wav", "keep", 44100],
    ["keeps WebM audio at 48 kHz", "controlled.webm", "keep", 48000], ["honors explicit 16 kHz", "controlled.wav", "16000", 16000]].map(([label, fixtureName, rate, expected]) => [
    "audio converter " + label, "audio-converter", { rate, ch: "keep", to: "wav" }, (r) => {
      const a = decode(r); near(a.rate, expected, 0, "export sample rate"); near(hz(a, 1.5), 440, 14, "tone");
      must(a.ch === 2 && !/as decoded/.test(r.note ?? ""), "known source or explicit rate should preserve channels and need no fallback");
      return expected + " Hz · decoded stereo PCM";
    }, fixtureName,
  ]),
  ["audio converter reports decoder rate fallback", "audio-converter", { rate: "keep", ch: "keep", to: "wav" }, (r) => {
    const a = decode(r); near(hz(a, 1.5), 440, 14, "tone");
    must(a.ch === 2 && /as decoded/.test(r.note ?? ""), "expected fallback to be visible in the result");
    return a.rate + " Hz · fallback explicitly reported";
  }, "controlled.wav", true],

  ["trim decimal range preserves stereo and applies both fades", "audio-trimmer", { from: "0:01.25", to: "2.25", fin: 0.2, fout: 0.2 }, (r) => {
    const a = decode(r);
    must(a.ch === 2, "trim unexpectedly dropped a stereo channel");
    near(a.seconds, 1, 1 / a.rate, "duration"); near(hz(a, 0.4), 440, 14, "first tone"); near(hz(a, 0.8), 880, 14, "last tone");
    near(rms(a, 0.5, 1) / rms(a, 0.5), 0.5, 0.01, "stereo balance");
    for (const t of [0.05, 0.95]) near(rms(a, t) / rms(a, 0.5), 0.25, 0.04, "quarter fade gain");
    return "1 s · 440→880 Hz · both fades · stereo unchanged";
  }],
  ...[["lin", 0.25], ["exp", 0.0625], ["s", 0.5 - 0.5 * Math.cos(Math.PI / 4)], ["log", 0.5]].map(([curve, gain]) => [
    "fade curve " + curve, "audio-fade", { fin: 0.5, fout: 0.5, curve }, (r) => {
      const a = decode(r);
      near(a.seconds, 3, 1 / a.rate, "duration");
      for (const t of [0.125, 2.875]) near(rms(a, t, 0, 0.02) / rms(a, 1.5), gain, 0.022, "gain at quarter of " + curve + " envelope");
      return "both " + curve + " gain envelopes measured in the output PCM";
    },
  ]),
  ["reverse selected section then return", "reverse-audio", { from: ".5", to: "0:02.5", mode: "revpal" }, (r) => {
    const a = decode(r); near(a.seconds, 4, 1 / a.rate, "duration");
    for (const [t, f] of [[0.2, 880], [1.8, 220], [2.2, 220], [3.8, 880]]) near(hz(a, t), f, 14, "tone at " + t);
    return "four-second 880→220→220→880 Hz round trip";
  }],
  ["speed doubles selected section pitch and halves duration", "audio-speed-changer", { from: "1", to: "2", s: 2 }, (r) => {
    const a = decode(r); near(a.seconds, 0.5, 1 / a.rate, "duration"); near(hz(a, 0.25), 880, 14, "doubled pitch");
    return "one-second 440 Hz input segment → half-second 880 Hz";
  }],
  ["ringtone selected range, mono, normalized with fades", "ringtone-maker", { from: "1.5", len: 1, ch: "1", norm: true, fin: 0.2, fout: 0.2 }, (r) => {
    const a = decode(r); must(a.ch === 1, "one channel expected"); near(a.seconds, 1, 1 / a.rate, "duration");
    near(hz(a, 0.4), 440, 14, "first tone"); near(hz(a, 0.65), 880, 14, "last tone");
    let peak = 0; for (let i = 0; i < a.frames; i++) peak = Math.max(peak, Math.abs(a.sample(i)));
    near(peak, 0.891, 0.001, "normalized peak");
    for (const t of [0.05, 0.95]) near(rms(a, t) / rms(a, 0.4), 0.25, 0.04, "quarter fade gain");
    return "1 s mono · measured fades · −1 dB peak";
  }],
  ["extract a video interval and mix to mono", "extract-audio-from-video", { from: "1", to: "2", ch: "1" }, (r) => {
    const a = decode(r); must(a.ch === 1, "one channel expected");
    near(a.seconds, 1, 1 / a.rate, "duration"); near(hz(a, 0.5), 440, 14, "selected tone");
    return "extracted one second of the 440 Hz soundtrack, mixed to mono";
  }],
  ...[["ringtone-maker", { from: "1junk" }], ["audio-speed-changer", { from: "-1", to: "2" }], ["reverse-audio", { from: ".5", to: "0:1x" }], ["extract-audio-from-video", { from: "0:0:0:1", to: "2" }]].map(([slug, opts]) => [
    "reject malformed range for " + slug, slug, opts, (r) => {
      must(/Write (the start|times) like/.test(r.error ?? "") && !(r.files ?? []).some((f) => /\.wav$/i.test(f.name)), "expected a timestamp error without audio, got " + (r.error ?? (r.files ?? []).map((f) => f.name)));
      return "timestamp error before producing a WAV";
    },
  ]),
];

const server = await ensureServer();
const code = await bundleKit(), results = recorder("audio-ranges");
const only = arg("only") ? new RegExp(arg("only")) : null;
try {
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      const ctx = await browser.newContext({ bypassCSP: true });
      await ctx.route("**/__qa/harness", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Audio range QA</title>" }));
      await ctx.route("**/__qa/fx/controlled.wav", (route) => route.fulfill({ contentType: "audio/wav", body: fixture }));
      await ctx.route("**/__qa/fx/controlled.webm", (route) => route.fulfill({ contentType: "video/webm", body: video }));
      await ctx.route("**/__qa/fx/rate441.wav", (route) => route.fulfill({ contentType: "audio/wav", body: wav441 }));
      const page = await ctx.newPage(); await page.goto(base + "/__qa/harness");
      await page.addScriptTag({ content: code });
      await page.waitForFunction(() => typeof window.QA?.blobs === "function");
      for (const [name, slug, options, check, fixtureName, rejectRate] of cases) {
        if (only && !only.test(name)) continue;
        await results.test(engine, name, async () => {
          const o = { ...options, afmt: "wav" };
          const result = await page.evaluate(async ([slug, o, name, rejectRate]) => {
            const original = window.AudioContext;
            if (rejectRate) window.AudioContext = new Proxy(original, { construct(target, args, newTarget) {
              if (args[0]?.sampleRate) throw new DOMException("Sample rate unsupported by device", "NotSupportedError");
              return Reflect.construct(target, args, newTarget);
            } });
            try { return await window.QA.blobs(slug, { o, files: [name] }); }
            finally { if (rejectRate) window.AudioContext = original; }
          }, [slug, o, fixtureName ?? (slug === "extract-audio-from-video" ? "controlled.webm" : "controlled.wav"), rejectRate]);
          return { ok: true, slug, optionKeys: Object.keys(o), optionValues: o, detail: check(result) };
        });
      }
      await ctx.close();
    } finally { await browser.close(); }
  }
} finally { server?.kill(); }
process.exitCode = results.finish() ? 1 : 0;
