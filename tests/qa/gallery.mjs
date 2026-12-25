// The shared result gallery (src/components/ResultGallery.tsx), through the real UI.
//
//   node tests/qa/gallery.mjs [--browsers chromium] [--only <case regex>]
//
// Checks that what the gallery says is selected is exactly what lands in the
// ZIP, on a kit tool (Split Image) and a main PDF tool (PDF to JPG), at desktop
// and phone width (360 × 700). Pictures are drawn in the page, so the shared
// fixtures are never touched. Downloads are caught in the page (anchor clicks),
// never saved to disk. Results: tests/qa/.results/gallery-<browser>.json.
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { arg, base, engines, ensureServer, launch, must, recorder } from "./lib/common.mjs";

const only = arg("only") ? new RegExp(arg("only")) : null;
const server = await ensureServer();
const R = recorder("gallery");

// A PNG drawn in the page: stripes, so every tile differs.
const stripes = (page, w, h) => page.evaluate(async ([w, h]) => {
  const c = new OffscreenCanvas(w, h), g = c.getContext("2d");
  ["#d33", "#3a3", "#33d", "#dd3", "#3dd", "#d3d"].forEach((col, i) => { g.fillStyle = col; g.fillRect((i * w) / 6, 0, w / 6 + 1, h); });
  const b = await c.convertToBlob({ type: "image/png" });
  return btoa(String.fromCharCode(...new Uint8Array(await b.arrayBuffer())));
}, [w, h]).then((s) => Buffer.from(s, "base64"));

// Catch every save in the page: the blob behind each anchor click, read back as names.
const catchSaves = (page) => page.evaluate(() => {
  window.__saves = [];
  HTMLAnchorElement.prototype.click = function () { window.__saves.push(fetch(this.href).then((r) => r.blob()).then((blob) => ({ name: this.download, blob }))); };
});
// The names inside the last saved ZIP (central directory).
const lastZip = (page) => page.evaluate(async () => {
  const all = await Promise.all(window.__saves);
  const z = all.filter((s) => /\.zip$/i.test(s.name)).pop();
  if (!z) return null;
  const b = new Uint8Array(await z.blob.arrayBuffer()), v = new DataView(b.buffer);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  const names = [];
  for (let i = 0; i < n; i++) {
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    names.push(new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)));
    p += 46 + nl + xl + cl;
  }
  return { zip: z.name, names };
});

async function openKitSettings(page) {
  const toggle = page.locator(".kw-panel .tk-grab");
  if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
}
async function closeKitSettings(page) {
  const toggle = page.locator(".kw-panel .tk-grab");
  if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") === "true") await toggle.click();
}

const count = async (page) => (await page.locator("[data-gallery-count]").innerText()).replace(/\s+/g, " ").trim();

