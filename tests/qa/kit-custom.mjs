// The kit's purpose-built screens, driven like a person would, plus Drop
// anything, favourites, recents and search, and two round trips through the
// encrypt/decrypt tools.
//
//   node tests/qa/kit-custom.mjs [--browsers chromium,webkit] [--only <regex>]
//
// Chromium runs with a fake camera and microphone (lib/common.mjs). Timers use
// Playwright's clock, so "65 seconds" pass instantly. Downloads are opened and
// checked (decoded images, parsed CSV, playable audio/video).
import { readFileSync, mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The tray's file input (it also has a folder picker and, on some tools, a second "from file" input).
const FILE_IN = "input[type=file]:not([webkitdirectory]):not([data-from-file])";
import { arg, base, engines, ensureServer, launch, recorder, must, RESULTS } from "./lib/common.mjs";
// WebKit reports a fetch cut short by the next navigation (a service-worker
// update check, a route prefetch) as an "access control" error; not a page bug.
const CANCELLED = /due to access control checks/;
import { makeFixtures, FX } from "./fixtures.mjs";
import { moduleForNode } from "./lib/bundle.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
await makeFixtures();
const server = await ensureServer();
const R = recorder("kit-custom");

async function hydrated(page, slug) {
  await page.waitForSelector(`[data-kit-tool="${slug}"]`, { timeout: 20000 });
  await page.waitForFunction((s) => {
    const el = document.querySelector(`[data-kit-tool="${s}"]`);
    const c = el?.querySelector("button,input,textarea,select,canvas");
    return c && Object.keys(c).some((k) => k.startsWith("__react"));
  }, slug, { timeout: 20000 });
}
const scope = (page, slug) => page.locator(`[data-kit-tool="${slug}"]`);
// The pixel colour of a downloaded image at (fx, fy) in 0..1, decoded in the page.
async function pixelOf(page, path, fx, fy) {
  const b64 = readFileSync(path).toString("base64");
  return page.evaluate(async ([b64, fx, fy]) => {
    const blob = await (await fetch(`data:application/octet-stream;base64,${b64}`)).blob();
    const bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext("2d"); g.drawImage(bmp, 0, 0);
    const d = g.getImageData(Math.floor(fx * bmp.width), Math.floor(fy * bmp.height), 1, 1).data;
    return { w: bmp.width, h: bmp.height, rgb: [d[0], d[1], d[2]] };
  }, [b64, fx, fy]);
}
const dl = async (page, click, dir) => {
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), click()]);
  const p = join(dir, d.suggestedFilename());
  await d.saveAs(p);
  return p;
};

