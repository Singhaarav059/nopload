// Audio tools end to end in a real browser, checked by ffmpeg: loudness targets
// land where asked (ffmpeg's EBU R128 meter as the referee), Audio Info agrees
// with it, true peak stays under the ceiling, song details are written, the
// converter's tidy options work, and one-file tools take a batch.
//
//   BASE_URL=http://localhost:3000 node tests/qa/audio.mjs [--browsers chromium] [--only <case regex>]
//
// Sounds are made by ffmpeg in a temp folder of their own. Results:
// tests/qa/.results/audio-<browser>.json.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";
import { bundleKit } from "./lib/bundle.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const server = await ensureServer();
const code = await bundleKit();
const R = recorder("audio");
const FX = mkdtempSync(join(tmpdir(), "qa-audio-"));
const ff = (...a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a]);
// Pink noise at about −30 LUFS with a loud click (sample peak near full scale), music-like tone, speech-like bursts with silence.
ff("-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.05:duration=8:sample_rate=48000", "-ac", "2", join(FX, "quiet.wav"));
ff("-f", "lavfi", "-i", "sine=frequency=440:duration=0.2:sample_rate=44100", join(FX, "short.wav"));
ff("-f", "lavfi", "-i", "sine=frequency=440:duration=6:sample_rate=44100", "-af", "volume=0.9", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "192k", join(FX, "tone.mp3"));
ff("-f", "lavfi", "-i", "anoisesrc=color=white:amplitude=0.4:duration=6:sample_rate=48000", "-af", "volume='if(lt(mod(t,2),1),1,0)':eval=frame", join(FX, "bursts.wav"));
// Quiet noise with a near-full-scale click every second: a loudness target pushes the clicks over the ceiling.
ff("-f", "lavfi", "-i", "anoisesrc=color=pink:amplitude=0.03:duration=6:sample_rate=48000", "-af", "aeval='val(0)+if(lt(mod(t\\,1)\\,0.002)\\,0.95*sin(2*PI*3000*t)\\,0)'", "-ac", "2", join(FX, "spiky.wav"));
ff("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-f", "lavfi", "-i", "sine=frequency=300:duration=3:sample_rate=48000", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-filter_complex", "[0]atrim=0:1[a];[1]aformat=channel_layouts=stereo[b];[2]atrim=0:1.5[c];[a][b][c]concat=n=3:v=0:a=1", join(FX, "padded.wav"));

const ebur = (p) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", p, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8" });
  const t = r.stderr.slice(r.stderr.lastIndexOf("Summary:"));
  // A result that isn't sound (a report, a picture) has no loudness: NaN, not a crash.
  return { I: +(t.match(/I:\s+(-?[\d.]+|-inf) LUFS/)?.[1] ?? NaN), LRA: +(t.match(/LRA:\s+(-?[\d.]+) LU/)?.[1] ?? NaN), TP: +(t.match(/Peak:\s+(-?[\d.]+|-inf) dBFS/)?.[1] ?? NaN) };
};
const probe = (buf, name) => {
  const p = join(FX, `out-${Date.now()}-${name.replace(/[^\w.-]/g, "_")}`);
  writeFileSync(p, buf);
  try {
    const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=format_name,duration:format_tags:stream=codec_name,channels,sample_rate", "-of", "json", p]).toString());
    return { fmt: j.format.format_name, dur: +(+j.format.duration).toFixed(2), codec: j.streams[0]?.codec_name, ch: j.streams[0]?.channels, rate: +j.streams[0]?.sample_rate, tags: Object.fromEntries(Object.entries(j.format.tags ?? {}).map(([k, v]) => [k.toLowerCase(), v])), loud: ebur(p) };
  } finally { rmSync(p, { force: true }); }
};
const near = (x, want, tol, what) => must(Math.abs(x - want) <= tol, `${what} ${x}, wanted ${want} ± ${tol}`);
const stat = (r, k) => (r.stats ?? []).find(([a]) => a === k)?.[1];
const ref = ebur(join(FX, "quiet.wav"));