async function splitImage(page) {
  await page.goto(`${base}/en/split-image`, { waitUntil: "load" });
  await page.waitForSelector('[data-kit-tool="split-image"]', { timeout: 20000 });
  await page.locator('input[type="file"]').first().setInputFiles({ name: "stripes.png", mimeType: "image/png", buffer: await stripes(page, 600, 200) });
  await page.waitForSelector("[data-result-gallery]", { timeout: 30000 });
  // 3 columns × 1 row by default: 3 tiles. Unselect the middle one.
  const items = page.locator("[data-gallery-item]");
  must((await items.count()) === 3, `expected 3 tiles, got ${await items.count()}`);
  await items.nth(1).locator("[data-gallery-check]").click();
  const said = await count(page);
  must(/2\D+3/.test(said), `count says "${said}"`);
  await catchSaves(page);
  await page.locator("[data-gallery-zip]").click();
  await page.waitForFunction(() => window.__saves.length > 0, null, { timeout: 30000 });
  const z = await lastZip(page);
  must(z && z.names.length === 2, `ZIP holds ${z?.names.length}: ${z?.names.join(", ")}`);
  const kept = [await items.nth(0).getAttribute("data-gallery-item"), await items.nth(2).getAttribute("data-gallery-item")];
  must(kept.every((n) => z.names.includes(n)), `ZIP ${z.names.join(", ")} ≠ selected ${kept.join(", ")}`);
  // Invert: only the middle one; select all: 3.
  await page.getByRole("button", { name: "Invert", exact: true }).click();
  must(/^1\D/.test(await count(page)), `after invert: ${await count(page)}`);
  await page.locator("[data-gallery-zip]").click();
  await page.waitForFunction(() => window.__saves.length > 1, null, { timeout: 30000 });
  const z2 = await lastZip(page);
  must(z2.names.length === 1 && z2.names[0] === (await items.nth(1).getAttribute("data-gallery-item")), `inverted ZIP: ${z2.names.join(", ")}`);
  // The lightbox opens on the clicked tile and steps with the arrow keys.
  const preview = items.nth(0).getByRole("button", { name: /^Open / });
  const dialog = page.getByRole("dialog");
  // Scroll the tile into the space between the sticky header and download bar.
  // A real pointer must be able to open it; a synthetic event would mask overlap.
  const point = await preview.evaluate((el) => {
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const { left, top, width, height } = el.getBoundingClientRect();
    for (const fy of [0.5, 0.25, 0.75]) {
      for (const fx of [0.5, 0.25, 0.75]) {
        const x = left + width * fx, y = top + height * fy;
        if (el.contains(document.elementFromPoint(x, y))) return { x, y };
      }
    }
    return null;
  });
  must(point, "the sticky chrome covers the tile after ordinary scrolling");
  await page.mouse.click(point.x, point.y);
  await dialog.waitFor({ timeout: 5000 });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached", timeout: 5000 });
  await preview.press("Enter");
  await dialog.waitFor({ timeout: 5000 });
  must((await dialog.innerText()).includes("1 / 3"), "lightbox position");
  await page.keyboard.press("ArrowRight");
  must((await dialog.innerText()).includes("2 / 3"), "arrow key didn't step");
  const firstControl = dialog.getByRole("checkbox");
  const lastControl = dialog.locator("button").last();
  await lastControl.focus();
  await page.keyboard.press("Tab");
  must(await firstControl.evaluate((el) => el === document.activeElement), "Tab escaped the lightbox");
  await page.keyboard.press("Shift+Tab");
  must(await lastControl.evaluate((el) => el === document.activeElement), "Shift+Tab did not wrap to the last control");
  const close = dialog.getByRole("button", { name: "Close", exact: true });
  await close.press("Space");
  await dialog.waitFor({ state: "detached", timeout: 5000 });
  must(await preview.evaluate((el) => el === document.activeElement), "Space on Close did not restore focus to the originating tile");
  must(/^1\D/.test(await count(page)), "Space on Close changed the result selection");
  // Naming template: the names shown are the names zipped; off again gives the tool's own.
  const own = await items.evaluateAll((els) => els.map((e) => e.getAttribute("data-gallery-item")));
  await page.getByRole("button", { name: "All", exact: true }).click();
  const naming = page.locator("[data-gallery-naming]");
  if (!(await naming.isVisible())) await page.locator("[data-gallery-bar] summary").click();
  await naming.check();
  await page.locator("[data-result-gallery] [data-naming] input").first().fill("tile-{n:2}-{w}x{h}-{name}");
  await page.waitForFunction(() => document.querySelector("[data-gallery-item]")?.getAttribute("data-gallery-item") === "tile-01-200x200-stripes.jpg", null, { timeout: 10000 });
  await page.locator("[data-gallery-zip]").press("Enter");
  await page.waitForFunction(() => window.__saves.length > 2, null, { timeout: 30000 });
  const z3 = await lastZip(page);
  must(z3.names.join() === "tile-01-200x200-stripes.jpg,tile-02-200x200-stripes.jpg,tile-03-200x200-stripes.jpg", `named ZIP: ${z3.names.join(", ")}`);
  await page.locator("[data-gallery-naming]").uncheck();
  await page.waitForFunction((expected) => {
    const actual = Array.from(document.querySelectorAll("[data-result-gallery] [data-gallery-item]"), (el) => el.getAttribute("data-gallery-item"));
    return actual.length === expected.length && actual.every((name, i) => name === expected[i]);
  }, own, { timeout: 10000 });
  const back = await items.evaluateAll((els) => els.map((e) => e.getAttribute("data-gallery-item")));
  must(back.join() === own.join(), `names after turning the template off: ${back.join(", ")}`);
  return `ZIP ${z.names.join(", ")} · inverted ${z2.names[0]} · named ${z3.names[0]}`;
}

