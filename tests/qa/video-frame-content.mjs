// Browser-native video sampling, with independent decoded RGB assertions.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { base, engines, launch, must, recorder } from "./lib/common.mjs";
import { bundleKit, moduleForNode } from "./lib/bundle.mjs";

const R = recorder("video-frame-content");
const dir = mkdtempSync(join(tmpdir(), "allkit-video-frame-"));
const ff = (...args) => execFileSync("ffmpeg", ["-nostdin", "-v", "error", ...args], { maxBuffer: 4 * 1024 * 1024 });
const colors = ["red", "green", "blue"];
const opts = { from: "0:00", len: 3, w: 480, fps: "10", speed: 1, dither: true };
const rgb = (bytes, index) => [...bytes.subarray(index, index + 3)];
const assertColors = (samples, expected) => {
  samples.forEach((p, i) => {
    const ch = colors.indexOf(expected[i]);
    must(p[ch] > (ch === 1 ? 95 : 140) && p.every((v, c) => c === ch || v < 80), `wanted ${expected[i]}, decoded RGB ${p}`);
  });
  return samples.map(p => p.join("/")).join(" → ");
};
const checkGif = (file, width, height, count, seconds, indices) => {
  const path = join(dir, "output.gif");
  writeFileSync(path, Buffer.from(file.b64, "base64"));
  const stream = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries", "stream=codec_name,width,height,duration,nb_read_frames", "-of", "json", path])).streams[0];
  must(stream.codec_name === "gif" && stream.width === width && stream.height === height && +stream.nb_read_frames === count && Math.abs(+stream.duration - seconds) < 0.011, JSON.stringify(stream));
  const px = ff("-xerror", "-i", path, "-vf", `select=${indices.map(i => `eq(n\\,${i})`).join("+")}`, "-vsync", "0", "-pix_fmt", "rgb24", "-threads", "1", "-f", "rawvideo", "pipe:1");
  must(px.length === width * height * 3 * indices.length, `decoded ${px.length} bytes`);
  return assertColors(indices.map((_, i) => rgb(px, (i * width * height + (height >> 1) * width + (width >> 1)) * 3)), colors);
};
const image = async (file, w, h, points, expected) => {
  const { data, info } = await sharp(Buffer.from(file.b64, "base64")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  must(info.width === w && info.height === h && info.channels === 3, JSON.stringify(info));
  return assertColors(points.map(([x, y]) => rgb(data, ((y * w) + x) * 3)), expected);
};

try {
  for (const ext of ["mp4", "mov"]) ff(...colors.flatMap(c => ["-f", "lavfi", "-i", `color=c=${c}:s=320x240:r=15:d=1`]), "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]", "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", join(dir, `colors.${ext}`));
  writeFileSync(join(dir, "unreadable.mov"), "Fixture is intentionally not a playable video.");
  const code = await bundleKit();
  for (const engine of engines()) {
    const browser = await launch(engine);
    try {
      for (const [view, width] of [["desktop", 1280], ["phone-width", 360]]) {
        const ctx = await browser.newContext({ viewport: { width, height: 700 } });
        try {
          await ctx.route(base + "/__qa/harness", r => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset=utf-8><title>QA</title><body></body>" }));
          await ctx.route(base + "/__qa/fx/*", r => r.fulfill({ body: readFileSync(join(dir, new URL(r.request().url()).pathname.split("/").pop())) }));
          const page = await ctx.newPage();
          await page.goto(base + "/__qa/harness");
          await page.addScriptTag({ content: code });
          const run = (name, slug, files, o, check, abortOnFrame = false) => R.test(engine, `${name} ${view}`, async () => {
            const { result, mounted, marker, pending, badMediaUrls } = await page.evaluate(async ({ slug, spec }) => {
              const selector = "[data-video-frame-source]";
              let mounted = 0, marker = null;
              const active = new Set(), create = URL.createObjectURL, revoke = URL.revokeObjectURL;
              URL.createObjectURL = function (blob) { const u = create.call(this, blob); if (blob instanceof File) active.add(u); return u; };
              URL.revokeObjectURL = function (u) { active.delete(u); return revoke.call(this, u); };
              const observer = new MutationObserver(records => {
                for (const m of records) for (const n of m.addedNodes) if (n instanceof HTMLVideoElement && n.matches(selector)) {
                  mounted++;
                  const s = getComputedStyle(n);
                  marker = s.position === "fixed" && s.opacity === "0" && s.pointerEvents === "none" && n.inert && n.tabIndex === -1 && n.getAttribute("aria-hidden") === "true";
                }
              });
              observer.observe(document.body, { childList: true });
              try {
                const result = await window.QA.blobs(slug, spec);
                return { result, mounted, marker, pending: document.querySelectorAll(selector).length, badMediaUrls: [...active].length };
              } finally { observer.disconnect(); URL.createObjectURL = create; URL.revokeObjectURL = revoke; }
            }, { slug, spec: { files, o, abortOnFrame } });
            must(!pending && !badMediaUrls, `leaked ${pending} video(s), ${badMediaUrls} input URL(s)`);
            const detail = await check(result);
            must(mounted === files.length && marker, `expected ${files.length} non-interactive sampling video(s), saw ${mounted}; hidden=${marker}`);
            return { ok: true, slug, scope: "engine-decoded-temporal-output", optionKeys: Object.keys(o), optionValues: o, detail };
          });
          await run("GIF contains visibly different beginning, middle and end for both batch files", "video-to-gif", ["colors.mp4", "colors.mov"], opts, r => {
            must(r.files?.length === 2, r.error ?? JSON.stringify(r.failed));
            return r.files.map(f => checkGif(f, 480, 360, 30, 3, [3, 13, 23])).join(" | ");
          });
          await run("GIF custom start, width, speed, 15 fps and no dither", "video-to-gif", ["colors.mp4"], { ...opts, from: "0:00.5", len: 2, w: 160, fps: "15", speed: 2, dither: false }, r => {
            must(r.files?.length === 1, r.error ?? JSON.stringify(r.failed));
            return checkGif(r.files[0], 160, 120, 30, 1, [3, 14, 27]);
          });
          await run("50-percent lossless thumbnail shows the middle source color", "video-thumbnail", ["colors.mov"], { at: "50%", w: "160", fmt: "png" }, async r => {
            must(r.files?.length === 1 && r.files[0].type === "image/png", r.error ?? JSON.stringify(r.failed));
            return image(r.files[0], 160, 120, [[80, 60]], ["green"]);
          });
          await run("3-column contact sheet tiles are distinct source times", "video-contact-sheet", ["colors.mp4"], { cols: 3, rows: 1, w: 80, time: false, head: false }, async r => {
            must(r.files?.length === 1, r.error ?? JSON.stringify(r.failed));
            return image(r.files[0], 272, 76, [[48, 38], [136, 38], [224, 38]], colors);
          });
          await run("Unreadable MOV does not leak resources or stop a valid batch file", "video-to-gif", ["unreadable.mov", "colors.mp4"], opts, r => {
            must(r.files?.length === 1 && JSON.stringify(r.failed).includes("unreadable.mov"), r.error ?? JSON.stringify(r.failed));
            return checkGif(r.files[0], 480, 360, 30, 3, [3, 13, 23]);
          });
          await run("Cancelling during frame sampling cleans up and creates no output", "video-to-gif", ["colors.mp4"], opts, r => {
            must(/abort/i.test(r.error ?? "") && !r.files?.length, r.error ?? "\u0020missing cancellation");
            return r.error;
          }, true);
        } finally { await ctx.close(); }
      }
    } finally { await browser.close(); }
  }
  await R.test("node", "Shared GIF palette preserves late colors beside transparency", async () => {
    const { encodeGif } = await moduleForNode("src/lib/kit/lib/gif.ts", "video-frame-gif");
    const w = 160, h = 120;
    const rgba = [[255, 0, 0, 255], [0, 128, 0, 255], [0, 0, 255, 255]].map(color => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = w / 2; x < w; x++) data.set(color, 4 * (y * w + x));
      return data;
    });
    const path = join(dir, "transparent.gif");
    const blob = encodeGif(Array.from({ length: 30 }, (_, i) => ({ data: rgba[i < 8 ? 0 : i < 23 ? 1 : 2], w, h, delay: 40 })));
    writeFileSync(path, Buffer.from(await blob.arrayBuffer()));
    const px = ff("-xerror", "-i", path, "-vf", "select=eq(n\\,3)+eq(n\\,14)+eq(n\\,27)", "-vsync", "0", "-pix_fmt", "rgba", "-threads", "1", "-f", "rawvideo", "pipe:1");
    must(px.length === w * h * 4 * 3, `decoded ${px.length} bytes`);
    const right = colors.map((_, i) => {
      const p = (i * w * h + 60 * w) * 4;
      must(px[p + 20 * 4 + 3] === 0 && px[p + 120 * 4 + 3] === 255, `alpha changed at frame ${i}`);
      return rgb(px, p + 120 * 4);
    });
    return `${assertColors(right, colors)}; left half clear, right half opaque`;
  });
} finally { rmSync(dir, { recursive: true, force: true }); }
process.exitCode = R.finish() ? 1 : 0;
