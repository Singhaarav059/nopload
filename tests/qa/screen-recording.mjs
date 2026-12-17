// A real recorder/UI/download against synthetic media only. No native picker,
// physical camera/microphone, operating-system audio, or permissions tested.
// Run against a local static build: node tests/qa/screen-recording.mjs --browsers chromium,webkit
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const r = recorder("screen-recording"), server = await ensureServer();
const only = arg("only") ? new RegExp(arg("only")) : null;
const routes = [["desktop mixed audio", { width: 1280, height: 900 }, true, true], ["desktop system audio only", { width: 1280, height: 900 }, true, false],
  ["phone picture only", { width: 360, height: 740 }, false, false]];
const ff = (...args) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", "-xerror", ...args], { maxBuffer: 4 * 1024 * 1024 });

function observe(file, expectedAudio) {
  const info = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-show_entries", "stream=codec_type,width,height,nb_read_frames", "-of", "json", file]));
  const video = info.streams.find((s) => s.codec_type === "video"), audio = info.streams.find((s) => s.codec_type === "audio");
  must(video?.width === 96 && video.height === 64 && Number(video.nb_read_frames) >= 7, "bad decoded video stream " + JSON.stringify(video));
  const f = ff("-i", file, "-frames:v", "1", "-pix_fmt", "rgb24", "-threads", "1", "-f", "rawvideo", "pipe:1");
  const pixel = (x, y) => [...f.subarray((y * 96 + x) * 3, (y * 96 + x) * 3 + 3)];
  const left = pixel(22, 25), right = pixel(70, 25);
  must(left[0] > 155 && left[1] < 90 && left[2] < 90 && right[2] > 155 && right[0] < 90 && right[1] < 90, "wrong synthetic picture: " + left + " vs " + right);
  must(!!audio === (expectedAudio.length > 0), expectedAudio.length ? "recording has no audio track" : "audio unexpectedly present");
  if (expectedAudio.length) {
    const pcm = ff("-i", file, "-map", "0:a:0", "-ac", "1", "-ar", "8000", "-f", "f32le", "pipe:1");
    const n = Math.min(Math.floor(pcm.length / 4), 12000);
    must(n >= 4000, "recorded audio is too short");
    const tone = (freq) => {
      let re = 0, im = 0;
      for (let i = 0; i < n; i++) {
        const x = pcm.readFloatLE(i * 4), phase = 2 * Math.PI * freq * i / 8000;
        re += x * Math.cos(phase); im += x * Math.sin(phase);
      }
      return Math.hypot(re, im) / n;
    };
    for (const freq of [420, 780]) {
      const strength = tone(freq);
      must(expectedAudio.includes(freq) ? strength > 0.012 : strength < 0.007, "unexpected " + freq + " Hz level " + strength);
    }
  }
  return video.nb_read_frames + " decoded 96×64 frames, red/blue picture; " + (expectedAudio.length ? expectedAudio.join(" + ") + " Hz audio" : "no audio stream");
}

// Replace only the source of permission results. Native MediaStreams and
// MediaRecorder do the actual recording and the app creates the download.
async function syntheticDevices(page) {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    if (!devices) return;
    const events = { display: [], microphone: [], sourceTracks: [], sounds: [] };
    window.__screenFixture = events;
    const tone = async (freq) => {
      const ctx = new AudioContext();
      const d = ctx.createMediaStreamDestination(), o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = freq; g.gain.value = 0.2;
      o.connect(g).connect(d); o.start();
      events.sounds.push(ctx);
      await ctx.resume();
      return d.stream.getAudioTracks()[0];
    };
    devices.getDisplayMedia = async (options) => {
      events.display.push(options);
      const c = document.createElement("canvas"); c.width = 96; c.height = 64;
      const g = c.getContext("2d");
      let tick = 0;
      const paint = () => {
        g.fillStyle = "#f10e0e"; g.fillRect(0, 0, 48, 64);
        g.fillStyle = "#1414e8"; g.fillRect(48, 0, 48, 64);
        g.fillStyle = "#fada33"; g.fillRect(tick++ % 94, 62, 2, 2);
      };
      paint();
      const stream = c.captureStream(12), v = stream.getVideoTracks()[0];
      const interval = setInterval(() => { if (v.readyState === "ended") return clearInterval(interval); paint(); }, 45);
      if (options.audio) stream.addTrack(await tone(420));
      events.sourceTracks.push(...stream.getTracks());
      return stream;
    };
    devices.getUserMedia = async (options) => {
      events.microphone.push(options);
      const t = await tone(780);
      events.sourceTracks.push(t);
      return new MediaStream([t]);
    };
  });
}

