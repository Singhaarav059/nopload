// Every target of every family converter, from one sample each: Convert Images
// (pictures and PDF in, every picture format and PDF out), Convert Data, Convert
// Text Formats (with PDF, Word, RTF and EPUB), and Convert Audio & Video. Each
// result is checked by its first bytes (or its text) and, where a decoder exists
// outside the site, decoded back: ffmpeg for pictures, sound and video, pdf-lib
// for PDFs, JSZip for Word and EPUB, js-yaml for YAML. Then the old one-pair
// pages (and the new ones) must open their converter set to their pair, and a
// file dropped on the converter must set From to its own format.
//
//   npm run build:static && node scripts/serve-static.mjs out 3202 &
//   node tests/e2e/convert-all.mjs [chromium]
//
// ffmpeg (on PATH) makes the video sample and decodes results; without it those
// checks say so and the bytes are still checked.
import JSZip from "jszip";
import yaml from "js-yaml";
import { PDFDocument } from "pdf-lib";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open, pick, suite } from "./kit.mjs";

const tmp = mkdtempSync(join(tmpdir(), "convert-all-"));
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
// A one-second 160×120 H.264 + AAC clip to convert from.
const clip = join(tmp, "clip.mp4");
if (hasFfmpeg) execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=160x120:rate=15", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "-y", clip]);

const hex = (b, n = 16) => [...b.subarray(0, n)].map((x) => x.toString(16).padStart(2, "0")).join(" ");
const ascii = (b, at, s) => b.subarray(at, at + s.length).toString("latin1") === s;
// Decodes `bytes` (named `name`) with ffmpeg: null when it reads, else its complaint.
const ffDecode = (bytes, name, args = []) => {
  if (!hasFfmpeg) return null;
  const f = join(tmp, name);
  writeFileSync(f, bytes);
  const r = spawnSync("ffmpeg", ["-v", "error", ...args, "-i", f, "-f", "null", "-"], { encoding: "utf8" });
  return r.status === 0 ? null : (r.stderr || "ffmpeg failed").split("\n")[0];
};
const zipOf = async (b) => JSZip.loadAsync(b);