async function pdfToJpg(page) {
  const pdf = Buffer.from(threePagePdf());
  await page.goto(`${base}/en/pdf-to-jpg`, { waitUntil: "load" });
  await page.locator('input[type="file"]').first().setInputFiles({ name: "three.pdf", mimeType: "application/pdf", buffer: pdf });
  const run = page.locator("main :is(aside.card, [data-sticky-action]) button.btn-primary").first();
  await run.waitFor({ timeout: 30000 });
  await run.click();
  await page.waitForSelector("[data-result-gallery]", { timeout: 60000 });
  const items = page.locator("[data-gallery-item]");
  must((await items.count()) === 3, `expected 3 pages, got ${await items.count()}`);
  await page.getByRole("button", { name: "None", exact: true }).click();
  await items.nth(2).locator("[data-gallery-check]").click();
  must(/^1\D/.test(await count(page)), `count: ${await count(page)}`);
  await catchSaves(page);
  await page.locator("[data-gallery-zip]").click();
  await page.waitForFunction(() => window.__saves.length > 0, null, { timeout: 30000 });
  const z = await lastZip(page);
  must(z.names.length === 1 && z.names[0] === (await items.nth(2).getAttribute("data-gallery-item")), `ZIP: ${z.names.join(", ")}`);
  return `ZIP ${z.names[0]}`;
}

// A 10-second clip: a moving test card for 6 s, then 2 s of red and 2 s of blue
// (cuts at 6 s and 8 s), a keyframe every second. Made with ffmpeg once.
let clip;
function scenesClip() {
  if (clip) return clip;
  const out = join(tmpdir(), `qa-scenes-${process.pid}.mp4`);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=30:duration=6", "-f", "lavfi", "-i", "color=c=red:size=640x360:rate=30:duration=2", "-f", "lavfi", "-i", "color=c=blue:size=640x360:rate=30:duration=2",
    "-filter_complex", "[0][1][2]concat=n=3:v=1:a=0,format=yuv420p", "-c:v", "libx264", "-g", "30", "-movflags", "+faststart", out]);
  clip = readFileSync(out);
  rmSync(out);
  return clip;
}

// Video to Images: scene changes find the two cuts, keyframes are the file's
// own, skipping repeats drops the still parts, and what's ticked is what's zipped.
async function videoFrames(page) {
  await page.goto(`${base}/en/video-frame-extractor`, { waitUntil: "load" });
  await page.locator('input[type="file"]').first().setInputFiles({ name: "scenes.mp4", mimeType: "video/mp4", buffer: scenesClip() });
  await page.waitForSelector("[data-vframes-run]", { timeout: 30000 });
  const mode = page.locator("[data-vframes-mode]");
  const names = () => page.locator("[data-gallery-item]").evaluateAll((els) => els.map((e) => e.getAttribute("data-gallery-item")));
  const run = async () => {
    await page.locator("[data-vframes-run]").click();
    await page.locator("[data-vframes-run]").waitFor({ timeout: 120000 });
    await page.waitForSelector("[data-result-gallery]", { timeout: 10000 });
    return names();
  };
  await mode.selectOption("scenes");
  const sc = await run();
  must(sc.length === 3 && /00\.000/.test(sc[0]) && /06\.000/.test(sc[1]) && /08\.000/.test(sc[2]), `scenes: ${sc.join(", ")}`);
  await mode.selectOption("keyframes");
  const kf = await run();
  must(kf.length === 10, `keyframes: ${kf.length}`);
  await mode.selectOption("frames");
  await page.getByRole("spinbutton", { name: /^Every \(frames\)/ }).fill("1");
  await page.getByRole("slider", { name: /^Repeats/ }).fill("5");
  const rp = await run();
  must(rp.length > 60 && rp.length < 200 && /repeats skipped/.test(await count(page)), `repeats: ${rp.length} · ${await count(page)}`);
  await page.getByRole("slider", { name: /^Repeats/ }).fill("0");
  await mode.selectOption("count");
  await page.getByRole("spinbutton", { name: "Frames", exact: true }).fill("4");
  await page.locator("[data-naming] input").first().fill("shot-{n:2}-{w}x{h}");
  const ct = await run();
  must(ct.join() === "shot-01-640x360.jpg,shot-02-640x360.jpg,shot-03-640x360.jpg,shot-04-640x360.jpg", `count + names: ${ct.join(", ")}`);
  await page.locator("[data-gallery-item]").nth(1).locator("[data-gallery-check]").click();
  await catchSaves(page);
  await page.locator("[data-gallery-zip]").click();
  await page.waitForFunction(() => window.__saves.length > 0, null, { timeout: 30000 });
  const z = await lastZip(page);
  must(z.names.join() === "shot-01-640x360.jpg,shot-03-640x360.jpg,shot-04-640x360.jpg", `ZIP: ${z.names.join(", ")}`);
  return `scenes ${sc.length} · keyframes ${kf.length} · repeats-skipped ${rp.length} · ZIP ${z.names.length}`;
}