try {
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      for (const [label, viewport, system, mic] of routes) {
        if (only && !only.test(label)) continue;
        await r.test(engine, "screen recorder " + label, async () => {
          const context = await browser.newContext({ acceptDownloads: true, viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });
          const dir = mkdtempSync(join(tmpdir(), "screen-recording-qa-"));
          try {
            // This test needs no external sites, resources, or permissions.
            await context.route((u) => u.origin !== new URL(base).origin && !/^(blob|data):$/.test(u.protocol), (route) => route.abort());
            const page = await context.newPage();
            await syntheticDevices(page);
            await page.goto(base + "/en/screen-recorder");
            const missing = await page.evaluate(() => {
              const missingApis = [];
              if (!navigator.mediaDevices) missingApis.push("mediaDevices");
              if (!window.AudioContext) missingApis.push("AudioContext");
              if (!HTMLCanvasElement.prototype.captureStream) missingApis.push("canvas.captureStream");
              if (typeof MediaRecorder === "undefined") missingApis.push("MediaRecorder");
              else if (!["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].some((mime) => MediaRecorder.isTypeSupported(mime))) missingApis.push("a supported WebM/MP4 recording format");
              return missingApis;
            });
            const report = { viewport: viewport.width < 500 ? "phone" : "desktop", slug: "screen-recorder", optionKeys: ["quality", "sysAudio", "withMic"], optionValues: { quality: "480", sysAudio: system, withMic: mic }};
            if (missing.length && engine === "webkit") return { ...report, ok: "skip", scope: "engine-limitation", detail: "headless WebKit lacks " + missing.join(", ") };
            must(!missing.length, "headless browser lacks " + missing.join(", "));
            const app = page.locator('[data-kit-tool="screen-recorder"]'), start = app.getByRole("button", { name: "Start recording", exact: true });
            await start.waitFor();
            await page.waitForFunction(() => {
              const b = document.querySelector('[data-kit-tool="screen-recorder"] button');
              return b && Object.keys(b).some((key) => key.startsWith("__reactProps"));
            });
            await app.getByLabel("Quality").selectOption("480");
            await app.getByLabel("Tab or system audio").setChecked(system);
            await app.getByLabel("Record my microphone").setChecked(mic);
            await start.click();
            const stop = app.getByRole("button", { name: "Stop", exact: true });
            await stop.waitFor({ timeout: 15000 });
            const picture = app.locator("video").first();
            // Wait for actual live frames, then for enough content to show up
            // in the muxed file even after encoder start-up.
            await picture.evaluate((v) => new Promise((resolve, reject) => {
              const id = setTimeout(() => reject(new Error("no live frames")), 7000);
              const ready = () => { if (v.videoWidth === 96 && v.currentTime > 1.05) { clearTimeout(id); resolve(); } else requestAnimationFrame(ready); };
              ready();
            }));
            if (mic) {
              await app.getByRole("button", { name: "Pause", exact: true }).click();
              await app.getByRole("button", { name: "Resume", exact: true }).click();
              // A source ending from the browser must finalize the recording
              // even while the mixed audio track is still live.
              await page.evaluate(() => {
                const t = window.__screenFixture.sourceTracks.find((track) => track.kind === "video");
                t.stop();
                t.dispatchEvent(new Event("ended"));
              });
            } else await stop.click();
            const save = app.locator("section").getByRole("button", { name: "Download", exact: true });
            const [download] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), save.click({ timeout: 14000 })]);
            const fname = download.suggestedFilename(), ext = fname.match(/\.(webm|mp4)$/)?.[0];
            must(fname.startsWith("screen-") && ext, "bad screen recording filename " + fname);
            const file = join(dir, "recording" + ext);
            await download.saveAs(file);
            const trackState = await page.evaluate(async () => {
              const a = window.__screenFixture;
              const state = { display: a.display, mic: a.microphone.length, tracks: a.sourceTracks.map((t) => t.readyState),
                overflow: document.documentElement.scrollWidth - innerWidth };
              await Promise.all(a.sounds.map((x) => x.close()));
              return state;
            });
            must(trackState.display.length === 1 && trackState.display[0].audio === system &&
              trackState.display[0].video.height.ideal === 480 && trackState.display[0].video.frameRate.ideal === 30, "screen options not passed to the source");
            must(trackState.mic === +mic && trackState.tracks.length === 1 + Number(system) + Number(mic) &&
              trackState.tracks.every((s) => s === "ended"), "wrong audio sources or unreleased track " + JSON.stringify(trackState));
            must(trackState.overflow <= 1, "recording result overflows the viewport");
            const detail = observe(file, [...(system ? [420] : []), ...(mic ? [780] : [])]);
            return { ...report, ok: true, scope: "synthetic-recorded-output", detail: detail + "; source tracks ended" };
          } finally {
            await context.close();
            rmSync(dir, { recursive: true, force: true });
          }
        });
      }
    } finally { await browser.close(); }
  }
} finally { server?.kill(); }
process.exitCode = r.finish() ? 1 : 0;