for (const engine of engines()) {
  const browser = await launch(engine);
  const dir = join(RESULTS, `custom-${engine}`);
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 }, permissions: engine === "chromium" ? ["camera", "microphone", "clipboard-read", "clipboard-write"] : [] });
  const foreign = [];
  await ctx.route((u) => u.origin !== new URL(base).origin && !/^(blob|data):$/.test(u.protocol) && !/\.qa-mock\.test$/.test(u.hostname), (r) => { foreign.push(r.request().url()); return r.abort(); });
  const t = async (name, fn, context = ctx) => {
    if (only && !only.test(name)) return;
    await R.test(engine, name, async () => {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => !CANCELLED.test(e.message) && errors.push(e.message.slice(0, 200)));
      try {
        const v = await fn(page);
        if (errors.length) return { ok: "warn", detail: `${typeof v === "string" ? v + "; " : ""}page error: ${errors[0]}` };
        return v;
      } finally { await page.close(); }
    });
  };

  await t("stopwatch: start, lap, 65 s, pause, keyboard", async (page) => {
    await page.clock.install();
    await page.goto(base + "/en/stopwatch");
    await hydrated(page, "stopwatch");
    const s = scope(page, "stopwatch");
    await s.getByRole("button", { name: "Start" }).click();
    await page.clock.runFor(5000);
    await s.getByRole("button", { name: "Lap" }).click();
    await page.clock.runFor(60000);
    await s.getByRole("button", { name: "Pause" }).click();
    const face = (await s.locator(".tabular").first().innerText()).trim();
    must(/^01:0[45]\./.test(face), `face ${face}`);
    const laps = await s.locator("tbody tr").count();
    must(laps === 1, `${laps} laps`);
    await page.keyboard.press("r");
    const after = (await s.locator(".tabular").first().innerText()).trim();
    must(after === "00:00.00", `after R: ${after}`);
    // Space on a focused button presses that button, not the start/stop shortcut.
    await s.getByRole("button", { name: "Start" }).click();
    await page.clock.runFor(2000);
    await s.getByRole("button", { name: "Lap" }).focus();
    await page.keyboard.press("Space");
    await page.clock.runFor(1000);
    must(await s.getByRole("button", { name: "Pause" }).isVisible(), "Space on the focused Lap button stopped the stopwatch");
    must((await s.locator("tbody tr").count()) === 1, "Space on the focused Lap button didn't add a lap");
    return `65 s shown as ${face}, 1 lap, R resets, Space presses the focused button`;
  });

  for (const slug of ["countdown-timer", "timer"]) {
    await t(`${slug}: 1-minute preset runs to zero`, async (page) => {
      await page.clock.install();
      await page.goto(base + "/en/" + slug);
      await hydrated(page, slug);
      const s = scope(page, slug);
      // The countdown page opens counting to a date; the timer is its other mode.
      const mode = s.getByRole("tab", { name: "Timer", exact: true });
      if (await mode.count()) await mode.click();
      await s.getByRole("button", { name: "1 min", exact: true }).click();
      await s.getByRole("button", { name: "Start" }).click();
      await page.clock.runFor(30000);
      const mid = (await s.locator(".tabular").first().innerText()).trim();
      await page.clock.runFor(31000);
      const end = (await s.locator(".tabular").first().innerText()).trim();
      const title = await page.title();
      must(/00:(29|30)/.test(mid), `after 30 s: ${mid}`);
      must(/00:00/.test(end), `after 61 s: ${end}`);
      return `30 s → ${mid}, 61 s → ${end}, title "${title}"`;
    });
  }

  await t("pomodoro: focus counts down, skip moves to a break", async (page) => {
    await page.clock.install();
    await page.goto(base + "/en/pomodoro-timer");
    await hydrated(page, "pomodoro-timer");
    const s = scope(page, "pomodoro-timer");
    const first = (await s.locator(".tabular").first().innerText()).trim();
    await s.getByRole("button", { name: "Start" }).click();
    await page.clock.runFor(60000);
    const later = (await s.locator(".tabular").first().innerText()).trim();
    await s.getByRole("button", { name: "Skip" }).click();
    const tab = await s.locator("[role=tab][aria-selected=true]").innerText();
    must(first !== later, `didn't count: ${first} → ${later}`);
    must(!/focus/i.test(tab), `after skip still ${tab}`);
    return `${first} → ${later} after 60 s; skip → ${tab}`;
  });

  await t("metronome: start/stop, tempo ±1, tap", async (page) => {
    await page.goto(base + "/en/metronome");
    await hydrated(page, "metronome");
    const s = scope(page, "metronome");
    // The slider; "Tempo (BPM)" is the typed field next to it.
    const tempo = s.getByLabel("Tempo", { exact: true });
    const v0 = await tempo.inputValue();
    await s.getByRole("button", { name: "+1" }).click();
    const v1 = await tempo.inputValue();
    must(+v1 === +v0 + 1, `tempo ${v0} → ${v1}`);
    await s.getByRole("button", { name: "Start" }).click();
    await page.waitForTimeout(1200);
    await s.getByRole("button", { name: "Stop" }).click();
    const typed = s.getByLabel("Tempo (BPM)", { exact: true });
    must(+(await typed.inputValue()) === +v1, `typed field shows ${await typed.inputValue()}, slider ${v1}`);
    return `tempo ${v0} → ${v1}, start/stop ok`;
  });

  await t("world-clock: add Tokyo, plan +3 h", async (page) => {
    // 45 seconds into a minute, where the offsets used to come out a minute short.
    const t0 = Math.floor(Date.now() / 60000) * 60000 + 45000;
    await page.clock.install({ time: t0 });
    await page.goto(base + "/en/world-clock");
    await hydrated(page, "world-clock");
    const s = scope(page, "world-clock");
    await s.getByPlaceholder(/Add a city/).fill("Tokyo");
    await s.getByRole("button", { name: "Add" }).click();
    await page.waitForTimeout(300);
    const txt = await s.innerText();
    must(/Tokyo/.test(txt), "Tokyo not added");
    // Tokyo is UTC+9 with no DST: its time must equal UTC+9, in 24- or 12-hour form.
    const now = new Date(t0 + 9 * 3600e3);
    const h24 = now.getUTCHours(), h12 = h24 % 12 || 12, ap = h24 < 12 ? "AM" : "PM";
    const after = txt.split("Tokyo").slice(1).join("Tokyo");
    must(new RegExp(`\\b0?${h24}:\\d\\d|\\b0?${h12}:\\d\\d(:\\d\\d)? ?${ap}`).test(after), `Tokyo hour ${h24} (${h12} ${ap}) not shown near its name`);
    // The offset is exact at any second of the minute (it read UTC+08:59 in the second half of each minute).
    must(/UTC\+09:00/.test(after), `Tokyo offset shown as ${after.match(/UTC[^ ·]*/)?.[0]}`);
    must(!/UTC[+−-]\d\d:(59|29|01|31)\b/.test(txt), `an offset a minute off: ${txt.match(/UTC[+−-]\d\d:(59|29|01|31)/)?.[0]}`);
    await s.getByLabel("Hours from now, typed", { exact: true }).fill("3");
    await page.waitForTimeout(200);
    const slider = await s.getByLabel("Hours from now", { exact: true }).inputValue();
    must(+slider === 3, `typed +3 h, slider at ${slider}`);
    return "Tokyo added at UTC+9, +3 h planned";
  });

  await t("keyboard-tester: keys light up, reset", async (page) => {
    await page.goto(base + "/en/keyboard-tester");
    await hydrated(page, "keyboard-tester");
    const s = scope(page, "keyboard-tester");
    for (const k of ["KeyA", "Shift", "Enter", "ArrowLeft", "Digit5"]) await page.keyboard.press(k);
    const txt = await s.innerText();
    must(/Enter|KeyA|a/i.test(txt), "no key shown");
    await s.getByRole("button", { name: "Reset" }).click();
    return "keys registered";
  });

  for (const [slug, kind] of [["voice-recorder", "audio"], ["webcam-recorder", "video"], ["screen-recorder", "video"]]) {
    await t(`${slug}: record 2 s and play back`, async (page) => {
      if (engine !== "chromium") return { ok: "skip", detail: "no fake camera/microphone in headless WebKit" };
      await page.goto(base + "/en/" + slug);
      await hydrated(page, slug);
      const s = scope(page, slug);
      await s.getByRole("button", { name: "Start recording" }).click();
      const started = await s.getByRole("button", { name: "Stop" }).waitFor({ timeout: 8000 }).then(() => true, () => false);
      if (!started) {
        const msg = (await s.innerText()).replace(/\s+/g, " ").slice(0, 160);
        return slug === "screen-recorder" ? { ok: "skip", detail: `screen capture not available headless: ${msg}` } : { ok: false, detail: `didn't start: ${msg}` };
      }
      await page.waitForTimeout(2200);
      await s.getByRole("button", { name: "Stop" }).click();
      const media = s.locator(`section ${kind}, .card ${kind}[src^="blob:"]`).last();
      await media.waitFor({ timeout: 15000 });
      const meta = await media.evaluate(async (m) => {
        if (!m.duration || !Number.isFinite(m.duration)) { m.currentTime = 1e6; await new Promise((r) => setTimeout(r, 800)); }
        return { d: m.duration, w: m.videoWidth ?? 0, src: m.src.slice(0, 5), err: m.error?.code };
      });
      must(!meta.err && meta.src === "blob:", `media error ${JSON.stringify(meta)}`);
      // Camera/mic released after stop?
      const live = await page.evaluate(() => [...document.querySelectorAll("video")].some((v) => v.srcObject && v.srcObject.getTracks().some((t) => t.readyState === "live")));
      must(!live, "camera/microphone still live after Stop");
      return `${kind} ${Number.isFinite(meta.d) ? meta.d.toFixed(1) + " s" : meta.d}${meta.w ? `, ${meta.w}px wide` : ""}, devices released`;
    });
  }

  await t("webcam-photo: camera on, photo, save, camera off", async (page) => {
    if (engine !== "chromium") return { ok: "skip", detail: "no fake camera in headless WebKit" };
    await page.goto(base + "/en/webcam-photo");
    await hydrated(page, "webcam-photo");
    const s = scope(page, "webcam-photo");
    await s.getByRole("button", { name: "Turn camera on" }).click();
    await s.getByRole("button", { name: "Take photo" }).waitFor({ timeout: 8000 });
    await page.waitForTimeout(800);
    await s.getByRole("button", { name: "Take photo" }).click();
    await s.locator("img").first().waitFor({ timeout: 8000 });
    const file = await dl(page, () => s.getByRole("link", { name: /^Save / }).first().click(), dir);
    const px = await pixelOf(page, file, 0.5, 0.5);
    must(px.w > 100, `photo ${px.w}×${px.h}`);
    await s.getByRole("button", { name: "Turn camera off" }).click();
    const live = await page.evaluate(() => [...document.querySelectorAll("video")].some((v) => v.srcObject));
    must(!live, "camera still attached after off");
    return `photo ${px.w}×${px.h} saved, camera off`;
  });

  await t("qr-scanner: decode a QR image file", async (page) => {
    // Make a QR code with the site's own generator, then scan it.
    await page.goto(base + "/en/qr-generator");
    await hydrated(page, "qr-generator");
    const g = scope(page, "qr-generator");
    await g.locator("textarea").first().fill("https://example.com/qa?x=1");
    await page.waitForTimeout(800);
    const img = g.locator("section img").first();
    await img.waitFor();
    const png = join(dir, "qr.png");
    await img.screenshot({ path: png });
    await page.goto(base + "/en/qr-scanner");
    const s = scope(page, "qr-scanner");
    await s.waitFor();
    const support = await page.evaluate(() => "BarcodeDetector" in window);
    await hydrated(page, "qr-scanner");
    await s.locator(FILE_IN).first().setInputFiles(png);
    // jsQR is used where the browser has no BarcodeDetector.
    await s.getByText("example.com/qa?x=1").first().waitFor({ timeout: 8000 }).catch(() => {});
    const txt = (await s.innerText()).replace(/\s+/g, " ");
    if (txt.includes("example.com/qa?x=1")) return `decoded the generated QR (${support ? "BarcodeDetector" : "jsQR fallback"})`;
    return { ok: false, detail: `BarcodeDetector ${support ? "present" : "missing"}; screen says: ${txt.slice(0, 200)}` };
  });

  await t("qr-scanner: read an EAN-13 and a UPC-A photo of the site's own barcodes", async (page) => {
    const { barcodeSvg } = await moduleForNode("src/lib/kit/lib/barcode.ts", "kit-barcode");
    const support = await page.evaluate(() => "BarcodeDetector" in window);
    const got = [];
    for (const [kind, value, want] of [["ean13", "4006381333931", "4006381333931"], ["upca", "036000291452", "036000291452"]]) {
      // A slightly blurred, shaded photo of the generator's SVG.
      await page.setContent(`<body style="margin:0;background:#fff"><div style="padding:30px;filter:blur(0.6px);background:linear-gradient(90deg,#fff,#ddd)">${barcodeSvg(kind, value, { height: 90, scale: 2 })}</div></body>`);
      const png = join(dir, `${kind}.png`);
      await page.locator("div").first().screenshot({ path: png });
      await page.goto(base + "/en/qr-scanner");
      await hydrated(page, "qr-scanner");
      const s = scope(page, "qr-scanner");
      await s.locator(FILE_IN).first().setInputFiles(png);
      await s.getByText(want).first().waitFor({ timeout: 8000 }).catch(() => {});
      const txt = (await s.innerText()).replace(/\s+/g, " ");
      if (!txt.includes(want)) return { ok: false, detail: `${kind}: BarcodeDetector ${support ? "present" : "missing"}; screen says: ${txt.slice(0, 200)}` };
      got.push(kind);
    }
    return `read ${got.join(" and ")} (${support ? "BarcodeDetector" : "built-in reader"})`;
  });

  await t("image-color-picker: click the red band", async (page) => {
    await page.goto(base + "/en/image-color-picker");
    await hydrated(page, "image-color-picker");
    const s = scope(page, "image-color-picker");
    await s.locator(FILE_IN).first().setInputFiles(join(FX, "photo.png"));
    const cv = s.getByLabel("Image: click to pick a colour");
    await cv.waitFor();
    const box = await cv.boundingBox();
    // The test card's first band (x < 1/6) is red, darker at the top.
    await page.mouse.click(box.x + box.width * 0.08, box.y + box.height * 0.9);
    await page.waitForTimeout(300);
    const txt = await s.innerText();
    const hex = txt.match(/#[0-9a-f]{6}/i)?.[0];
    must(hex, "no hex shown");
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    must(r > 150 && g < 90 && b < 90, `picked ${hex}, expected red`);
    return `picked ${hex}`;
  });

  await t("photo-editor: rotate right, flip, save", async (page) => {
    await page.goto(base + "/en/photo-editor");
    await hydrated(page, "photo-editor");
    const s = scope(page, "photo-editor");
    await s.locator(FILE_IN).first().setInputFiles(join(FX, "photo.png"));
    await s.getByLabel("Rotate right").waitFor();
    await s.getByLabel("Rotate right").click();
    await s.getByLabel("Flip horizontally").click();
    await page.waitForTimeout(300);
    await s.getByRole("button", { name: /Save photo/ }).click();
    const file = await dl(page, () => s.getByRole("button", { name: /^Download/ }).first().click(), dir);
    const px = await pixelOf(page, file, 0.3, 0.05);
    must(px.w === 480 && px.h === 640, `saved ${px.w}×${px.h}, expected 480×640`);
    // Rotating the card right puts its red band (left edge) at the top; flipping keeps it on top.
    must(px.rgb[0] > 120 && px.rgb[1] < 100, `top centre ${px.rgb} isn't from the red band`);
    await s.getByLabel("Undo").click();
    return `480×640 saved, red band on top (${px.rgb})`;
  });

  await t("photo-editor: a drawing survives rotate", async (page) => {
    await page.goto(base + "/en/photo-editor");
    await hydrated(page, "photo-editor");
    const s = scope(page, "photo-editor");
    await s.locator(FILE_IN).first().setInputFiles(join(FX, "photo.png"));
    await s.getByLabel("Rotate right").waitFor();
    await s.getByRole("tab", { name: "Draw" }).click();
    await s.locator("input[type=color]").fill("#ff00ff");
    const cv = s.getByLabel("Photo preview"), box = await cv.boundingBox();
    // A short stroke through the centre, which stays the centre after a turn.
    await page.mouse.move(box.x + box.width * 0.46, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.54, box.y + box.height * 0.5, { steps: 6 });
    await page.mouse.up();
    await s.getByLabel("Rotate right").click();
    await page.waitForTimeout(300);
    // In WebKit under heavy load, about one Save in 36 brought no result and no
    // error (not reproducible on its own). A second press is what a person does;
    // it's reported as a warning, not hidden.
    const download = s.getByRole("button", { name: /^Download/ }).first();
    let again, file, phase = "Save photo", clickCompleted = false, eventFired = false;
    const started = Date.now();
    const browserTrace = [];
    const mark = (stage) => browserTrace.push({ ms: Date.now() - started, stage });
    const onDownload = () => { eventFired = true; mark("download event"); };
    const onPageError = (error) => browserTrace.push({ ms: Date.now() - started, stage: "page error", detail: error.message.slice(0, 160) });
    page.on("pageerror", onPageError);
    page.on("download", onDownload);
    await page.evaluate(() => {
      const tool = document.querySelector('[data-kit-tool="photo-editor"]');
      const trace = window.__photoExportTrace = [];
      const begun = performance.now();
      const mark = (data) => { if (trace.length < 80) trace.push({ ms: Math.round(performance.now() - begun), ...data }); };
      let previous;
      const observe = () => {
        const controls = [...(tool?.querySelectorAll("button") ?? [])];
        const save = controls.find(el => /Save photo|Saving/.test(el.textContent));
        const current = { busy: save?.disabled, result: controls.some(el => /^Download/.test(el.getAttribute("aria-label") ?? el.textContent.trim())), gallery: !!tool?.querySelector("[data-gallery-bar]") };
        const signature = JSON.stringify(current);
        if (signature !== previous) { previous = signature; mark(current); }
      };
      observe();
      if (tool) new MutationObserver(observe).observe(tool, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["disabled", "aria-label", "class"] });
      const record = (event) => {
        const el = event.target.closest?.('button,a');
        if (!el || !(tool?.contains(el) || el.download)) return;
        mark({ trusted: event.isTrusted, label: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 80), anchor: el.tagName === 'A', blob: el.href?.startsWith('blob:') ?? false });
      };
      document.addEventListener('click', record, true);
      tool?.addEventListener('click', e => { if (e.target.closest?.('button')?.textContent.includes('Save photo')) mark({ bubbled: true }); });
    });
    try {
      await s.getByRole("button", { name: /Save photo/ }).click();
      mark("Save click resolved");
      phase = "result after Save";
      again = !(await download.waitFor({ timeout: 15000 }).then(() => true, () => false));
      mark(again ? "Download control not visible by 15s" : "Download control visible");
      if (again) {
        phase = "fallback Save photo";
        await s.getByRole("button", { name: /Save photo/ }).click();
      }
      phase = "Download activation and receipt";
      file = await dl(page, async () => { await download.click(); clickCompleted = true; mark("Download click resolved"); }, dir);
    } catch (error) {
      // Diagnose only after the original action fails. No added wait or retry.
      const state = await page.evaluate(() => {
        const tool = document.querySelector('[data-kit-tool="photo-editor"]');
        if (!tool) return null;
        const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible";
        const text = (el) => (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 180);
        const downloads = [...tool.querySelectorAll("button")].filter((el) => /^Download/.test(el.getAttribute("aria-label") ?? text(el)));
        return {
          clickTrace: window.__photoExportTrace ?? [],
          resultBars: tool.querySelectorAll("[data-gallery-bar]").length,
          downloads: downloads.map((el) => {
            const r = el.getBoundingClientRect();
            const center = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return { label: el.getAttribute("aria-label") ?? text(el), visible: visible(el), disabled: el.disabled, centerHit: !!center && el.contains(center) };
          }),
          save: [...tool.querySelectorAll("button")].filter((el) => /Save photo|Saving/.test(text(el))).map((el) => ({ text: text(el), disabled: el.disabled })),
          messages: [...new Set([...tool.querySelectorAll('[role="alert"],[role="status"],[aria-live]')].filter(visible).map(text).filter(Boolean))],
        };
      }).catch(() => null);
      console.error("Photo Editor drawing export failure:", JSON.stringify({ phase, again, clickCompleted, eventFired, browserTrace, state }));
      throw error;
    } finally {
      page.off("download", onDownload);
      page.off("pageerror", onPageError);
    }
    const px = await pixelOf(page, file, 0.5, 0.5);
    must(px.rgb[0] > 200 && px.rgb[1] < 80 && px.rgb[2] > 200, `centre ${px.rgb} after rotating: the drawing was lost`);
    const detail = `stroke kept through rotate (${px.rgb})`;
    return again ? { ok: "warn", detail: `${detail}; the first Save brought no result, the second did` } : detail;
  });

  await t("redact-image: black box is solid and permanent", async (page) => {
    await page.goto(base + "/en/redact-image");
    await hydrated(page, "redact-image");
    const s = scope(page, "redact-image");
    await s.locator(FILE_IN).first().setInputFiles(join(FX, "photo.png"));
    const cv = s.getByLabel(/drag to draw a box/);
    await cv.waitFor();
    const box = await cv.boundingBox();
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 6 });
    await page.mouse.up();
    await s.getByRole("button", { name: "Save redacted image" }).click();
    const file = await dl(page, () => s.getByRole("button", { name: /^Download/ }).first().click(), dir);
    const inside = await pixelOf(page, file, 0.5, 0.5);
    const outside = await pixelOf(page, file, 0.1, 0.9);
    must(inside.w === 640 && inside.h === 480, `size ${inside.w}×${inside.h}`);
    must(inside.rgb.every((c) => c < 30), `inside ${inside.rgb}`);
    must(outside.rgb[0] > 120, `outside changed: ${outside.rgb}`);
    return `box ${inside.rgb}, outside ${outside.rgb}`;
  });

  await t("redact-image: pixelate style hides the detail", async (page) => {
    await page.goto(base + "/en/redact-image");
    await hydrated(page, "redact-image");
    const s = scope(page, "redact-image");
    await s.locator(FILE_IN).first().setInputFiles(join(FX, "photo.png"));
    const styles = await s.getByRole("radio").allInnerTexts();
    const pix = s.getByRole("radio", { name: /pixel/i });
    if (!(await pix.count())) return { ok: "skip", detail: `styles: ${styles.join(", ")}` };
    await pix.click();
    const cv = s.getByLabel(/drag to draw a box/);
    const box = await cv.boundingBox();
    // The crosshair line through the centre must not survive pixelation.
    await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.45);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.55, { steps: 6 });
    await page.mouse.up();
    await s.getByRole("button", { name: "Save redacted image" }).click();
    const file = await dl(page, () => s.getByRole("button", { name: /^Download/ }).first().click(), dir);
    const c = await pixelOf(page, file, 0.5, 0.5);
    const nearLine = await pixelOf(page, file, 0.5, 0.47), offLine = await pixelOf(page, file, 0.47, 0.47);
    const contrast = Math.abs(nearLine.rgb[0] - offLine.rgb[0]) + Math.abs(nearLine.rgb[1] - offLine.rgb[1]);
    must(!c.rgb.every((x) => x < 30) || contrast < 60, `crosshair still readable through pixelation: centre ${c.rgb}, on-line ${nearLine.rgb} vs off-line ${offLine.rgb}`);
    return `centre ${c.rgb} (crosshair gone); styles: ${styles.join(", ")}`;
  });

  await t("redact-image: colour oval leaves the corners", async (page) => {
    await page.goto(base + "/en/redact-image");
    await hydrated(page, "redact-image");
    const s = scope(page, "redact-image");
    await s.locator(FILE_IN).first().setInputFiles(join(FX, "photo.png"));
    await s.getByRole("radio", { name: "Colour box" }).click();
    await s.locator("input[type=color]").first().evaluate((el) => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(el, "#00ff00"); el.dispatchEvent(new Event("input", { bubbles: true })); });
    await s.getByRole("radio", { name: "Oval" }).click();
    const cv = s.getByLabel(/drag to draw a box/);
    const box = await cv.boundingBox();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7, { steps: 6 });
    await page.mouse.up();
    must(/1\. Colour oval/.test(await s.getByRole("list", { name: "Boxes" }).innerText()), "box list");
    await s.getByLabel("Save as").selectOption("jpeg");
    await s.getByRole("button", { name: "Save redacted image" }).click();
    const file = await dl(page, () => s.getByRole("button", { name: /^Download/ }).first().click(), dir);
    must(/-redacted\.jpg$/.test(file), file);
    const mid = await pixelOf(page, file, 0.5, 0.5), corner = await pixelOf(page, file, 0.31, 0.31);
    must(mid.rgb[1] > 200 && mid.rgb[0] < 60, `centre ${mid.rgb}`);
    must(!(corner.rgb[1] > 200 && corner.rgb[0] < 60), `box corner is outside the oval but green: ${corner.rgb}`);
    return `centre ${mid.rgb}, corner ${corner.rgb}`;
  });

  await t("redact-image: finds an email and covers it", async (page) => {
    await page.goto(base + "/en/redact-image");
    await hydrated(page, "redact-image");
    const s = scope(page, "redact-image");
    const png = await page.evaluate(async () => { const c = document.createElement("canvas"); c.width = 900; c.height = 240; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 900, 240); g.fillStyle = "#111"; g.font = "24px Arial"; g.fillText("Write to ada@example.com for the report.", 30, 80); g.fillText("Nothing secret on this line.", 30, 170); return c.toDataURL("image/png").split(",")[1]; });
    await s.locator(FILE_IN).first().setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await s.getByText("Find faces and text to hide").click();
    await s.getByRole("checkbox", { name: "Faces and people", exact: true }).uncheck();
    await s.getByRole("button", { name: "Find and cover" }).click();
    await s.getByRole("status").filter({ hasText: /^(Found \d|Read \d|Found no)/ }).waitFor({ timeout: 90000 });
    const st = await s.getByRole("status").innerText();
    must(/Found 1: email/.test(st), st);
    await s.getByRole("button", { name: "Save redacted image" }).click();
    const file = await dl(page, () => s.getByRole("button", { name: /^Download/ }).first().click(), dir);
    // The email sits from about x 170 to 400 on the first line; the second line stays.
    const on = await pixelOf(page, file, 260 / 900, 72 / 240), off = await pixelOf(page, file, 0.9, 0.9);
    must(on.rgb.every((c) => c < 30) && off.rgb.every((c) => c > 230), `email ${on.rgb}, blank ${off.rgb}`);
    return st;
  });

  await t("folder-inspector: a folder of 6 files", async (page) => {
    const folder = join(dir, "folder");
    mkdirSync(join(folder, "sub"), { recursive: true });
    for (const f of ["photo.png", "notes.txt", "data.csv"]) copyFileSync(join(FX, f), join(folder, f));
    for (const f of ["two.pdf", "tone.wav", "data.json"]) copyFileSync(join(FX, f), join(folder, "sub", f));
    await page.goto(base + "/en/folder-inspector");
    await hydrated(page, "folder-inspector");
    const s = scope(page, "folder-inspector");
    await s.locator("input[type=file]").setInputFiles(folder);
    await page.waitForTimeout(800);
    const txt = (await s.innerText()).replace(/\s+/g, " ");
    must(/\b6\b/.test(txt), `no "6 files": ${txt.slice(0, 200)}`);
    return txt.slice(0, 140);
  });

  await t("pdf-slideshow: present, next, previous, end", async (page) => {
    await page.goto(base + "/en/pdf-slideshow");
    await hydrated(page, "pdf-slideshow");
    const s = scope(page, "pdf-slideshow");
    await s.locator(FILE_IN).first().setInputFiles(join(FX, "two.pdf"));
    await s.getByRole("button", { name: "Present from the start" }).click({ timeout: 20000 });
    await page.getByLabel("Next page").click();
    const p2 = await page.locator("body").innerText();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Escape");
    const ended = await page.getByLabel("End the slideshow").count();
    must(/2\s*\/\s*2|Page 2/.test(p2), "page 2 not shown");
    return `presented, ended with Escape (end button left: ${ended})`;
  });

  // Give the intercepted request its own context: a service worker warmed
  // by other workspaces can otherwise serve or proxy around the test route.
  const httpContext = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
  await httpContext.route((url) => url.origin !== new URL(base).origin && /^https?:$/.test(url.protocol) && !/\.qa-mock\.test$/.test(url.hostname), (r) => { foreign.push(r.request().url()); return r.abort(); });
  await t("http-client: GET a mocked API, no cookies sent", async (page) => {
    let seen;
    // The Linux WebKit proxy can handle a cross-origin preflight before its
    // interception hook. Test its real request controls against a same-origin
    // mock. The Chromium case still tests cross-origin request/response.
    const endpoint = engine === "webkit" ? base + "/__qa-http/v1/items?x=1" : "https://api.qa-mock.test/v1/items?x=1";
    const probeCookie = "kit-qa-cookie";
    await httpContext.addCookies([{ name: probeCookie, value: "stay-in-the-browser", url: new URL(endpoint).origin }]);
    try {
      await page.route((url) => url.href === endpoint, async (r) => {
        seen = await r.request().allHeaders();
        await r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ ok: true, n: 42 }) });
      });
      await page.goto(base + "/en/http-client");
      await hydrated(page, "http-client");
      const s = scope(page, "http-client");
      const url = s.getByPlaceholder(/https:\/\//).first();
      await url.fill(endpoint);
      await s.getByLabel(/Headers/).fill("Authorization: Bearer qa-secret-123\nAccept: application/json");
      await s.getByRole("button", { name: "Send" }).click();
      const received = await s.getByText(/200/).first().waitFor({ timeout: 10000 }).then(() => true, () => false);
      must(received, `HTTP 200 missing; mock ${seen ? "was reached" : "not intercepted"}: ${(await s.innerText()).replace(/\s+/g, " ").slice(-130)}`);
      // The history keeps the header name but never the secret.
      const stored = await page.evaluate(() => Object.keys(localStorage).map((k) => localStorage.getItem(k)).join(" "));
      must(!stored.includes("qa-secret-123"), "the Authorization value was saved in localStorage");
      must(stored.includes("Accept: application/json"), "request history wasn't saved");
      const txt = (await s.innerText()) + (await s.locator("textarea").evaluateAll((a) => a.map((x) => x.value).join(" ")));
      must(/200/.test(txt) && /42/.test(txt), "response not shown: " + txt.slice(0, 200));
      must(seen && !seen.cookie, "cookie header sent: " + (seen?.cookie ?? "none; mock not reached"));
      must(seen.authorization === "Bearer qa-secret-123", "the Authorization header wasn't sent");
      return engine + " mock: 200 + JSON shown; synthetic cookie omitted, secret header not kept";
    } finally {
      await httpContext.clearCookies({ name: probeCookie });
    }
  }, httpContext);
  await httpContext.close();

  await t("http-client: other pages can't connect out (CSP)", async (page) => {
    const endpoint = "https://api.qa-mock.test/x";
    let intercepted = false;
    await page.route(endpoint, async (route) => { intercepted = true; await route.fulfill({ status: 200, body: "local mock" }); });
    await page.goto(base + "/en/json-formatter");
    const why = await page.evaluate((url) => new Promise((done) => {
      const timer = setTimeout(() => done("no connect-src event"), 5000);
      document.addEventListener("securitypolicyviolation", (evt) => {
        if (evt.violatedDirective === "connect-src" && evt.blockedURI && url.startsWith(evt.blockedURI)) {
          clearTimeout(timer);
          done("blocked by connect-src");
        }
      });
      void fetch(url).catch(() => {});
    }), endpoint);
    must(why === "blocked by connect-src" && !intercepted, why);
    return why;
  });

  await t("csv-studio: load, sort, delete row, add row, export", async (page) => {
    await page.goto(base + "/en/csv-studio");
    await hydrated(page, "csv-studio");
    const s = scope(page, "csv-studio");
    await s.locator(FILE_IN).first().setInputFiles(join(FX, "data.csv"));
    const rows = s.locator("tbody tr");
    await rows.filter({ has: page.getByText("Chloé", { exact: true }) }).waitFor();
    must(await rows.count() === 5, "CSV fixture should have five loaded rows");
    await s.getByRole("button", { name: "Sort by amount" }).click();
    const ben = rows.filter({ has: page.getByText("Ben", { exact: true }) });
    const del = ben.getByRole("button", { name: /^Delete row/ });
    await del.focus();
    const size = await del.boundingBox();
    must(await del.evaluate((b) => b === document.activeElement) && size?.width > 8, "the delete button is not surfaced on keyboard focus");
    await page.keyboard.press("Enter");
    await ben.waitFor({ state: "detached" });
    await s.getByRole("button", { name: "Add row" }).click();
    must(await rows.count() === 5, "deleting and adding a row should restore the row count");
    const f = await dl(page, () => s.getByRole("button", { name: "CSV", exact: true }).click(), dir);
    const csv = readFileSync(f, "utf8");
    must(csv.includes('"Dev, Jr"') && !csv.includes("Ben,Leeds"), "CSV lost quoting or the deleted row is still present");
    must(csv.trim().split("\n").length === 6, `expected six exported lines, got ${csv.trim().split("\n").length}`);
    return "5 rows; keyboard deleted Ben, added a row, exported 6 lines with CSV quoting intact";
  });

  for (const [slug, code, expect] of [
    ["html-playground", "<h1 id=x>Hi</h1><script>document.getElementById('x').textContent='JS ran'</script>", "JS ran"],
    ["css-playground", null, null],
    ["javascript-playground", "console.log('sum', 2+3)", "sum 5"],
  ]) {
    await t(`${slug}: code runs in the sandboxed preview`, async (page) => {
      await page.goto(base + "/en/" + slug);
      await hydrated(page, slug);
      const s = scope(page, slug);
      if (code) {
        const ed = s.locator("textarea").first();
        await ed.fill(code);
        const run = s.getByRole("button", { name: /^Run/ });
        if (await run.count()) await run.first().click();
      }
      await page.waitForTimeout(1500);
      const frame = page.frameLocator(`[data-kit-tool="${slug}"] iframe`).first();
      const body = await frame.locator("body").innerText({ timeout: 5000 }).catch((e) => "ERR " + e.message.slice(0, 80));
      const outer = await s.innerText();
      const sandbox = await s.locator("iframe").first().getAttribute("sandbox");
      must(sandbox && !/allow-same-origin/.test(sandbox), `sandbox="${sandbox}"`);
      if (!expect) return `preview renders; sandbox="${sandbox}"`;
      must(body.includes(expect) || outer.includes(expect), `"${expect}" not in preview (${body.slice(0, 80)}) or console`);
      return `"${expect}" shown; sandbox="${sandbox}"`;
    });
  }

  await t("encrypt-text → decrypt-text round trip", async (page) => {
    await page.goto(base + "/en/encrypt-text");
    await hydrated(page, "encrypt-text");
    let s = scope(page, "encrypt-text");
    await s.locator("textarea").first().fill("Ünïcødé secret 😀 مرحبا");
    // Password and "Password again" (password fields since the options audit).
    for (const f of await s.locator("input[type=password], input[type=text], input:not([type])").all()) if (await f.isVisible()) await f.fill("correct horse");
    const run = s.getByRole("button", { name: /^(Run|Encrypt)/ });
    if (await run.count()) await run.first().click();
    const out = s.locator("section textarea");
    await out.waitFor({ timeout: 15000 });
    const cipher = await out.inputValue();
    must(cipher.length > 20 && !cipher.includes("secret"), `cipher ${cipher.slice(0, 40)}`);
    await page.goto(base + "/en/decrypt-text");
    await hydrated(page, "decrypt-text");
    s = scope(page, "decrypt-text");
    await s.locator("textarea").first().fill(cipher);
    await s.locator("input[type=password], input[type=text], input:not([type])").first().fill("correct horse");
    if (await s.getByRole("button", { name: /^(Run|Decrypt)/ }).count()) await s.getByRole("button", { name: /^(Run|Decrypt)/ }).first().click();
    const plain = await s.locator(".kw-out textarea").inputValue({ timeout: 15000 });
    must(plain.includes("Ünïcødé secret 😀 مرحبا"), `decrypted: ${plain.slice(0, 80)}`);
    // Wrong password is refused with a message.
    await s.locator("input[type=password], input[type=text], input:not([type])").first().fill("wrong");
    if (await s.getByRole("button", { name: /^(Run|Decrypt)/ }).count()) await s.getByRole("button", { name: /^(Run|Decrypt)/ }).first().click();
    const alert = s.locator(".kw-out").getByRole("alert");
    await alert.waitFor({ timeout: 15000 });
    const bad = await alert.innerText();
    must(/Wrong password/.test(bad) && !(await s.locator(".kw-out textarea").count()), "wrong password did not replace the decrypted output with an explanation");
    return `round trip ok; wrong password: "${bad.slice(0, 60)}"`;
  });

  await t("encrypt-file → decrypt-file round trip", async (page) => {
    await page.goto(base + "/en/encrypt-file");
    await hydrated(page, "encrypt-file");
    let s = scope(page, "encrypt-file");
    // The tool takes any file: its picker must not be limited to ZIPs (it was ".zip" alone).
    const filter = await s.locator("[data-tray] input[type=file]").first().getAttribute("accept");
    must(!filter, `the file picker only offers ${filter}`);
    await s.locator(FILE_IN).first().setInputFiles(join(FX, "two.pdf"));
    await s.locator("input[type=text], input[type=password], input:not([type])").first().fill("pw-123");
    const go = s.getByRole("button", { name: /^(Run|Process|Encrypt)/ });
    if (await go.count()) await go.first().click();
    const enc = await dl(page, () => s.getByRole("button", { name: /Download/ }).first().click(), dir);
    must(/\.(allkit|html)$/.test(enc), `saved as ${enc}`);
    await page.goto(base + "/en/decrypt-file");
    await hydrated(page, "decrypt-file");
    s = scope(page, "decrypt-file");
    await s.locator(FILE_IN).first().setInputFiles(enc);
    await s.locator("input[type=text], input[type=password], input:not([type])").first().fill("pw-123");
    const back = s.getByRole("button", { name: /^(Run|Process|Decrypt)/ });
    if (await back.count()) await back.first().click();
    const dec = await dl(page, () => s.getByRole("button", { name: /Download/ }).first().click(), dir);
    must(readFileSync(dec).equals(readFileSync(join(FX, "two.pdf"))), "decrypted bytes differ");
    return `${dec.split("/").pop()} identical to the original`;
  });

  // The home page's desk (src/components/HeroDrop.tsx) is the "drop anything"
  // since the redesign: a file goes in, the tools that take it come out, the
  // kit's after the main tools, and the one chosen opens with the file.
  const desk = async (page, file) => {
    await page.goto(base + "/en");
    await page.waitForFunction(() => Object.keys(document.querySelector("#desk-file") ?? {}).some((k) => k.startsWith("__react")));
    await page.locator("#desk-file").setInputFiles(join(FX, file));
    await page.waitForSelector(".desk-opts a.desk-opt[data-first]");
    return page.locator(".desk-opts a.desk-opt").evaluateAll((a) => a.map((x) => x.getAttribute("href")));
  };

  await t("drop anything: a CSV dropped on the home desk offers kit tools and loads the file", async (page) => {
    const offered = await desk(page, "data.csv");
    must(offered.includes("/en/csv-to-json"), `offered: ${offered.slice(0, 8)}`);
    await page.locator('.desk-opts a[href="/en/csv-to-json"]').click();
    await page.waitForSelector('[data-kit-tool="csv-to-json"] section textarea', { timeout: 15000 });
    const out = await page.locator('[data-kit-tool="csv-to-json"] section textarea').inputValue();
    must(/Chloé/.test(out), `csv-to-json didn't get the file: ${out.slice(0, 80)}`);
    return `${offered.length} tools offered; csv-to-json opened with the file`;
  });

  await t("drop anything: a PDF on the home desk goes to a main PDF tool", async (page) => {
    const offered = await desk(page, "two.pdf");
    const pick = offered.find((h) => /\/en\/(merge|compress|split)-pdf$/.test(h));
    must(pick, `no main PDF tool offered: ${offered.slice(0, 10)}`);
    await page.locator(`.desk-opts a[href="${pick}"]`).click();
    await page.waitForURL(new RegExp(pick));
    const name = await page.waitForFunction(() => document.body.innerText.includes("two.pdf"), null, { timeout: 15000 }).then(() => "file card shown", () => null);
    must(name, `${pick} opened without the file`);
    return `${pick}: ${name}`;
  });

  await t("drop anything: a file of an unknown type still gets the general tools", async (page) => {
    const p = join(FX, "unknown.qqq");
    writeFileSync(p, "x");
    await page.goto(base + "/en");
    await page.waitForFunction(() => Object.keys(document.querySelector("#desk-file") ?? {}).some((k) => k.startsWith("__react")));
    await page.locator("#desk-file").setInputFiles(p);
    await page.waitForSelector(".desk-opts a.desk-opt[data-first]");
    const opts = await page.locator(".desk-opts a.desk-opt").evaluateAll((a) => a.map((x) => x.getAttribute("href")));
    // Every file still gets the kit's tools for any file (inspect, checksum, encrypt…).
    must(opts.some((h) => /file-inspector|file-checksum/.test(h)), `offered for an unknown file: ${opts}`);
    return `unknown file: ${opts.length} general tools`;
  });

  // Favourites and recent tools show on their family's page (the home page has no shelf since the redesign).
  await t("favourites and recents survive a reload", async (page) => {
    await page.goto(base + "/en/base64", { waitUntil: "domcontentloaded", timeout: 60000 });
    await hydrated(page, "base64");
    await page.goto(base + "/en/developer-tools", { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForSelector('[data-kit="hash-generator"]');
    const star = page.locator('li:has([data-kit="hash-generator"]) button').first();
    await page.waitForFunction(() => Object.keys(document.querySelector('li:has([data-kit="hash-generator"]) button') ?? {}).some((k) => k.startsWith("__react")));
    await star.click();
    await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() => /Your favourites/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
    const shelves = page.locator("[data-tool-shelves]");
    await shelves.waitFor();
    const body = await shelves.innerText();
    const favs = await page.evaluate(() => localStorage.getItem("kit-favorites"));
    must(/hash-generator/.test(favs ?? ""), `favourites in storage: ${favs}`);
    must(/Your favourites/.test(body), "no favourites shelf on the family page");
    must(/Recently opened/.test(body), "no recents shelf on the family page");
    must(await shelves.locator('a[href="/en/hash-generator"]').count() === 1, "pinned tool missing from the shelf");
    must(await shelves.locator('a[href="/en/base64"]').count() === 1, "recent tool missing from the shelf");
    await star.click();
    await shelves.getByText("Your favourites", { exact: true }).waitFor({ state: "hidden" });
    return `favourites ${favs}; shelves shown`;
  });

  // The home page's directory (src/components/tools/ToolIndex.tsx): one search over every tool.
  await t("search: 'json' finds JSON tools, gibberish says nothing matches", async (page) => {
    await page.goto(base + "/en");
    const box = page.locator("input.dir-search-field");
    await page.waitForFunction(() => Object.keys(document.querySelector("input.dir-search-field") ?? {}).some((k) => k.startsWith("__react")));
    const links = () => page.locator(".dir a.tcard, #tools a.tcard, .dir a.dir-link").evaluateAll((a) => a.filter((x) => x.offsetParent).map((x) => x.getAttribute("href")));
    await box.fill("json");
    await page.waitForTimeout(300);
    const json = await links();
    await box.fill("zzqqxx");
    await page.waitForTimeout(300);
    const none = await page.locator(".index-none").count();
    const empty = (await links()).length;
    await box.fill("merge pdf");
    await page.waitForTimeout(300);
    const merge = await links();
    must(json.length > 5 && json.includes("/en/json-formatter"), `json → ${json.length}: ${json.slice(0, 6)}`);
    must(none && !empty, `gibberish → ${empty} links, message ${none}`);
    must(merge.includes("/en/merge-pdf"), `"merge pdf" → ${merge.slice(0, 6)}`);
    return `json → ${json.length} tools; gibberish → empty state; "merge pdf" → ${merge.length}`;
  });

  await browser.close();
}
if (server) server.kill();
process.exit(R.finish() ? 1 : 0);
