// Fixtures for the QA suites, generated in code (nothing large is checked in).
// Writes to tests/qa/.fixtures/ (git-ignored) once; delete the folder to remake.
// Uses ffmpeg for audio/video/odd image formats when it's installed; tools that
// need a missing format are reported as "no fixture" rather than failing.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { PDFDocument, StandardFonts, concatTransformationMatrix, degrees, drawObject, popGraphicsState, pushGraphicsState, rgb } from "pdf-lib";
import { zipSync, zlibSync, strToU8 } from "fflate";
import { root } from "../e2e/kit.mjs";

export const FX = join(root, "tests/qa/.fixtures");
const f = (n) => join(FX, n);
const has = (bin) => { try { execFileSync(bin, ["-version"], { stdio: "ignore" }); return true; } catch { return false; } };

// A small RGB test card as raw PPM, which ffmpeg turns into every format.
function ppm(w, h) {
  const head = Buffer.from(`P6\n${w} ${h}\n255\n`);
  const px = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    const band = Math.floor((x / w) * 6);
    const c = [[230, 60, 60], [240, 200, 40], [60, 180, 80], [40, 160, 220], [90, 70, 200], [240, 240, 240]][band];
    const shade = 0.55 + 0.45 * (y / h);
    px[i] = c[0] * shade; px[i + 1] = c[1] * shade; px[i + 2] = c[2] * shade;
    if (Math.abs(x - w / 2) < 2 || Math.abs(y - h / 2) < 2) px[i] = px[i + 1] = px[i + 2] = 10;
  }
  return Buffer.concat([head, px]);
}

const wav = (seconds = 2, rate = 22050, freq = 440) => {
  const n = seconds * rate, b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const env = i < rate * 0.3 ? 0 : 1; // 0.3 s of silence at the start (silence tools)
    b.writeInt16LE(Math.round(env * 12000 * Math.sin((2 * Math.PI * freq * i) / rate)), 44 + i * 2);
  }
  return b;
};

// A 16×4 RGB image stored as FlateDecode with PNG predictors (Predictor 15),
// every row a different filter, all pixels (40, 120, 200).
// Remade when an older set has the picture off the page.
async function predictorPdf() {
  if (existsSync(f("predictor.pdf")) && /\/Im \d+ 0 R/.test(readFileSync(f("predictor.pdf"), "latin1"))) return;
  const pr = await PDFDocument.create(); pr.addPage([200, 200]);
  const w = 16, h = 4, rows = [];
  for (let y = 0; y < h; y++) {
    const f = [1, 2, 3, 4][y], r = [f];
    for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
      const v = [40, 120, 200][c], a = x ? v : 0, b = y ? v : 0, cc = x && y ? v : 0;
      const pa = Math.abs(b - cc), pb = Math.abs(a - cc), pc = Math.abs(a + b - 2 * cc);
      const p = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : cc;
      r.push((v - p) & 255);
    }
    rows.push(...r);
  }
  const st = pr.context.stream(zlibSync(new Uint8Array(rows)), { Type: "XObject", Subtype: "Image", Width: w, Height: h, ColorSpace: "DeviceRGB", BitsPerComponent: 8, Filter: "FlateDecode", DecodeParms: { Predictor: 15, Colors: 3, Columns: w, BitsPerComponent: 8 } });
  // Drawn on the page, as a real document would: extractors take the pictures pages use.
  const page = pr.getPage(0), im = page.node.newXObject("Im", pr.context.register(st));
  page.pushOperators(...[pushGraphicsState(), concatTransformationMatrix(160, 0, 0, 40, 20, 80), drawObject(im), popGraphicsState()]);
  writeFileSync(f("predictor.pdf"), await pr.save({ useObjectStreams: false }));
}