// The input tray: a ZIP is opened (keeping only pictures), a broken file fails on
// its own with a reason and a Retry while the rest are done, sorting and the
// keyboard reorder change the order the results come out in.
async function tray(page) {
  await page.goto(`${base}/en/image-compressor`, { waitUntil: "load" });
  await page.waitForSelector("[data-tray]", { timeout: 20000 });
  const { zipSync } = await import("fflate");
  const big = await stripes(page, 300, 200), small = await stripes(page, 60, 40);
  const zip = Buffer.from(zipSync({ "pics/b-big.png": new Uint8Array(big), "pics/a-small.png": new Uint8Array(small), "notes.txt": new TextEncoder().encode("hi") }));
  await page.locator("[data-tray] input[type=file]").first().setInputFiles([
    { name: "bundle.zip", mimeType: "application/zip", buffer: zip },
    { name: "c-broken.png", mimeType: "image/png", buffer: Buffer.from([1, 2, 3]) },
  ]);
  await page.waitForFunction(() => document.querySelectorAll("[data-tray-status=done]").length === 2 && document.querySelector("[data-tray-status=failed]"), null, { timeout: 30000 });
  const rows = () => page.locator("[data-tray-item]").evaluateAll((els) => els.map((e) => e.getAttribute("data-tray-item")));
  must((await rows()).join() === "b-big.png,a-small.png,c-broken.png", `tray: ${(await rows()).join(", ")}`);
  must(await page.locator("[data-tray]").getByRole("status").filter({ hasText: /left out/i }).count() === 1, "the .txt in the ZIP wasn't reported");
  must(await page.locator("[data-tray-retry]").count() === 1, "no Retry on the failed file");
  must(/3 files .* 1 failed/.test(await page.locator("[data-tray-limits]").innerText()), "limits line");
  const failedGroup=page.getByRole("button",{name:"Retry failed (1)"});
  await failedGroup.click();
  await failedGroup.waitFor();
  must(await page.locator("[data-gallery-item]").count()===2,"retry changed successful files");
  await page.locator("[data-tray-sort]").selectOption("name");
  must((await rows()).join() === "a-small.png,b-big.png,c-broken.png", `sorted: ${(await rows()).join(", ")}`);
  await page.waitForFunction(() => document.querySelector("[data-gallery-item]")?.getAttribute("data-gallery-item")?.replace(/\.[^.]+$/, "") === "a-small", null, { timeout: 30000 });
  // Keyboard: lift the first, move it one place on, drop it.
  const handle = page.locator("[data-tray-item]").first().getByRole("button", { name: /^Move / });
  await handle.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await handle.focus();
  await page.keyboard.press("Space");
  await page.waitForSelector("[data-tray-item] [aria-roledescription=sortable][aria-pressed=true]", { timeout: 5000 });
  // Wait for the document key listener and sortable layout after the lift.
  const { dir, resting } = await page.locator("[data-tray-item]").evaluateAll(async ([first, second]) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const a = first.getBoundingClientRect(), b = second.getBoundingClientRect();
    return { dir: Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? "ArrowRight" : "ArrowDown", resting: second.style.transform };
  });
  await page.keyboard.press(dir);
  // The live announcement can change on pickup alone; require the neighbor to move.
  await page.waitForFunction((before) => {
    const neighbor = document.querySelector('[data-tray-item="b-big.png"]');
    return !!neighbor && !!neighbor.style.transform && neighbor.style.transform !== before;
  }, resting, { timeout: 5000 }).catch(async (error) => { throw new Error(`keyboard ${dir} did not displace b-big.png; tray ${await rows()}`, { cause: error }); });
  await page.keyboard.press("Space");
  await page.waitForFunction(() => document.querySelector("[data-tray-item]")?.getAttribute("data-tray-item") === "b-big.png", null, { timeout: 5000 })
    .catch(async (error) => { throw new Error(`keyboard drop did not reorder tray: ${await rows()}`, { cause: error }); });
  await page.waitForFunction(() => document.querySelector("[data-gallery-item]")?.getAttribute("data-gallery-item")?.replace(/\.[^.]+$/, "") === "b-big", null, { timeout: 30000 });
  return `tray ${(await rows()).join(", ")}`;
}