// What each image target must start with, and whether ffmpeg should read it back.
const IMG = {
  jpeg: [(b) => b[0] === 0xff && b[1] === 0xd8, "jpg"], png: [(b) => ascii(b, 1, "PNG"), "png"], webp: [(b) => ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP"), "webp"],
  avif: [(b) => ascii(b, 4, "ftyp") && /avi[fs]/.test(b.subarray(8, 12).toString("latin1")), null], jxl: [(b) => (b[0] === 0xff && b[1] === 0x0a) || ascii(b, 4, "JXL "), null],
  gif: [(b) => ascii(b, 0, "GIF8"), "gif"], bmp: [(b) => ascii(b, 0, "BM"), "bmp"], tiff: [(b) => ascii(b, 0, "II*\0") || ascii(b, 0, "MM\0*"), "tif"],
  ico: [(b) => b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0, "ico"], cur: [(b) => b[0] === 0 && b[1] === 0 && b[2] === 2 && b[3] === 0, null],
  pdf: [(b) => ascii(b, 0, "%PDF-"), null], svg: [(b) => /^<svg[\s\S]*data:image\/png;base64,/.test(b.toString("utf8")), null],
  icns: [(b) => ascii(b, 0, "icns") && b.readUInt32BE(4) === b.length && ascii(b, 16, "\x89PNG"), null],
  tga: [(b) => b[2] === 10 && b[16] === 32 && b.subarray(-18).toString("latin1").startsWith("TRUEVISION-XFILE"), "tga"],
  qoi: [(b) => ascii(b, 0, "qoif"), "qoi"], ppm: [(b) => ascii(b, 0, "P6\n"), "ppm"], pgm: [(b) => ascii(b, 0, "P5\n"), "pgm"], pbm: [(b) => ascii(b, 0, "P4\n"), "pbm"],
  pam: [(b) => ascii(b, 0, "P7\n"), "pam"], pcx: [(b) => b[0] === 0x0a && b[1] === 5 && b[65] === 3, "pcx"], xbm: [(b) => /#define \w+_width \d+/.test(b.toString("latin1")), "xbm"],
};

const AUDIO = {
  mp3: (b) => ascii(b, 0, "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0), wav: (b) => ascii(b, 0, "RIFF") && ascii(b, 8, "WAVE"),
  m4a: (b) => ascii(b, 4, "ftyp"), aac: (b) => b[0] === 0xff && (b[1] & 0xf6) === 0xf0, ogg: (b) => ascii(b, 0, "OggS"), opus: (b) => ascii(b, 0, "OggS"),
  flac: (b) => ascii(b, 0, "fLaC"), aiff: (b) => ascii(b, 0, "FORM") && ascii(b, 8, "AIFF"), awebm: (b) => b.readUInt32BE(0) === 0x1a45dfa3,
  mka: (b) => b.readUInt32BE(0) === 0x1a45dfa3, caf: (b) => ascii(b, 0, "caff"), au: (b) => ascii(b, 0, ".snd"),
};
const VIDEO = {
  mp4: (b) => ascii(b, 4, "ftyp"), mov: (b) => ascii(b, 4, "ftyp") || ascii(b, 4, "moov") || ascii(b, 4, "wide"), mkv: (b) => b.readUInt32BE(0) === 0x1a45dfa3,
  webm: (b) => b.readUInt32BE(0) === 0x1a45dfa3, ts: (b) => b[0] === 0x47 && b[188] === 0x47, gif: (b) => ascii(b, 0, "GIF8"),
};

const until = async (page, fn, what, ms = 60000) => {
  const t0 = Date.now();
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out: ${what}`); await page.waitForTimeout(150); }
};
const bar = (page) => page.locator("[data-kit-convert]");
const sides = (page) => [bar(page).locator("select").nth(0), bar(page).locator("select").nth(1)];
const out = (page) => page.locator("section[aria-live]");
// The result saved through its first Download button; a ZIP is opened for its first file.
async function saved(page) {
  const btn = out(page).getByRole("button", { name: /download|save/i }).first();
  await btn.waitFor({ timeout: 60000 });
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), btn.click()]);
  const chunks = [];
  for await (const c of await d.createReadStream()) chunks.push(c);
  let name = d.suggestedFilename(), bytes = Buffer.concat(chunks);
  if (name.endsWith(".zip") && !/\.(docx|epub|xlsx)$/.test(name)) {
    const z = await zipOf(bytes), first = Object.values(z.files).find((f) => !f.dir);
    name = first.name; bytes = Buffer.from(await first.async("uint8array"));
  }
  return { name, bytes };
}
// Waits until the result names a file ending in `.ext` (the run for the format just picked).
const resultNamed = (page, ext) => until(page, async () => { const t = await out(page).innerText().catch(() => ""); return new RegExp(`\\S+\\.${ext}\\b`, "i").test(t) && t; }, `a .${ext} result`);
const run = async (page) => { const go = page.locator("[data-kit-run]"); if (await go.isVisible().catch(() => false) && await go.isEnabled().catch(() => false)) await go.click(); };

await suite(async ({ browser, test }) => {
  const ctx = await browser.newContext({ locale: "en-US", acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60000);

  // ── Images
  await test("Convert Images: a JPG to every picture format", async () => {
    await open(page, "/en/image-converter");
    await pick(page, ["images/orient-1.jpg"]);
    const [from, to] = sides(page);
    await until(page, async () => (await from.inputValue()) === "jpeg", "From detected as JPG");
    const choices = await to.locator("option").evaluateAll((os) => os.map((o) => o.value));
    const missing = Object.keys(IMG).filter((k) => !choices.includes(k));
    if (missing.length) throw new Error(`not offered: ${missing.join(" ")}`);
    const done = [], bad = [];
    for (const fmt of Object.keys(IMG)) {
      await to.selectOption(fmt);
      await run(page);
      const ext = { jpeg: "jpg" }[fmt] ?? fmt;
      await resultNamed(page, ext);
      const { name, bytes } = await saved(page);
      const [magic, ff] = IMG[fmt];
      if (!name.endsWith(`.${ext}`)) { bad.push(`${fmt}: saved ${name}`); continue; }
      if (!magic(bytes)) { bad.push(`${fmt}: bytes ${hex(bytes)}`); continue; }
      if (fmt === "pdf") { const d = await PDFDocument.load(bytes); if (d.getPageCount() !== 1) bad.push(`pdf: ${d.getPageCount()} pages`); }
      const err = ff && ffDecode(bytes, `back.${ff}`);
      if (err) { bad.push(`${fmt}: ffmpeg ${err}`); continue; }
      done.push(`${fmt} ${bytes.length}B`);
    }
    if (bad.length) throw new Error(bad.join("; "));
    return `${done.length} formats${hasFfmpeg ? ", decoded back by ffmpeg where it reads them" : " (no ffmpeg: bytes only)"}`;
  });

  await test("PNG to ICNS previews one icon and a batch without changing download bytes", async () => {
    await open(page, "/en/png-to-icns");
    const picker = page.locator('[data-kit-tool="png-to-icns"] input[type=file]:not([webkitdirectory])').first();
    const icons = await page.evaluate(() => ["#244879", "#973969"].map((color, i) => {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const g = c.getContext("2d");
      g.fillStyle = color; g.fillRect(0, 0, 128, 128);
      g.clearRect(0, 0, 16 * (i + 1), 16);
      return c.toDataURL("image/png").split(",")[1];
    }));
    const files = icons.map((b64, i) => ({ name: `icon-${i + 1}.png`, mimeType: "image/png", buffer: Buffer.from(b64, "base64") }));
    const decoded = async (loc, count) => until(page, async () => await loc.evaluateAll((imgs, n) =>
      imgs.length === n && imgs.every((i) => i.complete && i.naturalWidth === 128 && i.naturalHeight === 128), count),
      `${count} decoded ICNS preview(s) at 128 × 128 px`, 15000);
    const checkIcns = (bytes, name) => {
      if (!name.endsWith(".icns") || !ascii(bytes, 0, "icns") || bytes.readUInt32BE(4) !== bytes.length) throw new Error(`not an intact ICNS: ${name}, ${hex(bytes)}`);
      let found = false;
      for (let p = 8; p + 8 <= bytes.length;) {
        const n = bytes.readUInt32BE(p + 4);
        if (n < 8 || p + n > bytes.length) throw new Error("invalid ICNS block length");
        if (ascii(bytes, p, "ic07")) {
          const png = bytes.subarray(p + 8, p + n);
          found = png.length >= 24 && ascii(png, 1, "PNG") && png.readUInt32BE(16) === 128 && png.readUInt32BE(20) === 128;
        }
        p += n;
      }
      if (!found) throw new Error("download lacks the 128 × 128 PNG icon");
    };

    await picker.setInputFiles(files[0]);
    await run(page);
    await decoded(out(page).locator('img[alt="Result"]'), 1);
    const single = await saved(page);
    checkIcns(single.bytes, single.name);

    await open(page, "/en/png-to-icns");
    await picker.setInputFiles(files);
    await run(page);
    const thumbnails = out(page).locator("[data-gallery-item] img");
    await out(page).locator("[data-gallery-item]").first().scrollIntoViewIfNeeded();
    await decoded(thumbnails, 2);
    await out(page).getByRole("button", { name: "Open icon-2.icns", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "icon-2.icns" });
    await decoded(dialog.locator('img[alt="icon-2.icns"]'), 1);
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }),
      dialog.getByRole("button", { name: "Download", exact: true }).click(),
    ]);
    const parts = [];
    for await (const chunk of await download.createReadStream()) parts.push(chunk);
    checkIcns(Buffer.concat(parts), download.suggestedFilename());
    await page.keyboard.press("Escape");
    return "single, two batch thumbnails and lightbox render; both downloads keep the ICNS container";
  });

  await test("PNG to TGA batch previews preserve colours, alpha and TGA exports", async () => {
    await open(page, "/en/png-to-tga");
    const workspace = page.locator('[data-kit-tool="png-to-tga"]');
    const png = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 6; c.height = 4;
      const g = c.getContext("2d");
      g.fillStyle = "#224488"; g.fillRect(0, 0, 6, 2);
      g.fillStyle = "#ee7722"; g.fillRect(0, 2, 6, 2);
      g.clearRect(0, 0, 1, 1);
      return c.toDataURL("image/png").split(",")[1];
    });
    await workspace.locator("input[type=file]:not([webkitdirectory])").first().setInputFiles(
      ["top", "bottom"].map((name) => ({ name: `${name}.png`, mimeType: "image/png", buffer: Buffer.from(png, "base64") })),
    );
    await run(page);
    const cards = workspace.locator("[data-gallery-item]");
    await cards.first().scrollIntoViewIfNeeded();
    await until(page, async () => cards.locator("img").evaluateAll((imgs) =>
      imgs.length === 2 && imgs.every((i) => i.complete && i.naturalWidth === 6 && i.naturalHeight === 4)),
    "two decoded TGA thumbnails", 15000);
    await workspace.getByRole("button", { name: "Open top.tga", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "top.tga" });
    const spinner = dialog.locator('img[alt="top.tga"]');
    const pixels = await spinner.evaluate(async (img) => {
      await img.decode();
      const c = document.createElement("canvas");
      c.width = 6; c.height = 4;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0);
      return [[0, 0], [2, 0], [2, 3]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data]);
    });
    const expected = [[0, 0, 0, 0], [34, 68, 136, 255], [238, 119, 34, 255]];
    if (JSON.stringify(pixels) !== JSON.stringify(expected)) throw new Error(`TGA preview changed orientation, color or transparency: ${JSON.stringify(pixels)}`);
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 10000 }),
      dialog.getByRole("button", { name: "Download", exact: true }).click(),
    ]);
    const parts = [];
    for await (const chunk of await download.createReadStream()) parts.push(chunk);
    const bytes = Buffer.concat(parts);
    if (download.suggestedFilename() !== "top.tga" || bytes.length < 18 || bytes[2] !== 10 || bytes.readUInt16LE(12) !== 6 || bytes.readUInt16LE(14) !== 4 || bytes[16] !== 32) {
      throw new Error(`download is not the original 6 × 4 RLE TGA: ${download.suggestedFilename()} ${hex(bytes, 18)}`);
    }
    await page.keyboard.press("Escape");
    return "two thumbnails; transparent, blue and orange pixels verified; real 32-bit TGA download";
  });

  await test("Convert Images reads its own raw formats back (QOI, TGA, PPM, PCX, ICNS)", async () => {
    // Each written above is made again and fed back in, to PNG.
    const made = {};
    await open(page, "/en/image-converter");
    await pick(page, ["images/orient-1.jpg"]);
    for (const fmt of ["qoi", "tga", "ppm", "pcx", "icns", "pam"]) {
      await sides(page)[1].selectOption(fmt);
      await resultNamed(page, fmt);
      made[fmt] = (await saved(page)).bytes;
    }
    const back = [];
    for (const [fmt, bytes] of Object.entries(made)) {
      const f = join(tmp, `in.${fmt}`);
      writeFileSync(f, bytes);
      await open(page, "/en/image-converter");
      await page.locator("input[type=file]").first().setInputFiles(f);
      await until(page, async () => (await sides(page)[0].inputValue()) !== "any", `From set for .${fmt}`);
      await sides(page)[1].selectOption("png");
      await resultNamed(page, "png");
      const { bytes: png } = await saved(page);
      if (!ascii(png, 1, "PNG")) throw new Error(`${fmt} → png gave ${hex(png)}`);
      back.push(`${fmt}→png (From ${await sides(page)[0].inputValue()})`);
    }
    return back.join(", ");
  });

  await test("Convert Images: PDF pages in, and pictures into one PDF", async () => {
    await open(page, "/en/pdf-to-png");
    const [from, to] = sides(page);
    if ((await from.inputValue()) !== "pdf" || (await to.inputValue()) !== "png") throw new Error(`pdf-to-png preset ${await from.inputValue()} → ${await to.inputValue()}`);
    await pick(page, ["report.pdf"]);
    await run(page);
    await resultNamed(page, "png");
    const { bytes } = await saved(page);
    if (!ascii(bytes, 1, "PNG")) throw new Error(`page as ${hex(bytes)}`);
    await open(page, "/en/images-to-pdf");
    await pick(page, ["images/orient-1.jpg", "images/photo.webp", "images/drawing.svg"]);
    await run(page);
    await resultNamed(page, "pdf");
    const pdf = await saved(page), doc = await PDFDocument.load(pdf.bytes);
    if (doc.getPageCount() !== 3) throw new Error(`one PDF has ${doc.getPageCount()} pages`);
    return `report.pdf → ${bytes.length}B PNG; 3 pictures → ${pdf.name} (3 pages)`;
  });

  // ── Data
  const DATA = {
    json: (t) => JSON.parse(t).length === 2, csv: (t) => /^name,age\r?\nAda,36/.test(t), tsv: (t) => /^name\tage\r?\nAda\t36/.test(t),
    yaml: (t) => yaml.load(t).length === 2, xml: (t) => /<\?xml|<root>/.test(t) && t.includes("Ada"), sql: (t) => /INSERT INTO/i.test(t) && t.includes("Ada"),
    ndjson: (t) => t.trim().split("\n").map((l) => JSON.parse(l)).length === 2, toml: (t) => /\[\[items\]\]\s*\nname = "Ada"/.test(t),
    md: (t) => /^\| name \| age \|\n\| --- \| --- \|\n\| Ada \| 36 \|/.test(t), html: (t) => /<table>[\s\S]*<th>name<\/th>[\s\S]*<td>Ada<\/td>/.test(t),
  };
  await test("Convert Data: CSV to every data format (and Excel)", async () => {
    await open(page, "/en/data-converter");
    const [from, to] = sides(page);
    await from.selectOption("csv");
    await page.getByLabel("Input", { exact: true }).fill("name,age\nAda,36\nAlan,41");
    const ok = [];
    for (const fmt of Object.keys(DATA)) {
      await to.selectOption(fmt);
      const t = await until(page, async () => { const v = await page.getByRole("textbox", { name: "Result", exact: true }).inputValue().catch(() => ""); try { return DATA[fmt](v) && v; } catch { return false; } }, `${fmt} result`, 20000);
      ok.push(`${fmt} ${t.length}c`);
    }
    await to.selectOption("xlsx");
    await run(page);
    await resultNamed(page, "xlsx");
    const x = await saved(page), z = await zipOf(x.bytes);
    if (!z.file("xl/workbook.xml")) throw new Error("xlsx without a workbook");
    ok.push("xlsx");
    // And back in: each new input format to JSON.
    for (const [fmt, text] of [["md", "| name | age |\n| --- | --- |\n| Ada | 36 |\n| Alan | 41 |"], ["html", "<table><tr><th>name</th><th>age</th></tr><tr><td>Ada</td><td>36</td></tr><tr><td>Alan</td><td>41</td></tr></table>"], ["ndjson", '{"name":"Ada","age":36}\n{"name":"Alan","age":41}']]) {
      await from.selectOption("auto");
      await to.selectOption("json");
      await page.getByLabel("Input", { exact: true }).fill(text);
      await until(page, async () => { const v = await page.getByRole("textbox", { name: "Result", exact: true }).inputValue().catch(() => ""); try { const j = JSON.parse(v); return j.length === 2 && j[1].name === "Alan"; } catch { return false; } }, `${fmt} → json`, 20000);
      ok.push(`${fmt}→json`);
    }
    return ok.join(", ");
  });

  // ── Text and documents
  await test("Convert Text Formats: Markdown to every text and document format", async () => {
    await open(page, "/en/text-format-converter");
    const [from, to] = sides(page);
    await from.selectOption("md");
    await page.getByLabel("Input", { exact: true }).fill("# Notes\n\nSome **bold** text.\n\n- one\n- two\n");
    const ok = [];
    for (const [fmt, check] of [["html", (t) => /<h1[^>]*>Notes<\/h1>/.test(t)], ["text", (t) => /Notes/.test(t) && !/[#*]/.test(t)], ["md", (t) => /^# Notes/.test(t)]]) {
      await to.selectOption(fmt);
      await until(page, async () => check(await page.getByRole("textbox", { name: "Result", exact: true }).inputValue().catch(() => "")), `${fmt} result`, 20000);
      ok.push(fmt);
    }
    for (const [fmt, check] of [
      ["pdf", async (b) => ascii(b, 0, "%PDF-") && (await PDFDocument.load(b)).getPageCount() >= 1],
      ["docx", async (b) => /Notes/.test(await (await zipOf(b)).file("word/document.xml").async("string"))],
      ["rtf", async (b) => b.toString("latin1").startsWith("{\\rtf1") && /\\b\s*bold|\{\\b bold\}/.test(b.toString("latin1"))],
      ["epub", async (b) => { const z = await zipOf(b); return (await z.file("mimetype").async("string")) === "application/epub+zip" && /Notes/.test(await z.file("OEBPS/chapter.xhtml").async("string")); }],
    ]) {
      await to.selectOption(fmt);
      await run(page);
      await resultNamed(page, fmt);
      const { bytes } = await saved(page);
      if (!(await check(bytes))) throw new Error(`${fmt}: ${hex(bytes)}`);
      ok.push(`${fmt} ${bytes.length}B`);
    }
    return ok.join(", ");
  });

  await test("Convert Text Formats: PDF and Word in", async () => {
    await open(page, "/en/word-to-markdown");
    await pick(page, ["brief.docx"]);
    const md = await until(page, async () => { const v = await page.getByRole("textbox", { name: "Result", exact: true }).inputValue().catch(() => ""); return v.trim().length > 20 && v; }, "docx → md", 30000);
    await open(page, "/en/pdf-to-text");
    const [from] = sides(page);
    if ((await from.inputValue()) !== "pdf") throw new Error(`pdf-to-text from ${await from.inputValue()}`);
    await pick(page, ["report.pdf"]);
    await run(page);
    const txt = await until(page, async () => { const v = await page.getByRole("textbox", { name: "Result", exact: true }).inputValue().catch(() => ""); return v.trim().length > 10 && v; }, "pdf → text", 30000);
    return `docx → ${md.length} chars of Markdown; report.pdf → ${txt.length} chars of text`;
  });

  // ── Audio and video
  await test("Convert Audio & Video: an MP3 to every sound format", async () => {
    await open(page, "/en/media-converter");
    await pick(page, ["tone.mp3"]);
    const [from, to] = sides(page);
    await until(page, async () => (await from.inputValue()) === "mp3", "From detected as MP3");
    const ok = [], bad = [];
    for (const fmt of Object.keys(AUDIO)) {
      if (!(await to.locator(`option[value="${fmt}"]`).count())) { bad.push(`${fmt} not offered`); continue; }
      if (await to.locator(`option[value="${fmt}"]`).isDisabled()) { ok.push(`${fmt} (off in this browser)`); continue; }
      await to.selectOption(fmt);
      await run(page);
      const ext = { awebm: "webm", opus: "opus" }[fmt] ?? fmt;
      await resultNamed(page, ext);
      const { bytes } = await saved(page);
      if (!AUDIO[fmt](bytes)) { bad.push(`${fmt}: ${hex(bytes)}`); continue; }
      const err = ffDecode(bytes, `back.${ext}`);
      if (err) { bad.push(`${fmt}: ffmpeg ${err}`); continue; }
      ok.push(`${fmt} ${bytes.length}B`);
    }
    if (bad.length) throw new Error(bad.join("; "));
    return ok.join(", ");
  });

  await test("Convert Audio & Video: an MP4 to every video format", async () => {
    if (!hasFfmpeg) return "skipped: no ffmpeg to make the sample";
    await open(page, "/en/media-converter");
    await page.locator("input[type=file]").first().setInputFiles(clip);
    const [from, to] = sides(page);
    await until(page, async () => (await from.inputValue()) === "mp4", "From detected as MP4");
    const offered = await to.locator("option").evaluateAll((os) => os.map((o) => o.value));
    if (offered.includes("avi")) throw new Error("AVI is offered but no browser can write it");
    const ok = [], bad = [];
    for (const fmt of Object.keys(VIDEO)) {
      if (await to.locator(`option[value="${fmt}"]`).isDisabled()) { ok.push(`${fmt} (off in this browser)`); continue; }
      await to.selectOption(fmt);
      await run(page);
      await resultNamed(page, fmt);
      const { bytes } = await saved(page);
      if (!VIDEO[fmt](bytes)) { bad.push(`${fmt}: ${hex(bytes)}`); continue; }
      const err = ffDecode(bytes, `back.${fmt}`);
      if (err) { bad.push(`${fmt}: ffmpeg ${err}`); continue; }
      ok.push(`${fmt} ${bytes.length}B`);
    }
    if (bad.length) throw new Error(bad.join("; "));
    return ok.join(", ");
  });

  // ── Old (and new) pair pages open their converter at their pair.
  const PAIRS = [
    ["jpg-to-png", "jpeg", "png"], ["png-to-webp", "png", "webp"], ["heic-to-jpg", "heic", "jpeg"], ["svg-to-png", "svg", "png"], ["png-to-pdf", "png", "pdf"],
    ["images-to-pdf", "any", "pdf"], ["pdf-to-webp", "pdf", "webp"], ["png-to-icns", "png", "icns"], ["tga-to-png", "tga", "png"],
    ["csv-to-json", "csv", "json"], ["json-to-csv", "json", "csv"], ["excel-to-csv", "xlsx", "csv"], ["json-to-toml", "json", "toml"], ["csv-to-markdown-table", "csv", "md"], ["ndjson-to-json", "ndjson", "json"],
    ["markdown-to-html", "md", "html"], ["text-to-pdf", "text", "pdf"], ["markdown-to-pdf", "md", "pdf"], ["pdf-to-html", "pdf", "html"], ["markdown-to-word", "md", "docx"], ["markdown-to-epub", "md", "epub"],
    ["mov-to-mp4", "mov", "mp4"], ["wav-to-mp3", "wav", "mp3"], ["video-converter", "any", "mp4"],
  ];
  await test("pair pages open their converter preset, with their own title", async () => {
    const bad = [];
    for (const [slug, f, t] of PAIRS) {
      await open(page, `/en/${slug}`);
      await bar(page).waitFor();
      const [a, b] = await Promise.all(sides(page).map((x) => x.inputValue()));
      const h1 = (await page.locator("h1").first().innerText()).trim();
      if (a !== f || b !== t) bad.push(`${slug}: ${a} → ${b}`);
      if (!h1) bad.push(`${slug}: no title`);
    }
    if (bad.length) throw new Error(bad.join("; "));
    return `${PAIRS.length} pages`;
  });

  await test("a PDF converter page hands pictures to Convert Images", async () => {
    await open(page, "/en/pdf-to-jpg");
    await pick(page, ["report.pdf"]);
    // The work view (file in hand) replaces the drop view and its bar: choose in the new one.
    await page.getByText("report.pdf", { exact: false }).first().waitFor();
    const sel = page.locator("[data-pdf-convert-to]");
    await sel.selectOption("img:svg");
    await page.waitForURL(/image-converter\?from=pdf&to=svg/);
    await bar(page).waitFor();
    await until(page, async () => (await sides(page)[1].inputValue()) === "svg" && (await sides(page)[0].inputValue()) === "pdf", "preset pdf → svg");
    await until(page, async () => (await page.locator("[data-kit-tool] input[type=file]").count()) > 0, "tray");
    await run(page);
    await resultNamed(page, "svg");
    return "pdf-to-jpg → image-converter?from=pdf&to=svg with the PDF";
  });

  await ctx.close();
  rmSync(tmp, { recursive: true, force: true });
});