// photo.webp with a VP8X header, an EXIF chunk (camera "QACam") and an XMP
// chunk added: what a phone writes. Made on its own so cached sets get it.
function exifWebp() {
  if (existsSync(f("exif.webp")) || !existsSync(f("photo.webp"))) return;
  const src = readFileSync(f("photo.webp"));
  if (src.toString("latin1", 12, 16) === "VP8X") return;
  const chunk = (type, data) => { const h = Buffer.alloc(8); h.write(type, 0, "latin1"); h.writeUInt32LE(data.length, 4); return Buffer.concat([h, data, Buffer.alloc(data.length & 1)]); };
  const x = Buffer.alloc(10); x[0] = 0x0c; x.writeUIntLE(640 - 1, 4, 3); x.writeUIntLE(480 - 1, 7, 3);
  const exif = Buffer.from("MM\0*\0\0\0\x08\0\x01\x01\x0f\0\x02\0\0\0\x06\0\0\0\x1a\0\0\0\0QACam\0", "latin1");
  const body = Buffer.concat([chunk("VP8X", x), src.subarray(12), chunk("EXIF", exif), chunk("XMP ", Buffer.from('<x:xmpmeta xmlns:x="adobe:ns:meta/"><tiff:Make>QACam</tiff:Make></x:xmpmeta>'))]);
  const head = Buffer.alloc(12); head.write("RIFF", 0, "latin1"); head.writeUInt32LE(4 + body.length, 4); head.write("WEBP", 8, "latin1");
  writeFileSync(f("exif.webp"), Buffer.concat([head, body]));
}