// Before/after: the three compare views, the size change, and the first-file preview
// mode of a batch tool; then every page of a PDF result.
async function compare(page) {
  await page.goto(`${base}/en/image-compressor`, { waitUntil: "load" });
  await page.waitForSelector("[data-tray]", { timeout: 20000 });
  await page.locator("[data-tray] input[type=file]").first().setInputFiles([
    { name: "a.png", mimeType: "image/png", buffer: await stripes(page, 400, 300) },
    { name: "b.png", mimeType: "image/png", buffer: await stripes(page, 300, 200) },
  ]);
  await page.waitForFunction(() => document.querySelectorAll("[data-gallery-item]").length === 2, null, { timeout: 30000 });
  await page.locator("[data-gallery-item]").first().locator("button").first().click();
  const dialog = page.getByRole("dialog");
  must(await dialog.locator("[data-compare=slider]").count() === 1, "slider view missing");
  const slider = dialog.getByRole("slider");
  const split = Number(await slider.inputValue());
  await slider.press("ArrowRight");
  must(Number(await slider.inputValue()) > split, "the lightbox took the comparison slider’s arrow key");
  must((await dialog.innerText()).includes("1 / 2"), "adjusting the slider switched results");
  must(/\d+% (smaller|larger)/.test(await dialog.locator("[data-size-delta]").innerText()), "size change missing");
  await dialog.locator("[data-compare-mode=side]").click();
  must(await dialog.locator("[data-compare=side] img").count() === 2, "side by side needs two pictures");
  await dialog.locator("[data-compare-mode=result]").click();
  must(await dialog.locator("[data-compare]").count() === 0, "result-only still compares");
  await page.keyboard.press("Escape");
  // First-file preview: one result, then all of them.
  await openKitSettings(page);
  await page.locator("[data-kit-first-toggle]").check();
  const opened = page.locator(".kw-panel[data-sheet=open] .tk-grab");
  if (await opened.isVisible()) await opened.click();
  await page.waitForSelector("[data-kit-preview-note]", { timeout: 30000 });
  must(/a\.png/.test(await page.locator("[data-kit-preview-note]").innerText()), "preview note names the wrong file");
  await page.locator("[data-kit-run]").click();
  await closeKitSettings(page);
  await page.waitForFunction(() => document.querySelectorAll("[data-gallery-item]").length === 2 && !document.querySelector("[data-kit-preview-note]"), null, { timeout: 30000 });
  // Use a second tab for the PDF. Leaving the Compressor open lets its
  // background encoder warm-up finish, instead of aborting it on navigation.
  const pdf = await page.context().newPage();
  await pdf.goto(`${base}/en/rotate-pdf`, { waitUntil: "load" });
  await pdf.locator('input[type="file"]').first().setInputFiles({ name: "three.pdf", mimeType: "application/pdf", buffer: Buffer.from(threePagePdf()) });
  const run = pdf.locator("main :is(aside.card, [data-sticky-action]) button.btn-primary").first();
  await run.waitFor({ timeout: 30000 });
  await run.click();
  await pdf.waitForSelector("[data-pdf-pages='3']", { timeout: 60000 });
  await pdf.locator("[data-pdf-pages] > button").click();
  must(await pdf.locator("[data-pdf-pages] ol li").count() === 3, "not every page shown");
  await pdf.locator("[data-pdf-pages] ol li button").nth(2).click();
  must((await pdf.getByRole("dialog").innerText()).includes("3 / 3"), "page viewer position");
  return "slider, side by side, result · first-file preview · 3 PDF pages";
}

