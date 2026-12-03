// Every image format in the shared table (src/lib/formats.ts) round-trips:
// saved through the app's own encode() with each per-format choice, read back,
// and compared with what was drawn. Also checks EXIF is kept when asked.
//
//   BASE_URL=http://localhost:3000 node tests/qa/formats.mjs [--browsers chromium,webkit]
//
// Runs on the site's origin (so /vendor WASM loads as on the site); pictures
// are drawn in the page, so the shared fixtures are never touched.
// Results: tests/qa/.results/formats-<browser>.json.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { base, engines, ensureServer, launch, must, recorder, root } from "./lib/common.mjs";
import { bundleEntry } from "./lib/bundle.mjs";

const require = createRequire(join(root, "package.json"));
const jxlDec = readFileSync(join(require.resolve("@jsquash/jxl/package.json"), "..", "codec", "dec", "jxl_dec.wasm"));
const server = await ensureServer();
const code = await bundleEntry("tests/qa/lib/formats-inpage.ts", "qa-formats");
const R = recorder("formats");

const LOSSLESS = new Set(["png", "bmp", "tiff", "ico"]);
// [name, format, choices, expectation]
const CASES = [
  ["jpeg default", "jpeg", {}, "lossy"],
  ["jpeg baseline", "jpeg", { progressive: false }, "lossy"],
  ["jpeg 4:4:4", "jpeg", { subsample: "444" }, "lossy"],
  ["jpeg 4:2:0", "jpeg", { subsample: "420" }, "lossy"],
  ["jpeg quality 0.3", "jpeg", { q: 0.3 }, "lossy"],
  ["png default", "png", {}, "exact"],
  ["png oxipng 6", "png", { level: 6 }, "exact"],
  ["png oxipng off", "png", { level: 0 }, "exact"],
  ["png 16 colours dithered", "png", { colors: 16, dither: true, level: 2 }, "palette"],
  ["png 8 colours flat", "png", { colors: 8, dither: false, level: 2 }, "palette"],
  ["webp default", "webp", {}, "lossy"],
  ["webp lossless", "webp", { lossless: true }, "exact"],
  ["avif default", "avif", {}, "lossy"],
  ["avif speed 10", "avif", { speed: 10 }, "lossy"],
  ["avif lossless", "avif", { lossless: true }, "near"],
  ["jxl default", "jxl", {}, "lossy"],
  ["jxl lossless", "jxl", { lossless: true }, "exact"],
  ["jxl effort 3", "jxl", { effort: 3 }, "lossy"],
  ["gif default", "gif", {}, "palette"],
  ["gif 16 colours", "gif", { colors: 16 }, "palette"],
  ["bmp", "bmp", {}, "exact"],
  ["tiff deflate", "tiff", { tiffZip: true }, "exact"],
  ["tiff uncompressed", "tiff", { tiffZip: false }, "exact"],
  ["ico", "ico", {}, "any"],
];