export async function makeFixtures() {
  // Remade when a fixture added later is missing.
  if (existsSync(f("done.json")) && existsSync(f("adobe-rgb.jpg")) && existsSync(f("subs.srt"))) {
    const previous = JSON.parse(readFileSync(f("done.json"), "utf8"));
    if (!previous.ffmpeg || ["photo.tga", "clip.mkv", "clip-opus.webm", "clip-keyframes.mp4"].every((n) => existsSync(f(n)))) {
      exifWebp(); await predictorPdf(); return previous;
    }
  }
  mkdirSync(FX, { recursive: true });
  const made = {};
  const ff = has("ffmpeg");
  const run = (...a) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...a], { stdio: "pipe" });
  writeFileSync(f("card.ppm"), ppm(640, 480));
  writeFileSync(f("big.ppm"), ppm(6000, 4000));
  if (ff) {
    for (const [name, args] of Object.entries({
      "photo.png": [], "photo.jpg": ["-q:v", "3"], "photo.webp": [], "photo.bmp": [], "photo.gif": [], "photo.tiff": [],
      "photo.avif": ["-c:v", "libaom-av1", "-still-picture", "1", "-crf", "40"], "photo.ico": ["-vf", "scale=64:64"], "photo.tga": [],
      "tiny.png": ["-vf", "scale=1:1"],
    })) { try { run("-i", f("card.ppm"), ...args, f(name)); made[name] = true; } catch (e) { made[name] = "ffmpeg: " + e.message.slice(0, 80); } }
    // An ffmpeg built without libwebp/libaom (Homebrew's ffmpeg 9): sharp makes them instead.
    for (const [name, fmt] of [["photo.webp", "webp"], ["photo.avif", "avif"]]) {
      if (made[name] === true || !existsSync(f("photo.png"))) continue;
      try { const sharp = (await import("sharp")).default; await sharp(f("photo.png"))[fmt]().toFile(f(name)); made[name] = true; } catch { /* stays reported */ }
    }
    try { run("-i", f("big.ppm"), "-q:v", "4", f("huge.jpg")); made["huge.jpg"] = true; } catch { /* optional */ }
    // An animated GIF and WebP (gif tools), 10 frames.
    try { run("-f", "lavfi", "-i", "testsrc=size=160x120:rate=10:duration=1", f("anim.gif")); made["anim.gif"] = true; } catch { /* */ }
    try { run("-f", "lavfi", "-i", "testsrc=size=160x120:rate=10:duration=1", "-loop", "0", f("anim.webp")); made["anim.webp"] = true; } catch { /* */ }
    writeFileSync(f("tone.wav"), wav());
    // tone.aac: raw ADTS AAC, whose frame sync looks like MP3's (file-type tools).
    // An ffmpeg built without libvorbis (Homebrew's) still makes the Ogg and WebM files, with Opus.
    const vorbisOr = (args, go) => { try { go(args); } catch (e) { if (!args.includes("libvorbis")) throw e; go(args.map((x) => (x === "libvorbis" ? "libopus" : x))); } };
    for (const [name, args] of Object.entries({ "tone.mp3": ["-c:a", "libmp3lame"], "tone.ogg": ["-c:a", "libvorbis"], "tone.m4a": ["-c:a", "aac"], "tone.flac": ["-c:a", "flac"], "tone.aac": ["-c:a", "aac", "-f", "adts"] })) {
      try { vorbisOr(args, (a) => run("-i", f("tone.wav"), ...a, f(name))); made[name] = true; } catch (e) { made[name] = "ffmpeg: " + e.message.slice(0, 80); }
    }
    const src = ["-f", "lavfi", "-i", "testsrc=size=320x240:rate=15:duration=3", "-f", "lavfi", "-i", "sine=frequency=440:duration=3"];
    for (const [name, args] of Object.entries({
      "clip.mp4": ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"],
      "clip-keyframes.mp4": ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-g", "15", "-keyint_min", "15", "-sc_threshold", "0", "-c:a", "aac", "-shortest"],
      "clip.webm": ["-c:v", "libvpx", "-b:v", "300k", "-c:a", "libvorbis", "-shortest"],
      "clip.mov": ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"],
      "clip.mkv": ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest"],
      "clip-opus.webm": ["-c:v", "libvpx", "-b:v", "300k", "-c:a", "libopus", "-shortest"],
    })) { try { vorbisOr(args, (a) => run(...src, ...a, f(name))); made[name] = true; } catch (e) { made[name] = "ffmpeg: " + e.message.slice(0, 80); } }
  } else {
    writeFileSync(f("tone.wav"), wav());
  }
  made["tone.wav"] = true;
  // Repo fixtures reused.
  for (const n of ["report.pdf", "report-v2.pdf", "locked-report.pdf", "scanned.pdf", "brief.docx", "budget.xlsx", "plan.pptx", "photo.heic"]) copyFileSync(join(root, "tests/fixtures", n), f(n));
  copyFileSync(join(root, "tests/fixtures/images/drawing.svg"), f("drawing.svg"));
  copyFileSync(join(root, "tests/fixtures/images/orient-6.jpg"), f("exif.jpg"));
  // A TrueType font.
  const vend = readdirSync(join(root, "public/vendor")).find((d) => existsSync(join(root, "public/vendor", d, "pdfjs/standard_fonts")));
  if (vend) { copyFileSync(join(root, "public/vendor", vend, "pdfjs/standard_fonts/LiberationSans-Bold.ttf"), f("font.ttf")); made["font.ttf"] = true; }
  // Text and data.
  const csv = "name,city,amount,date\nAsha,Delhi,120.5,2026-01-03\nBen,Leeds,80,2026-02-11\nChloé,Paris,,2026-03-30\n\"Dev, Jr\",Pune,45.25,2026-04-01\nAsha,Delhi,120.5,2026-01-03\n";
  writeFileSync(f("data.csv"), csv);
  writeFileSync(f("data.tsv"), csv.replace(/,/g, "\t"));
  writeFileSync(f("data2.csv"), "name,city,amount,date\nEve,Oslo,10,2026-05-05\n");
  writeFileSync(f("data.json"), JSON.stringify([{ name: "Asha", n: 1, tags: ["a", "b"] }, { name: "Ben", n: 2, tags: [] }]));
  writeFileSync(f("notes.txt"), "Hello world\nSecond line — ünïcødé ✓ 😀 مرحبا\n");
  writeFileSync(f("subs.srt"), "1\n00:00:00,200 --> 00:00:01,400\nHello there\n\n2\n00:00:01,600 --> 00:00:02,800\nSecond line ✓\n");
  writeFileSync(f("empty.txt"), "");
  writeFileSync(f("fake.png"), "this is not a png at all");
  writeFileSync(f("fake.pdf"), "%PDF-1.7\nnot really\n");
  writeFileSync(f("archive.zip"), Buffer.from(zipSync({ "a.txt": strToU8("alpha"), "dir/b.csv": strToU8(csv), "dir/c.json": strToU8("{}") })));
  // A two-page PDF with text, a zero-page-ish oddity, and a PDF with an image.
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const t of ["Invoice 4471 total 99.10 EUR", "Second page: the quick brown fox"]) {
    const p = doc.addPage([595, 842]);
    p.drawText(t, { x: 60, y: 760, size: 20, font, color: rgb(0.1, 0.1, 0.4) });
  }
  doc.setTitle("QA two pager"); doc.setAuthor("QA");
  writeFileSync(f("two.pdf"), await doc.save());
  // A portrait page stored with /Rotate 90, so it shows as landscape: stamps and
  // cuts have to follow the page as shown.
  const rot = await PDFDocument.create();
  rot.addPage([595, 842]).setRotation(degrees(90));
  writeFileSync(f("rotated90.pdf"), await rot.save());
  await predictorPdf();
  // Windows-1252 text: "café – 5 €" as single bytes.
  writeFileSync(f("latin1.txt"), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x20, 0x96, 0x20, 0x35, 0x20, 0x80, 0x0a]));
  // 1 MiB of ASCII then "é" (C3 A9) straddling byte 1,048,576: the text sniffers
  // sample the first MiB and mustn't call a split character invalid UTF-8.
  writeFileSync(f("split-utf8.txt"), Buffer.concat([Buffer.alloc((1 << 20) - 1, "a"), Buffer.from("é\n")]));
  // An 8×8 PNG, fully transparent (RGBA 0,0,0,0): formats without alpha should show white.
  {
    const chunk = (type, data) => { const len = Buffer.alloc(4), crc = Buffer.alloc(4), td = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(8, 0); ihdr.writeUInt32BE(8, 4); ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
    const raw = Buffer.alloc(8 * (1 + 8 * 4)); // filter byte 0 per row, all pixels zero
    writeFileSync(f("alpha.png"), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", Buffer.from(zlibSync(raw))), chunk("IEND", Buffer.alloc(0))]));
  }
  // A 16×16 CMYK JPEG, solid cyan (C=100%), as Photoshop writes it: inverted
  // CMYK with an APP14 "Adobe" segment (transform 0). Made with Pillow 13.
  writeFileSync(f("cmyk.jpg"), Buffer.from("/9j/7gAOQWRvYmUAZAAAAAAA/9sAQwACAQEBAQECAQEBAgICAgIEAwICAgIFBAQDBAYFBgYGBQYGBgcJCAYHCQcGBggLCAkKCgoKCgYICwwLCgwJCgoK/8AAFAgAEAAQBEMRAE0RAFkRAEsRAP/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/aAA4EQwBNAFkASwAAPwD+f+v38r9/K/fyiiiiiiiiiiiiv//Z", "base64"));
  // A 16×16 solid red JPEG stored as RGB (APP14 "Adobe" transform 0) with plain
  // component IDs 1, 2, 3, so only APP14 says it isn't YCbCr. Pillow 13 (keep_rgb), IDs patched.
  writeFileSync(f("adobe-rgb.jpg"), Buffer.from("/9j/7gAOQWRvYmUAZAAAAAAA/9sAQwACAQEBAQECAQEBAgICAgIEAwICAgIFBAQDBAYFBgYGBQYGBgcJCAYHCQcGBggLCAkKCgoKCgYICwwLCgwJCgoK/8AAEQgAEAAQAwERAAIRAAMRAP/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/aAAwDAQACAAMAAD8A/fyv5/6/n/ooooooooor/9k=", "base64"));
  const img = await PDFDocument.create();
  const ip = img.addPage([400, 300]);
  if (made["photo.jpg"] === true) ip.drawImage(await img.embedJpg(new Uint8Array(readFileSync(f("photo.jpg")))), { x: 0, y: 0, width: 400, height: 300 });
  if (made["photo.png"] === true) ip.drawImage(await img.embedPng(new Uint8Array(readFileSync(f("photo.png")))), { x: 200, y: 150, width: 100, height: 75 });
  writeFileSync(f("images.pdf"), await img.save());
  const truncated = readFileSync(f("two.pdf"));
  writeFileSync(f("corrupt.pdf"), truncated.subarray(0, Math.floor(truncated.length * 0.5)));
  // An XLSX (exceljs).
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("People");
  ws.addRows([["name", "age"], ["Asha", 31], ["Ben", 27]]);
  await wb.xlsx.writeFile(f("people.xlsx"));
  made.ffmpeg = ff;
  exifWebp();
  writeFileSync(f("done.json"), JSON.stringify(made, null, 1));
  return made;
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(await makeFixtures());