// The fast path used to allow export before the page plan existed. A slow
// first worker load makes that deterministic, rather than depending on CI load.
async function rotateWhileReading(page) {
  let release;
  let requested;
  const hold = new Promise((resolve) => { release = resolve; });
  const workerStarted = new Promise((resolve) => { requested = resolve; });
  await page.route("**/pdf.worker.min.mjs", async (route) => {
    requested();
    await hold;
    await route.continue();
  });
  try {
    await page.goto(`${base}/en/rotate-pdf`, { waitUntil: "load" });
    await page.waitForFunction(() => {
      const input = document.querySelector('main input[type="file"]');
      return input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
    });
    await page.locator('main input[type="file"]').first().setInputFiles({
      name: "three.pdf", mimeType: "application/pdf", buffer: Buffer.from(threePagePdf()),
    });
    const run = page.locator("[data-sticky-action]").getByRole("button", { name: "Rotate PDF", exact: true });
    await run.waitFor({ timeout: 30000 });
    let timeout;
    try {
      await Promise.race([workerStarted, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error("PDF worker request not seen")), 30000);
      })]);
    } finally { clearTimeout(timeout); }
    must(await run.isDisabled(), "Rotate PDF can export before it knows which pages to keep");
    must(await page.locator("#ws-plan-status").isVisible(), "reading state isn't visible");
    release();

    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), run.click()]);
    const doc = await PDFDocument.load(readFileSync(await download.path()));
    const angles = doc.getPages().map((p) => p.getRotation().angle);
    must(angles.join(",") === "90,90,90", `wrong download pages or rotation: ${JSON.stringify(angles)}`);
    const pages = page.locator("[data-pdf-pages='3']");
    await pages.locator(":scope > button").click();
    const pageThree = pages.getByRole("button", { name: "Page 3", exact: true });
    await pageThree.press("Enter");
    const viewer = page.getByRole("dialog");
    must((await viewer.innerText()).includes("3 / 3"), "page viewer position");
    await viewer.locator('[data-page-view] [data-pdf-thumb="ready"] img').waitFor();
    await viewer.locator("button:visible:not(:disabled)").last().focus();
    await page.keyboard.press("Tab");
    must(await viewer.evaluate((el) => el.contains(document.activeElement)), "Tab escaped PDF page preview");
    await page.keyboard.press("Escape");
    await viewer.waitFor({ state: "detached" });
    must(await pageThree.evaluate((el) => el === document.activeElement), "PDF preview did not restore focus to page 3");
    return "blocked while reading · 3 downloaded 90° pages · page 3 drawn · modal keyboard focus contained and restored";
  } finally { release(); }
}

// Settings polish: one setting's Reset, undo and redo (buttons and Ctrl+Z), a saved
// preset, the shortcut list; and Stop part-way through a batch keeps what's done.
async function polish(page) {
  await page.goto(`${base}/en/image-compressor`, { waitUntil: "load" });
  await page.waitForSelector("[data-tray]", { timeout: 20000 });
  await openKitSettings(page);
  const q = page.locator(".kw-panel #opt-q");
  if (!(await q.isVisible())) await page.locator(".kw-panel details:has(#opt-q) > summary").click();
  const val = () => q.inputValue();
  const start = await val();
  await q.fill("0.4");
  must(await page.locator("[data-opt-reset]").count() === 1, "no Reset beside the changed setting");
  await page.locator("[data-kit-undo]").click();
  must(await val() === start, `undo gave ${await val()}`);
  await page.locator("[data-kit-redo]").click();
  must(await val() === "0.4", `redo gave ${await val()}`);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("ControlOrMeta+z");
  must(await val() === start, `Ctrl+Z gave ${await val()}`);
  await q.fill("0.5");
  await page.locator("[data-presets]").getByRole("button", { name: "Save…", exact: true }).click();
  await page.locator("[data-presets]").getByRole("textbox", { name: "Preset name", exact: true }).fill("Half");
  await page.locator("[data-presets] form button[type=submit]").click();
  await page.locator("[data-opt-reset]").click();
  must(await val() === start, "one setting's Reset didn't go back");
  await page.locator("[data-presets] select").selectOption("Half");
  must(await val() === "0.5", "preset didn't apply");
  await page.locator("[data-presets]").getByRole("button", { name: "Save…", exact: true }).focus();
  await page.keyboard.press("?");
  must(await page.locator("[data-kit-shortcuts]").count() === 1, "no shortcut list on ?");
  await closeKitSettings(page);
  // Stop: 30 large pictures, stop after a few.
  const files = [];
  for (let i = 0; i < 30; i++) files.push({ name: `p${String(i).padStart(2, "0")}.png`, mimeType: "image/png", buffer: await stripes(page, 1600, 1200) });
  await page.locator("[data-tray] input[type=file]").first().setInputFiles(files);
  await page.waitForFunction(() => document.querySelectorAll("[data-tray-status=done]").length >= 3 && document.querySelector("[data-kit-stop]"), null, { timeout: 60000 });
  await page.locator("[data-kit-stop]").click();
  await page.waitForSelector("[data-kit-stopped]", { timeout: 30000 });
  const n = await page.locator("[data-gallery-item]").count();
  must(n >= 3 && n < 30 && /Stopped: \d+ not done/.test(await page.locator("[data-gallery-count]").innerText()), `after Stop: ${n} kept · ${await page.locator("[data-gallery-count]").innerText()}`);
  return `undo/redo/preset/reset ok · stopped with ${n} of 30 kept`;
}