if (!only || ["joiner curve linear midpoint","joiner curve power midpoint","joiner curve power prevents clipping","joiner mounted crossfade curve and WAV"].some(name=>only.test(name))) {
  for (const [name, frequency, volume] of [["curve-a",440,3],["curve-b",880,3],["curve-loud",440,7.6]]) ff("-f","lavfi","-i",`sine=frequency=${frequency}:duration=2:sample_rate=48000`,"-af",`volume=${volume}`,join(FX,`${name}.wav`));
}
const curvePCM = (r, p) => {
  near(p[0].dur, 3, 0.01, "2+2-1 second overlap");
  const path = join(FX,"curve-output.wav");
  writeFileSync(path,Buffer.from(r.files[0].b64,"base64"));
  const data = ff("-i",path,"-ac","1","-ar","8000","-f","f32le","pipe:1");
  const rmsAt = at => {
    let sum = 0;
    for(let i=0;i<400;i++){const v=data.readFloatLE((Math.round(at*8000)-200+i)*4);sum+=v*v;}
    return Math.sqrt(sum/400);
  };
  let peak=0;for(let i=0;i<data.length;i+=4)peak=Math.max(peak,Math.abs(data.readFloatLE(i)));
  return { relation:rmsAt(1.5)/rmsAt(0.5), outside:rmsAt(0.5), peak };
};
const CASES = [
  ["joiner curve power midpoint", "audio-joiner", ["curve-a.wav","curve-b.wav"], { transition:"crossfade", xf:1, curve:"power", afmt:"wav" }, (r,p)=>{
    const d=curvePCM(r,p);near(d.relation,1,0.015,"equal-power mid / solo RMS");console.log(d);
  }],
  ["joiner curve power prevents clipping", "audio-joiner", ["curve-loud.wav","curve-loud.wav"], { transition:"crossfade", xf:1, curve:"power", afmt:"wav" }, (r,p)=>{
    const d=curvePCM(r,p);must(d.peak>0.98&&d.peak<1,`peak ${d.peak}`);must(/prevent clipping/.test(r.note??""),r.note);console.log(d);
  }],
  ["joiner curve linear midpoint", "audio-joiner", ["curve-a.wav","curve-b.wav"], { transition:"crossfade", xf:1, afmt:"wav" }, (r,p)=>{
    const d=curvePCM(r,p);near(d.relation,Math.SQRT1_2,0.015,"linear mid / solo RMS");console.log(d);
  }],

  ["joiner short clip only limits its own crossfade", "audio-joiner", ["short.wav", "tone.mp3", "bursts.wav"], { transition: "crossfade", xf: 1, gap: 2, afmt: "wav" }, (r, p) => {
    near(p[0].dur, 11.1, 0.06, "one 0.1-second and one 1-second overlap");
    must(/shortened/.test(r.note ?? ""), r.note);
  }],
  ["joiner explicit silence takes priority over hidden crossfade", "audio-joiner", ["short.wav", "tone.mp3", "bursts.wav"], { transition: "gap", xf: 1, gap: 2, afmt: "wav" }, (_r, p) => {
    near(p[0].dur, 16.2, 0.06, "two full silence gaps");
  }],
  ["joiner direct mode uses neither inactive duration", "audio-joiner", ["short.wav", "tone.mp3", "bursts.wav"], { transition: "cut", xf: 1, gap: 2, afmt: "wav" }, (_r, p) => {
    near(p[0].dur, 12.2, 0.06, "three complete clips");
  }],
  ["joiner identifies an unreadable input", "audio-joiner", ["notsound.mp3", "tone.mp3"], { afmt: "wav" }, (r) => {
    must(r.error?.includes("notsound.mp3"), r.error ?? "input silently skipped");
  }],
  ["info agrees with ffmpeg", "audio-info", ["quiet.wav"], {}, (r) => { near(parseFloat(stat(r, "Integrated loudness")), ref.I, 0.3, "integrated"); near(parseFloat(stat(r, "Loudness range (LRA)")), ref.LRA, 1, "LRA"); }],
  ["info true peak agrees with ffmpeg", "audio-info", ["spiky.wav"], {}, (r) => near(parseFloat(stat(r, "True peak")), ebur(join(FX, "spiky.wav")).TP, 0.3, "true peak")],
  ["info on silence-padded tone", "audio-info", ["padded.wav"], {}, (r) => must(/LUFS/.test(stat(r, "Integrated loudness")), stat(r, "Integrated loudness"))],
  ["volume to −14 LUFS", "change-audio-volume", ["quiet.wav"], { mode: "lufs", preset: "spotify", afmt: "wav" }, (r, p) => { near(p[0].loud.I, -14, 0.5, "integrated"); must(p[0].loud.TP <= -0.7, `true peak ${p[0].loud.TP}`); must(/→ -1[34](\.\d)? LUFS/.test(r.note ?? ""), r.note); }],
  ["volume to −23 LUFS (EBU)", "change-audio-volume", ["tone.mp3"], { mode: "lufs", preset: "ebu", afmt: "flac" }, (r, p) => { near(p[0].loud.I, -23, 0.5, "integrated"); must(p[0].codec === "flac", p[0].codec); }],
  ["volume to −14 with limiter", "change-audio-volume", ["spiky.wav"], { mode: "lufs", preset: "spotify", tp: -1, afmt: "wav" }, (r, p) => { must(p[0].loud.TP <= -0.7, `true peak ${p[0].loud.TP}`); must(/limiter/.test(r.note ?? ""), r.note); near(p[0].loud.I, -14, 0.6, "integrated after make-up gain"); }],
  ["volume target out of reach says so", "change-audio-volume", ["spiky.wav"], { mode: "lufs", preset: "-5", tp: -6, afmt: "wav" }, (r, p) => { must(p[0].loud.TP <= -5.6, `true peak ${p[0].loud.TP}`); must(/can't be reached|→ -5(\.\d)? LUFS/.test(r.note ?? ""), r.note); }],
  ["volume peak mode kept", "change-audio-volume", ["quiet.wav"], { mode: "normalize", target: -3, afmt: "wav" }, (r) => must(/→ -3(\.0)? dBFS/.test(r.note ?? ""), r.note)],
  ["volume batch of 3", "change-audio-volume", ["quiet.wav", "tone.mp3", "bursts.wav"], { mode: "lufs", preset: "apple", afmt: "flac" }, (r, p) => { must(r.files.length === 3, `files ${r.files.length}`); p.forEach((x, i) => near(x.loud.I, -16, 0.7, `integrated ${r.files[i].name}`)); }],
  ["converter tidy: trim ends + fades + −16", "audio-converter", ["padded.wav"], { to: "wav", trimEnds: true, fin: 0.5, fout: 0.5, norm: "apple" }, (r, p) => { near(p[0].dur, 3.1, 0.15, "length after cutting silent ends"); near(p[0].loud.I, -16, 0.6, "integrated"); }],
  ["tags on trimmer mp3", "audio-trimmer", ["tone.mp3"], { from: "1", to: "3", afmt: "mp3", t_title: "Café ☕", t_artist: "AllKit QA" }, (r, p) => { must(p[0].tags.title === "Café ☕" && p[0].tags.artist === "AllKit QA", JSON.stringify(p[0].tags)); near(p[0].dur, 2, 0.1, "length"); }],
  ["tags on ringtone m4a", "ringtone-maker", ["tone.mp3"], { len: 4, afmt: "m4a", t_title: "Ring" }, (r, p) => { must(p[0].tags.title === "Ring", JSON.stringify(p[0].tags)); must(r.files?.[0]?.name.endsWith(".m4r") ?? false, r.files?.[0]?.name); }],
  ["fade batch keeps names apart", "audio-fade", ["tone.mp3", "tone.mp3"], { afmt: "wav" }, (r) => { must(r.files.length === 2, `files ${r.files.length}`); must(r.files[0].name !== r.files[1].name, r.files.map((f) => f.name).join(", ")); }],
  ["batch: one bad file named, rest done", "audio-trimmer", ["tone.mp3", "notsound.mp3", "quiet.wav"], { from: "0", to: "2", afmt: "wav" }, (r) => { must(r.files.length === 2, `files ${r.files.length}`); must((r.failed ?? []).some((f) => f.name === "notsound.mp3"), JSON.stringify(r.failed)); }],
];
const channelFrequencies = [211, 307, 419, 53, 661, 787];
ff("-f", "lavfi", "-i", `aevalsrc=${channelFrequencies.map((hz) => `0.25*sin(2*PI*${hz}*t)`).join("|")}:s=48000:d=1:c=5.1`, join(FX, "six.wav"));

ff("-f", "lavfi", "-i", "color=c=black:s=160x96:r=15:d=1", "-i", join(FX, "six.wav"), "-c:v", "libvpx-vp9", "-c:a", "libopus", "-mapping_family", "1", "-shortest", join(FX, "six.webm"));

const audioFrequency = (result) => {
  const path = join(FX, "channel-oracle.wav");
  writeFileSync(path, Buffer.from(result.files[0].b64, "base64"));
  try {
    const raw = ff("-i", path, "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1");
    const n = raw.length / 2;
    const power = (f) => {
      let re = 0, im = 0;
      for (let i = 0; i < n; i++) { const value = raw.readInt16LE(i * 2); re += value * Math.cos(2 * Math.PI * f * i / 8000); im += value * Math.sin(2 * Math.PI * f * i / 8000); }
      return Math.hypot(re, im) / n;
    };
    return channelFrequencies.map(power);
  } finally { rmSync(path, { force: true }); }
};
CASES.push(
  ["channels selects only channel five", "stereo-to-mono", ["six.wav"], { op: "channel", channelNumber: 5, afmt: "wav" }, (r, p) => {
    must(p[0].ch === 1 && /Channel 5 of 6/.test(r.note), r.note);
    const power = audioFrequency(r);
    must(power[4] > 1000 && power.every((strength, i) => i === 4 || strength < power[4] * 0.02), JSON.stringify(power));
  }],
  ["channels extracts one numbered channel from video", "extract-audio-from-video", ["six.webm"], { ch: "channel", channelNumber: 3, afmt: "wav" }, (r, p) => {
    must(p[0]?.ch === 1 && /Channel 3 of 6/.test(r.note ?? ""), r.error ?? r.note);
    const power = audioFrequency(r);
    must(power[2] > 1000 && power.every((strength, i) => i === 2 || strength < power[2] * 0.03), JSON.stringify(power));
  }],
  ["channels mixes all six instead of dropping the surround channels", "stereo-to-mono", ["six.wav"], { op: "mono", afmt: "wav" }, (r, p) => {
    must(p[0].ch === 1, "expected mono");
    const power = audioFrequency(r);
    must(power.every((strength) => strength > 200), JSON.stringify(power));
  }],
  ["channels rejects a channel that does not exist", "stereo-to-mono", ["six.wav"], { op: "channel", channelNumber: 8, afmt: "wav" }, (r) => must(/1 to 6/.test(r.error ?? ""), r.error)],
  ["channels leaves the normal stereo swap available", "stereo-to-mono", ["tone.mp3"], { op: "swap", afmt: "wav" }, (_r, p) => must(p[0].ch === 2, "expected two channels")],
);
writeFileSync(join(FX, "notsound.mp3"), "this is not sound");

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
      if (process.env.QA_DEBUG) console.log(name, r.error ?? r.note, r.stats ?? "");
      // Only the sound files: some results lead with a waveform picture.
      const p = (r.files ?? []).filter((f) => !/^image\//.test(f.type)).map((f) => probe(Buffer.from(f.b64, "base64"), f.name));
      check(r, p);
      return r.error ? `says: ${r.error.slice(0, 90)}` : r.stats ? `${stat(r, "Integrated loudness")} (ffmpeg ${ref.I}) · LRA ${stat(r, "Loudness range (LRA)")}` : `${r.files.length} file(s) · ${p.map((x) => `${x.codec} ${x.dur}s ${x.loud.I} LUFS TP ${x.loud.TP}`).join(" | ")}`;
    });
  }
  // The waveform through the real page, mouse at desktop and touch-sized at phone width.
  for (const [label, vp] of [["desktop", { width: 1280, height: 900 }], ["phone", { width: 360, height: 740 }]]) {
    if (only && !only.test(`ui ${label}`)) continue;
    await R.test(engine, `ui waveform trim ${label}`, async () => {
      const c2 = await browser.newContext({ viewport: vp, hasTouch: label === "phone" });
      const pg = await c2.newPage();
      try {
        await pg.goto(`${base}/en/audio-trimmer`, { waitUntil: "load" });
        await pg.waitForSelector('[data-kit-tool="audio-trimmer"]', { timeout: 30000 });
        await pg.locator("[data-tray] input[type=file]").first().setInputFiles({ name: "tone.mp3", mimeType: "audio/mpeg", buffer: readFileSync(join(FX, "tone.mp3")) });
        const wave = pg.locator("[data-wave] > div").first();
        await pg.waitForSelector("[data-wave] canvas", { timeout: 20000 });
        await wave.scrollIntoViewIfNeeded();
        const b = await wave.boundingBox();
        await pg.mouse.move(b.x + b.width * 0.25, b.y + b.height / 2);
        await pg.mouse.down();
        await pg.mouse.move(b.x + b.width * 0.5, b.y + b.height / 2, { steps: 5 });
        await pg.mouse.move(b.x + b.width * 0.75, b.y + b.height / 2, { steps: 5 });
        await pg.mouse.up();
        const part = await pg.locator("[data-wave-part]").innerText();
        const dur = await pg.evaluate(() => new Promise((res) => { const t0 = Date.now(); const f = () => { const a = document.querySelector(".kw-out audio"); if (a && Number.isFinite(a.duration) && a.duration > 0 && a.duration < 5.5) res(a.duration); else if (Date.now() - t0 > 20000) res(a?.duration ?? null); else setTimeout(f, 200); }; f(); }));
        near(dur, 3, 0.2, `result length (part ${part})`);
        await pg.locator("[data-wave-handle=a]").focus();
        await pg.keyboard.press("Shift+ArrowRight");
        must(/0:02\.[45]/.test(await pg.locator("[data-wave-part]").innerText()), `after Shift+→: ${await pg.locator("[data-wave-part]").innerText()}`);
        const wide = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        must(wide <= 0, `page scrolls sideways by ${wide}px`);
        return `${part} → ${dur.toFixed(2)} s`;
      } finally { await c2.close(); }
    });
  }
  const joinedUi = "joiner mounted crossfade curve and WAV";
  if (!only || only.test(joinedUi)) await R.test(engine, joinedUi, async () => {
    const c2 = await browser.newContext({ viewport: { width: 390, height: 850 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const pg = await c2.newPage();
    try {
      const slug = "audio-joiner";
      await pg.goto(`${base}/en/${slug}`, { waitUntil: "commit" });
      const app = pg.locator(`[data-kit-tool="${slug}"]`);
      await pg.waitForFunction(() => {
        const f = document.querySelector('[data-kit-tool="audio-joiner"] [data-tray] input[type=file]');
        return f && Object.keys(f).some(k => k.startsWith("__reactProps") && f[k]?.onChange);
      }, null, { timeout: 30000 });
      const handle = app.locator(".kw-panel .tk-grab").first();
      if (await handle.isVisible() && await handle.getAttribute("aria-expanded") === "false") await handle.click();
      const between = app.getByRole("combobox", { name: "Between clips", exact: true });
      const curve = app.getByRole("combobox", { name: "Crossfade curve", exact: true });
      await between.waitFor();
      await curve.waitFor({ state: "detached" });
      await between.selectOption("crossfade");
      await curve.waitFor();
      must(await curve.inputValue() === "linear", "linear must remain the default");
      await between.selectOption("gap");
      await curve.waitFor({ state: "detached" });
      await between.selectOption("crossfade");
      await curve.selectOption("power");
      await app.locator("#opt-afmt").selectOption("wav");
      await app.locator("[data-tray] input[type=file]").first().setInputFiles(["curve-a.wav","curve-b.wav"].map(name => join(FX, name)));
      await app.locator("[data-kit-run]").click();
      // On a narrow screen the completed file reveals its Download action.
      // A second toggle races with that collapse and can reopen the panel.
      const download = app.locator("section.kw-out").getByRole("button", { name: "Download", exact: true });
      await download.waitFor({ timeout: 30000 });
      await app.locator('.kw-panel[data-sheet="shut"] > .tk-grab[aria-expanded="false"]').waitFor({ timeout: 8000 });
      const [event] = await Promise.all([pg.waitForEvent("download", { timeout: 15000 }), download.click()]);
      must(event.suggestedFilename() === "joined.wav", event.suggestedFilename());
      const bytes = readFileSync(await event.path());
      const p = probe(bytes, "joined.wav");
      must(p.codec === "pcm_s16le" && p.ch === 1, JSON.stringify(p));
      const result = curvePCM({ files: [{b64:bytes.toString("base64")}] }, [p]);
      near(result.relation,1,0.015,"equal-power mid / solo RMS");
      return {ok:true,slug,scope:"mounted-decoded-output",optionKeys:["transition","curve","xf","afmt"],optionValues:{transition:"crossfade",curve:"power",xf:1,afmt:"wav"},detail:`3.000s native WAV · mid/solo RMS ${result.relation.toFixed(4)}×`};
    } finally { await c2.close(); }
  });
  if (!only || only.test("ui waveform shows pauses Remove Silence cuts")) await R.test(engine, "ui waveform shows pauses Remove Silence cuts", async () => {
    const c2 = await browser.newContext();
    const pg = await c2.newPage();
    try {
      await pg.goto(`${base}/en/remove-silence`, { waitUntil: "load" });
      await pg.waitForSelector('[data-kit-tool="remove-silence"]', { timeout: 30000 });
      await pg.locator("[data-tray] input[type=file]").first().setInputFiles({ name: "padded.wav", mimeType: "audio/wav", buffer: readFileSync(join(FX, "padded.wav")) });
      await pg.waitForSelector("[data-wave-pauses]", { timeout: 20000 });
      const said = await pg.locator("[data-wave-pauses]").innerText();
      must(/cut \(shaded\)/.test(said) && /0:05\.5 → 0:03\.[45]/.test(said), said);
      return said;
    } finally { await c2.close(); }
  });
  await browser.close();
}
rmSync(FX, { recursive: true, force: true });
process.exitCode = R.finish() ? 1 : 0;
server?.kill();