for (const engine of engines()) {
  const browser = await launch(engine);
  const ctx = await browser.newContext();
  await ctx.route("**/__qa/**", (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/__qa/harness") return r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset=utf-8><title>qa</title><body></body>" });
    if (u.pathname === "/__qa/jxl_dec.wasm") return r.fulfill({ contentType: "application/wasm", body: jxlDec });
    return r.fulfill({ status: 404, body: "" });
  });
  const page = await ctx.newPage();
  await page.goto(base + "/__qa/harness");
  await page.addScriptTag({ content: code });
  await page.waitForFunction(() => !!window.FMT);
  const sizes = {};
  for (const [name, fmt, opts, expect] of CASES) {
    await R.test(engine, name, async () => {
      const r = await page.evaluate(([f, o]) => window.FMT.roundTrip(f, o), [fmt, opts]);
      must(r.magic === fmt, `file is ${r.magic}, not ${fmt}`);
      must(r.w > 0 && r.h > 0, "didn't decode");
      if (expect !== "any") must(r.w === 96 && r.h === 64, `${r.w}×${r.h}`);
      const limit = { exact: 0, near: 1.5, palette: 40, lossy: 14, any: Infinity }[expect];
      must(r.diff <= limit, `differs by ${r.diff.toFixed(2)} (limit ${limit})`);
      if (r.alpha && expect !== "any") must(r.cornerAlpha <= 10, `see-through corner came back with alpha ${r.cornerAlpha}`);
      sizes[name] = r.size;
      return `${r.size} B, diff ${r.diff.toFixed(2)}, ${r.ms} ms, ${r.type}`;
    });
  }
  // The choices change the file: compare sizes the choices promise to change.
  await R.test(engine, "choices change the file", async () => {
    must(sizes["png 8 colours flat"] < sizes["png oxipng off"], "8-colour PNG isn't smaller than full colour");
    must(sizes["jpeg quality 0.3"] < sizes["jpeg default"], "quality 0.3 isn't smaller");
    must(sizes["tiff deflate"] < sizes["tiff uncompressed"], "Deflate TIFF isn't smaller");
    must(sizes["webp lossless"] !== sizes["webp default"], "lossless WebP is the same file");
    must(sizes["jpeg baseline"] !== sizes["jpeg default"], "baseline JPEG is the same file as progressive");
    must(sizes["jpeg 4:2:0"] < sizes["jpeg 4:4:4"], "4:2:0 JPEG isn't smaller than 4:4:4");
    return "ok";
  });
  for (const fmt of ["jpeg", "png", "webp"]) {
    await R.test(engine, `exif kept in ${fmt}`, async () => {
      const r = await page.evaluate((f) => window.FMT.exifKept(f), fmt);
      must(r.kept, "EXIF not in the file");
      must(r.orientation === 1, `orientation ${r.orientation}, should be 1 (picture already upright)`);
      must(r.decodes, "file with EXIF doesn't open");
      return `${r.size} B`;
    });
  }
  // Audio: every format, then the choices that change the file.
  const AUDIO = [
    ["wav", {}], ["wav 24-bit", { bits: 24 }, "wav"], ["aiff", {}], ["mp3", {}], ["mp3 64 kbps", { bitrate: 64 }, "mp3"], ["m4a", {}], ["ogg", {}], ["opus", {}],
    ["flac", {}], ["webm", {}], ["mp3 mono 22 kHz", { channels: 1, sampleRate: 22050 }, "mp3"],
    ["m4a 64 kbps", { bitrate: 64 }, "m4a"], ["m4a 320 kbps", { bitrate: 320 }, "m4a"], ["opus 32 kbps", { bitrate: 32 }, "opus"],
  ];
  const asz = {};
  const MAGIC = { wav: /^RIFF....WAVE/, aiff: /^FORM....AIFF/, mp3: /^(ID3|\xff[\xe0-\xff])/, m4a: /^....ftyp/, ogg: /^OggS/, opus: /^OggS/, flac: /^fLaC/, webm: /^\x1aE\xdf\xa3/ };
  for (const [name, o, f0] of AUDIO) {
    const fmt = f0 ?? name;
    await R.test(engine, `audio ${name}`, async () => {
      const r = await page.evaluate(([f, x]) => window.FMT.audioRoundTrip(f, x), [fmt, o]);
      if (r.skipped) return { ok: "skip", detail: r.skipped };
      must(!r.decodeError, `doesn't decode: ${r.decodeError}`);
      must(MAGIC[fmt].test(r.head), `header ${JSON.stringify(r.head)} isn't ${fmt}`);
      must(Math.abs(r.duration - 1) < 0.12, `${r.duration.toFixed(3)} s long, not 1 s`);
      // r.hz: 440 Hz energy ÷ 660 Hz energy in the left channel. Stereo keeps them apart; mono mixes both in.
      if (o.channels === 1) must(r.hz > 0.5 && r.hz < 2, `mono should hold both tones evenly (ratio ${r.hz.toFixed(2)})`);
      // Below 64 kbps Opus and AAC may blend stereo (intensity stereo): then the 440 Hz tone just has to lead.
      else if ((o.bitrate ?? 192) < 64) must(r.hz > 1, `left channel lost the 440 Hz tone (ratio ${r.hz.toFixed(2)})`);
      else must(r.hz > 20, `left channel isn't the 440 Hz tone (ratio ${r.hz.toFixed(2)})`);
      if (fmt !== "wav" && fmt !== "aiff") must(r.title, "title tag missing");
      if (o.channels === 1) must(r.ch === 1, `${r.ch} channels, asked for 1`);
      asz[name] = r.size;
      return `${r.size} B, ${r.ms} ms, ${r.ch} ch${r.title ? ", tags" : ""}`;
    });
  }
  await R.test(engine, "audio choices change the file", async () => {
    must(asz["mp3 64 kbps"] < asz["mp3"], "64 kbps MP3 isn't smaller than 192");
    must(asz["wav 24-bit"] > asz["wav"], "24-bit WAV isn't bigger than 16-bit");
    must(asz["flac"] < asz["wav"], "FLAC isn't smaller than WAV");
    must(asz["m4a 64 kbps"] < asz["m4a 320 kbps"], `AAC 64 kbps (${asz["m4a 64 kbps"]} B) isn't smaller than 320 (${asz["m4a 320 kbps"]} B)`);
    must(asz["opus 32 kbps"] < asz["opus"], "Opus 32 kbps isn't smaller than 192");
    return "ok";
  });
  await browser.close();
}
process.exitCode = R.finish() ? 1 : 0;
server?.kill();
