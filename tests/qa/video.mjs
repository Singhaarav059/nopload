// The video engine (src/lib/kit/video.ts + lib/vconv.ts) end to end in a real
// browser: every new video tool and every upgraded one runs on clips made by
// ffmpeg, and what comes back is read with ffprobe (container, codec, size,
// length, sound, frame count) and compared with what the settings asked for.
//
//   BASE_URL=http://localhost:3000 node tests/qa/video.mjs [--browsers chromium] [--only <case regex>]
//
// Clips live in a temp folder of their own (the shared fixtures are never
// touched). Results: tests/qa/.results/video-<browser>.json.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";
import { bundleKit } from "./lib/bundle.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const server = await ensureServer();
const code = await bundleKit();
const R = recorder("video");
const FX = mkdtempSync(join(tmpdir(), "qa-video-"));
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
// a.mp4: 4 s, 640×360, 30 fps, H.264 + AAC, keyframe every second. b.mov: 3 s square, no sound.
ff("-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=4", "-f", "lavfi", "-i", "sine=frequency=440:duration=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "30", "-c:a", "aac", "-shortest", join(FX, "a.mp4"));
ff("-i", join(FX, "a.mp4"), "-c", "copy", "-f", "mpegts", join(FX, "a.ts"));
ff("-f", "lavfi", "-i", "testsrc=size=480x480:rate=30:duration=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "30", join(FX, "b.mov"));
ff("-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=4", "-c:v", "libvpx-vp9", "-b:v", "500k", "-deadline", "realtime", join(FX, "c.webm"));
ff("-f", "lavfi", "-i", "testsrc2=size=320x240:rate=15:duration=2", "-f", "lavfi", "-i", "sine=frequency=440:duration=2", "-c:v", "libvpx", "-c:a", "libopus", "-shortest", join(FX, "legacy.webm"));
// Shaky: a still picture moved a few pixels at random each frame.
ff("-f", "lavfi", "-i", "testsrc2=size=800x500:rate=30:duration=2", "-vf", "crop=640:360:80+40*sin(n*1.7):70+30*cos(n*2.3)", "-c:v", "libx264", "-pix_fmt", "yuv420p", join(FX, "shaky.mp4"));
ff("-f", "lavfi", "-i", "sine=frequency=660:duration=6", "-c:a", "libmp3lame", "-b:a", "128k", join(FX, "song.mp3"));
ff("-f", "lavfi", "-i", "color=c=red:size=800x600", "-frames:v", "1", join(FX, "p1.png"));
ff("-f", "lavfi", "-i", "color=c=blue:size=600x800", "-frames:v", "1", join(FX, "p2.png"));
ff("-f", "lavfi", "-i", "color=c=black:s=640x360:r=8:d=1", "-vf", "drawbox=x=0:y=0:w=320:h=180:c=red:t=fill,drawbox=x=320:y=0:w=320:h=180:c=lime:t=fill,drawbox=x=0:y=180:w=320:h=180:c=blue:t=fill,drawbox=x=320:y=180:w=320:h=180:c=yellow:t=fill", "-c:v", "libx264", "-pix_fmt", "yuv420p", join(FX, "quadrants.mp4"));
writeFileSync(join(FX, "unreadable.mp3"), "Not an audio file");
writeFileSync(join(FX, "subs.srt"), "1\n00:00:00,500 --> 00:00:02,000\nHello there\n\n2\n00:00:02,500 --> 00:00:03,500\nSecond line\n");

const probe = (buf, name) => {
  const p = join(FX, `out-${Date.now()}-${name.replace(/[^\w.-]/g, "_")}`);
  writeFileSync(p, buf);
  try {
    const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_packets", "-show_entries", "format=format_name,duration:stream=codec_type,codec_name,width,height,nb_read_packets,avg_frame_rate", "-of", "json", p]).toString());
    const v = j.streams.find((s) => s.codec_type === "video"), a = j.streams.find((s) => s.codec_type === "audio");
    // Decode it all: a broken stream fails here even when the header reads fine.
    execFileSync("ffmpeg", ["-v", "error", "-xerror", "-i", p, "-f", "null", "-"]);
    return { fmt: j.format.format_name, dur: +(+j.format.duration).toFixed(2), v: v && { codec: v.codec_name, w: v.width, h: v.height, frames: +v.nb_read_packets }, a: a && { codec: a.codec_name } };
  } finally { rmSync(p, { force: true }); }
};
const near = (x, want, tol, what) => must(Math.abs(x - want) <= tol, `${what} ${x}, wanted ${want} ± ${tol}`);
const audibleAt = (r, at) => {
  const p = join(FX, "joined-oracle.mp4");
  writeFileSync(p, Buffer.from(r.files[0].b64, "base64"));
  try {
    const pcm = ff("-ss", String(at), "-i", p, "-t", "0.25", "-map", "0:a:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1");
    const n = pcm.length / 2;
    must(n >= 1500, "audio timeline stops early");
    let power = 0;
    for (let i = 0; i < n; i++) power += pcm.readInt16LE(i * 2) ** 2;
    return Math.sqrt(power / n);
  } finally { rmSync(p, { force: true }); }
};

const videoPixel = (r, at, x, y) => {
  const path = join(FX, "slide-oracle.mp4");
  writeFileSync(path, Buffer.from(r.files[0].b64, "base64"));
  try {
    const data = ff("-ss", String(at), "-i", path, "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "rawvideo", "pipe:1");
    const index = (y * 640 + x) * 3;
    must(data.length > index + 2, "video frame expected");
    return [...data.subarray(index, index + 3)];
  } finally { rmSync(path, { force: true }); }
};

const speedTone = (result, expectedHz) => {
  must(result.files?.length === 1, result.error ?? "Expected one video export");
  const path = join(FX, "speed-check.webm");
  writeFileSync(path, Buffer.from(result.files[0].b64, "base64"));
  try {
    const pcm = ff("-i", path, "-map", "0:a:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1");
    const seconds = pcm.length / 16000;
    near(seconds, 2, 0.3, "audio seconds at 2×");
    const n = 6400, offset = 3200;
    const amplitude = hz => {
      let sin = 0, cos = 0;
      for (let i = 0; i < n; i++) {
        const y = pcm.readInt16LE((offset + i) * 2), a = i * 2 * Math.PI * hz / 8000;
        sin += y * Math.sin(a); cos += y * Math.cos(a);
      }
      return Math.hypot(sin, cos) / n;
    };
    const expected = amplitude(expectedHz), other = amplitude(expectedHz === 440 ? 880 : 440);
    must(expected > 100 && expected > 5 * other, `wanted audible ${expectedHz} Hz, amplitudes ${expected.toFixed(0)} vs ${other.toFixed(0)}`);
    console.log(`decoded 2× ${seconds.toFixed(3)}s, tone ${expectedHz}Hz amplitude ${expected.toFixed(0)} vs ${other.toFixed(0)}`);
  } finally { rmSync(path, { force: true }); }
};

// [name, slug, files, options, check(result, probes)]
const CASES = [
  ["converter portable MP4 from WebM", "webm-to-mp4", ["legacy.webm"], {}, (r, p) => {
    must(p[0].v?.codec === "h264" && p[0].a?.codec === "aac", JSON.stringify(p[0]));
    near(p[0].dur, 2, 0.2, "length");
  }],
  ["converter portable MP4 from audio", "media-converter", ["song.mp3"], { to: "mp4" }, (r, p) => {
    must(!p[0].v && p[0].a?.codec === "aac", JSON.stringify(p[0]));
  }],
  ["speed pitch kept", "video-speed-changer", ["a.mp4"], { s: "2", fmt: "webm", pitch: true }, r => speedTone(r, 440)],
  ["speed pitch follows playback", "video-speed-changer", ["a.mp4"], { s: "2", fmt: "webm", pitch: false }, r => speedTone(r, 880)],
  ["speed pitch hidden by mute exports no audio", "video-speed-changer", ["a.mp4"], { s: "2", fmt: "webm", pitch: false, mute: true }, (_r, p) => must(p[0]?.v && !p[0].a, "expected picture only")],
  ["speed half, MP4, sound kept", "video-speed-changer", ["a.mp4"], { s: "0.5", fmt: "mp4" }, (_r, p) => { must(p[0].v?.codec === "h264" && p[0].a?.codec === "aac", JSON.stringify(p[0])); near(p[0].dur, 8, 0.2, "length"); }],
  ["speed 4×, webm in", "video-speed-changer", ["c.webm"], { s: "4", fmt: "webm" }, (_r, p) => { near(p[0].dur, 1, 0.15, "length"); must(p[0].v.frames <= 62, `frames ${p[0].v.frames}`); }],
  ["converter mp4 copy", "video-converter", ["c.webm"], { to: "mp4", vcodec: "vp9" }, (r, p) => { must(/mp4/.test(p[0].fmt), p[0].fmt); must(p[0].v.codec === "vp9", p[0].v.codec); near(p[0].dur, 4, 0.2, "length"); }],
  ["converter mp4 → h264 720p 24fps", "video-converter", ["c.webm"], { to: "mp4", vcodec: "avc", vh: "720", vfps: "24", vmode: "exact" }, (r, p) => { must(p[0].v.codec === "h264", p[0].v.codec); must(p[0].v.h === 720 && p[0].v.w === 1280, `${p[0].v.w}x${p[0].v.h}`); near(p[0].v.frames, 96, 3, "frames"); }],
  ["converter mov", "video-converter", ["a.mp4"], { to: "mov" }, (r, p) => { must(/mov/.test(p[0].fmt), p[0].fmt); must(p[0].a, "sound kept"); must(r.files[0].name.endsWith(".mov"), r.files[0].name); }],
  ["converter mkv", "video-converter", ["a.mp4"], { to: "mkv" }, (r, p) => { must(/matroska/.test(p[0].fmt), p[0].fmt); must(p[0].a, "sound kept"); }],
  ["converter webm", "video-converter", ["a.mp4"], { to: "webm" }, (r, p) => { must(/webm|matroska/.test(p[0].fmt), p[0].fmt); must(["vp9", "vp8", "av1"].includes(p[0].v.codec), p[0].v.codec); must(p[0].a?.codec === "opus" || p[0].a?.codec === "vorbis", JSON.stringify(p[0].a)); }],
  ["converter drop sound", "video-converter", ["a.mp4"], { to: "mp4", vaud: "drop" }, (r, p) => must(!p[0].a, "sound should be gone")],
  ["converter target 0.6 MB", "video-converter", ["a.mp4"], { to: "mp4", vmb: 0.6 }, (r) => near(r.files[0].size / 0.6e6, 1, 0.08, "size / target")],
  ["converter gif", "video-converter", ["a.mp4"], { to: "gif", glen: 2, gw: 320 }, (r) => must(r.files[0].name.endsWith(".gif") && r.files[0].type === "image/gif", r.files[0].name)],
  ["converter sound only", "video-converter", ["a.mp4"], { to: "mp3" }, (r, p) => must(p[0].a?.codec === "mp3" && !p[0].v, JSON.stringify(p[0]))],
  ["converter avi says why", "video-converter", ["a.mp4"], { to: "avi" }, (r) => must(/AVI/.test(r.error ?? ""), r.error ?? "no error")],
  ["converter batch of 3", "video-converter", ["a.mp4", "b.mov", "c.webm"], { to: "mkv" }, (r, p) => { must(r.files.length === 3, `files ${r.files.length}`); p.forEach((x) => must(/matroska/.test(x.fmt), x.fmt)); }],
  ["trimmer lossless", "video-trimmer", ["a.mp4"], { from: "1", to: "3", fmt: "same", vmode: "copy" }, (r, p) => { near(p[0].dur, 2, 0.2, "length"); must(p[0].v.codec === "h264", p[0].v.codec); }],
  ["trimmer exact webm", "video-trimmer", ["a.mp4"], { from: "0:01.5", to: "0:02.5", fmt: "webm", vmode: "exact" }, (r, p) => { near(p[0].dur, 1, 0.1, "length"); near(p[0].v.frames, 30, 2, "frames"); }],
  ["compressor by size", "video-compressor", ["a.mp4"], { by: "size", vmb: 0.35, fmt: "mp4" }, (r, p) => { must(r.files[0].size <= 350_000, `size ${r.files[0].size} exceeds 350000-byte cap`); near(p[0].dur, 4, 0.2, "length"); must(p[0].v.codec === "h264" && p[0].a, "decoded H.264 video with audio expected"); }],
  ["compressor size out of reach says so", "video-compressor", ["a.mp4"], { by: "size", vmb: 0.05, fmt: "mp4" }, (r) => must(/over the target/.test(r.note ?? ""), r.note)],
  ["compressor by quality webm", "video-compressor", ["a.mp4"], { by: "quality", vq: "low", fmt: "webm" }, (r, p) => must(/webm|matroska/.test(p[0].fmt), p[0].fmt)],
  ["mute copy", "mute-video", ["a.mp4"], { fmt: "same" }, (r, p) => { must(!p[0].a, "sound gone"); must(p[0].v.codec === "h264", "picture copied"); near(p[0].dur, 4, 0.2, "length"); }],
  ["rotate metadata", "rotate-video", ["a.mp4"], { r: "90", fmt: "same" }, (r, p) => must(p[0].v.w === 640, "pixels untouched (rotation set in the file)")],
  ["rotate baked", "rotate-video", ["a.mp4"], { r: "90", fmt: "mp4", bake: true }, (r, p) => must(p[0].v.w === 360 && p[0].v.h === 640, `${p[0].v.w}x${p[0].v.h}`)],
  ["joiner 2 clips", "video-joiner", ["a.mp4", "b.mov"], { vfmt: "mp4" }, (r, p) => { near(p[0].dur, 7, 0.3, "length"); must(p[0].v.w === 640 && p[0].v.h === 360, `${p[0].v.w}x${p[0].v.h}`); must(p[0].a, "sound (with silence for the silent clip)"); }],
  ["joiner keeps silence between audible clips", "video-joiner", ["a.mp4", "b.mov", "a.mp4"], { vfmt: "mp4", silence: false }, (r, p) => {
    near(p[0].dur, 11, 0.3, "length");
    must(audibleAt(r, 1) > 300, "first clip has sound");
    must(audibleAt(r, 5) < 50, "middle clip stays quiet");
    must(audibleAt(r, 8) > 300, "third clip resumes sound");
  }],
  ["joiner leaves silent clips without an audio track", "video-joiner", ["b.mov", "c.webm"], { vfmt: "mp4" }, (_r, p) => must(!p[0].a, "no audio track")],
  ["joiner mute removes clip sound", "video-joiner", ["a.mp4", "b.mov"], { vfmt: "mp4", sounds: "mute" }, (_r, p) => must(!p[0].a, "no audio track")],
  ["joiner one clip says why", "video-joiner", ["a.mp4"], {}, (r) => must(/two or more/i.test(r.error ?? ""), r.error)],
  ["splitter every 1 s", "video-splitter", ["a.mp4"], { how: "every", every: 1, vfmt: "same" }, (r, p) => { must(r.files.length === 4, `parts ${r.files.length}`); p.forEach((x) => near(x.dur, 1, 0.15, "part")); }],
  ["splitter at times exact", "video-splitter", ["a.mp4"], { how: "at", at: "0:01.5, 3", vmode: "exact", vfmt: "mkv" }, (r, p) => { must(r.files.length === 3, `parts ${r.files.length}`); near(p[0].dur, 1.5, 0.1, "part 1"); }],
  ["add audio replace", "add-audio-to-video", ["a.mp4", "song.mp3"], { mix: "replace", vfmt: "same" }, (r, p) => { must(p[0].a, "sound"); near(p[0].dur, 4, 0.25, "length"); must(p[0].v.codec === "h264", "picture copied"); }],
  ["add audio mix to silent mov", "add-audio-to-video", ["b.mov", "song.mp3"], { mix: "mix", vfmt: "mov" }, (r, p) => { must(p[0].a, "sound"); must(/mov/.test(p[0].fmt), p[0].fmt); }],
  ["add audio accepts a TS clip with no MIME type after the sound", "add-audio-to-video", ["song.mp3", "a.ts"], { vfmt: "same" }, (r, p) => {
    must(/mpegts/.test(p[0]?.fmt ?? "") && p[0]?.a?.codec === "aac" && p[0]?.v?.codec === "h264", r.error ?? JSON.stringify(p[0]));
    near(p[0].dur, 4, 0.15, "duration");
  }],
  ["add audio rejects two video files even if both contain audio", "add-audio-to-video", ["a.mp4", "a.mp4>second.mp4"], {}, (r) => {
    must(/one video and one sound/.test(r.error ?? "") && !r.files?.length, r.error ?? "second video used as the soundtrack");
  }],
  ["add audio rejects extra soundtrack files instead of discarding them", "add-audio-to-video", ["a.mp4", "song.mp3", "song.mp3"], {}, (r) => {
    must(/one video and one sound/.test(r.error ?? "") && !r.files?.length, r.error ?? "extra soundtrack silently dropped");
  }],
  ["add audio rejects a malformed offset", "add-audio-to-video", ["a.mp4", "song.mp3"], { off: "1xyz" }, (r) => must(/valid start time/.test(r.error ?? ""), r.error ?? "invalid offset was accepted")],
  ["add audio rejects an offset after the video ends", "add-audio-to-video", ["a.mp4", "song.mp3"], { off: "0:05" }, (r) => must(/before the video ends/.test(r.error ?? ""), r.error ?? "late offset was accepted")],
  ["reverse", "reverse-video", ["a.mp4"], { vfmt: "mp4" }, (r, p) => { near(p[0].dur, 4, 0.2, "length"); near(p[0].v.frames, 120, 3, "frames"); must(p[0].a, "sound reversed"); }],
  ["loop 3 times", "loop-video", ["a.mp4"], { by: "times", times: 3, vfmt: "same" }, (r, p) => { near(p[0].dur, 12, 0.4, "length"); near(p[0].v.frames, 360, 4, "frames"); must(p[0].a, "sound looped"); }],
  ["loop trims last repeat to 10 s", "loop-video", ["c.webm"], { by: "len", len: "0:10", vfmt: "same" }, (r, p) => { near(p[0].dur, 10, 0.08, "target"); must(/exported 10 s/.test(r.note), r.note); }],
  ["loop keeps the final repeat when requested", "loop-video", ["c.webm"], { by: "len", len: "0:10", ending: "whole", vfmt: "same" }, (r, p) => { near(p[0].dur, 12, 0.08, "whole repeats"); must(/copied/.test(r.note), r.note); }],
  ["loop shortens a single clip and keeps audio", "loop-video", ["a.mp4"], { by: "len", len: "2.5", vfmt: "same" }, (r, p) => { near(p[0].dur, 2.5, 0.08, "target"); must(audibleAt(r, 1.5) > 300, "original sound"); }],
  ["loop keeps sound after a fractional final repeat", "loop-video", ["a.mp4"], { by: "len", len: "6.5", vfmt: "same" }, (r, p) => { near(p[0].dur, 6.5, 0.08, "target"); must(audibleAt(r, 5.7) > 300, "sound in final repeat"); }],
  ["loop rejects unfinished times", "loop-video", ["a.mp4"], { by: "len", len: "1oops", vfmt: "same" }, (r) => must(/positive length/.test(r.error ?? ""), r.error)],
  ["loop can export a silent whole repeat", "loop-video", ["a.mp4"], { by: "times", times: 1, vsound: "drop", vfmt: "same" }, (r, p) => { must(!p[0].a, "sound removed"); near(p[0].dur, 4, 0.08, "one pass"); }],
  ["loop h264 into webm says why", "loop-video", ["a.mp4"], { vfmt: "webm" }, (r) => must(/can't hold/.test(r.error ?? ""), r.error)],
  ...[["h", [1, 0, 3, 2]], ["v", [2, 3, 0, 1]], ["both", [3, 2, 1, 0]]].map(([dir, layout]) => [`flip quadrants ${dir}`, "flip-video", ["quadrants.mp4"], { dir, vfmt: "mp4" }, (r, p) => {
    must(p[0]?.v?.w === 640 && p[0]?.v?.h === 360, "flip must not change size");
    const colours = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]];
    const coords = [[160, 90], [480, 90], [160, 270], [480, 270]];
    coords.forEach(([x, y], i) => {
      const got = videoPixel(r, 0.5, x, y), want = colours[layout[i]];
      // Browser RGB→YUV encoding and FFmpeg's RGB output can transfer a
      // bright channel below 255 (green was 214). Keep bright and dark
      // ranges disjoint so all four quadrant colours remain distinguishable.
      must(got.every((v, channel) => want[channel] === 255 ? v > 150 : v < 90), `${dir} quadrant ${i + 1}: ${got}, expected ${want}`);
    });
    return { ok: true, slug: "flip-video", optionKeys: ["dir", "vfmt"], optionValues: { dir, vfmt: "mp4" },
      detail: `decoded four quadrant colours in expected ${dir} order` };
  }]),
  ["resize 9:16 fill", "resize-video", ["a.mp4"], { to: "1080x1920", fit: "cover", vfmt: "mp4" }, (r, p) => must(p[0].v.w === 1080 && p[0].v.h === 1920, `${p[0].v.w}x${p[0].v.h}`)],
  ["resize custom", "resize-video", ["a.mp4", "b.mov"], { to: "320x240", vfmt: "webm" }, (r, p) => { must(r.files.length === 2, "two files"); p.forEach((x) => must(x.v.w === 320 && x.v.h === 240, `${x.v.w}x${x.v.h}`)); }],
  ["resize bad size says why", "resize-video", ["a.mp4"], { to: "big" }, (r) => must(/1600x900/.test(r.error ?? ""), r.error)],
  ["stabilize", "stabilize-video", ["shaky.mp4"], { vfmt: "mp4" }, (r, p) => { must(p[0].v.w === 640, `${p[0].v.w}`); near(p[0].v.frames, 60, 2, "frames"); }],
  ["subtitles from srt", "burn-subtitles", ["a.mp4", "subs.srt"], { vfmt: "same" }, (r, p) => { must(/2 subtitles/.test(r.note ?? ""), r.note); near(p[0].dur, 4, 0.2, "length"); must(p[0].a, "sound kept"); }],
  ["subtitles typed", "burn-subtitles", ["a.mp4"], { subs: "00:00:01,000 --> 00:00:02,000\nTyped", vfmt: "webm" }, (r, p) => { must(/\b1 subtitle burned in\b/.test(r.note ?? ""), r.note); near(p[0].dur, 4, 0.2, "length"); must(p[0].a, "sound kept"); }],
  ["subtitles none says why", "burn-subtitles", ["a.mp4"], { subs: "" }, (r) => must(/No subtitles/.test(r.error ?? ""), r.error)],
  ["images to video + music", "images-to-video", ["p1.png", "p2.png", "song.mp3"], { each: 1.5, fade: 0.5, size: "640x360", fps: "30", vfmt: "mp4" }, (r, p) => { near(p[0].dur, 3, 0.15, "length"); must(p[0].v.w === 640 && p[0].v.h === 360, `${p[0].v.w}x${p[0].v.h}`); near(p[0].v.frames, 90, 1, "frames"); must(p[0].a, "music"); }],
  ["slideshow fades picture and letterbox together", "images-to-video", ["p1.png", "p2.png"], { each: 1.5, fade: 0.5, size: "640x360", fps: "30", fit: "contain", bg: "#000000", vfmt: "mp4" }, (r) => {
    const before = videoPixel(r, 1.2, 120, 180)[0], midway = videoPixel(r, 1.75, 120, 180)[0], after = videoPixel(r, 2.1, 120, 180)[0];
    must(before > 220 && midway > 80 && midway < 180 && after < 20, `letterbox red channel ${before} → ${midway} → ${after}`);
  }],
  ["slideshow reports unreadable music by name", "images-to-video", ["p1.png", "unreadable.mp3"], { each: 0.2, size: "320x180", fps: "15", vfmt: "mp4" }, (r) => {
    must(r.error?.includes("unreadable.mp3") && /audio/.test(r.error) && !r.files?.length, r.error ?? "music dropped without warning");
  }],
  ["slideshow music covers the exported frames with custom fps", "images-to-video", ["p1.png", "p2.png", "song.mp3"], { each: 0.2, fade: 0, size: "320x180", fps: "1", vfmt: "mp4" }, (r, p) => {
    near(p[0].dur, 2, 0.08, "duration from rendered frames");
    must(p[0].v.frames === 2 && audibleAt(r, 1.5) > 300, "music should cover second frame");
  }],
  ["crop 9:16", "video-crop", ["a.mp4"], { ar: "9:16", fmt: "same" }, (r, p) => { near(p[0].v.w / p[0].v.h, 9 / 16, 0.01, "shape"); must(p[0].v.h >= 356, `${p[0].v.w}x${p[0].v.h}`); must(r.note.includes(`${p[0].v.w}×${p[0].v.h}`), `note ${r.note}`); must(p[0].a, "sound kept"); }],
  ["crop custom webm", "video-crop", ["a.mp4"], { ar: "custom", x: 10, y: 10, cw: 50, ch: 50, fmt: "webm" }, (r, p) => must(p[0].v.w === 320 && p[0].v.h === 180, `${p[0].v.w}x${p[0].v.h}`)],
  ["add text for a while", "add-text-to-video", ["a.mp4"], { t: "Hello", from: "1", until: "2", fmt: "mkv" }, (r, p) => { must(/matroska/.test(p[0].fmt), p[0].fmt); must(p[0].a, "sound kept"); near(p[0].dur, 4, 0.2, "length"); }],
  ["info reads codecs and sound", "video-info", ["a.mp4"], {}, (r) => { const g = (k) => (r.stats ?? []).find(([x]) => x === k)?.[1]; must(/H\.264/.test(g("Video codec")), g("Video codec")); must(/^30 fps/.test(g("Frame rate")), g("Frame rate")); must(g("Sample rate") === "44100 Hz", g("Sample rate")); must(g("Frames") === 120, g("Frames")); }],
  ["info on webm", "video-info", ["c.webm"], {}, (r) => { const g = (k) => (r.stats ?? []).find(([x]) => x === k)?.[1]; must(/VP9/.test(g("Video codec")), g("Video codec")); must(g("Sound") === "None", g("Sound")); }],
  ["video to mp3", "video-to-mp3", ["a.mp4"], {}, (r, p) => must(p[0].a?.codec === "mp3", JSON.stringify(p[0]))],
];

for (const engine of engines()) {
  const browser = await launch(engine);
  const ctx = await browser.newContext({ bypassCSP: true });
  await ctx.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/__qa/harness") return r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset=utf-8><title>qa</title><body></body>" });
    if (u.pathname.startsWith("/__qa/fx/")) { const p = join(FX, decodeURIComponent(u.pathname.slice(9))); return existsSync(p) ? r.fulfill({ body: readFileSync(p) }) : r.fulfill({ status: 404, body: "missing" }); }
    return r.continue();
  });
  const page = await ctx.newPage();
  await page.goto(base + "/__qa/harness");
  await page.addScriptTag({ content: code });
  await page.waitForFunction(() => !!window.QA);
  for (const [name, slug, files, o, check] of CASES) {
    if (only && !only.test(name)) continue;
    await R.test(engine, name, async () => {
      const r = await page.evaluate(([s, spec]) => window.QA.blobs(s, spec), [slug, { files, o }]);
      if (r.stats) { check(r, []); return r.stats.slice(5, 9).map(([k, v]) => `${k}: ${v}`).join(" · "); }
      const probes = (r.files ?? []).filter((f) => !/gif$/.test(f.type)).map((f) => probe(Buffer.from(f.b64, "base64"), f.name));
      if (process.env.QA_DEBUG) console.log(name, r.error ?? r.note, (r.files ?? []).map((f) => f.size));
      const semantic = check(r, probes);
      if (semantic?.slug) return semantic;
      return r.error ? `says: ${r.error.slice(0, 90)}` : `${r.files.length} file(s) · ${probes.map((x) => `${x.fmt.split(",")[0]} ${x.v ? `${x.v.codec} ${x.v.w}x${x.v.h} ${x.v.frames}f` : ""}${x.a ? ` +${x.a.codec}` : ""} ${x.dur}s`).join(" | ")} · ${r.ms} ms`;
    });
  }
  const pitchUiName = "ui speed pitch phone native download";
  if (engine === "chromium" && (!only || only.test(pitchUiName))) await R.test(engine, pitchUiName, async () => {
    const cx = await browser.newContext({ viewport: { width: 390, height: 850 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const pg = await cx.newPage();
    try {
      const slug = "video-speed-changer";
      await pg.goto(`${base}/en/${slug}`, { waitUntil: "commit" });
      const app = pg.locator(`[data-kit-tool="${slug}"]`);
      await pg.waitForFunction(() => {
        const field = document.querySelector('[data-kit-tool="video-speed-changer"] [data-tray] input[type=file]');
        return field && Object.keys(field).some(k => k.startsWith("__reactProps") && field[k]?.onChange);
      }, null, { timeout: 30000 });
      const handle = app.locator(".kw-panel .tk-grab").first();
      if (await handle.isVisible() && await handle.getAttribute("aria-expanded") === "false") await handle.click();
      const pitch = app.getByRole("checkbox", { name: "Preserve audio pitch", exact: true });
      const mute = app.getByRole("checkbox", { name: "Drop the sound", exact: true });
      await pitch.waitFor();
      must(await pitch.isChecked(), "keep pitch must be on by default");
      await mute.check();
      await pitch.waitFor({ state: "detached" });
      await mute.uncheck();
      await pitch.waitFor();
      must(await pitch.isChecked(), "unmuting must retain the selected pitch setting");
      await pitch.uncheck();
      await app.locator("#opt-s").selectOption("2");
      await app.locator("#opt-fmt").selectOption("webm");
      await app.locator("[data-tray] input[type=file]").first().setInputFiles(join(FX, "a.mp4"));
      await app.locator("[data-kit-run]").click();
      if (await handle.isVisible() && await handle.getAttribute("aria-expanded") === "true") await handle.click();
      const download = app.locator("section.kw-out").getByRole("button", { name: "Download", exact: true });
      await download.waitFor({ timeout: 45000 });
      const [event] = await Promise.all([pg.waitForEvent("download", { timeout: 15000 }), download.click()]);
      must(event.suggestedFilename() === "a-2x.webm", event.suggestedFilename());
      const bytes = readFileSync(await event.path()), result = probe(bytes, event.suggestedFilename());
      must(result.v?.w === 640 && result.v?.h === 360 && result.v?.frames > 1 && result.a?.codec === "opus", JSON.stringify(result));
      speedTone({ files: [{ b64: bytes.toString("base64") }] }, 880);
      return { ok: true, slug, scope: "mounted-decoded-output", optionKeys: ["s", "pitch", "mute", "fmt"], optionValues: { s: "2", pitch: false, mute: false, fmt: "webm" }, detail: "Mute hides pitch; native WebM contains 880 Hz audio at 2×" };
    } finally { await cx.close(); }
  });
  // Through the real page, at desktop and phone width: two clips in, MKV out, the ZIP holds both.
  for (const [label, vp] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 360, height: 700 }]]) {
    if (only && !only.test(`ui ${label}`)) continue;
    await R.test(engine, `ui converter batch ${label}`, async () => {
      const c2 = await browser.newContext({ viewport: vp });
      const pg = await c2.newPage();
      try {
        await pg.goto(`${base}/en/video-converter`, { waitUntil: "load" });
        await pg.waitForSelector('[data-kit-tool="video-converter"]', { timeout: 30000 });
        await pg.getByLabel("Convert to").selectOption("mkv");
        await pg.locator("[data-tray] input[type=file]").first().setInputFiles([
          { name: "a.mp4", mimeType: "video/mp4", buffer: readFileSync(join(FX, "a.mp4")) },
          { name: "b.mov", mimeType: "video/quicktime", buffer: readFileSync(join(FX, "b.mov")) },
        ]);
        await pg.locator("[data-kit-run]").click();
        await pg.waitForSelector("[data-result-gallery]", { timeout: 120000 });
        const names = await pg.locator("[data-gallery-item]").evaluateAll((els) => els.map((e) => e.getAttribute("data-gallery-item")));
        must(names.join() === "a.mkv,b.mkv", `gallery ${names.join(", ")}`);
        await pg.evaluate(() => { window.__saves = []; HTMLAnchorElement.prototype.click = function () { window.__saves.push(fetch(this.href).then((r) => r.blob()).then((blob) => ({ name: this.download, size: blob.size }))); }; });
        await pg.locator("[data-gallery-zip]").click();
        await pg.waitForFunction(() => window.__saves.length > 0, null, { timeout: 30000 });
        const z = (await pg.evaluate(() => Promise.all(window.__saves))).pop();
        must(/\.zip$/.test(z.name) && z.size > 100000, `saved ${z.name} ${z.size}`);
        const wide = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        must(wide <= 0, `page scrolls sideways by ${wide}px`);
        return `${names.join(", ")} · ${z.name} ${Math.round(z.size / 1024)} KB`;
      } finally { await c2.close(); }
    });
  }
  await browser.close();
}
rmSync(FX, { recursive: true, force: true });
process.exitCode = R.finish() ? 1 : 0;
server?.kill();