// The smallest valid 3-page PDF, with an xref table that has the right offsets.
function threePagePdf() {
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>"];
  for (let i = 0; i < 3; i++) objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents ${6 + i} 0 R >>`);
  for (let i = 0; i < 3; i++) { const s = `0 ${0.3 * i} 0.8 rg 20 20 160 160 re f`; objs.push(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`); }
  let out = "%PDF-1.4\n";
  const offs = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

async function csvSplitPhone(page) {
  const response = await page.goto(`${base}/en/csv-split-file`, { waitUntil: "domcontentloaded" });
  must(response?.ok(), `HTTP ${response?.status()}`);
  const workspace = page.locator('[data-kit-tool="csv-split-file"]');
  const handle = workspace.locator(".tk-grab");
  await handle.click();
  await workspace.locator("#opt-by").selectOption("parts");
  await workspace.locator("#opt-k").fill("3");
  await workspace.locator('input[type="file"]:not([webkitdirectory])').first().setInputFiles({
    name: "sample.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("id,label\n1,a\n2,b\n3,c\n4,d\n5,e\n6,f\n"),
  });
  const gallery = workspace.locator("[data-result-gallery]");
  await gallery.locator("[data-gallery-item]").nth(2).waitFor();
  must(await handle.getAttribute("aria-expanded") === "true", "settings should stay open");
  // An ordinary pointer click, no force and no test-only scroll override.
  const [download] = await Promise.all([page.waitForEvent("download"), gallery.locator("[data-gallery-zip]").click()]);
  must(await handle.getAttribute("aria-expanded") === "true", "downloading should not close settings");
  const parts = unzipSync(readFileSync(await download.path()));
  const names = Object.keys(parts).sort();
  must(names.join("|") === "sample-part1.csv|sample-part2.csv|sample-part3.csv", JSON.stringify(names));
  const rows = names.flatMap((name) => {
    const [header, ...data] = strFromU8(parts[name]).trim().split(/\r?\n/);
    must(header === "id,label" && data.length === 2, `${name}: ${JSON.stringify([header, ...data])}`);
    return data;
  });
  must(rows.join("|") === "1,a|2,b|3,c|4,d|5,e|6,f", JSON.stringify(rows));
  return "three ordered CSV files downloaded with the phone settings open";
}

// A live calculator paints a default result asynchronously. A user who
// presses Settings while that happens must not end up releasing over the result.
async function workingDaysPhoneSettings(page) {
  await page.addInitScript(() => {
    if (!location.pathname.endsWith("/working-days")) return;
    const timeout = window.setTimeout.bind(window);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    let open = false;
    window.__allowWorkingDaysResult = () => { open = true; release(); };
    window.setTimeout = (fn, delay, ...args) => !open && delay === 120 && typeof fn === "function"
      ? timeout(() => void held.then(() => fn(...args)), delay)
      : timeout(fn, delay, ...args);
  });
  await page.goto(base + "/en/working-days", { waitUntil: "domcontentloaded" });
  const tool = page.locator('[data-kit-tool="working-days"]');
  const handle = tool.locator("button.tk-grab");
  const outcome = tool.locator("section.kw-out dl");
  await handle.waitFor();
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-kit-tool="working-days"] button.tk-grab');
    const key = b && Object.keys(b).find((p) => p.startsWith("__reactProps"));
    return key && typeof b[key]?.onClick === "function";
  });
  must(await outcome.count() === 0, "default result was not held");
  const before = await handle.boundingBox();
  must(before, "settings handle has no box before the result");
  await page.evaluate(() => window.__allowWorkingDaysResult());
  await outcome.waitFor();
  const after = await handle.boundingBox();
  const center = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
  // Test the actual target coordinates before triggering any input. The old
  // layout displaced this button by ~190px, redirecting an in-flight click.
  must(after && Math.abs(after.y - before.y) < 2, "live output moved the Settings handle: " + before.y + " → " + after?.y);
  must(after && center.x >= after.x && center.x < after.x + after.width, "live output moved the Settings handle horizontally");
  // Route reveal animations can postpone hit testing even after hydration.
  // Let the resulting control become actionable, then click the original point.
  await handle.click({ trial: true });
  const originHit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest("button.tk-grab"), center);
  must(originHit, "the original Settings point does not hit the control");
  await page.mouse.click(center.x, center.y);
  const state = async (open) => {
    await tool.locator(open ? 'aside[data-sheet="open"]' : 'aside[data-sheet="shut"]').waitFor();
    must(await handle.getAttribute("aria-expanded") === String(open), "settings ARIA state disagreed with the sheet");
  };
  await state(true);
  await handle.tap();
  await state(false);
  await handle.tap();
  await state(true);
  await handle.press("Enter");
  await state(false);
  await handle.press("Space");
  await state(true);
  await tool.locator("#opt-a").fill("2026-12-14");
  await tool.locator("#opt-b").fill("2026-12-21");
  await tool.getByRole("checkbox", { name: "Saturday is a working day" }).check();
  await page.waitForFunction(() => {
    const stats = document.querySelector('[data-kit-tool="working-days"] .kw-out dl');
    const days = [...(stats?.querySelectorAll("dt") ?? [])].find((el) => el.textContent === "Working days");
    return days?.nextElementSibling?.textContent === "7";
  });
  const panel = await tool.locator("aside.kw-panel").boundingBox();
  const result = await outcome.boundingBox();
  must(panel && result && result.y >= panel.y + panel.height, "mobile result overlaps settings");
  return "settings stay put across delayed output · pointer, touch and keyboard · 7 working days";
}

async function workingDaysDesktopSettings(page) {
  await page.goto(base + "/en/working-days", { waitUntil: "domcontentloaded" });
  const tool = page.locator('[data-kit-tool="working-days"]');
  const preview = tool.locator("section.kw-out dl");
  await preview.waitFor();
  const panel = await tool.locator("aside.kw-panel").boundingBox();
  const result = await preview.boundingBox();
  must(panel && result && panel.x >= result.x + result.width, "desktop settings no longer sit beside the result");
  must(await tool.locator("#opt-a").isVisible(), "desktop fields are not visible");
  return "desktop settings stay visible beside the result";
}

const CASES = [
  ["Working Days phone settings stay put as results render", workingDaysPhoneSettings, { width: 390, height: 850 }],
  ["Working Days desktop settings stay beside results", workingDaysDesktopSettings, { width: 1280, height: 850 }],
  ["CSV split phone download with settings open", csvSplitPhone, { width: 390, height: 844 }],
  ["split-image desktop", splitImage, { width: 1280, height: 900 }],
  ["split-image phone", splitImage, { width: 360, height: 700 }],
  ["pdf-to-jpg desktop", pdfToJpg, { width: 1280, height: 900 }],
  ["pdf-to-jpg phone", pdfToJpg, { width: 360, height: 700 }],
  ["tray desktop", tray, { width: 1280, height: 900 }],
  ["tray phone", tray, { width: 360, height: 700 }],
  ["compare desktop", compare, { width: 1280, height: 900 }],
  ["compare phone", compare, { width: 360, height: 700 }],
  ["rotate phone waits for page plan", rotateWhileReading, { width: 360, height: 700 }],
  ["polish desktop", polish, { width: 1280, height: 900 }],
  ["polish phone", polish, { width: 360, height: 700 }],
  ["video-frames desktop", videoFrames, { width: 1280, height: 900 }],
  ["video-frames phone", videoFrames, { width: 360, height: 700 }],
];

for (const engine of engines()) {
  const browser = await launch(engine);
  for (const [name, fn, viewport] of CASES.filter(([n]) => !only || only.test(n))) {
    await R.test(engine, name, async () => {
      const ctx = await browser.newContext({ viewport, ...(fn === rotateWhileReading ? { serviceWorkers: "block" } : {}), ...(viewport.width < 500 ? { isMobile: engine !== "firefox", hasTouch: true } : {}) });
      const errors = [];
      ctx.on("page", (tab) => tab.on("pageerror", (e) => errors.push(e.message.slice(0, 160))));
      const page = await ctx.newPage();
      try {
        const detail = await fn(page);
        // No sideways scrolling at phone width.
        if (viewport.width < 500) for (const tab of ctx.pages()) {
          const wide = await tab.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          must(wide <= 1, `page scrolls sideways by ${wide}px at ${viewport.width}px`);
        }
        must(!errors.length, `page errors: ${errors.join(" | ")}`);
        return { ok: true, detail };
      } finally { await ctx.close(); }
    });
  }
  await browser.close();
}
process.exitCode = R.finish() ? 1 : 0;
server?.kill();
